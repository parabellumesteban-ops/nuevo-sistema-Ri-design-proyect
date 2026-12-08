/* global Buffer, console, process */

/**
 * @module scripts/setup-entorno
 * Script multiplataforma (Windows, macOS y Linux, sin requerir `openssl` ni `bash`) para dejar listo
 * el entorno en una computadora o servidor nuevo:
 *   - `--solo-env`: genera o repara `.env` con llaves criptográficas aleatorias y crea `.storage`/`.backups`.
 *   - `--regenerar-env`: respalda `.env` anterior en `.env.bak-<marca>` y regenera un `.env` limpio desde `.env.example`.
 *   - `--sin-seed`: modo servidor limpio. Además de las llaves, deja `NODE_ENV=production`, las URLs de
 *     PostgreSQL apuntando al servicio `db` de `docker-compose.prod.yml` con las contraseñas generadas y las
 *     variables de MinIO que ese archivo exige. No levanta la base ni corre migraciones ni `pnpm db:seed`:
 *     eso lo hace `docker compose -f docker-compose.prod.yml up`.
 *   - Sin banderas (`pnpm setup`): `.env` + directorios + `pnpm db:up` + `pnpm db:migrate` + `pnpm db:seed` (solo no-producción).
 */

import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const RAIZ = process.cwd()
const RUTA_ENV = path.join(RAIZ, '.env')
const RUTA_ENV_EJEMPLO = path.join(RAIZ, '.env.example')

const LLAVE_CIFRADO_DEMO = 'cnVpei1kZW1vLWxvY2FsLWNpcGhlci1rZXktMDAwMDE='
const LLAVE_HMAC_DEMO = 'cnVpei1kZW1vLWxvY2FsLWhtYWMta2V5LTAwMDAwMDI='

function esBase64De32Bytes(valor) {
  return typeof valor === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(valor) && Buffer.from(valor, 'base64').length === 32
}

function esLlavesCifradoValido(valor) {
  if (!valor) return false
  const pares = valor.split(',').map((p) => p.trim().split(':'))
  if (pares.length === 0) return false
  const versiones = new Set()
  for (const [ver, llave] of pares) {
    if (!ver || !/^v\d+$/.test(ver) || !esBase64De32Bytes(llave)) return false
    if (llave === LLAVE_CIFRADO_DEMO) return false
    if (versiones.has(ver)) return false
    versiones.add(ver)
  }
  return true
}

function parsearEnv(contenido) {
  const mapa = new Map()
  for (const lineaRaw of contenido.split(/\r?\n/)) {
    const linea = lineaRaw.trim()
    if (!linea || linea.startsWith('#')) continue
    const idx = linea.indexOf('=')
    if (idx <= 0) continue
    const clave = linea.slice(0, idx).trim()
    let valor = linea.slice(idx + 1).trim()
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1)
    }
    mapa.set(clave, valor)
  }
  return mapa
}

function upsertVariableEnv(contenido, clave, valor) {
  const salto = contenido.includes('\r\n') ? '\r\n' : '\n'
  const lineas = contenido.split(/\r?\n/)
  const regexActiva = new RegExp(`^\\s*${clave}\\s*=`)
  const regexComentada = new RegExp(`^\\s*#\\s*${clave}\\s*=`)

  let reemplazada = false
  const actualizadas = lineas.map((linea) => {
    if (!reemplazada && regexActiva.test(linea)) {
      reemplazada = true
      return `${clave}=${valor}`
    }
    return linea
  })

  if (!reemplazada) {
    const idxComentada = actualizadas.findIndex((linea) => regexComentada.test(linea))
    if (idxComentada >= 0) {
      actualizadas[idxComentada] = `${clave}=${valor}`
      reemplazada = true
    } else {
      if (actualizadas.length > 0 && actualizadas[actualizadas.length - 1] !== '') {
        actualizadas.push('')
      }
      actualizadas.push(`${clave}=${valor}`)
    }
  }

  return `${actualizadas.join(salto).replace(/(?:\r?\n)+$/, '')}${salto}`
}

function ejecutarPnpm(args) {
  execFileSync('pnpm', args, {
    cwd: RAIZ,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
}

const CONEXION_DESARROLLO = 'postgres://ruiz:ruiz@127.0.0.1:5433/ruiz'

/** URL vacía, la de desarrollo de .env.example o una hacia el servicio `db` de Docker. */
function esConexionGestionada(url) {
  if (!url || url === CONEXION_DESARROLLO) return true
  try {
    return new globalThis.URL(url).hostname === 'db'
  } catch {
    return false
  }
}

async function prepararEnv({ regenerar, modoServidor }) {
  if (!existsSync(RUTA_ENV_EJEMPLO)) {
    throw new Error('No se encontró .env.example en la raíz del proyecto.')
  }

  let envCreado = false
  let respaldoPrevio = null
  if (existsSync(RUTA_ENV) && regenerar) {
    const marca = new Date().toISOString().replace(/[:.]/g, '-')
    const rutaBak = path.join(RAIZ, `.env.bak-${marca}`)
    await copyFile(RUTA_ENV, rutaBak)
    if (process.platform !== 'win32') await chmod(rutaBak, 0o600)
    respaldoPrevio = path.basename(rutaBak)
    await copyFile(RUTA_ENV_EJEMPLO, RUTA_ENV)
    envCreado = true
  } else if (!existsSync(RUTA_ENV)) {
    await copyFile(RUTA_ENV_EJEMPLO, RUTA_ENV)
    envCreado = true
  }

  let contenido = await readFile(RUTA_ENV, 'utf8')
  const actual = parsearEnv(contenido)
  const llavesActualizadas = []

  const secretoAuth = actual.get('BETTER_AUTH_SECRET') ?? ''
  if (regenerar || secretoAuth.includes('cambia-esto') || secretoAuth.length < 32) {
    contenido = upsertVariableEnv(contenido, 'BETTER_AUTH_SECRET', randomBytes(32).toString('base64url'))
    llavesActualizadas.push('BETTER_AUTH_SECRET')
  }

  const llavesCifrado = actual.get('LLAVES_CIFRADO') ?? ''
  if (regenerar || !esLlavesCifradoValido(llavesCifrado)) {
    contenido = upsertVariableEnv(contenido, 'LLAVES_CIFRADO', `v1:${randomBytes(32).toString('base64')}`)
    llavesActualizadas.push('LLAVES_CIFRADO')
  }

  const llaveHmac = actual.get('LLAVE_HMAC') ?? ''
  if (regenerar || !esBase64De32Bytes(llaveHmac) || llaveHmac === LLAVE_HMAC_DEMO) {
    contenido = upsertVariableEnv(contenido, 'LLAVE_HMAC', randomBytes(32).toString('base64'))
    llavesActualizadas.push('LLAVE_HMAC')
  }

  const cronSecret = actual.get('CRON_SECRET') ?? ''
  if (regenerar || cronSecret.includes('genera-un-secreto') || cronSecret.length < 32) {
    contenido = upsertVariableEnv(contenido, 'CRON_SECRET', randomBytes(32).toString('hex'))
    llavesActualizadas.push('CRON_SECRET')
  }

  const quentliWebhook = actual.get('QUENTLI_WEBHOOK_SECRET') ?? ''
  if (regenerar || quentliWebhook.includes('ficticio') || quentliWebhook.includes('cambia-esto') || quentliWebhook.length < 16) {
    contenido = upsertVariableEnv(contenido, 'QUENTLI_WEBHOOK_SECRET', randomBytes(24).toString('hex'))
    llavesActualizadas.push('QUENTLI_WEBHOOK_SECRET')
  }

  const quentliApiKey = actual.get('QUENTLI_API_KEY') ?? ''
  if (regenerar || quentliApiKey === 'llave-ficticia-mock-local' || quentliApiKey.includes('cambia-esto') || quentliApiKey.length < 16) {
    contenido = upsertVariableEnv(contenido, 'QUENTLI_API_KEY', randomBytes(24).toString('hex'))
    llavesActualizadas.push('QUENTLI_API_KEY')
  }

  const pgPassword = actual.get('POSTGRES_PASSWORD') ?? ''
  if (regenerar || !pgPassword || pgPassword === 'ruiz' || pgPassword.includes('cambia-esto') || pgPassword.length < 16) {
    contenido = upsertVariableEnv(contenido, 'POSTGRES_PASSWORD', randomBytes(24).toString('base64url'))
    llavesActualizadas.push('POSTGRES_PASSWORD')
  }

  const appDbPassword = actual.get('APP_DB_PASSWORD') ?? ''
  if (regenerar || !appDbPassword || appDbPassword.includes('cambia-esta') || appDbPassword.length < 16) {
    contenido = upsertVariableEnv(contenido, 'APP_DB_PASSWORD', randomBytes(24).toString('base64url'))
    llavesActualizadas.push('APP_DB_PASSWORD')
  }

  const storageUrlSecret = actual.get('STORAGE_URL_SECRET') ?? ''
  if (regenerar || storageUrlSecret.length < 32) {
    contenido = upsertVariableEnv(contenido, 'STORAGE_URL_SECRET', randomBytes(32).toString('base64url'))
    llavesActualizadas.push('STORAGE_URL_SECRET')
  }

  const backupPassphrase = actual.get('BACKUP_EXPORT_PASSPHRASE') ?? ''
  if (regenerar || backupPassphrase.length < 16) {
    contenido = upsertVariableEnv(contenido, 'BACKUP_EXPORT_PASSPHRASE', randomBytes(24).toString('base64url'))
    llavesActualizadas.push('BACKUP_EXPORT_PASSPHRASE')
  }

  if (modoServidor || actual.get('NODE_ENV') === 'production') {
    if (actual.get('NODE_ENV') !== 'production') {
      contenido = upsertVariableEnv(contenido, 'NODE_ENV', 'production')
      llavesActualizadas.push('NODE_ENV')
    }

    // docker-compose.prod.yml exige estas dos variables aunque el perfil `minio` esté apagado.
    if (!actual.get('MINIO_ROOT_USER')) {
      contenido = upsertVariableEnv(contenido, 'MINIO_ROOT_USER', `ruiz-${randomBytes(6).toString('hex')}`)
      llavesActualizadas.push('MINIO_ROOT_USER')
    }
    if (regenerar || (actual.get('MINIO_ROOT_PASSWORD') ?? '').length < 16) {
      contenido = upsertVariableEnv(contenido, 'MINIO_ROOT_PASSWORD', randomBytes(24).toString('base64url'))
      llavesActualizadas.push('MINIO_ROOT_PASSWORD')
    }

    // Conexiones con las contraseñas de arriba y el host `db` de docker-compose.prod.yml. Solo se
    // escriben si faltan, si siguen con el valor de desarrollo de .env.example o si ya apuntan a `db`;
    // una URL hacia otro PostgreSQL (gestionado o en otro host) se respeta.
    const generado = parsearEnv(contenido)
    const usuarioPg = generado.get('POSTGRES_USER') || 'ruiz'
    const basePg = generado.get('POSTGRES_DB') || 'ruiz'
    const conexiones = [
      ['DATABASE_URL_MIGRACIONES', `postgres://${usuarioPg}:${generado.get('POSTGRES_PASSWORD')}@db:5432/${basePg}`],
      ['DATABASE_URL', `postgres://ruiz_app:${generado.get('APP_DB_PASSWORD')}@db:5432/${basePg}`],
    ]
    for (const [clave, valor] of conexiones) {
      const previa = actual.get(clave)
      if (previa !== valor && esConexionGestionada(previa)) {
        contenido = upsertVariableEnv(contenido, clave, valor)
        llavesActualizadas.push(clave)
      }
    }
  }

  if (llavesActualizadas.length > 0 || envCreado) {
    await writeFile(RUTA_ENV, contenido, 'utf8')
  }
  if (process.platform !== 'win32') {
    await chmod(RUTA_ENV, 0o600)
  }

  const final = parsearEnv(await readFile(RUTA_ENV, 'utf8'))
  if (!esLlavesCifradoValido(final.get('LLAVES_CIFRADO')) || !esBase64De32Bytes(final.get('LLAVE_HMAC'))) {
    throw new Error('La validación final de LLAVES_CIFRADO o LLAVE_HMAC en .env falló.')
  }

  return {
    envCreado,
    respaldoPrevio,
    llavesActualizadas,
    envFinal: final,
  }
}

async function main() {
  const mayorNode = Number(process.versions.node.split('.')[0])
  if (!Number.isInteger(mayorNode) || mayorNode < 24) {
    throw new Error(`Se requiere Node >= 24 (versión detectada: ${process.versions.node}).`)
  }

  const args = new Set(process.argv.slice(2))
  const soloEnv = args.has('--solo-env')
  const regenerar = args.has('--regenerar-env')
  const sinSeed = args.has('--sin-seed')

  const resultadoEnv = await prepararEnv({ regenerar, modoServidor: sinSeed || process.env.NODE_ENV === 'production' })
  const dirStorage = path.resolve(RAIZ, resultadoEnv.envFinal.get('STORAGE_LOCAL_DIR') ?? '.storage')
  const dirBackups = path.resolve(RAIZ, resultadoEnv.envFinal.get('BACKUP_DIR') ?? '.backups')
  await mkdir(dirStorage, { recursive: true })
  await mkdir(dirBackups, { recursive: true })

  let baseMigrada = false
  let semillaCargada = false
  const nodeEnv = process.env.NODE_ENV ?? resultadoEnv.envFinal.get('NODE_ENV') ?? 'development'

  if (!soloEnv && !sinSeed && nodeEnv !== 'production') {
    ejecutarPnpm(['db:up'])
    ejecutarPnpm(['db:migrate'])
    baseMigrada = true

    ejecutarPnpm(['db:seed'])
    semillaCargada = true
  }

  const adminUrl = resultadoEnv.envFinal.get('ADMIN_URL') ?? 'http://localhost:3000'
  const portalUrl = resultadoEnv.envFinal.get('PORTAL_URL') ?? 'http://localhost:3001'
  const avisosServidor =
    sinSeed || nodeEnv === 'production'
      ? [
          ...(adminUrl.includes('localhost') || portalUrl.includes('localhost')
            ? ['ADMIN_URL o PORTAL_URL aún apuntan a localhost; sustitúyelos por tus dominios HTTPS antes de desplegar.']
            : []),
          ...((resultadoEnv.envFinal.get('QUENTLI_API_URL') ?? '').includes('127.0.0.1')
            ? ['QUENTLI_API_URL apunta al mock local (127.0.0.1); configúrala con la URL productiva de Quentli.']
            : []),
          ...(!baseMigrada
            ? ['Base de datos sin migrar en modo servidor-limpio; levanta el stack con `docker compose -f docker-compose.prod.yml up -d`.']
            : []),
        ]
      : []

  console.log(
    JSON.stringify(
      {
        ok: true,
        modo: soloEnv ? 'solo-env' : sinSeed || nodeEnv === 'production' ? 'servidor-limpio' : 'desarrollo-local',
        node: process.versions.node,
        envCreado: resultadoEnv.envCreado,
        respaldoEnvPrevio: resultadoEnv.respaldoPrevio,
        llavesGeneradasOActualizadas: resultadoEnv.llavesActualizadas,
        directoriosListos: [path.relative(RAIZ, dirStorage) || '.storage', path.relative(RAIZ, dirBackups) || '.backups'],
        baseMigrada,
        semillaCargada,
        adminUrl,
        portalUrl,
        ...(avisosServidor.length > 0 ? { avisosServidor } : {}),
      },
      null,
      2,
    ),
  )
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
