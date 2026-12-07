import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crearDb, esquema } from '@ruiz/db'
import { migrar } from '@ruiz/db/pruebas'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, inject, it } from 'vitest'
import {
  apartarLote,
  auditarIntegridadSistema,
  crearAlmacenamientoLocal,
  crearCliente,
  envolverAlmacenamientoCifrado,
  registrarPagoCaja,
  subirDocumento,
} from '../src'
import {
  LLAVE_PRUEBA_HMAC,
  LLAVE_PRUEBA_V1,
  cifrado,
  contexto,
  crearDesarrolloDePrueba,
  crearLoteDePrueba,
  crearStaffDePrueba,
} from './apoyo'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface ResultadoBackoff {
  ejecutar: boolean
  motivo: 'antes_de_ventana' | 'ya_completado_hoy' | 'max_intentos_alcanzado' | 'en_backoff' | 'listo'
}

interface CronRunnerP8Modulo {
  evaluarTareaDiariaConBackoff: (
    ahora: Date,
    estadoMapa: Map<string, number>,
    claveExito: string,
    horaUtc: number,
    minutoUtc?: number,
    opciones?: { maxIntentosDia?: number; backoffBaseMs?: number },
  ) => ResultadoBackoff
  ejecutarRespaldoYExportacionCiclo: (params: {
    ahora: Date
    ultimoEjecutado: Map<string, number>
    rutaEstado: string | null
    env: Record<string, string | undefined>
    ejecutarComando: (cmd: string, args: string[], opts: Record<string, unknown>) => Promise<{ stdout: string; stderr: string }>
  }) => Promise<{ respaldoEjecutado: boolean; exportEjecutado: boolean; errorRespaldo?: string; errorExport?: string }>
}

interface RespaldoP8Modulo {
  exportarCarpetaPortatilStreaming: (params: {
    carpetaOrigen: string
    nombreCarpeta: string
    rutasRelativas: string[]
    rutaDestinoCifrado: string
    passphrase: string
  }) => Promise<{ archivosIncluidos: number }>
  desempaquetarArchivoPortatilStreaming: (params: {
    rutaArchivoCifrado: string
    carpetaStaging: string
    passphrase: string
    maxBytesDescomprimido?: number
  }) => Promise<{ nombreCarpeta: string; exportadoAt: string; archivosExtraidos: number }>
  desempaquetarEntradasPortatil: (
    contenidoCifrado: Buffer,
    passphrase: string,
  ) => {
    nombreCarpeta: string
    exportadoAt: string
    entradas: { ruta: string; datos: Buffer }[]
  }
  validarConfirmacionRestauracion: (params: {
    databaseUrl: string
    confirmarRestauracion: boolean
    confirmarBd: string | undefined
    confirmarProduccion: boolean
    nodeEnv: string | undefined
  }) => { dbName: string }
}

interface HallazgoPreSalida {
  estado: 'OK' | 'AVISO' | 'FALLO'
  codigo: string
  mensaje: string
}

interface VerificadorP8Modulo {
  evaluarEntornoProduccion: (envMap: Record<string, string | undefined>, opts?: { estricto?: boolean }) => HallazgoPreSalida[]
}

const PDF_MINIMO = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'utf8')

describe('P8-A — Respaldos en streaming, cron sin bucle, restauracion protegida y politica D9', () => {
  it('1. (F-22) cron-runner registra respaldo base y exportacion por separado con backoff y tope de 3 intentos/dia', async () => {
    const runner = (await import(pathToFileURL(path.join(RAIZ, 'deploy/cron-runner.mjs')).href)) as CronRunnerP8Modulo
    expect(typeof runner.evaluarTareaDiariaConBackoff).toBe('function')
    expect(typeof runner.ejecutarRespaldoYExportacionCiclo).toBe('function')

    const estado = new Map<string, number>()
    const llamadas: string[] = []
    const envBase: Record<string, string> = {
      BACKUP_AUTO_ENABLED: 'true',
      BACKUP_AUTO_EXPORT: 'true',
      BACKUP_HORA_UTC: '9',
      BACKUP_RETENCION_DIAS: '14',
      BACKUP_EXPORT_PASSPHRASE: 'FraseDePruebaSegura-CronRunner-2026!',
    }

    const ejecutorExportFalla = async (_cmd: string, args: string[]) => {
      const modo = args.includes('--exportar')
        ? 'exportar'
        : args.includes('--aplicar-retencion')
          ? 'retencion'
          : 'respaldar'
      llamadas.push(modo)
      if (modo === 'exportar') {
        throw new Error('Fallo simulado al exportar respaldo')
      }
      return { stdout: '{"ok":true}', stderr: '' }
    }

    // 09:00 UTC: respaldo base OK, exportacion falla (intento 1/3)
    const t0 = new Date('2026-12-07T09:00:00Z')
    const r0 = await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: t0,
      ultimoEjecutado: estado,
      rutaEstado: null,
      env: envBase,
      ejecutarComando: ejecutorExportFalla,
    })
    expect(r0.respaldoEjecutado).toBe(true)
    expect(r0.errorRespaldo).toBeUndefined()
    expect(r0.errorExport).toMatch(/Fallo simulado/i)
    expect(llamadas).toEqual(['respaldar', 'exportar'])
    expect(estado.get('respaldo_diario')).toBe(t0.getTime())

    // 09:01 UTC (+1 min): NO debe repetir pg_dump ni relanzar exportacion (en backoff de 15 min)
    const t1 = new Date('2026-12-07T09:01:00Z')
    const r1 = await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: t1,
      ultimoEjecutado: estado,
      rutaEstado: null,
      env: envBase,
      ejecutarComando: ejecutorExportFalla,
    })
    expect(r1.respaldoEjecutado).toBe(false)
    expect(r1.exportEjecutado).toBe(false)
    expect(llamadas).toEqual(['respaldar', 'exportar'])

    // 09:16 UTC (+16 min): reintenta SOLO exportacion (intento 2/3), sin repetir respaldo base
    const t2 = new Date('2026-12-07T09:16:00Z')
    await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: t2,
      ultimoEjecutado: estado,
      rutaEstado: null,
      env: envBase,
      ejecutarComando: ejecutorExportFalla,
    })
    expect(llamadas).toEqual(['respaldar', 'exportar', 'exportar'])

    // 09:35 UTC (+19 min < 30 min backoff del segundo fallo): sigue en backoff
    await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: new Date('2026-12-07T09:35:00Z'),
      ultimoEjecutado: estado,
      rutaEstado: null,
      env: envBase,
      ejecutarComando: ejecutorExportFalla,
    })
    expect(llamadas).toEqual(['respaldar', 'exportar', 'exportar'])

    // 09:47 UTC (+31 min): intento 3/3 de exportacion
    await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: new Date('2026-12-07T09:47:00Z'),
      ultimoEjecutado: estado,
      rutaEstado: null,
      env: envBase,
      ejecutarComando: ejecutorExportFalla,
    })
    expect(llamadas).toEqual(['respaldar', 'exportar', 'exportar', 'exportar'])

    // 14:00 UTC mismo dia: alcanzo tope de 3 intentos diarios -> no vuelve a correr hoy
    const evalTope = runner.evaluarTareaDiariaConBackoff(new Date('2026-12-07T14:00:00Z'), estado, 'respaldo_export_diario', 9, 0)
    expect(evalTope.ejecutar).toBe(false)
    expect(evalTope.motivo).toBe('max_intentos_alcanzado')

    // Dia siguiente 09:00 UTC: vuelve a habilitarse
    const evalManana = runner.evaluarTareaDiariaConBackoff(new Date('2026-12-08T09:00:00Z'), estado, 'respaldo_export_diario', 9, 0)
    expect(evalManana.ejecutar).toBe(true)
    expect(evalManana.motivo).toBe('listo')
  })

  it('2. (F-22 / D9) si el respaldo base falla o falta frase con BACKUP_AUTO_EXPORT por defecto, aplica backoff y no cicla cada minuto', async () => {
    const runner = (await import(pathToFileURL(path.join(RAIZ, 'deploy/cron-runner.mjs')).href)) as CronRunnerP8Modulo

    // 2a: Fallo en respaldo base -> backoff 15 min
    const estadoBase = new Map<string, number>()
    let llamadasBase = 0
    const envSoloBase = {
      BACKUP_AUTO_ENABLED: 'true',
      BACKUP_HORA_UTC: '9',
      BACKUP_EXPORT_PASSPHRASE: 'FraseDePruebaSegura-CronRunner-2026!',
    }
    await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: new Date('2026-12-07T09:00:00Z'),
      ultimoEjecutado: estadoBase,
      rutaEstado: null,
      env: envSoloBase,
      ejecutarComando: async () => {
        llamadasBase += 1
        throw new Error('pg_dump sin conexion')
      },
    })
    expect(llamadasBase).toBe(1)

    await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: new Date('2026-12-07T09:01:00Z'),
      ultimoEjecutado: estadoBase,
      rutaEstado: null,
      env: envSoloBase,
      ejecutarComando: async () => {
        llamadasBase += 1
        return { stdout: '{}', stderr: '' }
      },
    })
    expect(llamadasBase).toBe(1)

    // 2b: BACKUP_AUTO_EXPORT omitido (por defecto true segun D9) sin passphrase -> registra error de export con backoff
    const estadoSinClave = new Map<string, number>()
    const resSinClave = await runner.ejecutarRespaldoYExportacionCiclo({
      ahora: new Date('2026-12-07T09:00:00Z'),
      ultimoEjecutado: estadoSinClave,
      rutaEstado: null,
      env: { BACKUP_AUTO_ENABLED: 'true', BACKUP_HORA_UTC: '9' },
      ejecutarComando: async () => ({ stdout: '{"ok":true}', stderr: '' }),
    })
    expect(resSinClave.respaldoEjecutado).toBe(true)
    expect(resSinClave.errorExport).toMatch(/BACKUP_EXPORT_PASSPHRASE/i)
  })

  it('3. (F-25) exportacion e importacion portatil en streaming conservan formato RUIZBK1 y rechazan alteraciones', async () => {
    const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/respaldo-sistema.mjs')).href)) as RespaldoP8Modulo
    expect(typeof mod.exportarCarpetaPortatilStreaming).toBe('function')
    expect(typeof mod.desempaquetarArchivoPortatilStreaming).toBe('function')

    const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-stream-p8-'))
    try {
      const nombreCarpeta = 'respaldo-2026-12-07T09-00-00-000Z'
      const origen = path.join(dirTmp, nombreCarpeta)
      await mkdir(path.join(origen, 'storage', 'contratos'), { recursive: true })

      const datosManifiesto = Buffer.from('{"version":1,"ok":true}\n', 'utf8')
      const datosDumpGrande = randomBytes(1_500_000) // ~1.5 MB para ejercitar multiples chunks en streaming
      const datosPdf = Buffer.from('%PDF-1.4\ncontenido-contrato-streaming\n%%EOF\n', 'utf8')
      const datosVacio = Buffer.alloc(0)

      await writeFile(path.join(origen, 'manifiesto-integridad.json'), datosManifiesto)
      await writeFile(path.join(origen, 'base-datos.dump'), datosDumpGrande)
      await writeFile(path.join(origen, 'storage', 'contratos', 'c1.pdf'), datosPdf)
      await writeFile(path.join(origen, 'storage', 'contratos', 'vacio.bin'), datosVacio)

      const frase = 'FraseStreamingP8-SuperSegura-2026!'
      const rutaEnc = path.join(dirTmp, `${nombreCarpeta}.ruizbackup.enc`)

      const expRes = await mod.exportarCarpetaPortatilStreaming({
        carpetaOrigen: origen,
        nombreCarpeta,
        rutasRelativas: ['manifiesto-integridad.json', 'base-datos.dump', 'storage/contratos/c1.pdf', 'storage/contratos/vacio.bin'],
        rutaDestinoCifrado: rutaEnc,
        passphrase: frase,
      })
      expect(expRes.archivosIncluidos).toBe(4)

      const bytesCifrados = await readFile(rutaEnc)
      expect(bytesCifrados.subarray(0, 8).toString('ascii')).toBe('RUIZBK1\0')
      expect(bytesCifrados.includes(Buffer.from('contenido-contrato-streaming'))).toBe(false)

      // Interoperabilidad con desempaquetarEntradasPortatil existente
      const desempaquetadoMemoria = mod.desempaquetarEntradasPortatil(bytesCifrados, frase)
      expect(desempaquetadoMemoria.nombreCarpeta).toBe(nombreCarpeta)
      expect(desempaquetadoMemoria.entradas).toHaveLength(4)

      // Importacion en streaming hacia staging
      const staging = path.join(dirTmp, 'staging-ok')
      await mkdir(staging, { recursive: true })
      const impRes = await mod.desempaquetarArchivoPortatilStreaming({
        rutaArchivoCifrado: rutaEnc,
        carpetaStaging: staging,
        passphrase: frase,
      })
      expect(impRes.nombreCarpeta).toBe(nombreCarpeta)
      expect(impRes.archivosExtraidos).toBe(4)
      expect((await readFile(path.join(staging, 'base-datos.dump'))).equals(datosDumpGrande)).toBe(true)
      expect((await readFile(path.join(staging, 'storage', 'contratos', 'c1.pdf'))).equals(datosPdf)).toBe(true)
      expect((await stat(path.join(staging, 'storage', 'contratos', 'vacio.bin'))).size).toBe(0)

      // Alterar 1 bit en ciphertext debe rechazar autenticacion GCM
      const rutaAlterada = path.join(dirTmp, 'alterado-cipher.ruizbackup.enc')
      const alterado = Buffer.from(bytesCifrados)
      alterado[alterado.length - 1] = (alterado[alterado.length - 1] ?? 0) ^ 0x01
      await writeFile(rutaAlterada, alterado)
      const stagingMalo = path.join(dirTmp, 'staging-malo')
      await mkdir(stagingMalo, { recursive: true })
      await expect(
        mod.desempaquetarArchivoPortatilStreaming({
          rutaArchivoCifrado: rutaAlterada,
          carpetaStaging: stagingMalo,
          passphrase: frase,
        }),
      ).rejects.toThrow(/frase de paso incorrecta o archivo alterado/i)

      // Alterar 1 bit en el salt (cubierto por AAD) debe rechazar
      const rutaSaltAlterado = path.join(dirTmp, 'alterado-salt.ruizbackup.enc')
      const saltAlterado = Buffer.from(bytesCifrados)
      saltAlterado[12] = (saltAlterado[12] ?? 0) ^ 0x40
      await writeFile(rutaSaltAlterado, saltAlterado)
      const stagingSalt = path.join(dirTmp, 'staging-salt')
      await mkdir(stagingSalt, { recursive: true })
      await expect(
        mod.desempaquetarArchivoPortatilStreaming({
          rutaArchivoCifrado: rutaSaltAlterado,
          carpetaStaging: stagingSalt,
          passphrase: frase,
        }),
      ).rejects.toThrow(/frase de paso incorrecta o archivo alterado/i)
    } finally {
      await rm(dirTmp, { recursive: true, force: true })
    }
  })

  it('4. (F-23 / D9) prod:check en modo estricto exige exportacion cifrada activa y frase de paso configurada', async () => {
    const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/verificar-pre-salida.mjs')).href)) as VerificadorP8Modulo
    const llave1 = Buffer.alloc(32, 0x31).toString('base64')
    const llaveHmac = Buffer.alloc(32, 0x42).toString('base64')
    const baseProd = {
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
      STORAGE_PROVIDER: 'local',
      STORAGE_URL_SECRET: 'STORAGE_SECRETO_DEDICADO_32_CHARS_MINIMO_OK',
    }

    // Sin BACKUP_EXPORT_PASSPHRASE en modo estricto -> FALLO (por D9)
    const sinFraseEstricto = mod.evaluarEntornoProduccion(baseProd, { estricto: true })
    expect(sinFraseEstricto.find((h) => h.codigo === 'backup_export_passphrase')?.estado).toBe('FALLO')

    // Con BACKUP_AUTO_EXPORT=false en modo estricto -> FALLO (por D9)
    const exportApagadoEstricto = mod.evaluarEntornoProduccion(
      { ...baseProd, BACKUP_EXPORT_PASSPHRASE: 'FrasePortatilSegura2026!', BACKUP_AUTO_EXPORT: 'false' },
      { estricto: true },
    )
    expect(exportApagadoEstricto.find((h) => h.codigo === 'backup_export_desactivado')?.estado).toBe('FALLO')

    // En modo no estricto ambos quedan en AVISO
    const exportApagadoAviso = mod.evaluarEntornoProduccion({ ...baseProd, BACKUP_AUTO_EXPORT: 'false' }, { estricto: false })
    expect(exportApagadoAviso.find((h) => h.codigo === 'backup_export_passphrase')?.estado).toBe('AVISO')
    expect(exportApagadoAviso.find((h) => h.codigo === 'backup_export_desactivado')?.estado).toBe('AVISO')
  })

  it(
    '5. (F-24 + F-25) simulacro DR real: respaldar -> exportar -> importar -> guardas de confirmacion -> restaurar seguro -> auditarIntegridadSistema',
    async () => {
      const urlBase = inject('urlBase')
      if (!urlBase) return

      const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/respaldo-sistema.mjs')).href)) as RespaldoP8Modulo
      expect(typeof mod.validarConfirmacionRestauracion).toBe('function')

      // Guardas unitarias de confirmacion (F-24)
      expect(() =>
        mod.validarConfirmacionRestauracion({
          databaseUrl: 'postgres://ruiz:ruiz@127.0.0.1:5433/ruiz',
          confirmarRestauracion: false,
          confirmarBd: 'ruiz',
          confirmarProduccion: false,
          nodeEnv: 'development',
        }),
      ).toThrow(/--confirmar-restauracion/i)

      expect(() =>
        mod.validarConfirmacionRestauracion({
          databaseUrl: 'postgres://ruiz:ruiz@127.0.0.1:5433/ruiz',
          confirmarRestauracion: true,
          confirmarBd: 'otra_bd',
          confirmarProduccion: false,
          nodeEnv: 'development',
        }),
      ).toThrow(/--confirmar-bd/i)

      expect(() =>
        mod.validarConfirmacionRestauracion({
          databaseUrl: 'postgres://ruiz:ruiz@127.0.0.1:5433/ruiz',
          confirmarRestauracion: true,
          confirmarBd: 'ruiz',
          confirmarProduccion: false,
          nodeEnv: 'production',
        }),
      ).toThrow(/--confirmar-produccion/i)

      // Base temporal dedicada en el mismo servidor PostgreSQL
      const nombreDbDr = `ruiz_dr_p8_${randomBytes(4).toString('hex')}`
      const uAdmin = new URL(urlBase)
      uAdmin.pathname = '/postgres'
      const uDr = new URL(urlBase)
      uDr.pathname = `/${nombreDbDr}`
      const urlDr = uDr.toString()

      const adminConn = crearDb(uAdmin.toString(), { max: 1 })
      const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-dr-p8-'))
      const dirBackups = path.join(dirTmp, 'backups')
      const dirStorage = path.join(dirTmp, 'storage')
      await mkdir(dirBackups, { recursive: true })
      await mkdir(dirStorage, { recursive: true })

      let connDr: ReturnType<typeof crearDb> | null = null
      let connDrPost: ReturnType<typeof crearDb> | null = null

      try {
        await adminConn.db.execute(sql.raw(`CREATE DATABASE "${nombreDbDr}"`))
        await migrar(urlDr)

        connDr = crearDb(urlDr, { max: 2 })
        const secretoStorage = 'secreto-storage-dr-p8-32-caracteres-ok'
        const alm = envolverAlmacenamientoCifrado(
          crearAlmacenamientoLocal(dirStorage, secretoStorage),
          cifrado,
          secretoStorage,
        )

        const admin = await crearStaffDePrueba(connDr.db, 'admin')
        const des = await crearDesarrolloDePrueba(connDr.db, admin, { clave: 'DRP', nombre: 'Desarrollo DR P8' })
        const lote = await crearLoteDePrueba(connDr.db, admin, des.id, { manzana: 'A', numero: '10' })
        const cli = await crearCliente(contexto(connDr.db, admin), {
          nombre: 'Laura',
          apellidoPaterno: 'Respaldo',
          curp: 'RALA880101MDFRSL01',
          rfc: 'RALA880101AB1',
          email: 'laura.dr@prueba.invalid',
        })
        const venta = await apartarLote(contexto(connDr.db, admin), { loteId: lote.id, clienteId: cli.id })
        await registrarPagoCaja(contexto(connDr.db, admin), { ventaId: venta.id, monto: '2,000.00', formaPago: 'efectivo' })
        const doc = await subirDocumento(
          contexto(connDr.db, admin),
          alm,
          { entidad: 'cliente', entidadId: cli.id, tipo: 'identificacion', nombreOriginal: 'ine-laura.pdf' },
          PDF_MINIMO,
        )

        const scriptPath = path.join(RAIZ, 'scripts/respaldo-sistema.mjs')
        const envCli: NodeJS.ProcessEnv = {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_URL: urlDr,
          DATABASE_URL_MIGRACIONES: urlDr,
          BACKUP_DIR: dirBackups,
          STORAGE_LOCAL_DIR: dirStorage,
          LLAVES_CIFRADO: `v1:${LLAVE_PRUEBA_V1}`,
          LLAVE_HMAC: LLAVE_PRUEBA_HMAC,
          BACKUP_EXPORT_PASSPHRASE: 'FraseDRP8-Completa-Segura-2026!',
        }

        // 1. backup:run --verificar
        const runRes = spawnSync(process.execPath, [scriptPath, '--verificar'], { cwd: RAIZ, env: envCli, encoding: 'utf8' })
        expect(runRes.status, `backup:run fallo: ${runRes.stderr}`).toBe(0)
        const runJson = JSON.parse(runRes.stdout) as { ok: boolean; carpeta: string; archivosStorageRespaldados: number }
        expect(runJson.ok).toBe(true)
        expect(runJson.archivosStorageRespaldados).toBe(1)

        // 2. backup:export (en streaming)
        const expRes = spawnSync(process.execPath, [scriptPath, '--exportar'], { cwd: RAIZ, env: envCli, encoding: 'utf8' })
        expect(expRes.status, `backup:export fallo: ${expRes.stderr}`).toBe(0)
        const expJson = JSON.parse(expRes.stdout) as { ok: boolean; archivoCifrado: string }
        expect(expJson.ok).toBe(true)

        // 3. Simular desastre: borrar carpeta respaldo original, vaciar storage y mutar BD (cliente extra)
        await rm(runJson.carpeta, { recursive: true, force: true })
        await rm(dirStorage, { recursive: true, force: true })
        await mkdir(dirStorage, { recursive: true })
        const cliExtra = await crearCliente(contexto(connDr.db, admin), {
          nombre: 'Despues',
          apellidoPaterno: 'DelRespaldo',
          email: 'extra.despues@prueba.invalid',
        })

        // 4. backup:import (en streaming)
        const impRes = spawnSync(process.execPath, [scriptPath, '--importar', '--archivo', expJson.archivoCifrado], {
          cwd: RAIZ,
          env: envCli,
          encoding: 'utf8',
        })
        expect(impRes.status, `backup:import fallo: ${impRes.stderr}`).toBe(0)
        const impJson = JSON.parse(impRes.stdout) as { ok: boolean; carpetaImportada: string }
        expect(impJson.ok).toBe(true)

        // 5. backup:restore SIN confirmacion debe fallar (F-24)
        const restoreSinConf = spawnSync(process.execPath, [scriptPath, '--restaurar', '--dir', impJson.carpetaImportada], {
          cwd: RAIZ,
          env: envCli,
          encoding: 'utf8',
        })
        expect(restoreSinConf.status).not.toBe(0)
        expect(restoreSinConf.stderr).toMatch(/--confirmar-restauracion/i)

        // 5b. backup:restore en produccion sin --confirmar-produccion debe fallar (F-24)
        const restoreProdSinConf = spawnSync(
          process.execPath,
          [scriptPath, '--restaurar', '--dir', impJson.carpetaImportada, '--confirmar-restauracion', '--confirmar-bd', nombreDbDr],
          { cwd: RAIZ, env: { ...envCli, NODE_ENV: 'production' }, encoding: 'utf8' },
        )
        expect(restoreProdSinConf.status).not.toBe(0)
        expect(restoreProdSinConf.stderr).toMatch(/--confirmar-produccion/i)

        // 5c. Con sesion activa abierta (connDr) y sin --forzar-desconexion debe rechazar (F-24)
        const restoreConSesion = spawnSync(
          process.execPath,
          [scriptPath, '--restaurar', '--dir', impJson.carpetaImportada, '--confirmar-restauracion', '--confirmar-bd', nombreDbDr],
          { cwd: RAIZ, env: envCli, encoding: 'utf8' },
        )
        expect(restoreConSesion.status).not.toBe(0)
        expect(restoreConSesion.stderr).toMatch(/conexi/i)

        // 6. Cerrar sesiones activas y ejecutar backup:restore confirmado
        await connDr.cerrar()
        connDr = null

        const restoreOk = spawnSync(
          process.execPath,
          [scriptPath, '--restaurar', '--dir', impJson.carpetaImportada, '--confirmar-restauracion', '--confirmar-bd', nombreDbDr],
          { cwd: RAIZ, env: envCli, encoding: 'utf8' },
        )
        expect(restoreOk.status, `backup:restore fallo: ${restoreOk.stderr}`).toBe(0)
        const restoreJson = JSON.parse(restoreOk.stdout) as { ok: boolean; respaldoPrevio: string; archivosStorageRestaurados: number }
        expect(restoreJson.ok).toBe(true)
        expect(restoreJson.archivosStorageRestaurados).toBe(1)
        expect(restoreJson.respaldoPrevio).toContain('pre-restore')
        expect((await stat(restoreJson.respaldoPrevio)).size).toBeGreaterThan(0)
        expect((await readdir(path.join(dirBackups, 'pre-restore'))).length).toBeGreaterThanOrEqual(1)

        // 7. Reconectar, comprobar que cliExtra desaparecio y correr auditarIntegridadSistema (6/6 frentes + 23 triggers)
        connDrPost = crearDb(urlDr, { max: 2 })
        const [extraEnBd] = await connDrPost.db.select().from(esquema.clientes).where(eq(esquema.clientes.id, cliExtra.id))
        expect(extraEnBd).toBeUndefined()

        const [docEnBd] = await connDrPost.db.select().from(esquema.documentos).where(eq(esquema.documentos.id, doc.id))
        expect(docEnBd?.storageKey).toBe(doc.storageKey)

        const reporte = await auditarIntegridadSistema(contexto(connDrPost.db, admin), alm)
        expect(reporte.triggersFaltantes).toEqual([])
        expect(reporte.triggersActivos).toHaveLength(23)
        expect(reporte.documentosVerificados).toBe(1)
        expect(reporte.documentosCorruptos).toEqual([])
        expect(reporte.criptografiaPii.clientesCorruptos).toEqual([])
        expect(reporte.cuadraturaPagos.pagosDescuadrados).toEqual([])
        expect(reporte.cuadraturaVentas.anomalias).toEqual([])
        expect(reporte.coherenciaInventario.lotesConAnomalia).toEqual([])
        expect(reporte.ok).toBe(true)
      } finally {
        if (connDr) await connDr.cerrar().catch(() => {})
        if (connDrPost) await connDrPost.cerrar().catch(() => {})
        await adminConn.db.execute(sql.raw(`DROP DATABASE IF EXISTS "${nombreDbDr}" WITH (FORCE)`)).catch(() => {})
        await adminConn.cerrar().catch(() => {})
        await rm(dirTmp, { recursive: true, force: true }).catch(() => {})
      }
    },
    90_000,
  )
})
