import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  apartarLote,
  auditarIntegridadSistema,
  crearAlmacenamientoLocal,
  crearCliente,
  formalizarVenta,
  registrarPagoCaja,
} from '../src'
import { contexto, crearDesarrolloDePrueba, crearLoteDePrueba, crearStaffDePrueba, usarBase } from './apoyo'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface CronRunnerModulo {
  CRONS_PROGRAMADOS: { nombre: string; ruta: string }[]
  debeEjecutarRespaldoDiario: (ahora: Date, ultimoMs?: number | Date | null, horaUtc?: number, minutoUtc?: number) => boolean
}

interface RespaldoModulo {
  parsearFechaCarpetaRespaldo: (nombre: string) => number | null
  validarRutaRelativaSegura: (ruta: string) => boolean
  cifrarBufferPortatil: (plano: Buffer, passphrase: string) => Buffer
  descifrarBufferPortatil: (contenido: Buffer, passphrase: string) => Buffer
  empaquetarEntradasPortatil: (params: {
    nombreCarpeta: string
    entradasConDatos: { ruta: string; datos: Buffer }[]
    passphrase: string
  }) => { cifrado: Buffer; archivosIncluidos: number }
  desempaquetarEntradasPortatil: (
    contenidoCifrado: Buffer,
    passphrase: string,
  ) => {
    nombreCarpeta: string
    exportadoAt: string
    entradas: { ruta: string; datos: Buffer }[]
  }
}

describe('Fase 1 — Endurecimiento de producción, Caddyfile, Docker Compose y respaldos portátiles cifrados', () => {
  const { db } = usarBase()

  it('1. deploy/Caddyfile bloquea /api/cron/* externamente, mitiga IP spoofing y redacta secretos en logs', async () => {
    const caddy = await readFile(path.join(RAIZ, 'deploy/Caddyfile'), 'utf8')

    expect(caddy).toContain('@cron path /api/cron/*')
    expect(caddy).toContain('respond @cron 403')

    const ocurrenciasStripCf = caddy.match(/header_up -CF-Connecting-IP/g) ?? []
    const ocurrenciasXff = caddy.match(/header_up X-Forwarded-For \{remote_host\}/g) ?? []
    const ocurrenciasRealIp = caddy.match(/header_up X-Real-IP \{remote_host\}/g) ?? []
    expect(ocurrenciasStripCf).toHaveLength(2)
    expect(ocurrenciasXff).toHaveLength(2)
    expect(ocurrenciasRealIp).toHaveLength(2)

    expect(caddy).toContain('request>headers>Authorization delete')
    expect(caddy).toContain('request>headers>Cookie delete')
    expect(caddy).toContain('resp_headers>Set-Cookie delete')
    expect(caddy).toContain('replace token REDACTED')
  })

  it('2. docker-compose.prod.yml aplica mínimo privilegio, rotación de logs, hardening DB y respaldo diario en cron', async () => {
    const compose = await readFile(path.join(RAIZ, 'docker-compose.prod.yml'), 'utf8')

    expect(compose).toContain('driver: json-file')
    expect(compose).toContain('max-size: "20m"')
    expect(compose).toContain('max-file: "5"')
    expect(compose).toContain('no-new-privileges:true')
    expect(compose).toContain('cap_drop:')
    expect(compose).toContain('- ALL')
    expect(compose).toContain('- NET_BIND_SERVICE')

    expect(compose).toContain('shm_size: 256mb')
    expect(compose).toContain('password_encryption=scram-sha-256')
    expect(compose).toContain('log_connections=on')
    expect(compose).toContain('log_disconnections=on')
    expect(compose).toContain('statement_timeout=30000')
    expect(compose).toContain('idle_in_transaction_session_timeout=60000')

    expect(compose).toContain('scripts/hardening-roles-db.sql')
    expect(compose).toContain('APP_DB_PASSWORD')

    expect(compose).toContain('BACKUP_AUTO_ENABLED:')
    expect(compose).toContain('BACKUP_HORA_UTC:')
    expect(compose).toContain('BACKUP_RETENCION_DIAS:')
    expect(compose).toContain('${STORAGE_HOST_DIR:-./.storage}:/app/.storage:ro')
    expect(compose).toContain('443:443/udp')
  })

  it('3. deploy/cron-runner.mjs conserva 9 crons HTTP y programa respaldo diario exactamente una vez por día UTC', async () => {
    const runner = (await import(pathToFileURL(path.join(RAIZ, 'deploy/cron-runner.mjs')).href)) as CronRunnerModulo

    expect(runner.CRONS_PROGRAMADOS).toHaveLength(9)

    // Antes de la hora UTC objetivo (08:59 vs 09:00)
    expect(runner.debeEjecutarRespaldoDiario(new Date('2026-11-27T08:59:00Z'), null, 9, 0)).toBe(false)
    // En la hora UTC objetivo sin corrida previa
    expect(runner.debeEjecutarRespaldoDiario(new Date('2026-11-27T09:00:00Z'), null, 9, 0)).toBe(true)
    // Mismo día UTC tras haber corrido a las 09:01 -> no repetir
    const corridaHoy = new Date('2026-11-27T09:01:00Z').getTime()
    expect(runner.debeEjecutarRespaldoDiario(new Date('2026-11-27T18:30:00Z'), corridaHoy, 9, 0)).toBe(false)
    // Día siguiente antes de la ventana -> false
    expect(runner.debeEjecutarRespaldoDiario(new Date('2026-11-28T08:59:59Z'), corridaHoy, 9, 0)).toBe(false)
    // Día siguiente en la ventana -> true
    expect(runner.debeEjecutarRespaldoDiario(new Date('2026-11-28T09:00:00Z'), corridaHoy, 9, 0)).toBe(true)
    // Soporta medianoche UTC (horaUtc = 0)
    expect(runner.debeEjecutarRespaldoDiario(new Date('2026-11-28T00:00:00Z'), corridaHoy, 0, 0)).toBe(true)
  })

  it('4. scripts/respaldo-sistema.mjs cifra/descifra paquetes portátiles AES-256-GCM, detecta alteraciones y bloquea traversal', async () => {
    const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/respaldo-sistema.mjs')).href)) as RespaldoModulo

    expect(mod.validarRutaRelativaSegura('manifiesto-integridad.json')).toBe(true)
    expect(mod.validarRutaRelativaSegura('base-datos.dump')).toBe(true)
    expect(mod.validarRutaRelativaSegura('storage/documentos/contrato-1.pdf')).toBe(true)
    expect(mod.validarRutaRelativaSegura('../.env')).toBe(false)
    expect(mod.validarRutaRelativaSegura('storage/../../etc/passwd')).toBe(false)
    expect(mod.validarRutaRelativaSegura('/etc/passwd')).toBe(false)
    expect(mod.validarRutaRelativaSegura('storage\\win\\archivo.pdf')).toBe(false)
    expect(mod.validarRutaRelativaSegura('otros/no-permitido.txt')).toBe(false)

    const frase = 'FraseDePruebaSegura-Ruiz-2026-Export!'
    const entradasOriginales = [
      { ruta: 'manifiesto-integridad.json', datos: Buffer.from('{"version":1}\n', 'utf8') },
      { ruta: 'base-datos.dump', datos: Buffer.from('PGDMP-simulacro-binario-0123456789', 'utf8') },
      { ruta: 'storage/contratos/v1.pdf', datos: Buffer.from('%PDF-1.4\ncontenido-simulado', 'utf8') },
    ]

    const { cifrado, archivosIncluidos } = mod.empaquetarEntradasPortatil({
      nombreCarpeta: 'respaldo-2026-11-27T09-00-00-000Z',
      entradasConDatos: entradasOriginales,
      passphrase: frase,
    })
    expect(archivosIncluidos).toBe(3)
    expect(cifrado.subarray(0, 8).toString('ascii')).toBe('RUIZBK1\0')
    // No debe aparecer texto en claro del contenido dentro del archivo cifrado
    expect(cifrado.includes(Buffer.from('PGDMP-simulacro-binario'))).toBe(false)

    // Descifrado legítimo
    const recuperado = mod.desempaquetarEntradasPortatil(cifrado, frase)
    expect(recuperado.nombreCarpeta).toBe('respaldo-2026-11-27T09-00-00-000Z')
    expect(recuperado.entradas).toHaveLength(3)
    expect(recuperado.entradas[1]?.datos.toString('utf8')).toBe('PGDMP-simulacro-binario-0123456789')
    expect(recuperado.entradas[2]?.ruta).toBe('storage/contratos/v1.pdf')

    // Frase incorrecta rechazada
    expect(() => mod.desempaquetarEntradasPortatil(cifrado, 'OtraFraseCompletamenteDistinta-9999')).toThrow(
      /frase de paso incorrecta o archivo alterado/i,
    )

    // Alterar 1 bit en el ciphertext falla autenticación GCM
    const alteradoCipher = Buffer.from(cifrado)
    alteradoCipher[alteradoCipher.length - 1] = (alteradoCipher[alteradoCipher.length - 1] ?? 0) ^ 0x01
    expect(() => mod.desempaquetarEntradasPortatil(alteradoCipher, frase)).toThrow(/frase de paso incorrecta o archivo alterado/i)

    // Alterar 1 bit en el salt (cubierto por AAD) también falla
    const alteradoSalt = Buffer.from(cifrado)
    alteradoSalt[10] = (alteradoSalt[10] ?? 0) ^ 0x80
    expect(() => mod.desempaquetarEntradasPortatil(alteradoSalt, frase)).toThrow(/frase de paso incorrecta o archivo alterado/i)

    // Rechazar nombre de carpeta con traversal al empaquetar
    expect(() =>
      mod.empaquetarEntradasPortatil({
        nombreCarpeta: '../escape',
        entradasConDatos: entradasOriginales,
        passphrase: frase,
      }),
    ).toThrow(/Nombre de carpeta inválido/i)
  })

  it('5. CLI respaldo-sistema.mjs soporta --ayuda y --aplicar-retencion conservando mínimo 3 respaldos y archivos .enc', async () => {
    const scriptPath = path.join(RAIZ, 'scripts/respaldo-sistema.mjs')
    const ayuda = spawnSync(process.execPath, [scriptPath, '--ayuda'], { cwd: RAIZ, encoding: 'utf8' })
    expect(ayuda.status).toBe(0)
    expect(ayuda.stdout).toContain('--exportar')
    expect(ayuda.stdout).toContain('--importar')
    expect(ayuda.stdout).toContain('--retener-dias')

    const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-retencion-'))
    try {
      const carpetas = [
        'respaldo-2025-01-01T09-00-00-000Z',
        'respaldo-2025-02-01T09-00-00-000Z',
        'respaldo-2025-03-01T09-00-00-000Z',
        'respaldo-2026-11-26T09-00-00-000Z',
        'respaldo-2026-11-27T09-00-00-000Z',
      ]
      for (const c of carpetas) {
        await mkdir(path.join(dirTmp, c), { recursive: true })
      }
      await writeFile(path.join(dirTmp, 'respaldo-2025-01-01T09-00-00-000Z.ruizbackup.enc'), 'paquete-cifrado')

      const res = spawnSync(process.execPath, [scriptPath, '--aplicar-retencion', '--retener-dias', '14'], {
        cwd: RAIZ,
        env: { ...process.env, BACKUP_DIR: dirTmp },
        encoding: 'utf8',
      })
      expect(res.status).toBe(0)
      const salida = JSON.parse(res.stdout) as { ok: boolean; eliminados: string[]; conservados: number; minimoConservar: number }
      expect(salida.ok).toBe(true)
      expect(salida.minimoConservar).toBe(3)
      // Debe borrar solo los 2 más viejos y proteger los últimos 3 aunque uno sea de 2025
      expect(salida.eliminados).toEqual([
        'respaldo-2025-01-01T09-00-00-000Z',
        'respaldo-2025-02-01T09-00-00-000Z',
      ])
      expect(salida.conservados).toBe(3)

      const restantes = (await readdir(dirTmp)).sort()
      expect(restantes).toEqual([
        'respaldo-2025-01-01T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2025-03-01T09-00-00-000Z',
        'respaldo-2026-11-26T09-00-00-000Z',
        'respaldo-2026-11-27T09-00-00-000Z',
      ])
    } finally {
      await rm(dirTmp, { recursive: true, force: true })
    }
  })

  it('6. auditarIntegridadSistema reconoce ventas formalizadas en_enganche con lote vendido sin falsos positivos', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ruiz-audit-eng-'))
    try {
      const alm = crearAlmacenamientoLocal(dir, 'secreto-storage-prueba-integridad-32')
      const admin = await crearStaffDePrueba(db, 'admin')
      const des = await crearDesarrolloDePrueba(db, admin, { montoApartado: '2,000.00', engancheMinimo: '20,000.00' })
      const lote = await crearLoteDePrueba(db, admin, des.id, { manzana: 'E', numero: '1' })
      const cli = await crearCliente(contexto(db, admin), { nombre: 'Cliente', apellidoPaterno: 'Enganche' })

      const venta = await apartarLote(contexto(db, admin), { loteId: lote.id, clienteId: cli.id })
      await registrarPagoCaja(contexto(db, admin), { ventaId: venta.id, monto: '2,000.00', formaPago: 'efectivo' })
      const formalizada = await formalizarVenta(contexto(db, admin), {
        ventaId: venta.id,
        enganche: '20,000.00',
        plazoMeses: 12,
        fechaPrimeraCuota: '2027-01-15',
      })
      expect(formalizada.venta?.estado).toBe('en_enganche')

      const reporte = await auditarIntegridadSistema(contexto(db, admin), alm)
      expect(reporte.coherenciaInventario.lotesConAnomalia).toEqual([])
      expect(reporte.ok).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('7. CLI respaldo-sistema.mjs con --retener-exportados depura .ruizbackup.enc antiguos conservando mínimo 3 y sus .sha256', async () => {
    const scriptPath = path.join(RAIZ, 'scripts/respaldo-sistema.mjs')
    const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-ret-exp-'))
    try {
      const nombres = [
        'respaldo-2025-01-01T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2025-02-01T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2025-03-01T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2026-11-26T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2026-11-27T09-00-00-000Z.ruizbackup.enc',
      ]
      for (const n of nombres) {
        await writeFile(path.join(dirTmp, n), 'cifrado')
        await writeFile(path.join(dirTmp, `${n}.sha256`), `${'0'.repeat(64)}  ${n}\n`)
      }

      const res = spawnSync(process.execPath, [scriptPath, '--aplicar-retencion', '--retener-dias', '14', '--retener-exportados'], {
        cwd: RAIZ,
        env: { ...process.env, BACKUP_DIR: dirTmp },
        encoding: 'utf8',
      })
      expect(res.status).toBe(0)
      const salida = JSON.parse(res.stdout) as {
        ok: boolean
        exportadosEliminados: string[]
        exportadosConservados: number
      }
      expect(salida.ok).toBe(true)
      expect(salida.exportadosEliminados).toEqual([
        'respaldo-2025-01-01T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2025-02-01T09-00-00-000Z.ruizbackup.enc',
      ])
      expect(salida.exportadosConservados).toBe(3)

      const restantes = (await readdir(dirTmp)).sort()
      expect(restantes).toEqual([
        'respaldo-2025-03-01T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2025-03-01T09-00-00-000Z.ruizbackup.enc.sha256',
        'respaldo-2026-11-26T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2026-11-26T09-00-00-000Z.ruizbackup.enc.sha256',
        'respaldo-2026-11-27T09-00-00-000Z.ruizbackup.enc',
        'respaldo-2026-11-27T09-00-00-000Z.ruizbackup.enc.sha256',
      ])
    } finally {
      await rm(dirTmp, { recursive: true, force: true })
    }
  })

  it('8. scripts/verificar-pre-salida.mjs valida entorno estricto, archivos de infra y nunca filtra valores secretos', async () => {
    interface HallazgoPreSalida {
      estado: 'OK' | 'AVISO' | 'FALLO'
      codigo: string
      mensaje: string
    }
    interface VerificadorMod {
      evaluarEntornoProduccion: (envMap: Record<string, string | undefined>, opts?: { estricto?: boolean }) => HallazgoPreSalida[]
      evaluarGitignore: (contenido: string) => HallazgoPreSalida[]
      evaluarCaddyfile: (contenido: string) => HallazgoPreSalida[]
      evaluarDockerComposeProd: (contenido: string) => HallazgoPreSalida[]
    }

    const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/verificar-pre-salida.mjs')).href)) as VerificadorMod
    const llave1 = Buffer.alloc(32, 0x31).toString('base64')
    const llaveHmac = Buffer.alloc(32, 0x42).toString('base64')
    const secretoAuth = 'AUTH_SECRETO_SUPER_PRIVADO_998877665544332211'
    const secretoCron = 'CRON_SECRETO_SUPER_PRIVADO_112233445566778899'

    const envProdSano = {
      NODE_ENV: 'production',
      ADMIN_URL: 'https://admin.ruizinmobiliaria.mx',
      PORTAL_URL: 'https://ruizinmobiliaria.mx',
      DATABASE_URL: 'postgres://ruiz_app:clave@db:5432/ruiz',
      DATABASE_URL_MIGRACIONES: 'postgres://ruiz:clave@db:5432/ruiz',
      APP_DB_PASSWORD: 'clave-app-prod-super-fuerte',
      LLAVES_CIFRADO: `v1:${llave1}`,
      LLAVE_HMAC: llaveHmac,
      BETTER_AUTH_SECRET: secretoAuth,
      CRON_SECRET: secretoCron,
      QUENTLI_API_URL: 'https://api.quentli.com',
      QUENTLI_API_KEY: 'qk_live_real_000011112222',
      QUENTLI_WEBHOOK_SECRET: 'qwh_live_real_9999888877776666',
      SMTP_HOST: 'mail.ruizinmobiliaria.mx',
      STORAGE_PROVIDER: 'local',
      STORAGE_URL_SECRET: 'STORAGE_SECRETO_DEDICADO_32_CHARS_MINIMO_OK',
      BACKUP_EXPORT_PASSPHRASE: 'FrasePortatilSegura2026!',
    }

    const resSano = mod.evaluarEntornoProduccion(envProdSano, { estricto: true })
    expect(resSano.filter((h) => h.estado === 'FALLO')).toEqual([])
    expect(resSano.filter((h) => h.estado === 'AVISO')).toEqual([])
    const serializadoSano = JSON.stringify(resSano)
    expect(serializadoSano).not.toContain(llave1)
    expect(serializadoSano).not.toContain(llaveHmac)
    expect(serializadoSano).not.toContain(secretoAuth)
    expect(serializadoSano).not.toContain(secretoCron)

    // Entorno roto: orígenes iguales, llave HMAC repetida, Quentli mock y correo en consola
    const resMalo = mod.evaluarEntornoProduccion(
      {
        ...envProdSano,
        PORTAL_URL: envProdSano.ADMIN_URL,
        LLAVE_HMAC: llave1,
        QUENTLI_API_KEY: 'llave-ficticia-mock-local',
        ALLOW_CONSOLE_EMAIL: 'true',
      },
      { estricto: true },
    )
    const codigosFallo = resMalo.filter((h) => h.estado === 'FALLO').map((h) => h.codigo)
    expect(codigosFallo).toEqual(
      expect.arrayContaining(['origenes_iguales', 'llave_hmac_reutilizada', 'quentli_mock', 'correo_consola']),
    )

    // Valores provisionales que dejan iniciar.ps1 y deploy/ubuntu/instalar.sh sin cuenta de Quentli
    const pendiente = (env: Record<string, string>) =>
      mod.evaluarEntornoProduccion({ ...envProdSano, ...env }, { estricto: true }).find((h) => h.codigo === 'quentli_pendiente')?.estado
    expect(pendiente({ QUENTLI_API_URL: 'https://quentli.invalid' })).toBe('FALLO')
    expect(pendiente({ QUENTLI_API_KEY: 'PENDIENTE-cuenta-productiva-de-Quentli' })).toBe('FALLO')
    expect(
      mod.evaluarEntornoProduccion({ ...envProdSano, QUENTLI_API_URL: 'https://quentli.invalid' }, { estricto: false })
        .find((h) => h.codigo === 'quentli_pendiente')?.estado,
    ).toBe('AVISO')

    // Validar archivos reales del repositorio
    expect(mod.evaluarGitignore(await readFile(path.join(RAIZ, '.gitignore'), 'utf8'))[0]?.estado).toBe('OK')
    expect(mod.evaluarCaddyfile(await readFile(path.join(RAIZ, 'deploy/Caddyfile'), 'utf8'))[0]?.estado).toBe('OK')
    expect(mod.evaluarDockerComposeProd(await readFile(path.join(RAIZ, 'docker-compose.prod.yml'), 'utf8'))[0]?.estado).toBe('OK')

    const ayuda = spawnSync(process.execPath, [path.join(RAIZ, 'scripts/verificar-pre-salida.mjs'), '--ayuda'], {
      cwd: RAIZ,
      encoding: 'utf8',
    })
    expect(ayuda.status).toBe(0)
    expect(ayuda.stdout).toContain('--estricto')
  })

  it('9. Scripts autónomos Linux (endurecimiento y réplica pull), perfil scale PgBouncer y checklist dirección cumplen contrato', async () => {
    const hardeningSh = await readFile(path.join(RAIZ, 'deploy/endurecer-servidor-linux.sh'), 'utf8')
    expect(hardeningSh).toContain('set -euo pipefail')
    expect(hardeningSh).toContain('--dry-run')
    expect(hardeningSh).toContain('PermitRootLogin no')
    expect(hardeningSh).toContain('PasswordAuthentication no')
    expect(hardeningSh).toContain('ufw default deny incoming')
    expect(hardeningSh).toContain('chmod 600 "$APP_DIR/.env"')
    expect(hardeningSh).toContain('chown -R 1000:1000')

    const pullSh = await readFile(path.join(RAIZ, 'deploy/sincronizar-respaldos-externos.sh'), 'utf8')
    expect(pullSh).toContain('set -euo pipefail')
    expect(pullSh).toContain('sha256sum -c')
    expect(pullSh).toContain("*.ruizbackup.enc")
    // Nunca debe usar --delete en rsync pull (defensa anti-ransomware)
    expect(pullSh).not.toMatch(/rsync[^\n]*--delete/)

    const compose = await readFile(path.join(RAIZ, 'docker-compose.prod.yml'), 'utf8')
    expect(compose).toContain('pgbouncer:')
    expect(compose).toContain('profiles: [ "scale" ]')
    expect(compose).toContain('POOL_MODE: transaction')
    expect(compose).toContain('BACKUP_AUTO_EXPORT:')

    const checklist = await readFile(path.join(RAIZ, 'docs/checklist-aprobacion-direccion.md'), 'utf8')
    expect(checklist).toContain('ver_datos_sensibles')
    expect(checklist).toContain('RETENCION_MESES_INACTIVIDAD')
    expect(checklist).toContain('Doble Sobre')
  })

  it('10. Escalabilidad multi-réplica (docker-compose.scale.yml + Caddy) y guardrails Git anti-filtración cumplen contrato', async () => {
    const scaleYml = await readFile(path.join(RAIZ, 'docker-compose.scale.yml'), 'utf8')
    expect(scaleYml).toContain('ports: !reset []')
    expect(scaleYml).toContain('DB_PREPARE: "false"')
    expect(scaleYml).toContain('replicas: ${ADMIN_REPLICAS:-2}')
    expect(scaleYml).toContain('replicas: ${PORTAL_REPLICAS:-2}')
    expect(scaleYml).toContain('order: start-first')

    const caddy = await readFile(path.join(RAIZ, 'deploy/Caddyfile'), 'utf8')
    expect(caddy.match(/lb_policy least_conn/g) ?? []).toHaveLength(2)
    expect(caddy.match(/health_uri \/api\/salud/g) ?? []).toHaveLength(2)

    interface HigieneGitMod {
      validarRutaArchivoGit: (ruta: string) => string | null
      auditarContenidoArchivoGit: (p: { ruta: string; contenidoBytes: Buffer }) => { tipo: string; ruta: string; detalle: string }[]
    }
    const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/verificar-higiene-git.mjs')).href)) as HigieneGitMod

    expect(mod.validarRutaArchivoGit('.env')).not.toBeNull()
    expect(mod.validarRutaArchivoGit('.env.production')).not.toBeNull()
    expect(mod.validarRutaArchivoGit('.env.example')).toBeNull()
    expect(mod.validarRutaArchivoGit('respaldo.ruizbackup.enc')).not.toBeNull()
    expect(mod.validarRutaArchivoGit('copia.bundle')).not.toBeNull()
    expect(mod.validarRutaArchivoGit('llaves/servidor.pem')).not.toBeNull()
    expect(mod.validarRutaArchivoGit('src/index.ts')).toBeNull()

    // Todos los workflows de GitHub Actions deben fijar `uses:` por SHA completo de 40 hex (cadena de suministro)
    for (const wf of ['ci.yml', 'security.yml', 'release.yml']) {
      const yml = await readFile(path.join(RAIZ, '.github/workflows', wf), 'utf8')
      const lineasUses = yml.match(/^\s*-?\s*uses:\s*.+$/gm) ?? []
      expect(lineasUses.length).toBeGreaterThan(0)
      for (const linea of lineasUses) {
        expect(linea).toMatch(/@[0-9a-f]{40}\b/)
      }
    }

    const conSecreto = mod.auditarContenidoArchivoGit({
      ruta: 'config/fuga.txt',
      contenidoBytes: Buffer.from(`-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n`, 'utf8'),
    })
    expect(conSecreto.some((h) => h.tipo === 'secreto_detectado')).toBe(true)

    const conLlaveReal = mod.auditarContenidoArchivoGit({
      ruta: 'docs/ejemplo-malo.env',
      contenidoBytes: Buffer.from(`LLAVES_CIFRADO=v1:${Buffer.alloc(32, 7).toString('base64')}\n`, 'utf8'),
    })
    expect(conLlaveReal.some((h) => h.tipo === 'secreto_detectado')).toBe(true)

    const conCrlf = mod.auditarContenidoArchivoGit({
      ruta: 'deploy/prueba.sh',
      contenidoBytes: Buffer.from('#!/usr/bin/env bash\r\necho hola\r\n', 'utf8'),
    })
    expect(conCrlf.some((h) => h.tipo === 'crlf_prohibido')).toBe(true)

    const envExampleLimpio = mod.auditarContenidoArchivoGit({
      ruta: '.env.example',
      contenidoBytes: await readFile(path.join(RAIZ, '.env.example')),
    })
    expect(envExampleLimpio).toEqual([])
  })
})
