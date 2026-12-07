import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crearDb, esquema } from '@ruiz/db'
import { migrar } from '@ruiz/db/pruebas'
import { sql } from 'drizzle-orm'
import { describe, expect, inject, it } from 'vitest'
import { apartarLote, crearCliente, purgarRegistrosExpirados, registrarPagoCaja } from '../src'
import { AHORA, contexto, crearDesarrolloDePrueba, crearLoteDePrueba, crearStaffDePrueba } from './apoyo'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface HallazgoPreSalida {
  estado: 'OK' | 'AVISO' | 'FALLO'
  codigo: string
  mensaje: string
}

interface FilaPrivilegiosRol {
  usuario: string
  esSuperusuario: boolean
  puedeCrearBd: boolean
  puedeCrearRoles: boolean
  evadeRls: boolean
  esDuenoBd: boolean
}

interface VerificadorP8B1Modulo {
  evaluarEntornoProduccion: (envMap: Record<string, string | undefined>, opts?: { estricto?: boolean }) => HallazgoPreSalida[]
  evaluarPrivilegiosRolConsultados: (fila: FilaPrivilegiosRol, opts?: { estricto?: boolean }) => HallazgoPreSalida
  verificarPrivilegiosRolDbEnVivo: (databaseUrl: string, opts?: { estricto?: boolean }) => Promise<HallazgoPreSalida>
}

function aplicarSqlHardening(databaseUrl: string, sqlScript: string, appPass: string, migratorRole: string): void {
  const argsBase = ['-v', 'ON_ERROR_STOP=1', '-v', `app_pass=${appPass}`, '-v', `migrator_role=${migratorRole}`]
  const directo = spawnSync('psql', [databaseUrl, ...argsBase], {
    cwd: RAIZ,
    input: sqlScript,
    encoding: 'utf8',
  })
  if (!directo.error && directo.status === 0) return
  if (directo.error && (directo.error as NodeJS.ErrnoException).code !== 'ENOENT') {
    throw directo.error
  }
  if (!directo.error && directo.status !== 0) {
    throw new Error(`psql fallo (${directo.status}): ${directo.stderr}`)
  }

  const parsed = new URL(databaseUrl)
  const dbName = parsed.pathname.replace(/^\/+/, '')
  const dbUser = decodeURIComponent(parsed.username || 'ruiz')
  const dbPass = decodeURIComponent(parsed.password || '')
  const viaDocker = spawnSync(
    'docker',
    ['compose', 'exec', '-T', '-e', 'PGPASSWORD', 'db', 'psql', '-U', dbUser, '-d', dbName, ...argsBase],
    {
      cwd: RAIZ,
      input: sqlScript,
      env: { ...process.env, PGPASSWORD: dbPass },
      encoding: 'utf8',
    },
  )
  if (viaDocker.error) throw viaDocker.error
  if (viaDocker.status !== 0) {
    throw new Error(`docker compose psql fallo (${viaDocker.status}): ${viaDocker.stderr}`)
  }
}

describe('P8-B1 — Minimo privilegio obligatorio ruiz_app (F-14), digests Docker (M-46/M-47) y hardening SSH (M-48)', () => {
  it('1. (F-14) prod:check exige ruiz_app en modo estricto y docker-compose.prod.yml aisla secretos y configura PgBouncer', async () => {
    const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/verificar-pre-salida.mjs')).href)) as VerificadorP8B1Modulo
    expect(typeof mod.evaluarPrivilegiosRolConsultados).toBe('function')
    expect(typeof mod.verificarPrivilegiosRolDbEnVivo).toBe('function')

    const llave1 = Buffer.alloc(32, 0x31).toString('base64')
    const llaveHmac = Buffer.alloc(32, 0x42).toString('base64')
    const envSuperusuario = {
      NODE_ENV: 'production',
      ADMIN_URL: 'https://admin.ruizinmobiliaria.mx',
      PORTAL_URL: 'https://ruizinmobiliaria.mx',
      DATABASE_URL: 'postgres://ruiz:clave@db:5432/ruiz',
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
      BACKUP_EXPORT_PASSPHRASE: 'FrasePortatilSegura2026!',
    }

    expect(mod.evaluarEntornoProduccion(envSuperusuario, { estricto: true }).find((h) => h.codigo === 'db_rol_minimo')?.estado).toBe(
      'FALLO',
    )
    expect(mod.evaluarEntornoProduccion(envSuperusuario, { estricto: false }).find((h) => h.codigo === 'db_rol_minimo')?.estado).toBe(
      'AVISO',
    )

    expect(
      mod.evaluarPrivilegiosRolConsultados(
        { usuario: 'ruiz', esSuperusuario: true, puedeCrearBd: true, puedeCrearRoles: true, evadeRls: true, esDuenoBd: true },
        { estricto: true },
      ).estado,
    ).toBe('FALLO')
    expect(
      mod.evaluarPrivilegiosRolConsultados(
        { usuario: 'ruiz_app', esSuperusuario: false, puedeCrearBd: false, puedeCrearRoles: false, evadeRls: false, esDuenoBd: false },
        { estricto: true },
      ).estado,
    ).toBe('OK')

    const compose = await readFile(path.join(RAIZ, 'docker-compose.prod.yml'), 'utf8')
    // migrate exige APP_DB_PASSWORD sin condicion opcional
    expect(compose).toContain('if [ -z "$$APP_DB_PASSWORD" ]')
    // admin y portal permiten archivo separado APP_ENV_FILE (con fallback .env o RUIZ_ENV_FILE) y blanquean credenciales privilegiadas
    expect(compose).toContain('${APP_ENV_FILE:-')
    expect((compose.match(/DATABASE_URL_MIGRACIONES:\s*""/g) ?? []).length).toBeGreaterThanOrEqual(2)
    expect((compose.match(/POSTGRES_PASSWORD:\s*""/g) ?? []).length).toBeGreaterThanOrEqual(2)
    // pgbouncer autentica ruiz_app con APP_DB_PASSWORD y espera a migrate
    expect(compose).toContain('DB_USER: ${APP_DB_USER:-ruiz_app}')
    expect(compose).toContain('DB_PASSWORD: ${APP_DB_PASSWORD:?')
  })

  it(
    '2. (F-14) hardening-roles-db.sql sobre PostgreSQL 17: ruiz_app ejecuta flujos legitimos y tiene bloqueados audit_log, consentimientos, pagos, DDL y tablas temporales',
    async () => {
      const urlBase = inject('urlBase')
      if (!urlBase) return

      const mod = (await import(pathToFileURL(path.join(RAIZ, 'scripts/verificar-pre-salida.mjs')).href)) as VerificadorP8B1Modulo
      const nombreBd = `ruiz_f14_${randomBytes(4).toString('hex')}`
      const appPass = `AppP8B1_${randomBytes(12).toString('hex')}`

      const uAdmin = new URL(urlBase)
      uAdmin.pathname = '/postgres'
      const uMigrador = new URL(urlBase)
      uMigrador.pathname = `/${nombreBd}`
      const migratorRole = decodeURIComponent(uMigrador.username || 'ruiz')
      const uApp = new URL(uMigrador.toString())
      uApp.username = 'ruiz_app'
      uApp.password = appPass

      const adminConn = crearDb(uAdmin.toString(), { max: 1 })
      let appConn: ReturnType<typeof crearDb> | null = null

      try {
        await adminConn.db.execute(sql.raw(`CREATE DATABASE "${nombreBd}"`))
        await migrar(uMigrador.toString())

        const sqlHardening = await readFile(path.join(RAIZ, 'scripts/hardening-roles-db.sql'), 'utf8')
        aplicarSqlHardening(uMigrador.toString(), sqlHardening, appPass, migratorRole)

        // Verificacion en vivo del rol en prod:check
        const resSuper = await mod.verificarPrivilegiosRolDbEnVivo(uMigrador.toString(), { estricto: true })
        expect(resSuper.estado).toBe('FALLO')
        expect(resSuper.codigo).toBe('db_rol_privilegiado')

        const resApp = await mod.verificarPrivilegiosRolDbEnVivo(uApp.toString(), { estricto: true })
        expect(resApp.estado).toBe('OK')
        expect(resApp.codigo).toBe('db_rol_privilegiado')

        // Conectado como ruiz_app: flujos operativos normales y purga efimera deben funcionar
        appConn = crearDb(uApp.toString(), { max: 3 })
        const admin = await crearStaffDePrueba(appConn.db, 'admin')
        const des = await crearDesarrolloDePrueba(appConn.db, admin, { clave: 'F14', nombre: 'Desarrollo Minimo Privilegio' })
        const lote = await crearLoteDePrueba(appConn.db, admin, des.id, { manzana: 'B', numero: '1' })
        const cli = await crearCliente(contexto(appConn.db, admin), {
          nombre: 'Carlos',
          apellidoPaterno: 'Minimo',
          curp: 'MICC900202HDFRSL01',
          rfc: 'MICC900202AB1',
          email: 'carlos.f14@prueba.invalid',
        })
        const venta = await apartarLote(contexto(appConn.db, admin), { loteId: lote.id, clienteId: cli.id })
        await registrarPagoCaja(contexto(appConn.db, admin), { ventaId: venta.id, monto: '2,000.00', formaPago: 'efectivo' })

        // Insertar un limite expirado y verificar DELETE permitido en tablas efimeras via purgarRegistrosExpirados
        await appConn.db.insert(esquema.limitesPeticiones).values({
          id: 'lim-expirado-f14',
          key: 'f14:test',
          count: 1,
          lastRequest: AHORA.getTime() - 2 * 86_400_000,
        })
        const purga = await purgarRegistrosExpirados(contexto(appConn.db, { tipo: 'sistema', proceso: 'cron' }, AHORA))
        expect(purga.limitesEliminados).toBeGreaterThanOrEqual(1)

        // Mutaciones prohibidas como ruiz_app: todas deben rechazarse por PostgreSQL
        await expect(appConn.db.execute(sql.raw('DELETE FROM audit_log'))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw("UPDATE audit_log SET accion = 'tamper'"))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw('TRUNCATE audit_log'))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw('ALTER TABLE audit_log DISABLE TRIGGER ALL'))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw('DELETE FROM consentimientos'))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw('DELETE FROM pagos'))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw('CREATE TABLE public.tabla_intrusa (id int)'))).rejects.toThrow()
        await expect(appConn.db.execute(sql.raw('CREATE TEMP TABLE evasion_bitacora (id int)'))).rejects.toThrow()
      } finally {
        if (appConn) await appConn.cerrar().catch(() => {})
        await adminConn.db.execute(sql.raw(`DROP DATABASE IF EXISTS "${nombreBd}" WITH (FORCE)`)).catch(() => {})
        await adminConn.cerrar().catch(() => {})
      }
    },
    60_000,
  )

  it('3. (M-46 y M-47) Dockerfile y docker-compose.prod.yml fijan imagenes por digest, Dependabot cubre compose y release.yml publica artefactos', async () => {
    const dockerfile = await readFile(path.join(RAIZ, 'Dockerfile'), 'utf8')
    expect(dockerfile).toMatch(/FROM node:24-bookworm-slim@sha256:[0-9a-f]{64} AS base/)

    const compose = await readFile(path.join(RAIZ, 'docker-compose.prod.yml'), 'utf8')
    expect(compose).toMatch(/image:\s*postgres:17@sha256:[0-9a-f]{64}/)
    expect(compose).toMatch(/image:\s*caddy:2-alpine@sha256:[0-9a-f]{64}/)
    expect(compose).toMatch(/cgr\.dev\/chainguard\/minio:latest@sha256:[0-9a-f]{64}/)
    expect(compose).toMatch(/image:\s*edoburu\/pgbouncer:v1\.23\.1-p3@sha256:[0-9a-f]{64}/)
    expect(compose).toContain('RUIZ_MIGRATOR_IMAGE')
    expect(compose).toContain('RUIZ_APP_IMAGE')

    const dependabot = await readFile(path.join(RAIZ, '.github/dependabot.yml'), 'utf8')
    expect(dependabot).toContain('package-ecosystem: "docker-compose"')

    const releaseYml = await readFile(path.join(RAIZ, '.github/workflows/release.yml'), 'utf8')
    expect(releaseYml).toContain('packages: write')
    expect(releaseYml).toContain('ghcr.io')
    expect(releaseYml).toContain('RepoDigests')
  })

  it('4. (M-48) deploy/endurecer-servidor-linux.sh prioriza 01-ruiz-hardening.conf, aplica UFW antes de recargar SSH y valida con sshd -T', async () => {
    const script = await readFile(path.join(RAIZ, 'deploy/endurecer-servidor-linux.sh'), 'utf8')
    expect(script).toContain('SSHD_DROPIN="/etc/ssh/sshd_config.d/01-ruiz-hardening.conf"')
    expect(script).toContain('sshd -T')
    expect(script).toContain('passwordauthentication no')
    expect(script).toContain('permitrootlogin no')

    const idxUfw = script.indexOf('ufw allow "${SSH_PORT}/tcp"')
    const idxReloadSsh = script.indexOf('systemctl reload ssh')
    expect(idxUfw).toBeGreaterThan(-1)
    expect(idxReloadSsh).toBeGreaterThan(idxUfw)
  })
})
