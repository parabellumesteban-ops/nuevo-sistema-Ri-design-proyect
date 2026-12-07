import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crearDb, esquema } from '@ruiz/db'
import { migrar } from '@ruiz/db/pruebas'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, inject, it } from 'vitest'
import * as operaciones from '../src'
import { apartarLote, crearCliente, crearCorreoEnMemoria } from '../src'
import {
  AHORA,
  LLAVE_PRUEBA_HMAC,
  LLAVE_PRUEBA_V1,
  contexto,
  crearDesarrolloDePrueba,
  crearLoteDePrueba,
  crearStaffDePrueba,
  usarBase,
} from './apoyo'

function ejecutarProcesoAsync(
  comando: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const hijo = spawn(comando, args, { cwd: opts.cwd, env: opts.env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    hijo.stdout.setEncoding('utf8')
    hijo.stderr.setEncoding('utf8')
    hijo.stdout.on('data', (d: string) => {
      stdout += d
    })
    hijo.stderr.on('data', (d: string) => {
      stderr += d
    })
    hijo.on('error', reject)
    hijo.on('close', (code) => resolve({ status: code, stdout, stderr }))
  })
}

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface HallazgoPreSalida {
  estado: 'OK' | 'AVISO' | 'FALLO'
  codigo: string
  mensaje: string
}

interface RespaldoS3Modulo {
  listarObjetosS3: (cfg: {
    endpoint: string
    region: string
    bucket: string
    accessKeyId: string
    secretAccessKey: string
  }) => Promise<string[]>
  descargarObjetoS3: (
    cfg: {
      endpoint: string
      region: string
      bucket: string
      accessKeyId: string
      secretAccessKey: string
    },
    clave: string,
  ) => Promise<Buffer>
  subirObjetoS3: (
    cfg: {
      endpoint: string
      region: string
      bucket: string
      accessKeyId: string
      secretAccessKey: string
    },
    clave: string,
    bytes: Buffer,
  ) => Promise<void>
}

interface VerificadorS3Modulo {
  evaluarEntornoProduccion: (envMap: Record<string, string | undefined>, opts?: { estricto?: boolean }) => HallazgoPreSalida[]
}

interface AlertasModulo {
  diagnosticarSaludProfunda: (p: {
    db: ReturnType<typeof usarBase>['db']
    dirRespaldos: string
    ahora?: Date
    exigirRespaldoReciente?: boolean
  }) => Promise<{
    okSaludProfunda: boolean
    respaldo: { presente: boolean; antiguedadHoras: number | null; alDia: boolean }
    jobs: { ultimoAt: string | null; antiguedadMinutos: number | null; erroresUltimas24h: number }
    disco: { usadoPct: number | null; libreBytes: number | null; alerta: boolean }
    eventosAtorados: number
    cobrosEnRevision: number
    conciliacionConDiferencias: boolean
    anomalias: { codigo: string; detalle: string }[]
  }>
  evaluarYEnviarAlertasOperativas: (p: {
    db: ReturnType<typeof usarBase>['db']
    correo: ReturnType<typeof crearCorreoEnMemoria>
    env: { ALERTA_EMAIL?: string; EMAIL_SOPORTE?: string }
    dirRespaldos: string
    ahora?: Date
    enfriamientoMs?: number
    exigirRespaldoReciente?: boolean
  }) => Promise<{ enviadas: number; codigosNotificados: string[]; anomaliasDetectadas: string[] }>
  registrarRechazoAuthCronYAlertar: (p: {
    db: ReturnType<typeof usarBase>['db']
    correo: ReturnType<typeof crearCorreoEnMemoria>
    env: { ALERTA_EMAIL?: string; EMAIL_SOPORTE?: string }
    job: string
    ahora?: Date
  }) => Promise<{ registradoEnJobRuns: boolean; alertaEnviada: boolean }>
}

function crearMockS3Servidor(objetosIniciales: Record<string, Buffer>) {
  const almacen = new Map<string, Buffer>(Object.entries(objetosIniciales))
  let peticionesFirmadas = 0

  const servidor = http.createServer((req, res) => {
    const auth = req.headers.authorization ?? ''
    if (!auth.startsWith('AWS4-HMAC-SHA256 ')) {
      res.writeHead(403)
      res.end('Sin firma SigV4')
      return
    }
    peticionesFirmadas += 1

    const u = new URL(req.url ?? '/', 'http://127.0.0.1')
    const partes = u.pathname.replace(/^\/+/, '').split('/')
    const clave = partes.slice(1).map((s) => decodeURIComponent(s)).join('/')

    if (req.method === 'GET' && u.searchParams.get('list-type') === '2') {
      const llaves = [...almacen.keys()].sort()
      const itemsXml = llaves.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')
      const xml = `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>false</IsTruncated>${itemsXml}</ListBucketResult>`
      res.writeHead(200, { 'Content-Type': 'application/xml' })
      res.end(xml)
      return
    }

    if (req.method === 'GET' && clave) {
      const datos = almacen.get(clave)
      if (!datos) {
        res.writeHead(404)
        res.end('NoSuchKey')
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      res.end(datos)
      return
    }

    if (req.method === 'PUT' && clave) {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        almacen.set(clave, Buffer.concat(chunks))
        res.writeHead(200)
        res.end()
      })
      return
    }

    res.writeHead(400)
    res.end('Unsupported')
  })

  return {
    servidor,
    almacen,
    obtenerFirmadas: () => peticionesFirmadas,
    iniciar: () =>
      new Promise<string>((resolve) => {
        servidor.listen(0, '127.0.0.1', () => {
          const addr = servidor.address()
          const puerto = typeof addr === 'object' && addr ? addr.port : 0
          resolve(`http://127.0.0.1:${puerto}`)
        })
      }),
    cerrar: () => new Promise<void>((resolve) => servidor.close(() => resolve())),
  }
}

describe('P8-B2 — Alertas SMTP, salud profunda /api/salud?profundo (F-26), respaldo S3/MinIO (M-49) y deduplicacion/disco (M-50)', () => {
  const { db } = usarBase()

  it('1. (F-26) evaluarYEnviarAlertasOperativas envia alerta consolidada con enfriamiento y registrarRechazoAuthCronYAlertar audita 401', async () => {
    const mod = operaciones as unknown as AlertasModulo
    expect(typeof mod.evaluarYEnviarAlertasOperativas).toBe('function')
    expect(typeof mod.registrarRechazoAuthCronYAlertar).toBe('function')

    const admin = await crearStaffDePrueba(db, 'admin')
    const des = await crearDesarrolloDePrueba(db, admin)
    const lote = await crearLoteDePrueba(db, admin, des.id)
    const cli = await crearCliente(contexto(db, admin), { nombre: 'Ana', apellidoPaterno: 'Alerta' })
    const venta = await apartarLote(contexto(db, admin), { loteId: lote.id, clienteId: cli.id })

    // Sembrar 3 anomalias operativas: job con error, evento webhook atorado > 15 min y cobro en_revision
    await db.insert(esquema.jobRuns).values({
      job: 'conciliar_quentli',
      iniciadoAt: new Date(AHORA.getTime() - 600_000),
      terminadoAt: new Date(AHORA.getTime() - 590_000),
      estado: 'error',
      error: 'Error de prueba simulado',
    })
    await db.insert(esquema.eventosPasarela).values({
      pasarela: 'quentli',
      eventoId: 'evt-atorado-p8b2',
      tipo: 'invoice.paid',
      payload: { id: 'inv_atorado' },
      firmaValida: true,
      recibidoAt: new Date(AHORA.getTime() - 25 * 60_000),
      procesadoAt: null,
      intentos: 1,
    })
    await db.insert(esquema.cobros).values({
      ventaId: venta.id,
      clienteId: cli.id,
      tipo: 'apartado',
      desglose: { capital: 200_000, recargo: 0, cargosExtra: 0 },
      pasarela: 'quentli',
      pasarelaObjetoId: 'inv_rev_p8b2',
      montoCentavos: 200_000,
      estado: 'en_revision',
      createdAt: AHORA,
    })

    const correo = crearCorreoEnMemoria()
    const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-alertas-p8b2-'))
    try {
      const primera = await mod.evaluarYEnviarAlertasOperativas({
        db,
        correo,
        env: { ALERTA_EMAIL: 'ops@ruiz.test' },
        dirRespaldos: dirTmp,
        ahora: AHORA,
        exigirRespaldoReciente: false,
      })
      expect(primera.enviadas).toBe(1)
      expect(primera.codigosNotificados).toEqual(expect.arrayContaining(['job_con_error', 'eventos_atorados', 'cobros_en_revision']))
      expect(correo.enviados).toHaveLength(1)
      expect(correo.enviados[0]?.para).toBe('ops@ruiz.test')
      expect(correo.enviados[0]?.texto).not.toContain('Ana')

      // Segunda evaluacion inmediata: enfriamiento en limites_peticiones evita spam
      const segunda = await mod.evaluarYEnviarAlertasOperativas({
        db,
        correo,
        env: { ALERTA_EMAIL: 'ops@ruiz.test' },
        dirRespaldos: dirTmp,
        ahora: new Date(AHORA.getTime() + 60_000),
        exigirRespaldoReciente: false,
      })
      expect(segunda.enviadas).toBe(0)
      expect(correo.enviados).toHaveLength(1)

      // Auditoria de 401 en cron (throttled 15 min)
      const rechazo1 = await mod.registrarRechazoAuthCronYAlertar({
        db,
        correo,
        env: { ALERTA_EMAIL: 'ops@ruiz.test' },
        job: 'vencer_apartados',
        ahora: AHORA,
      })
      expect(rechazo1.registradoEnJobRuns).toBe(true)
      const rechazo2 = await mod.registrarRechazoAuthCronYAlertar({
        db,
        correo,
        env: { ALERTA_EMAIL: 'ops@ruiz.test' },
        job: 'vencer_apartados',
        ahora: new Date(AHORA.getTime() + 60_000),
      })
      expect(rechazo2.registradoEnJobRuns).toBe(false)

      const filas401 = await db.select().from(esquema.jobRuns).where(eq(esquema.jobRuns.job, 'auth_cron_rechazada'))
      expect(filas401).toHaveLength(1)
      expect(filas401[0]?.estado).toBe('error')
    } finally {
      await rm(dirTmp, { recursive: true, force: true })
    }
  })

  it('2. (F-26) diagnosticarSaludProfunda detecta respaldo atrasado (> 26 h) y reporta uso de disco', async () => {
    const mod = operaciones as unknown as AlertasModulo
    expect(typeof mod.diagnosticarSaludProfunda).toBe('function')

    const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-salud-p8b2-'))
    try {
      const carpetaVieja = path.join(dirTmp, 'respaldo-2026-11-10T09-00-00-000Z')
      await mkdir(carpetaVieja, { recursive: true })
      await writeFile(
        path.join(carpetaVieja, 'manifiesto-integridad.json'),
        JSON.stringify({
          cuerpo: { generadoAt: '2026-11-10T09:00:00.000Z' },
          hmacSha256: '0'.repeat(64),
        }),
        'utf8',
      )

      const diag = await mod.diagnosticarSaludProfunda({
        db,
        dirRespaldos: dirTmp,
        ahora: AHORA,
        exigirRespaldoReciente: true,
      })
      expect(diag.respaldo.presente).toBe(true)
      expect(diag.respaldo.alDia).toBe(false)
      expect(diag.respaldo.antiguedadHoras).toBeGreaterThan(26)
      expect(diag.okSaludProfunda).toBe(false)
      expect(diag.anomalias.some((a) => a.codigo === 'respaldo_atrasado')).toBe(true)
      expect(typeof diag.disco.usadoPct).toBe('number')
    } finally {
      await rm(dirTmp, { recursive: true, force: true })
    }
  })

  it(
    '3. (M-49) prod:check valida credenciales S3 completas y respaldo-sistema respalda y restaura objetos desde STORAGE_PROVIDER=s3',
    async () => {
      const verifMod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/verificar-pre-salida.mjs')).href)) as VerificadorS3Modulo
      const llave1 = Buffer.alloc(32, 0x31).toString('base64')
      const llaveHmac = Buffer.alloc(32, 0x42).toString('base64')
      const resS3Incompleto = verifMod.evaluarEntornoProduccion(
        {
          NODE_ENV: 'production',
          ADMIN_URL: 'https://admin.ruizinmobiliaria.mx',
          PORTAL_URL: 'https://ruizinmobiliaria.mx',
          DATABASE_URL: 'postgres://ruiz_app:clave@db:5432/ruiz',
          DATABASE_URL_MIGRACIONES: 'postgres://ruiz:clave@db:5432/ruiz',
          APP_DB_PASSWORD: 'clave-app-prod-super-fuerte',
          LLAVES_CIFRADO: `v1:${llave1}`,
          LLAVE_HMAC: llaveHmac,
          BETTER_AUTH_SECRET: 'AUTH_SECRETO_SUPER_PRIVADO_998877665544332211',
          CRON_SECRET: 'CRON_SECRETO_SUPER_PRIVADO_112233445566778899',
          QUENTLI_API_URL: 'https://api.quentli.com',
          QUENTLI_API_KEY: 'qk_live_real_000011112222',
          QUENTLI_WEBHOOK_SECRET: 'qwh_live_real_9999888877776666',
          SMTP_HOST: 'mail.ruizinmobiliaria.mx',
          STORAGE_PROVIDER: 's3',
          BACKUP_EXPORT_PASSPHRASE: 'FrasePortatilSegura2026!',
        },
        { estricto: true },
      )
      expect(resS3Incompleto.find((h) => h.codigo === 'storage_s3_incompleto')?.estado).toBe('FALLO')

      const respMod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/respaldo-sistema.mjs')).href)) as RespaldoS3Modulo
      expect(typeof respMod.listarObjetosS3).toBe('function')
      expect(typeof respMod.descargarObjetoS3).toBe('function')
      expect(typeof respMod.subirObjetoS3).toBe('function')

      const contenido1 = Buffer.from('RUIZDOC1-simulacro-s3-archivo-1', 'utf8')
      const contenido2 = Buffer.from('%PDF-1.4\ncontrato-minio\n%%EOF\n', 'utf8')
      const mockS3 = crearMockS3Servidor({
        'documentos/ine-1.pdf': contenido1,
        'contratos/v1.pdf': contenido2,
      })
      const endpoint = await mockS3.iniciar()
      const urlBase = inject('urlBase')
      const nombreBd = `ruiz_s3_p8_${randomBytes(4).toString('hex')}`
      const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-s3-p8b2-'))
      const adminConn = urlBase
        ? crearDb(
            (() => {
              const u = new URL(urlBase)
              u.pathname = '/postgres'
              return u.toString()
            })(),
            { max: 1 },
          )
        : null

      try {
        if (!urlBase || !adminConn) return
        const uDr = new URL(urlBase)
        uDr.pathname = `/${nombreBd}`
        await adminConn.db.execute(sql.raw(`CREATE DATABASE "${nombreBd}"`))
        await migrar(uDr.toString())

        const scriptPath = path.join(RAIZ, 'scripts/respaldo-sistema.mjs')
        const envS3: NodeJS.ProcessEnv = {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_URL: uDr.toString(),
          DATABASE_URL_MIGRACIONES: uDr.toString(),
          BACKUP_DIR: path.join(dirTmp, 'backups'),
          STORAGE_PROVIDER: 's3',
          STORAGE_S3_ENDPOINT: endpoint,
          STORAGE_S3_REGION: 'us-east-1',
          STORAGE_S3_BUCKET: 'ruiz-bucket',
          STORAGE_S3_ACCESS_KEY_ID: 'minio-test-key',
          STORAGE_S3_SECRET_ACCESS_KEY: 'minio-test-secret',
          LLAVES_CIFRADO: `v1:${LLAVE_PRUEBA_V1}`,
          LLAVE_HMAC: LLAVE_PRUEBA_HMAC,
        }

        const runRes = await ejecutarProcesoAsync(process.execPath, [scriptPath, '--verificar'], { cwd: RAIZ, env: envS3 })
        expect(runRes.status, `backup:run S3 fallo: ${runRes.stderr}`).toBe(0)
        const runJson = JSON.parse(runRes.stdout) as { ok: boolean; carpeta: string; archivosStorageRespaldados: number; advertencia?: string }
        expect(runJson.ok).toBe(true)
        expect(runJson.archivosStorageRespaldados).toBe(2)
        expect(runJson.advertencia).toBeUndefined()
        expect(mockS3.obtenerFirmadas()).toBeGreaterThanOrEqual(3)

        // Vaciar bucket S3 y restaurar desde el respaldo
        mockS3.almacen.clear()
        expect(mockS3.almacen.size).toBe(0)

        const restRes = await ejecutarProcesoAsync(
          process.execPath,
          [scriptPath, '--restaurar', '--dir', runJson.carpeta, '--confirmar-restauracion', '--confirmar-bd', nombreBd],
          { cwd: RAIZ, env: envS3 },
        )
        expect(restRes.status, `backup:restore S3 fallo: ${restRes.stderr}`).toBe(0)
        expect(mockS3.almacen.get('documentos/ine-1.pdf')?.equals(contenido1)).toBe(true)
        expect(mockS3.almacen.get('contratos/v1.pdf')?.equals(contenido2)).toBe(true)
      } finally {
        await mockS3.cerrar()
        if (adminConn) {
          await adminConn.db.execute(sql.raw(`DROP DATABASE IF EXISTS "${nombreBd}" WITH (FORCE)`)).catch(() => {})
          await adminConn.cerrar().catch(() => {})
        }
        await rm(dirTmp, { recursive: true, force: true }).catch(() => {})
      }
    },
    60_000,
  )

  it(
    '4. (M-50) respaldos locales consecutivos deduplican archivos sin cambios mediante hardlink y reportan discoUsadoPct',
    async () => {
      const urlBase = inject('urlBase')
      if (!urlBase) return

      const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-dedup-p8b2-'))
      const dirBackups = path.join(dirTmp, 'backups')
      const dirStorage = path.join(dirTmp, 'storage')
      await mkdir(path.join(dirStorage, 'contratos'), { recursive: true })
      await writeFile(path.join(dirStorage, 'contratos', 'fijo.pdf'), Buffer.from('%PDF-1.4\ncontenido-inmutable\n%%EOF\n', 'utf8'))

      const scriptPath = path.join(RAIZ, 'scripts/respaldo-sistema.mjs')
      const envLocal: NodeJS.ProcessEnv = {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: urlBase,
        DATABASE_URL_MIGRACIONES: urlBase,
        BACKUP_DIR: dirBackups,
        STORAGE_LOCAL_DIR: dirStorage,
        STORAGE_PROVIDER: 'local',
        LLAVES_CIFRADO: `v1:${LLAVE_PRUEBA_V1}`,
        LLAVE_HMAC: LLAVE_PRUEBA_HMAC,
      }

      try {
        const r1 = spawnSync(process.execPath, [scriptPath], { cwd: RAIZ, env: envLocal, encoding: 'utf8' })
        expect(r1.status, `backup 1 fallo: ${r1.stderr}`).toBe(0)
        const j1 = JSON.parse(r1.stdout) as { ok: boolean; carpeta: string; discoUsadoPct: number; archivosDeduplicadosHardlink: number }
        expect(j1.ok).toBe(true)
        expect(typeof j1.discoUsadoPct).toBe('number')
        expect(j1.archivosDeduplicadosHardlink).toBe(0)

        const r2 = spawnSync(process.execPath, [scriptPath], { cwd: RAIZ, env: envLocal, encoding: 'utf8' })
        expect(r2.status, `backup 2 fallo: ${r2.stderr}`).toBe(0)
        const j2 = JSON.parse(r2.stdout) as { ok: boolean; carpeta: string; discoUsadoPct: number; archivosDeduplicadosHardlink: number }
        expect(j2.ok).toBe(true)
        expect(j2.archivosDeduplicadosHardlink).toBe(1)
        const stCopiado = await stat(path.join(j2.carpeta, 'storage', 'contratos', 'fijo.pdf'))
        expect(stCopiado.nlink).toBeGreaterThanOrEqual(2)
      } finally {
        await rm(dirTmp, { recursive: true, force: true }).catch(() => {})
      }
    },
    45_000,
  )
})
