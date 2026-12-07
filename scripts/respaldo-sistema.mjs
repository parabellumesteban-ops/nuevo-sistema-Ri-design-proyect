/* global AbortSignal, Buffer, console, fetch, process */

/**
 * @module scripts/respaldo-sistema
 * CLI operativa de respaldo lógico (`backup:run`: `pg_dump --format=custom` + copia verificada
 * de `.storage` excluyendo `.env*`, `.key` y `.pem` + `manifiesto-integridad.json` HMAC-SHA256),
 * verificación criptográfica (`backup:verify` / `--verificar-solo`), retención local (`--retener-dias`),
 * exportación/importación portátil cifrada AES-256-GCM (`backup:export` / `backup:import`)
 * y restauración verificada hacia una computadora o servidor nuevo (`backup:restore` / `--restaurar`).
 */

import { spawnSync } from 'node:child_process'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import { closeSync, createReadStream, createWriteStream, existsSync, openSync, rmSync } from 'node:fs'
import { copyFile, link, mkdir, open, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { createGunzip, createGzip, gunzipSync, gzipSync } from 'node:zlib'

const RAIZ = process.cwd()
const DIR_RESPALDOS = path.resolve(RAIZ, process.env.BACKUP_DIR ?? '.backups')
const DIR_STORAGE = path.resolve(RAIZ, process.env.STORAGE_LOCAL_DIR ?? '.storage')
const MAGIC_PORTATIL = Buffer.from('RUIZBK1\0', 'ascii')
const SCRYPT_OPCIONES = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const MAX_BYTES_DESCOMPRIMIDO = 512 * 1024 * 1024
const MAX_BYTES_ENCABEZADO_PORTATIL = 16 * 1024 * 1024
const DEFAULT_MAX_BYTES_IMPORTACION_STREAM = 64 * 1024 * 1024 * 1024
const DEFAULT_MIN_BYTES_LIBRES = 256 * 1024 * 1024
const MINIMO_RESPALDOS_CONSERVADOS = 3
const RUTAS_TEMPORALES_ACTIVAS = new Set()

function registrarRutaTemporal(ruta) {
  RUTAS_TEMPORALES_ACTIVAS.add(ruta)
}

function desregistrarRutaTemporal(ruta) {
  RUTAS_TEMPORALES_ACTIVAS.delete(ruta)
}

function limpiarRutasTemporalesSync() {
  for (const ruta of RUTAS_TEMPORALES_ACTIVAS) {
    try {
      rmSync(ruta, { recursive: true, force: true })
    } catch {
      // Mejor esfuerzo al recibir señal de terminación.
    }
  }
  RUTAS_TEMPORALES_ACTIVAS.clear()
}

async function verificarEspacioLibre(directorio, bytesRequeridosMinimos = 0) {
  await mkdir(directorio, { recursive: true })
  const pisoEnv = Number(process.env.BACKUP_MIN_FREE_BYTES)
  const piso = Number.isFinite(pisoEnv) && pisoEnv >= 0 ? pisoEnv : DEFAULT_MIN_BYTES_LIBRES
  const requerido = Math.max(piso, bytesRequeridosMinimos)
  const info = await statfs(directorio)
  const libre = Number(info.bavail) * Number(info.bsize)
  if (Number.isFinite(libre) && libre < requerido) {
    throw new Error(
      `Espacio libre insuficiente en disco para respaldo/importación (${libre} bytes disponibles, se requieren al menos ${requerido} bytes).`,
    )
  }
}

async function limpiarTemporalesAntiguos(directorio, edadMaxMs = 3600_000) {
  if (!existsSync(directorio)) return
  const limite = Date.now() - edadMaxMs
  const entradas = await readdir(directorio, { withFileTypes: true }).catch(() => [])
  for (const entrada of entradas) {
    if (
      !entrada.name.startsWith('.respaldo-tmp-') &&
      !entrada.name.startsWith('.import-') &&
      !entrada.name.startsWith('.storage-restore-tmp-')
    ) {
      continue
    }
    const ruta = path.join(directorio, entrada.name)
    try {
      const st = await stat(ruta)
      if (st.mtimeMs < limite) {
        await rm(ruta, { recursive: true, force: true })
      }
    } catch {
      // Ignorar entradas ya removidas.
    }
  }
}

function esHostLocal(databaseUrl) {
  try {
    const { hostname } = new globalThis.URL(databaseUrl)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === 'db'
  } catch {
    return false
  }
}

function argsCompose(databaseUrl) {
  let hostname
  try {
    hostname = databaseUrl ? new globalThis.URL(databaseUrl).hostname : ''
  } catch {
    hostname = ''
  }
  if (hostname === 'db' && existsSync(path.join(RAIZ, 'docker-compose.prod.yml'))) {
    return ['compose', '-f', 'docker-compose.prod.yml']
  }
  return ['compose']
}

function debeUsarFallbackDocker(err, databaseUrl) {
  if (!esHostLocal(databaseUrl)) return false
  if (err?.code === 'ENOENT') return true
  try {
    const { hostname } = new globalThis.URL(databaseUrl)
    if (hostname === 'db' && /could not translate host name|Name or service not known|No such host/i.test(err?.message ?? '')) {
      return true
    }
  } catch {
    // URL inválida
  }
  return false
}

function ejecutarStreaming(cmd, args, { stdoutPath, stdinPath, env, captureStdout } = {}) {
  const fdOut = stdoutPath ? openSync(stdoutPath, 'w') : 'pipe'
  const fdIn = stdinPath ? openSync(stdinPath, 'r') : 'pipe'
  try {
    const res = spawnSync(cmd, args, {
      stdio: [fdIn, captureStdout ? 'pipe' : fdOut, 'pipe'],
      env: env ?? process.env,
      encoding: captureStdout ? 'utf8' : undefined,
      maxBuffer: captureStdout ? 64 * 1024 * 1024 : undefined,
    })
    if (res.error) throw res.error
    if (res.status !== 0) {
      const detalle = Buffer.isBuffer(res.stderr) ? res.stderr.toString('utf8') : String(res.stderr ?? '')
      throw new Error(`${cmd} terminó con código ${res.status}: ${detalle.slice(0, 400)}`)
    }
    return res.stdout ?? ''
  } finally {
    if (typeof fdOut === 'number') closeSync(fdOut)
    if (typeof fdIn === 'number') closeSync(fdIn)
  }
}

async function sha256Archivo(ruta) {
  const info = await stat(ruta)
  const hash = createHash('sha256')
  await new Promise((resolve, reject) => {
    const stream = createReadStream(ruta)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  return { sha256: hash.digest('hex'), bytes: info.size }
}

function firmarManifiesto(cuerpo, llaveHmacB64) {
  const llave = Buffer.from(llaveHmacB64, 'base64')
  if (llave.length !== 32) {
    throw new Error('LLAVE_HMAC debe estar en base64 válido de 32 bytes para firmar o verificar respaldos.')
  }
  return createHmac('sha256', llave).update(JSON.stringify(cuerpo), 'utf8').digest('hex')
}

function verificarFirmaManifiesto(cuerpo, firmaHex, llaveHmacB64) {
  if (!/^[0-9a-f]{64}$/i.test(firmaHex)) return false
  const esperada = Buffer.from(firmarManifiesto(cuerpo, llaveHmacB64), 'hex')
  const recibida = Buffer.from(firmaHex.toLowerCase(), 'hex')
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida)
}

async function listarArchivosRecursivo(base, relActual = '') {
  if (!existsSync(base)) return []
  const entries = await readdir(path.join(base, relActual), { withFileTypes: true })
  const resultado = []
  for (const e of entries) {
    const nombre = e.name
    // Nunca copiar archivos de secretos u ocultos de entorno dentro del respaldo.
    if (nombre.startsWith('.env') || nombre.endsWith('.key') || nombre.endsWith('.pem')) continue
    const rel = relActual ? `${relActual}/${nombre}` : nombre
    if (e.isDirectory()) {
      resultado.push(...(await listarArchivosRecursivo(base, rel)))
    } else if (e.isFile()) {
      resultado.push(rel)
    }
  }
  return resultado.sort()
}

async function ejecutarPgDump(databaseUrl, destinoDump) {
  try {
    ejecutarStreaming('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '-f', destinoDump, databaseUrl])
    return
  } catch (err) {
    await rm(destinoDump, { force: true }).catch(() => { })
    if (!debeUsarFallbackDocker(err, databaseUrl)) {
      throw err
    }
  }

  const parsed = new globalThis.URL(databaseUrl)
  const dbName = parsed.pathname.replace(/^\/+/, '') || 'ruiz'
  const dbUser = decodeURIComponent(parsed.username || 'ruiz')
  const dbPass = decodeURIComponent(parsed.password || '')

  ejecutarStreaming(
    'docker',
    [...argsCompose(databaseUrl), 'exec', '-T', '-e', 'PGPASSWORD', 'db', 'pg_dump', '-U', dbUser, '-d', dbName, '--format=custom', '--no-owner', '--no-privileges'],
    { stdoutPath: destinoDump, env: { ...process.env, PGPASSWORD: dbPass } },
  )
}

async function medirUsoDiscoPct(directorio) {
  await mkdir(directorio, { recursive: true })
  const info = await statfs(directorio)
  const total = Number(info.blocks) * Number(info.bsize)
  const libre = Number(info.bavail) * Number(info.bsize)
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(libre)) return null
  return Math.round(((total - libre) / total) * 1000) / 10
}

function codificarRfc3986(valor) {
  return encodeURIComponent(valor).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function decodificarXmlBasico(texto) {
  return texto
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function leerConfigS3(env = process.env) {
  const endpoint = (env.STORAGE_S3_ENDPOINT ?? '').trim()
  const region = (env.STORAGE_S3_REGION ?? '').trim()
  const bucket = (env.STORAGE_S3_BUCKET ?? '').trim()
  const accessKeyId = (env.STORAGE_S3_ACCESS_KEY_ID ?? '').trim()
  const secretAccessKey = (env.STORAGE_S3_SECRET_ACCESS_KEY ?? '').trim()
  if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'STORAGE_PROVIDER=s3 requiere STORAGE_S3_ENDPOINT, STORAGE_S3_REGION, STORAGE_S3_BUCKET, STORAGE_S3_ACCESS_KEY_ID y STORAGE_S3_SECRET_ACCESS_KEY para respaldar/restaurar objetos (M-49).',
    )
  }
  return { endpoint, region, bucket, accessKeyId, secretAccessKey }
}

function firmarPeticionS3(cfg, { metodo, rutaObjeto = '', query = {}, payload = Buffer.alloc(0), extraHeaders = {}, ahora = new Date() }) {
  const base = new globalThis.URL(cfg.endpoint)
  const prefixPath = base.pathname.replace(/\/+$/, '')
  const segObjeto = rutaObjeto
    ? `/${rutaObjeto.split('/').map((s) => codificarRfc3986(s)).join('/')}`
    : ''
  const canonicalUri = `${prefixPath}/${codificarRfc3986(cfg.bucket)}${segObjeto}`
  const paresQuery = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const canonicalQuery = paresQuery.map(([k, v]) => `${codificarRfc3986(k)}=${codificarRfc3986(String(v))}`).join('&')
  const url = `${base.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`

  const payloadHash = createHash('sha256').update(payload).digest('hex')
  const amzDate = ahora.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const fechaCorta = amzDate.slice(0, 8)
  const headers = {
    host: base.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  }
  const sortedKeys = Object.keys(headers)
    .map((k) => k.toLowerCase())
    .sort()
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${String(headers[k]).trim()}\n`).join('')
  const signedHeaders = sortedKeys.join(';')
  const canonicalRequest = [metodo, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const scope = `${fechaCorta}/${cfg.region}/s3/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n')

  const kDate = createHmac('sha256', `AWS4${cfg.secretAccessKey}`).update(fechaCorta).digest()
  const kRegion = createHmac('sha256', kDate).update(cfg.region).digest()
  const kService = createHmac('sha256', kRegion).update('s3').digest()
  const kSigning = createHmac('sha256', kService).update('aws4_request').digest()
  const firma = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  return {
    url,
    headers: {
      ...headers,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${firma}`,
    },
  }
}

export async function listarObjetosS3(cfg) {
  const claves = []
  let token = null
  for (let pagina = 0; pagina < 1000; pagina++) {
    const query = token ? { 'continuation-token': token, 'list-type': '2' } : { 'list-type': '2' }
    const { url, headers } = firmarPeticionS3(cfg, { metodo: 'GET', query })
    const res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) {
      throw new Error(`Error al listar objetos S3/MinIO (${res.status}) durante el respaldo.`)
    }
    const xml = await res.text()
    for (const match of xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)) {
      const clave = decodificarXmlBasico(match[1] ?? '').replace(/^\/+/, '')
      if (!clave || clave.endsWith('/')) continue
      const baseNombre = path.posix.basename(clave)
      if (baseNombre.startsWith('.env') || baseNombre.endsWith('.key') || baseNombre.endsWith('.pem')) continue
      if (validarRutaRelativaSegura(`storage/${clave}`)) {
        claves.push(clave)
      }
    }
    const truncado = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml)
    const sigToken = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1]
    if (!truncado || !sigToken) break
    token = decodificarXmlBasico(sigToken)
  }
  return claves.sort()
}

export async function descargarObjetoS3(cfg, clave) {
  const { url, headers } = firmarPeticionS3(cfg, { metodo: 'GET', rutaObjeto: clave })
  const res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) {
    throw new Error(`Error al descargar objeto S3/MinIO "${clave}" (${res.status}) durante el respaldo.`)
  }
  return Buffer.from(await res.arrayBuffer())
}

export async function subirObjetoS3(cfg, clave, bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  const { url, headers } = firmarPeticionS3(cfg, {
    metodo: 'PUT',
    rutaObjeto: clave,
    payload: buf,
    extraHeaders: { 'content-type': 'application/octet-stream' },
  })
  const res = await fetch(url, { method: 'PUT', headers, body: buf, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) {
    throw new Error(`Error al subir objeto S3/MinIO "${clave}" (${res.status}) durante la restauración.`)
  }
}

async function encontrarUltimoRespaldoPrevio() {
  if (!existsSync(DIR_RESPALDOS)) return null
  const subdirs = (await readdir(DIR_RESPALDOS, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && d.name.startsWith('respaldo-'))
    .map((d) => d.name)
    .sort()
  const ultimo = subdirs.at(-1)
  return ultimo ? path.join(DIR_RESPALDOS, ultimo) : null
}

async function ejecutarRespaldo({ verificar = false, retenerDias = null } = {}) {
  const databaseUrl = process.env.DATABASE_URL_MIGRACIONES || process.env.DATABASE_URL
  const llaveHmac = process.env.LLAVE_HMAC
  if (!databaseUrl) throw new Error('Falta DATABASE_URL o DATABASE_URL_MIGRACIONES en el entorno.')
  if (!llaveHmac) throw new Error('Falta LLAVE_HMAC en el entorno para firmar el manifiesto de integridad.')

  const storageProvider = (process.env.STORAGE_PROVIDER ?? 'local').trim().toLowerCase()
  const configS3 = storageProvider === 's3' ? leerConfigS3(process.env) : null

  await verificarEspacioLibre(DIR_RESPALDOS, DEFAULT_MIN_BYTES_LIBRES)
  await limpiarTemporalesAntiguos(DIR_RESPALDOS)
  const respaldoPrevioDir = storageProvider === 'local' ? await encontrarUltimoRespaldoPrevio() : null

  const ahora = new Date()
  const marca = ahora.toISOString().replace(/[:.]/g, '-')
  const carpetaStaging = path.join(DIR_RESPALDOS, `.respaldo-tmp-${marca}-${process.pid}`)
  const carpeta = path.join(DIR_RESPALDOS, `respaldo-${marca}`)
  const carpetaStorage = path.join(carpetaStaging, 'storage')
  registrarRutaTemporal(carpetaStaging)
  await mkdir(carpetaStorage, { recursive: true })

  try {
    const rutaDump = path.join(carpetaStaging, 'base-datos.dump')
    await ejecutarPgDump(databaseUrl, rutaDump)
    const infoDump = await stat(rutaDump)
    if (infoDump.size <= 0) {
      throw new Error('El volcado de PostgreSQL resultó vacío (0 bytes).')
    }
    const dumpHash = await sha256Archivo(rutaDump)

    const manifiestoStorage = []
    let archivosDeduplicadosHardlink = 0

    if (configS3) {
      const llavesS3 = await listarObjetosS3(configS3)
      for (const rel of llavesS3) {
        const bytes = await descargarObjetoS3(configS3, rel)
        const destino = path.join(carpetaStorage, ...rel.split('/'))
        await mkdir(path.dirname(destino), { recursive: true })
        await writeFile(destino, bytes)
        const destinoHash = await sha256Archivo(destino)
        if (destinoHash.bytes !== bytes.length) {
          throw new Error(`Fallo de integridad al respaldar objeto S3/MinIO: ${rel}`)
        }
        manifiestoStorage.push({ ruta: rel, bytes: destinoHash.bytes, sha256: destinoHash.sha256 })
      }
    } else {
      const archivosStorage = await listarArchivosRecursivo(DIR_STORAGE)
      for (const rel of archivosStorage) {
        const origen = path.join(DIR_STORAGE, ...rel.split('/'))
        const destino = path.join(carpetaStorage, ...rel.split('/'))
        await mkdir(path.dirname(destino), { recursive: true })
        const origenHash = await sha256Archivo(origen)

        // M-50: deduplicación estilo rsync --link-dest mediante hardlink si el archivo no cambió respecto al respaldo previo.
        let vinculado = false
        if (respaldoPrevioDir) {
          const candidatoPrevio = path.join(respaldoPrevioDir, 'storage', ...rel.split('/'))
          if (existsSync(candidatoPrevio)) {
            const previoHash = await sha256Archivo(candidatoPrevio).catch(() => null)
            if (previoHash && previoHash.bytes === origenHash.bytes && previoHash.sha256 === origenHash.sha256) {
              try {
                await link(candidatoPrevio, destino)
                vinculado = true
                archivosDeduplicadosHardlink += 1
              } catch {
                // Fallback a copia normal si el sistema de archivos no admite hardlinks.
              }
            }
          }
        }

        if (!vinculado) {
          await copyFile(origen, destino)
        }
        const destinoHash = await sha256Archivo(destino)
        if (origenHash.sha256 !== destinoHash.sha256 || origenHash.bytes !== destinoHash.bytes) {
          throw new Error(`Fallo de integridad al copiar archivo de almacenamiento: ${rel}`)
        }
        manifiestoStorage.push({ ruta: rel, bytes: destinoHash.bytes, sha256: destinoHash.sha256 })
      }
    }

    const cuerpo = {
      version: 1,
      generadoAt: ahora.toISOString(),
      notaCustodia: 'Este respaldo NO incluye .env, LLAVES_CIFRADO, LLAVE_HMAC ni BETTER_AUTH_SECRET. Conservar llaves en gestor externo.',
      baseDatos: { archivo: 'base-datos.dump', formato: 'pg_dump_custom', bytes: dumpHash.bytes, sha256: dumpHash.sha256 },
      almacenamiento: { proveedorOrigen: storageProvider, totalArchivos: manifiestoStorage.length, archivos: manifiestoStorage },
    }

    const hmacSha256 = firmarManifiesto(cuerpo, llaveHmac)
    await writeFile(path.join(carpetaStaging, 'manifiesto-integridad.json'), `${JSON.stringify({ cuerpo, hmacSha256 }, null, 2)}\n`, 'utf8')

    let verificacionInfo
    if (verificar) {
      const verificado = await verificarRespaldo(carpetaStaging, { silencioso: true })
      verificacionInfo = {
        verificado: true,
        tablasCriticasVerificadas: verificado?.tablasCriticasVerificadas ?? 0,
      }
    }

    await rename(carpetaStaging, carpeta)
    desregistrarRutaTemporal(carpetaStaging)

    let retencionInfo
    if (retenerDias !== null) {
      retencionInfo = await aplicarRetencionRespaldos(retenerDias)
    }

    const discoUsadoPct = await medirUsoDiscoPct(DIR_RESPALDOS)

    console.log(
      JSON.stringify(
        {
          ok: true,
          carpeta,
          proveedorAlmacenamiento: storageProvider,
          baseDatosBytes: dumpHash.bytes,
          baseDatosSha256: dumpHash.sha256,
          archivosStorageRespaldados: manifiestoStorage.length,
          archivosDeduplicadosHardlink,
          discoUsadoPct,
          manifiestoFirmado: true,
          ...(verificacionInfo ?? {}),
          ...(retencionInfo ? { retencion: retencionInfo } : {}),
        },
        null,
        2,
      ),
    )
  } catch (err) {
    await rm(carpetaStaging, { recursive: true, force: true }).catch(() => { })
    desregistrarRutaTemporal(carpetaStaging)
    throw err
  }
}

const TABLAS_CRITICAS_RESPALDO = [
  'usuarios',
  'clientes',
  'lotes',
  'ventas',
  'cuotas',
  'pagos',
  'aplicaciones_pago',
  'cotizaciones',
  'audit_log',
]

async function verificarCatalogoDump(rutaDump) {
  let catalogo
  try {
    catalogo = ejecutarStreaming('pg_restore', ['--list', rutaDump], { captureStdout: true })
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err
    catalogo = ejecutarStreaming('docker', [...argsCompose(process.env.DATABASE_URL_MIGRACIONES ?? process.env.DATABASE_URL ?? ''), 'exec', '-T', 'db', 'pg_restore', '--list'], {
      stdinPath: rutaDump,
      captureStdout: true,
    })
  }

  for (const tabla of TABLAS_CRITICAS_RESPALDO) {
    if (!new RegExp(`TABLE DATA\\s+\\S+\\s+${tabla}\\b`).test(catalogo)) {
      throw new Error(`El dump de base de datos no contiene el bloque TABLE DATA requerido para "${tabla}".`)
    }
  }
  return TABLAS_CRITICAS_RESPALDO.length
}

async function verificarRespaldo(dirEspecifico, opciones = { silencioso: false }) {
  const llaveHmac = process.env.LLAVE_HMAC
  if (!llaveHmac) throw new Error('Falta LLAVE_HMAC para verificar la firma del manifiesto.')

  let objetivo = dirEspecifico ? path.resolve(RAIZ, dirEspecifico) : null
  if (!objetivo) {
    if (!existsSync(DIR_RESPALDOS)) {
      if (!opciones.silencioso) {
        console.log(JSON.stringify({ ok: false, error: 'No existen respaldos previos en .backups; ejecuta pnpm backup:run para generar el primero.' }))
        process.exitCode = 1
      }
      return null
    }
    const subdirs = (await readdir(DIR_RESPALDOS, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && d.name.startsWith('respaldo-'))
      .map((d) => d.name)
      .sort()
    const ultimo = subdirs.at(-1)
    if (!ultimo) {
      if (!opciones.silencioso) {
        console.log(JSON.stringify({ ok: false, error: 'No existen respaldos previos en .backups; ejecuta pnpm backup:run para generar el primero.' }))
        process.exitCode = 1
      }
      return null
    }
    objetivo = path.join(DIR_RESPALDOS, ultimo)
  }

  const rutaManifiesto = path.join(objetivo, 'manifiesto-integridad.json')
  const json = JSON.parse(await readFile(rutaManifiesto, 'utf8'))
  if (!json?.cuerpo || !json?.hmacSha256 || !verificarFirmaManifiesto(json.cuerpo, json.hmacSha256, llaveHmac)) {
    throw new Error(`Firma HMAC inválida en manifiesto de respaldo: ${rutaManifiesto}`)
  }

  const dumpPath = path.join(objetivo, json.cuerpo.baseDatos.archivo)
  const dumpActual = await sha256Archivo(dumpPath)
  if (dumpActual.sha256 !== json.cuerpo.baseDatos.sha256 || dumpActual.bytes !== json.cuerpo.baseDatos.bytes) {
    throw new Error(`Corrupción o alteración detectada en volcado de base de datos: ${dumpPath}`)
  }

  for (const item of json.cuerpo.almacenamiento.archivos) {
    const filePath = path.join(objetivo, 'storage', ...item.ruta.split('/'))
    const actual = await sha256Archivo(filePath)
    if (actual.sha256 !== item.sha256 || actual.bytes !== item.bytes) {
      throw new Error(`Corrupción o alteración detectada en archivo respaldado: ${item.ruta}`)
    }
  }

  const tablasCriticasVerificadas = await verificarCatalogoDump(dumpPath)

  if (!opciones.silencioso) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          carpetaVerificada: objetivo,
          generadoAt: json.cuerpo.generadoAt,
          baseDatosBytes: dumpActual.bytes,
          catalogoDumpVerificado: true,
          tablasCriticasVerificadas,
          archivosStorageVerificados: json.cuerpo.almacenamiento.archivos.length,
        },
        null,
        2,
      ),
    )
  }

  return {
    carpeta: objetivo,
    dumpPath,
    json,
    dumpActual,
    tablasCriticasVerificadas,
  }
}

function urlConBaseDatos(databaseUrl, nombreBd) {
  const parsed = new globalThis.URL(databaseUrl)
  parsed.pathname = `/${nombreBd}`
  return parsed.toString()
}

function validarIdentificadorBd(nombreBd) {
  if (!/^[A-Za-z0-9_]{1,63}$/.test(nombreBd)) {
    throw new Error(`Nombre de base de datos inválido para restauración: "${nombreBd}".`)
  }
  return nombreBd
}

export function validarConfirmacionRestauracion({
  databaseUrl,
  confirmarRestauracion = false,
  confirmarBd,
  confirmarProduccion = false,
  nodeEnv = process.env.NODE_ENV,
}) {
  if (!databaseUrl) {
    throw new Error('Falta DATABASE_URL o DATABASE_URL_MIGRACIONES en el entorno para restaurar la base de datos.')
  }
  const parsed = new globalThis.URL(databaseUrl)
  const dbName = validarIdentificadorBd(parsed.pathname.replace(/^\/+/, '') || 'ruiz')
  if (!confirmarRestauracion) {
    throw new Error(
      `Restauración bloqueada por seguridad (F-24). Confirma explícitamente con: --confirmar-restauracion --confirmar-bd ${dbName}`,
    )
  }
  if (!confirmarBd || confirmarBd !== dbName) {
    throw new Error(
      `Confirmación de base destino inválida. Especifica exactamente --confirmar-bd ${dbName} (recibido: "${confirmarBd ?? ''}").`,
    )
  }
  if ((nodeEnv ?? '').trim() === 'production' && !confirmarProduccion) {
    throw new Error(
      `Entorno de producción detectado (NODE_ENV=production). Añade --confirmar-produccion junto con --confirmar-restauracion --confirmar-bd ${dbName} para autorizar.`,
    )
  }
  return { dbName }
}

function ejecutarPsql(databaseUrl, dbDestino, sqlComando, { captureStdout = false } = {}) {
  const urlObjetivo = urlConBaseDatos(databaseUrl, dbDestino)
  try {
    return ejecutarStreaming('psql', [urlObjetivo, '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sqlComando], { captureStdout })
  } catch (err) {
    if (!debeUsarFallbackDocker(err, databaseUrl)) {
      throw err
    }
  }

  const parsed = new globalThis.URL(databaseUrl)
  const dbUser = decodeURIComponent(parsed.username || 'ruiz')
  const dbPass = decodeURIComponent(parsed.password || '')
  const compose = argsCompose(databaseUrl)

  return ejecutarStreaming(
    'docker',
    [...compose, 'exec', '-T', '-e', 'PGPASSWORD', 'db', 'psql', '-U', dbUser, '-d', dbDestino, '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sqlComando],
    { env: { ...process.env, PGPASSWORD: dbPass }, captureStdout },
  )
}

function ejecutarPgRestoreEnBd(databaseUrl, dbDestino, rutaDump) {
  const urlObjetivo = urlConBaseDatos(databaseUrl, dbDestino)
  try {
    ejecutarStreaming('pg_restore', [
      '--single-transaction',
      '--exit-on-error',
      '--no-owner',
      '--no-privileges',
      '-d',
      urlObjetivo,
      rutaDump,
    ])
    return
  } catch (err) {
    if (!debeUsarFallbackDocker(err, databaseUrl)) {
      throw err
    }
  }

  const parsed = new globalThis.URL(databaseUrl)
  const dbUser = decodeURIComponent(parsed.username || 'ruiz')
  const dbPass = decodeURIComponent(parsed.password || '')
  const compose = argsCompose(databaseUrl)

  ejecutarStreaming(
    'docker',
    [
      ...compose,
      'exec',
      '-T',
      '-e',
      'PGPASSWORD',
      'db',
      'pg_restore',
      '-U',
      dbUser,
      '-d',
      dbDestino,
      '--single-transaction',
      '--exit-on-error',
      '--no-owner',
      '--no-privileges',
    ],
    { stdinPath: rutaDump, env: { ...process.env, PGPASSWORD: dbPass } },
  )
}

function resolverBdMantenimiento(databaseUrl, dbName) {
  for (const candidata of ['postgres', 'template1']) {
    if (candidata === dbName) continue
    try {
      ejecutarPsql(databaseUrl, candidata, 'SELECT 1;', { captureStdout: true })
      return candidata
    } catch {
      // Probar siguiente BD de mantenimiento.
    }
  }
  return dbName
}

function contarSesionesActivas(databaseUrl, bdMantenimiento, dbName) {
  const salida = ejecutarPsql(
    databaseUrl,
    bdMantenimiento,
    `SELECT count(*)::int FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid();`,
    { captureStdout: true },
  )
  return Number.parseInt(String(salida).trim(), 10) || 0
}

function terminarSesionesBd(databaseUrl, bdMantenimiento, nombresBd) {
  const lista = nombresBd.map((n) => `'${validarIdentificadorBd(n)}'`).join(', ')
  ejecutarPsql(
    databaseUrl,
    bdMantenimiento,
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN (${lista}) AND pid <> pg_backend_pid();`,
    { captureStdout: true },
  )
}

async function ejecutarPgRestoreEnSitio(databaseUrl, dbName, rutaDump) {
  const sqlLimpieza = 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;'
  ejecutarPsql(databaseUrl, dbName, sqlLimpieza)
  ejecutarPgRestoreEnBd(databaseUrl, dbName, rutaDump)
}

async function ejecutarPgRestoreViaTemporal(databaseUrl, dbName, bdMantenimiento, rutaDump) {
  const sufijo = `${process.pid}_${randomBytes(3).toString('hex')}`
  const basePrefijo = dbName.slice(0, Math.max(1, 60 - sufijo.length - 5))
  const tempDb = validarIdentificadorBd(`${basePrefijo}_rst_${sufijo}`)
  const prevDb = validarIdentificadorBd(`${basePrefijo}_prv_${sufijo}`)

  ejecutarPsql(databaseUrl, bdMantenimiento, `CREATE DATABASE "${tempDb}" TEMPLATE template0 ENCODING 'UTF8';`)
  let intercambiada = false
  try {
    const sqlLimpieza = 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;'
    ejecutarPsql(databaseUrl, tempDb, sqlLimpieza)
    ejecutarPgRestoreEnBd(databaseUrl, tempDb, rutaDump)

    terminarSesionesBd(databaseUrl, bdMantenimiento, [dbName, tempDb])
    ejecutarPsql(databaseUrl, bdMantenimiento, `ALTER DATABASE "${dbName}" RENAME TO "${prevDb}";`)
    try {
      ejecutarPsql(databaseUrl, bdMantenimiento, `ALTER DATABASE "${tempDb}" RENAME TO "${dbName}";`)
      intercambiada = true
    } catch (errSwap) {
      // Revertir renombre para no dejar el sistema sin su base original.
      try {
        ejecutarPsql(databaseUrl, bdMantenimiento, `ALTER DATABASE "${prevDb}" RENAME TO "${dbName}";`)
      } catch {
        // Mejor esfuerzo; prevalece el error original.
      }
      throw errSwap
    }

    try {
      terminarSesionesBd(databaseUrl, bdMantenimiento, [prevDb])
      ejecutarPsql(databaseUrl, bdMantenimiento, `DROP DATABASE IF EXISTS "${prevDb}";`)
    } catch {
      // La base restaurada ya está activa; la copia previa podrá purgarse manualmente.
    }
  } finally {
    if (!intercambiada) {
      try {
        terminarSesionesBd(databaseUrl, bdMantenimiento, [tempDb])
        ejecutarPsql(databaseUrl, bdMantenimiento, `DROP DATABASE IF EXISTS "${tempDb}";`)
      } catch {
        // Ignorar fallo de limpieza si la BD temporal ya no existe.
      }
    }
  }
}

async function ejecutarRestauracion(
  dirEspecifico,
  {
    confirmarRestauracion = false,
    confirmarBd,
    confirmarProduccion = false,
    forzarDesconexion = false,
    enSitio = false,
  } = {},
) {
  const databaseUrl = process.env.DATABASE_URL_MIGRACIONES || process.env.DATABASE_URL
  const { dbName } = validarConfirmacionRestauracion({
    databaseUrl,
    confirmarRestauracion,
    confirmarBd,
    confirmarProduccion,
    nodeEnv: process.env.NODE_ENV,
  })

  const verificado = await verificarRespaldo(dirEspecifico, { silencioso: true })
  if (!verificado) {
    throw new Error('No existen respaldos en .backups para restaurar. Copia la carpeta respaldo-* o especifica --dir <ruta>.')
  }

  const bdMantenimiento = resolverBdMantenimiento(databaseUrl, dbName)
  const sesionesActivas = contarSesionesActivas(databaseUrl, bdMantenimiento, dbName)
  if (sesionesActivas > 0 && !forzarDesconexion) {
    throw new Error(
      `Hay ${sesionesActivas} conexión(es) activa(s) en la base "${dbName}". Detén admin, portal y cron antes de restaurar (o pasa --forzar-desconexion).`,
    )
  }

  // Respaldo de seguridad automático previo a cualquier modificación destructiva (F-24).
  const dirPreRestore = path.join(DIR_RESPALDOS, 'pre-restore')
  await verificarEspacioLibre(dirPreRestore, Math.max(verificado.dumpActual.bytes, 64 * 1024 * 1024))
  const marcaPre = new Date().toISOString().replace(/[:.]/g, '-')
  const rutaPreRestore = path.join(dirPreRestore, `pre-restore-${marcaPre}-${dbName}.dump`)
  await ejecutarPgDump(databaseUrl, rutaPreRestore)
  const infoPre = await stat(rutaPreRestore)
  if (infoPre.size <= 0) {
    throw new Error('No se pudo crear el respaldo de seguridad previo a la restauración (0 bytes).')
  }

  if (enSitio || bdMantenimiento === dbName) {
    if (forzarDesconexion && bdMantenimiento !== dbName) {
      terminarSesionesBd(databaseUrl, bdMantenimiento, [dbName])
    }
    await ejecutarPgRestoreEnSitio(databaseUrl, dbName, verificado.dumpPath)
  } else {
    await ejecutarPgRestoreViaTemporal(databaseUrl, dbName, bdMantenimiento, verificado.dumpPath)
  }

  const storageProvider = (process.env.STORAGE_PROVIDER ?? 'local').trim().toLowerCase()
  if (storageProvider === 's3') {
    const configS3 = leerConfigS3(process.env)
    for (const item of verificado.json.cuerpo.almacenamiento.archivos) {
      const origen = path.join(verificado.carpeta, 'storage', ...item.ruta.split('/'))
      const bytes = await readFile(origen)
      const shaLocal = createHash('sha256').update(bytes).digest('hex')
      if (shaLocal !== item.sha256 || bytes.length !== item.bytes) {
        throw new Error(`Fallo de integridad previo a subir a S3/MinIO: ${item.ruta}`)
      }
      await subirObjetoS3(configS3, item.ruta, bytes)
    }
  } else {
    await mkdir(DIR_STORAGE, { recursive: true })
    for (const item of verificado.json.cuerpo.almacenamiento.archivos) {
      const origen = path.join(verificado.carpeta, 'storage', ...item.ruta.split('/'))
      const destino = path.join(DIR_STORAGE, ...item.ruta.split('/'))
      await mkdir(path.dirname(destino), { recursive: true })
      await copyFile(origen, destino)
      const copiado = await sha256Archivo(destino)
      if (copiado.sha256 !== item.sha256 || copiado.bytes !== item.bytes) {
        throw new Error(`Fallo de integridad al restaurar archivo de almacenamiento: ${item.ruta}`)
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        carpetaRestaurada: verificado.carpeta,
        generadoAt: verificado.json.cuerpo.generadoAt,
        baseDatosBytes: verificado.dumpActual.bytes,
        tablasCriticasVerificadas: verificado.tablasCriticasVerificadas,
        archivosStorageRestaurados: verificado.json.cuerpo.almacenamiento.archivos.length,
        respaldoPrevio: rutaPreRestore,
        metodoRestauracion: enSitio || bdMantenimiento === dbName ? 'en_sitio' : 'base_temporal',
      },
      null,
      2,
    ),
  )
}

export function parsearFechaCarpetaRespaldo(nombreCarpeta) {
  const m = /^respaldo-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(nombreCarpeta)
  if (!m) return null
  const ms = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`)
  return Number.isFinite(ms) ? ms : null
}

export function validarRutaRelativaSegura(rutaRel) {
  if (typeof rutaRel !== 'string' || rutaRel.length === 0 || rutaRel.includes('\0') || rutaRel.includes('\\')) {
    return false
  }
  if (rutaRel.startsWith('/') || /^[a-zA-Z]:/.test(rutaRel)) {
    return false
  }
  const segmentos = rutaRel.split('/')
  if (segmentos.some((s) => s === '' || s === '.' || s === '..')) {
    return false
  }
  return (
    rutaRel === 'manifiesto-integridad.json' ||
    rutaRel === 'base-datos.dump' ||
    (rutaRel.startsWith('storage/') && segmentos.length >= 2)
  )
}

export function cifrarBufferPortatil(planoGzip, passphrase) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const clave = scryptSync(passphrase, salt, 32, SCRYPT_OPCIONES)
  const aad = Buffer.concat([MAGIC_PORTATIL, salt, iv])
  const cipher = createCipheriv('aes-256-gcm', clave, iv)
  cipher.setAAD(aad)
  const cifrado = Buffer.concat([cipher.update(planoGzip), cipher.final()])
  const authTag = cipher.getAuthTag()
  return Buffer.concat([aad, authTag, cifrado])
}

export function descifrarBufferPortatil(contenido, passphrase) {
  if (!Buffer.isBuffer(contenido) || contenido.length < 53 || !contenido.subarray(0, 8).equals(MAGIC_PORTATIL)) {
    throw new Error('Archivo de respaldo portátil inválido: encabezado RUIZBK1 no reconocido.')
  }
  const salt = contenido.subarray(8, 24)
  const iv = contenido.subarray(24, 36)
  const aad = contenido.subarray(0, 36)
  const authTag = contenido.subarray(36, 52)
  const cifrado = contenido.subarray(52)
  const clave = scryptSync(passphrase, salt, 32, SCRYPT_OPCIONES)
  const decipher = createDecipheriv('aes-256-gcm', clave, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(authTag)
  try {
    return Buffer.concat([decipher.update(cifrado), decipher.final()])
  } catch {
    throw new Error('No se pudo descifrar el respaldo portátil: frase de paso incorrecta o archivo alterado.')
  }
}

async function leerFrasePasoExportacion(rutaClaveArchivo) {
  const frase = rutaClaveArchivo
    ? (await readFile(path.resolve(RAIZ, rutaClaveArchivo), 'utf8')).trim()
    : (process.env.BACKUP_EXPORT_PASSPHRASE ?? '').trim()
  if (frase.length < 16) {
    throw new Error(
      'Define BACKUP_EXPORT_PASSPHRASE (mínimo 16 caracteres) en el entorno o usa --clave-archivo <ruta> para cifrar/descifrar respaldos portátiles.',
    )
  }
  return frase
}

async function aplicarRetencionRespaldos(
  diasRetencion,
  minimoConservar = MINIMO_RESPALDOS_CONSERVADOS,
  ahoraMs = Date.now(),
  { incluirExportados = false } = {},
) {
  if (!Number.isInteger(diasRetencion) || diasRetencion < 1) {
    throw new Error('--retener-dias debe ser un número entero mayor o igual a 1.')
  }
  if (!existsSync(DIR_RESPALDOS)) {
    return {
      eliminados: [],
      conservados: 0,
      ...(incluirExportados ? { exportadosEliminados: [], exportadosConservados: 0 } : {}),
      diasRetencion,
      minimoConservar,
    }
  }
  const entradas = await readdir(DIR_RESPALDOS, { withFileTypes: true })
  const subdirs = entradas
    .filter((d) => d.isDirectory() && d.name.startsWith('respaldo-'))
    .map((d) => d.name)
    .sort()

  const protegidos = new Set(subdirs.slice(-minimoConservar))
  const limiteMs = ahoraMs - diasRetencion * 86_400_000
  const eliminados = []

  for (const nombre of subdirs) {
    if (protegidos.has(nombre)) continue
    const ruta = path.join(DIR_RESPALDOS, nombre)
    const tsNombre = parsearFechaCarpetaRespaldo(nombre)
    const ts = tsNombre ?? (await stat(ruta)).mtimeMs
    if (ts < limiteMs) {
      await rm(ruta, { recursive: true, force: true })
      eliminados.push(nombre)
    }
  }

  let exportadosResumen
  if (incluirExportados) {
    const paquetes = entradas
      .filter((d) => d.isFile() && d.name.startsWith('respaldo-') && d.name.endsWith('.ruizbackup.enc'))
      .map((d) => d.name)
      .sort()
    const paquetesProtegidos = new Set(paquetes.slice(-minimoConservar))
    const exportadosEliminados = []
    for (const archivo of paquetes) {
      if (paquetesProtegidos.has(archivo)) continue
      const ruta = path.join(DIR_RESPALDOS, archivo)
      const baseCarpeta = archivo.slice(0, -'.ruizbackup.enc'.length)
      const tsNombre = parsearFechaCarpetaRespaldo(baseCarpeta)
      const ts = tsNombre ?? (await stat(ruta)).mtimeMs
      if (ts < limiteMs) {
        await rm(ruta, { force: true })
        await rm(`${ruta}.sha256`, { force: true }).catch(() => { })
        exportadosEliminados.push(archivo)
      }
    }
    exportadosResumen = {
      exportadosEliminados,
      exportadosConservados: paquetes.length - exportadosEliminados.length,
    }
  }

  return {
    eliminados,
    conservados: subdirs.length - eliminados.length,
    ...(exportadosResumen ?? {}),
    diasRetencion,
    minimoConservar,
  }
}

export function empaquetarEntradasPortatil({ nombreCarpeta, entradasConDatos, passphrase }) {
  if (typeof nombreCarpeta !== 'string' || !/^respaldo-[A-Za-z0-9._-]+$/.test(nombreCarpeta) || nombreCarpeta.includes('..')) {
    throw new Error('Nombre de carpeta inválido para exportación portátil.')
  }
  const entradas = []
  const cuerpos = []
  for (const item of entradasConDatos) {
    if (!validarRutaRelativaSegura(item?.ruta)) {
      throw new Error(`Ruta insegura rechazada durante exportación portátil: ${String(item?.ruta)}`)
    }
    const buf = Buffer.isBuffer(item.datos) ? item.datos : Buffer.from(item.datos)
    entradas.push({ ruta: item.ruta, bytes: buf.length })
    cuerpos.push(buf)
  }
  const encabezado = {
    formato: 'ruiz-backup-bundle-v1',
    nombreCarpeta,
    exportadoAt: new Date().toISOString(),
    entradas,
  }
  const encabezadoBuf = Buffer.from(JSON.stringify(encabezado), 'utf8')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(encabezadoBuf.length, 0)
  const empaquetado = Buffer.concat([lenBuf, encabezadoBuf, ...cuerpos])
  const comprimido = gzipSync(empaquetado, { level: 6 })
  return {
    cifrado: cifrarBufferPortatil(comprimido, passphrase),
    archivosIncluidos: entradas.length,
  }
}

export function desempaquetarEntradasPortatil(contenidoCifrado, passphrase) {
  const comprimido = descifrarBufferPortatil(contenidoCifrado, passphrase)
  const empaquetado = gunzipSync(comprimido, { maxOutputLength: MAX_BYTES_DESCOMPRIMIDO })
  if (empaquetado.length < 4) {
    throw new Error('Contenido interno del respaldo portátil truncado.')
  }
  const headerLen = empaquetado.readUInt32BE(0)
  if (headerLen === 0 || 4 + headerLen > empaquetado.length) {
    throw new Error('Encabezado interno del respaldo portátil inválido.')
  }
  const encabezado = JSON.parse(empaquetado.subarray(4, 4 + headerLen).toString('utf8'))
  if (encabezado?.formato !== 'ruiz-backup-bundle-v1' || !Array.isArray(encabezado.entradas)) {
    throw new Error('Formato de paquete portátil no soportado.')
  }
  if (typeof encabezado.nombreCarpeta !== 'string' || !/^respaldo-[A-Za-z0-9._-]+$/.test(encabezado.nombreCarpeta) || encabezado.nombreCarpeta.includes('..')) {
    throw new Error('Nombre de carpeta inválido en paquete portátil.')
  }

  let cursor = 4 + headerLen
  const entradas = []
  for (const entrada of encabezado.entradas) {
    if (!validarRutaRelativaSegura(entrada?.ruta) || !Number.isInteger(entrada?.bytes) || entrada.bytes < 0) {
      throw new Error(`Entrada inválida en paquete portátil: ${String(entrada?.ruta)}`)
    }
    if (cursor + entrada.bytes > empaquetado.length) {
      throw new Error('Longitud inconsistente de archivos dentro del paquete portátil.')
    }
    entradas.push({
      ruta: entrada.ruta,
      datos: empaquetado.subarray(cursor, cursor + entrada.bytes),
    })
    cursor += entrada.bytes
  }
  if (cursor !== empaquetado.length) {
    throw new Error('Longitud inconsistente de archivos dentro del paquete portátil.')
  }
  return {
    nombreCarpeta: encabezado.nombreCarpeta,
    exportadoAt: encabezado.exportadoAt,
    entradas,
  }
}

export async function exportarCarpetaPortatilStreaming({
  carpetaOrigen,
  nombreCarpeta,
  rutasRelativas,
  rutaDestinoCifrado,
  passphrase,
}) {
  if (typeof nombreCarpeta !== 'string' || !/^respaldo-[A-Za-z0-9._-]+$/.test(nombreCarpeta) || nombreCarpeta.includes('..')) {
    throw new Error('Nombre de carpeta inválido para exportación portátil.')
  }

  const entradas = []
  const archivosFuente = []
  let totalBytes = 0
  for (const rel of rutasRelativas) {
    if (!validarRutaRelativaSegura(rel)) {
      throw new Error(`Ruta insegura rechazada durante exportación portátil: ${String(rel)}`)
    }
    const absoluta = path.join(carpetaOrigen, ...rel.split('/'))
    const info = await stat(absoluta)
    entradas.push({ ruta: rel, bytes: info.size })
    archivosFuente.push({ rel, absoluta, bytes: info.size })
    totalBytes += info.size
  }

  await mkdir(path.dirname(rutaDestinoCifrado), { recursive: true })
  await verificarEspacioLibre(path.dirname(rutaDestinoCifrado), Math.ceil(totalBytes * 1.1) + 64 * 1024 * 1024)

  const encabezado = {
    formato: 'ruiz-backup-bundle-v1',
    nombreCarpeta,
    exportadoAt: new Date().toISOString(),
    entradas,
  }
  const encabezadoBuf = Buffer.from(JSON.stringify(encabezado), 'utf8')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(encabezadoBuf.length, 0)

  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const clave = scryptSync(passphrase, salt, 32, SCRYPT_OPCIONES)
  const aad = Buffer.concat([MAGIC_PORTATIL, salt, iv])

  const tmpDestino = `${rutaDestinoCifrado}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
  registrarRutaTemporal(tmpDestino)
  try {
    const preambulo = Buffer.concat([aad, Buffer.alloc(16)])
    const fhInit = await open(tmpDestino, 'w', 0o600)
    try {
      await fhInit.write(preambulo, 0, preambulo.length, 0)
    } finally {
      await fhInit.close()
    }

    async function* fuenteEmpaquetada() {
      yield lenBuf
      yield encabezadoBuf
      for (const item of archivosFuente) {
        let leidos = 0
        if (item.bytes > 0) {
          for await (const trozo of createReadStream(item.absoluta)) {
            const buf = Buffer.isBuffer(trozo) ? trozo : Buffer.from(trozo)
            leidos += buf.length
            yield buf
          }
        }
        if (leidos !== item.bytes) {
          throw new Error(`El tamaño del archivo cambió durante la exportación en streaming: ${item.rel}`)
        }
      }
    }

    const gzip = createGzip({ level: 6 })
    const cipher = createCipheriv('aes-256-gcm', clave, iv)
    cipher.setAAD(aad)
    const salida = createWriteStream(tmpDestino, { flags: 'r+', start: 52 })

    await pipeline(Readable.from(fuenteEmpaquetada()), gzip, cipher, salida)

    const authTag = cipher.getAuthTag()
    const fhTag = await open(tmpDestino, 'r+')
    try {
      await fhTag.write(authTag, 0, authTag.length, 36)
      await fhTag.sync()
    } finally {
      await fhTag.close()
    }

    await rename(tmpDestino, rutaDestinoCifrado)
    desregistrarRutaTemporal(tmpDestino)
    return { archivosIncluidos: entradas.length }
  } catch (err) {
    await rm(tmpDestino, { force: true }).catch(() => { })
    desregistrarRutaTemporal(tmpDestino)
    throw err
  }
}

export async function desempaquetarArchivoPortatilStreaming({
  rutaArchivoCifrado,
  carpetaStaging,
  passphrase,
  maxBytesDescomprimido,
}) {
  const limiteEnv = Number(process.env.BACKUP_MAX_UNCOMPRESSED_BYTES)
  const maxBytes =
    typeof maxBytesDescomprimido === 'number' && Number.isFinite(maxBytesDescomprimido) && maxBytesDescomprimido > 0
      ? maxBytesDescomprimido
      : Number.isFinite(limiteEnv) && limiteEnv > 0
        ? limiteEnv
        : DEFAULT_MAX_BYTES_IMPORTACION_STREAM

  const infoArchivo = await stat(rutaArchivoCifrado)
  if (infoArchivo.size < 53) {
    throw new Error('Archivo de respaldo portátil inválido: encabezado RUIZBK1 no reconocido.')
  }

  const headerBuf = Buffer.alloc(52)
  const fhLectura = await open(rutaArchivoCifrado, 'r')
  try {
    const { bytesRead } = await fhLectura.read(headerBuf, 0, 52, 0)
    if (bytesRead < 52 || !headerBuf.subarray(0, 8).equals(MAGIC_PORTATIL)) {
      throw new Error('Archivo de respaldo portátil inválido: encabezado RUIZBK1 no reconocido.')
    }
  } finally {
    await fhLectura.close()
  }

  const salt = headerBuf.subarray(8, 24)
  const iv = headerBuf.subarray(24, 36)
  const aad = headerBuf.subarray(0, 36)
  const authTag = headerBuf.subarray(36, 52)
  const clave = scryptSync(passphrase, salt, 32, SCRYPT_OPCIONES)

  const prefijoStaging = `${path.resolve(carpetaStaging)}${path.sep}`
  await mkdir(carpetaStaging, { recursive: true })

  let fase = 'headerLen'
  let pendiente = Buffer.alloc(0)
  let headerLen = 0
  let encabezado = null
  let indiceEntrada = 0
  let bytesRestantesEntrada = 0
  let totalDescomprimido = 0
  let fhActual = null
  let errorDeCifrado = false
  const archivosCreados = []

  const cerrarActual = async () => {
    if (fhActual) {
      const ref = fhActual
      fhActual = null
      await ref.close()
    }
  }

  const abrirSiguienteEntrada = async () => {
    while (encabezado && indiceEntrada < encabezado.entradas.length) {
      const entrada = encabezado.entradas[indiceEntrada]
      const destino = path.resolve(carpetaStaging, ...entrada.ruta.split('/'))
      if (!destino.startsWith(prefijoStaging)) {
        throw new Error(`Intento de path traversal bloqueado al importar: ${entrada.ruta}`)
      }
      await mkdir(path.dirname(destino), { recursive: true })
      fhActual = await open(destino, 'w', 0o600)
      archivosCreados.push(destino)
      bytesRestantesEntrada = entrada.bytes
      if (bytesRestantesEntrada === 0) {
        await cerrarActual()
        indiceEntrada += 1
        continue
      }
      return
    }
    fase = 'done'
  }

  const procesarTrozo = async (trozo) => {
    totalDescomprimido += trozo.length
    if (totalDescomprimido > maxBytes) {
      throw new Error('El respaldo portátil excede el límite máximo descomprimido permitido.')
    }
    let cursor = 0
    while (cursor < trozo.length) {
      if (fase === 'headerLen') {
        const falta = 4 - pendiente.length
        const tomar = Math.min(falta, trozo.length - cursor)
        pendiente = Buffer.concat([pendiente, trozo.subarray(cursor, cursor + tomar)])
        cursor += tomar
        if (pendiente.length === 4) {
          headerLen = pendiente.readUInt32BE(0)
          pendiente = Buffer.alloc(0)
          if (headerLen === 0 || headerLen > MAX_BYTES_ENCABEZADO_PORTATIL) {
            throw new Error('Encabezado interno del respaldo portátil inválido.')
          }
          fase = 'headerJson'
        }
        continue
      }

      if (fase === 'headerJson') {
        const falta = headerLen - pendiente.length
        const tomar = Math.min(falta, trozo.length - cursor)
        pendiente = Buffer.concat([pendiente, trozo.subarray(cursor, cursor + tomar)])
        cursor += tomar
        if (pendiente.length === headerLen) {
          const parsed = JSON.parse(pendiente.toString('utf8'))
          pendiente = Buffer.alloc(0)
          if (parsed?.formato !== 'ruiz-backup-bundle-v1' || !Array.isArray(parsed.entradas)) {
            throw new Error('Formato de paquete portátil no soportado.')
          }
          if (
            typeof parsed.nombreCarpeta !== 'string' ||
            !/^respaldo-[A-Za-z0-9._-]+$/.test(parsed.nombreCarpeta) ||
            parsed.nombreCarpeta.includes('..')
          ) {
            throw new Error('Nombre de carpeta inválido en paquete portátil.')
          }
          let sumaBytes = 0
          for (const entrada of parsed.entradas) {
            if (!validarRutaRelativaSegura(entrada?.ruta) || !Number.isInteger(entrada?.bytes) || entrada.bytes < 0) {
              throw new Error(`Entrada inválida en paquete portátil: ${String(entrada?.ruta)}`)
            }
            sumaBytes += entrada.bytes
          }
          await verificarEspacioLibre(carpetaStaging, sumaBytes + 64 * 1024 * 1024)
          encabezado = parsed
          fase = 'entries'
          await abrirSiguienteEntrada()
        }
        continue
      }

      if (fase === 'entries') {
        const tomar = Math.min(bytesRestantesEntrada, trozo.length - cursor)
        const slice = trozo.subarray(cursor, cursor + tomar)
        await fhActual.write(slice, 0, slice.length)
        cursor += tomar
        bytesRestantesEntrada -= tomar
        if (bytesRestantesEntrada === 0) {
          await cerrarActual()
          indiceEntrada += 1
          await abrirSiguienteEntrada()
        }
        continue
      }

      throw new Error('Longitud inconsistente de archivos dentro del paquete portátil.')
    }
  }

  const consumidor = new Writable({
    write(chunk, _encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      procesarTrozo(buf).then(
        () => callback(),
        (err) => callback(err),
      )
    },
    final(callback) {
      cerrarActual()
        .then(() => {
          if (fase === 'headerLen' || fase === 'headerJson') {
            callback(new Error('Contenido interno del respaldo portátil truncado.'))
          } else if (fase !== 'done') {
            callback(new Error('Longitud inconsistente de archivos dentro del paquete portátil.'))
          } else {
            callback()
          }
        })
        .catch((err) => callback(err))
    },
  })

  const origen = createReadStream(rutaArchivoCifrado, { start: 52 })
  const decipher = createDecipheriv('aes-256-gcm', clave, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(authTag)
  decipher.on('error', () => {
    errorDeCifrado = true
  })
  const gunzip = createGunzip()

  try {
    await pipeline(origen, decipher, gunzip, consumidor)
    return {
      nombreCarpeta: encabezado.nombreCarpeta,
      exportadoAt: encabezado.exportadoAt,
      archivosExtraidos: encabezado.entradas.length,
    }
  } catch (err) {
    await cerrarActual().catch(() => { })
    for (const creado of archivosCreados) {
      await rm(creado, { force: true }).catch(() => { })
    }
    const codigo = err && typeof err === 'object' && 'code' in err ? String(err.code) : ''
    const msg = err instanceof Error ? err.message : String(err)
    if (
      errorDeCifrado ||
      /Unsupported state or unable to authenticate data/i.test(msg) ||
      codigo === 'Z_DATA_ERROR' ||
      codigo === 'Z_BUF_ERROR' ||
      codigo === 'Z_NEED_DICT'
    ) {
      throw new Error('No se pudo descifrar el respaldo portátil: frase de paso incorrecta o archivo alterado.', { cause: err })
    }
    throw err
  }
}

async function exportarRespaldoCifrado({ dirEspecifico, rutaSalida, rutaClaveArchivo }) {
  const passphrase = await leerFrasePasoExportacion(rutaClaveArchivo)
  const verificado = await verificarRespaldo(dirEspecifico, { silencioso: true })
  if (!verificado) {
    throw new Error('No existen respaldos en .backups para exportar; ejecuta pnpm backup:run primero.')
  }

  const nombreCarpeta = path.basename(verificado.carpeta)
  const rutasRelativas = [
    'manifiesto-integridad.json',
    verificado.json.cuerpo.baseDatos.archivo,
    ...verificado.json.cuerpo.almacenamiento.archivos.map((item) => `storage/${item.ruta}`),
  ]

  const archivoCifrado = rutaSalida
    ? path.resolve(RAIZ, rutaSalida)
    : path.join(DIR_RESPALDOS, `${nombreCarpeta}.ruizbackup.enc`)

  const { archivosIncluidos } = await exportarCarpetaPortatilStreaming({
    carpetaOrigen: verificado.carpeta,
    nombreCarpeta,
    rutasRelativas,
    rutaDestinoCifrado: archivoCifrado,
    passphrase,
  })

  const sha = await sha256Archivo(archivoCifrado)
  const archivoSha256 = `${archivoCifrado}.sha256`
  await writeFile(archivoSha256, `${sha.sha256}  ${path.basename(archivoCifrado)}\n`, 'utf8')

  console.log(
    JSON.stringify(
      {
        ok: true,
        carpetaOrigen: verificado.carpeta,
        archivoCifrado,
        archivoSha256,
        bytes: sha.bytes,
        sha256: sha.sha256,
        archivosIncluidos,
        algoritmo: 'AES-256-GCM + scrypt (N=32768, r=8, p=1, streaming)',
        notaCustodia: 'Paquete cifrado listo para extraer a USB, NAS, SFTP o bucket externo. Conserva BACKUP_EXPORT_PASSPHRASE, LLAVES_CIFRADO y LLAVE_HMAC en un gestor separado.',
      },
      null,
      2,
    ),
  )
}

async function importarRespaldoCifrado({ rutaArchivo, rutaClaveArchivo, sobrescribir = false }) {
  if (!rutaArchivo) {
    throw new Error('Especifica --archivo <ruta.ruizbackup.enc> para importar un respaldo portátil.')
  }
  const archivoResuelto = path.resolve(RAIZ, rutaArchivo)
  const passphrase = await leerFrasePasoExportacion(rutaClaveArchivo)

  const rutaSha = `${archivoResuelto}.sha256`
  if (existsSync(rutaSha)) {
    const linea = (await readFile(rutaSha, 'utf8')).trim()
    const match = /^([0-9a-f]{64})\b/i.exec(linea)
    if (!match) {
      throw new Error(`Archivo de suma de verificación inválido: ${rutaSha}`)
    }
    const esperado = Buffer.from(match[1].toLowerCase(), 'hex')
    const actual = Buffer.from((await sha256Archivo(archivoResuelto)).sha256, 'hex')
    if (esperado.length !== actual.length || !timingSafeEqual(esperado, actual)) {
      throw new Error('El hash SHA-256 del paquete cifrado no coincide con el archivo .sha256 adjunto.')
    }
  }

  await mkdir(DIR_RESPALDOS, { recursive: true })
  await limpiarTemporalesAntiguos(DIR_RESPALDOS)

  const carpetaStaging = path.join(DIR_RESPALDOS, `.import-${process.pid}-${randomBytes(4).toString('hex')}`)
  registrarRutaTemporal(carpetaStaging)
  await mkdir(carpetaStaging, { recursive: true })

  try {
    const paquete = await desempaquetarArchivoPortatilStreaming({
      rutaArchivoCifrado: archivoResuelto,
      carpetaStaging,
      passphrase,
    })

    const carpetaDestino = path.join(DIR_RESPALDOS, paquete.nombreCarpeta)
    if (existsSync(carpetaDestino) && !sobrescribir) {
      throw new Error(`Ya existe la carpeta destino ${carpetaDestino}. Usa --sobrescribir para reemplazarla.`)
    }

    const verificado = await verificarRespaldo(carpetaStaging, { silencioso: true })
    if (!verificado) {
      throw new Error('Falló la verificación criptográfica posterior a la importación.')
    }

    if (sobrescribir && existsSync(carpetaDestino)) {
      await rm(carpetaDestino, { recursive: true, force: true })
    }
    await rename(carpetaStaging, carpetaDestino)
    desregistrarRutaTemporal(carpetaStaging)

    console.log(
      JSON.stringify(
        {
          ok: true,
          archivoOrigen: archivoResuelto,
          carpetaImportada: carpetaDestino,
          generadoAt: verificado.json.cuerpo.generadoAt,
          baseDatosBytes: verificado.dumpActual.bytes,
          tablasCriticasVerificadas: verificado.tablasCriticasVerificadas,
          archivosStorageVerificados: verificado.json.cuerpo.almacenamiento.archivos.length,
          siguientePaso: `pnpm backup:restore -- --dir ${path.relative(RAIZ, carpetaDestino)} --confirmar-restauracion --confirmar-bd <nombre_bd>`,
        },
        null,
        2,
      ),
    )
  } catch (err) {
    await rm(carpetaStaging, { recursive: true, force: true }).catch(() => { })
    desregistrarRutaTemporal(carpetaStaging)
    throw err
  }
}

function leerValorArg(args, bandera) {
  const idx = args.indexOf(bandera)
  return idx >= 0 ? args[idx + 1] : undefined
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--')
  if (args.includes('--ayuda') || args.includes('-h')) {
    console.log([
      'Uso: node scripts/respaldo-sistema.mjs [modo] [opciones]',
      '',
      'Modos:',
      '  (por defecto) / respaldar    Genera respaldo lógico (pg_dump + .storage + manifiesto HMAC)',
      '    --verificar                Verifica el respaldo recién creado antes de terminar',
      '    --retener-dias <N>         Purga carpetas respaldo-* mayores a N días (conserva mínimo 3)',
      '  --verificar-solo             Verifica firma HMAC, hashes SHA-256 y pg_restore --list',
      '  --restaurar                  Restaura DB (vía BD temporal + respaldo previo automático) y .storage',
      '    --confirmar-restauracion   Obligatoria: confirma la operación destructiva',
      '    --confirmar-bd <nombre>    Obligatoria: debe coincidir exactamente con el nombre de la BD destino',
      '    --confirmar-produccion     Obligatoria adicional cuando NODE_ENV=production',
      '    --forzar-desconexion       Termina sesiones activas (por defecto exige detener admin, portal y cron)',
      '    --en-sitio                 Restaura sobre la misma BD si el entorno no permite CREATE DATABASE',
      '  --exportar                   Empaqueta y cifra un respaldo verificado en .ruizbackup.enc (AES-256-GCM)',
      '    --dir <carpeta>            Carpeta respaldo-* específica (por defecto la más reciente)',
      '    --salida <archivo>         Ruta de salida del paquete cifrado (.ruizbackup.enc)',
      '    --clave-archivo <ruta>     Archivo con frase de paso (>= 16 chars; alternativa a BACKUP_EXPORT_PASSPHRASE)',
      '  --importar                   Descifra, desempaqueta y verifica un .ruizbackup.enc en .backups/',
      '    --archivo <ruta>           Ruta del archivo .ruizbackup.enc a importar',
      '    --clave-archivo <ruta>     Archivo con frase de paso (alternativa a BACKUP_EXPORT_PASSPHRASE)',
      '    --sobrescribir             Reemplaza la carpeta destino si ya existe en .backups/',
      '  --aplicar-retencion          Ejecuta solo la política de retención local (--retener-dias <N>)',
      '    --retener-exportados       Aplica también la retención a paquetes *.ruizbackup.enc (conserva mínimo 3)',
    ].join('\n'))
    return
  }

  const soloVerificar = args.includes('--verificar-solo')
  const restaurar = args.includes('--restaurar')
  const exportar = args.includes('--exportar')
  const importar = args.includes('--importar')
  const aplicarRetencion = args.includes('--aplicar-retencion')
  const modosActivos = [soloVerificar, restaurar, exportar, importar, aplicarRetencion].filter(Boolean).length
  if (modosActivos > 1) {
    throw new Error('Usa un solo modo a la vez (--verificar-solo, --restaurar, --exportar, --importar o --aplicar-retencion).')
  }

  const dirArg = leerValorArg(args, '--dir')
  const salidaArg = leerValorArg(args, '--salida')
  const archivoArg = leerValorArg(args, '--archivo')
  const claveArchivoArg = leerValorArg(args, '--clave-archivo')
  const retenerRaw = leerValorArg(args, '--retener-dias')
  const retenerDias = retenerRaw !== undefined ? Number.parseInt(retenerRaw, 10) : null

  const confirmarBdArg = leerValorArg(args, '--confirmar-bd')

  if (restaurar) {
    await ejecutarRestauracion(dirArg, {
      confirmarRestauracion: args.includes('--confirmar-restauracion'),
      confirmarBd: confirmarBdArg,
      confirmarProduccion: args.includes('--confirmar-produccion'),
      forzarDesconexion: args.includes('--forzar-desconexion'),
      enSitio: args.includes('--en-sitio'),
    })
  } else if (soloVerificar) {
    await verificarRespaldo(dirArg)
  } else if (exportar) {
    await exportarRespaldoCifrado({ dirEspecifico: dirArg, rutaSalida: salidaArg, rutaClaveArchivo: claveArchivoArg })
  } else if (importar) {
    await importarRespaldoCifrado({
      rutaArchivo: archivoArg,
      rutaClaveArchivo: claveArchivoArg,
      sobrescribir: args.includes('--sobrescribir'),
    })
  } else if (aplicarRetencion) {
    const dias = retenerDias ?? Number.parseInt(process.env.BACKUP_RETENCION_DIAS ?? '14', 10)
    const resultado = await aplicarRetencionRespaldos(dias, MINIMO_RESPALDOS_CONSERVADOS, Date.now(), {
      incluirExportados: args.includes('--retener-exportados'),
    })
    console.log(JSON.stringify({ ok: true, ...resultado }, null, 2))
  } else {
    await ejecutarRespaldo({
      verificar: args.includes('--verificar'),
      retenerDias,
    })
  }
}

const esEntradaCli =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (esEntradaCli) {
  const manejarSenal = (senal, codigo) => {
    limpiarRutasTemporalesSync()
    console.error(`[respaldo-sistema] Señal ${senal} recibida; temporales limpiados.`)
    process.exit(codigo)
  }
  process.on('SIGTERM', () => manejarSenal('SIGTERM', 143))
  process.on('SIGINT', () => manejarSenal('SIGINT', 130))

  main().catch((err) => {
    limpiarRutasTemporalesSync()
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
