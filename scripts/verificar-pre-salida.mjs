/* global Buffer, console, process */

/**
 * @module scripts/verificar-pre-salida
 * Verificador automático de preparación y ciberseguridad pre-salida a producción (`pnpm prod:check`).
 * Valida variables de entorno (sin imprimir jamás valores secretos), endurecimiento de Caddyfile,
 * docker-compose.prod.yml, .gitignore, permisos de .env en Linux y firma HMAC del último respaldo.
 */

import { spawnSync } from 'node:child_process'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LLAVE_CIFRADO_DEMO = 'cnVpei1kZW1vLWxvY2FsLWNpcGhlci1rZXktMDAwMDE='
const LLAVE_HMAC_DEMO = 'cnVpei1kZW1vLWxvY2FsLWhtYWMta2V5LTAwMDAwMDI='
const QUENTLI_KEYS_NO_PROD = new Set([
  'llave-ficticia-mock-local',
  'llave-ficticia-e2e-local',
  'llave-ficticia-ci',
])
const QUENTLI_SECRETS_NO_PROD = new Set([
  'secreto-webhook-ficticio-local-1234',
  'secreto-webhook-e2e-local-1234',
  'secreto-webhook-ci-ficticio-1234',
])

function esBase64De32Bytes(valor) {
  return typeof valor === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(valor) && Buffer.from(valor, 'base64').length === 32
}

function esHostLocalUrl(urlStr) {
  try {
    const { hostname } = new globalThis.URL(urlStr)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname.endsWith('.localhost')
  } catch {
    return false
  }
}

/** Dominio reservado `.invalid` (RFC 2606): los instaladores lo usan para que no salga ninguna petición. */
function esUrlReservadaInvalida(urlStr) {
  try {
    const { hostname } = new globalThis.URL(urlStr)
    return hostname === 'invalid' || hostname.endsWith('.invalid')
  } catch {
    return false
  }
}

/**
 * Evalúa las reglas de seguridad de entorno sin incluir jamás valores secretos en los hallazgos.
 */
export function evaluarEntornoProduccion(envMap, { estricto = false } = {}) {
  const hallazgos = []
  const agregar = (estado, codigo, mensaje) => hallazgos.push({ estado, codigo, mensaje })
  const nivelProd = estricto ? 'FALLO' : 'AVISO'

  const nodeEnv = (envMap.NODE_ENV ?? '').trim()
  if (nodeEnv === 'production') {
    agregar('OK', 'node_env', 'NODE_ENV=production activo.')
  } else {
    agregar(nivelProd, 'node_env', `NODE_ENV es "${nodeEnv || 'vacío'}"; en producción debe ser "production".`)
  }

  // Orígenes separados HTTPS
  const adminUrl = (envMap.ADMIN_URL ?? '').trim()
  const portalUrl = (envMap.PORTAL_URL ?? '').trim()
  try {
    const uAdmin = new globalThis.URL(adminUrl)
    const uPortal = new globalThis.URL(portalUrl)
    if (uAdmin.origin === uPortal.origin) {
      agregar('FALLO', 'origenes_iguales', 'ADMIN_URL y PORTAL_URL comparten origen; deben ser distintos para aislar cookies.')
    } else if (uAdmin.protocol !== 'https:' || uPortal.protocol !== 'https:' || esHostLocalUrl(adminUrl) || esHostLocalUrl(portalUrl)) {
      agregar(nivelProd, 'origenes_https', 'ADMIN_URL y PORTAL_URL usan HTTP o host local; en producción ambos deben ser HTTPS públicos distintos.')
    } else {
      agregar('OK', 'origenes_https', 'ADMIN_URL y PORTAL_URL son orígenes HTTPS distintos.')
    }
  } catch {
    agregar('FALLO', 'origenes_invalidos', 'ADMIN_URL o PORTAL_URL faltan o no son URLs válidas.')
  }

  // Llaves criptográficas PII y HMAC
  const llavesRaw = (envMap.LLAVES_CIFRADO ?? '').trim()
  const pares = llavesRaw
    ? llavesRaw.split(',').map((p) => p.trim().split(':'))
    : []
  const llavesValidas =
    pares.length > 0 &&
    pares.every(([v, k]) => /^v\d+$/.test(v ?? '') && esBase64De32Bytes(k)) &&
    new Set(pares.map(([v]) => v)).size === pares.length
  const contieneLlaveDemo = pares.some(([, k]) => k === LLAVE_CIFRADO_DEMO)

  if (!llavesValidas) {
    agregar('FALLO', 'llaves_cifrado', 'LLAVES_CIFRADO falta o no cumple formato v1:<32-bytes-base64>.')
  } else if (contieneLlaveDemo) {
    agregar('FALLO', 'llaves_cifrado_demo', 'LLAVES_CIFRADO contiene la llave demo de .env.example; genera una llave única con pnpm setup:env.')
  } else {
    agregar('OK', 'llaves_cifrado', `LLAVES_CIFRADO válida (${pares.length} versión(es), sin llave demo).`)
  }

  const llaveHmac = (envMap.LLAVE_HMAC ?? '').trim()
  if (!esBase64De32Bytes(llaveHmac)) {
    agregar('FALLO', 'llave_hmac', 'LLAVE_HMAC falta o no mide 32 bytes en base64.')
  } else if (llaveHmac === LLAVE_HMAC_DEMO) {
    agregar('FALLO', 'llave_hmac_demo', 'LLAVE_HMAC usa el valor demo de .env.example; debe ser exclusiva del entorno.')
  } else if (pares.some(([, k]) => k === llaveHmac)) {
    agregar('FALLO', 'llave_hmac_reutilizada', 'LLAVE_HMAC no debe coincidir con ninguna llave de LLAVES_CIFRADO.')
  } else {
    agregar('OK', 'llave_hmac', 'LLAVE_HMAC válida e independiente de LLAVES_CIFRADO.')
  }

  // Secretos de sesión y cron
  const authSecret = (envMap.BETTER_AUTH_SECRET ?? '').trim()
  const cronSecret = (envMap.CRON_SECRET ?? '').trim()
  if (authSecret.length < 32 || authSecret.includes('cambia-esto')) {
    agregar('FALLO', 'better_auth_secret', 'BETTER_AUTH_SECRET es demasiado corto o conserva placeholder de ejemplo.')
  } else {
    agregar('OK', 'better_auth_secret', 'BETTER_AUTH_SECRET válido (>= 32 caracteres).')
  }

  if (cronSecret.length < 32 || cronSecret.includes('genera-un-secreto')) {
    agregar('FALLO', 'cron_secret', 'CRON_SECRET es demasiado corto o conserva placeholder de ejemplo.')
  } else if (cronSecret === authSecret) {
    agregar('FALLO', 'cron_secret_duplicado', 'CRON_SECRET debe ser distinto de BETTER_AUTH_SECRET.')
  } else {
    agregar('OK', 'cron_secret', 'CRON_SECRET válido e independiente.')
  }

  // Quentli
  const qUrl = (envMap.QUENTLI_API_URL ?? '').trim()
  const qKey = (envMap.QUENTLI_API_KEY ?? '').trim()
  const qWebhook = (envMap.QUENTLI_WEBHOOK_SECRET ?? '').trim()
  if (!qUrl || !qKey || qWebhook.length < 16) {
    agregar(nivelProd, 'quentli_incompleto', 'Faltan variables de Quentli (QUENTLI_API_URL, QUENTLI_API_KEY o QUENTLI_WEBHOOK_SECRET >= 16).')
  } else if (esHostLocalUrl(qUrl) || QUENTLI_KEYS_NO_PROD.has(qKey) || QUENTLI_SECRETS_NO_PROD.has(qWebhook)) {
    agregar(nivelProd, 'quentli_mock', 'Quentli apunta al simulador o usa credenciales ficticias (requiere credenciales reales en producción).')
  } else if (esUrlReservadaInvalida(qUrl) || /^PENDIENTE/i.test(qKey)) {
    // Valores provisionales de iniciar.ps1 y deploy/ubuntu/instalar.sh mientras no hay cuenta productiva.
    agregar(nivelProd, 'quentli_pendiente', 'Quentli sigue con los valores provisionales del instalador: los pagos en línea no funcionan hasta capturar las credenciales productivas.')
  } else {
    agregar('OK', 'quentli', 'Credenciales de Quentli configuradas fuera de valores mock/demo.')
  }

  // Correo transaccional (preferencia SMTP propio)
  const smtpHost = (envMap.SMTP_HOST ?? '').trim()
  const resendKey = (envMap.RESEND_API_KEY ?? '').trim()
  const allowConsole = (envMap.ALLOW_CONSOLE_EMAIL ?? '').trim() === 'true'
  if (allowConsole) {
    agregar(nivelProd, 'correo_consola', 'ALLOW_CONSOLE_EMAIL=true está activo; desactívalo en producción.')
  } else if (smtpHost) {
    agregar('OK', 'correo_smtp', 'Correo transaccional configurado por SMTP propio (sin SaaS de terceros).')
  } else if (resendKey) {
    agregar('OK', 'correo_resend', 'Correo transaccional configurado vía Resend (considera SMTP_HOST propio para cero terceros).')
  } else {
    agregar(nivelProd, 'correo_faltante', 'No hay transporte de correo configurado (define SMTP_HOST propio o RESEND_API_KEY).')
  }

  // Almacenamiento local / S3 y respaldo cifrado portátil
  const storageProvider = (envMap.STORAGE_PROVIDER ?? 'local').trim().toLowerCase()
  const storageUrlSecret = (envMap.STORAGE_URL_SECRET ?? '').trim()
  if (storageProvider === 'local') {
    if (storageUrlSecret.length >= 32) {
      agregar('OK', 'storage_local', 'Almacenamiento local privado con STORAGE_URL_SECRET dedicado (>= 32 caracteres).')
    } else {
      agregar(nivelProd, 'storage_url_secret', 'Define STORAGE_URL_SECRET dedicado (>= 32 caracteres) para firmar descargas locales.')
    }
  } else if (storageProvider === 's3') {
    const faltantesS3 = [
      'STORAGE_S3_ENDPOINT',
      'STORAGE_S3_REGION',
      'STORAGE_S3_BUCKET',
      'STORAGE_S3_ACCESS_KEY_ID',
      'STORAGE_S3_SECRET_ACCESS_KEY',
    ].filter((k) => !(envMap[k] ?? '').trim())
    if (faltantesS3.length > 0) {
      agregar(
        'FALLO',
        'storage_s3_incompleto',
        `STORAGE_PROVIDER=s3 incompleto para operación y respaldo de objetos (M-49); faltan: ${faltantesS3.join(', ')}.`,
      )
    } else {
      agregar('OK', 'storage_s3', 'Almacenamiento S3/MinIO configurado con las 5 credenciales requeridas para operación y respaldo.')
    }
  } else {
    agregar('FALLO', 'storage_invalido', `STORAGE_PROVIDER inválido: "${storageProvider}".`)
  }

  // Rol mínimo privilegio en PostgreSQL (obligatorio en producción según F-14)
  const dbUrl = (envMap.DATABASE_URL ?? '').trim()
  const dbMigUrl = (envMap.DATABASE_URL_MIGRACIONES ?? '').trim()
  const appDbPass = (envMap.APP_DB_PASSWORD ?? '').trim()
  let dbUser = ''
  let migUser = ''
  try {
    dbUser = decodeURIComponent(new globalThis.URL(dbUrl).username || '')
  } catch {
    // URL inválida se reporta abajo
  }
  if (dbMigUrl) {
    try {
      migUser = decodeURIComponent(new globalThis.URL(dbMigUrl).username || '')
    } catch {
      // URL inválida de migraciones se trata como separación incompleta
    }
  }
  if (!/^postgres(ql)?:\/\//.test(dbUrl)) {
    agregar('FALLO', 'database_url', 'DATABASE_URL falta o no es una URL de PostgreSQL válida.')
  } else if (dbUser === 'ruiz_app' && (dbMigUrl.length > 0 || appDbPass.length > 0) && migUser !== 'ruiz_app') {
    agregar('OK', 'db_rol_minimo', 'Separación de roles PostgreSQL activa (runtime usa ruiz_app con mínimo privilegio).')
  } else {
    agregar(
      nivelProd,
      'db_rol_minimo',
      'DATABASE_URL no usa el rol de mínimo privilegio ruiz_app con separación de migraciones (F-14); en producción define APP_DB_PASSWORD, DATABASE_URL_MIGRACIONES y DATABASE_URL con ruiz_app.',
    )
  }

  // Exportación portátil cifrada (obligatoria en producción según decisión D9: sin PITR, RPO <= 24 h)
  const autoExport = (envMap.BACKUP_AUTO_EXPORT ?? 'true').trim().toLowerCase()
  if (autoExport === 'false') {
    agregar(
      nivelProd,
      'backup_export_desactivado',
      'BACKUP_AUTO_EXPORT=false desactiva la exportación cifrada diaria; por política D9 (sin PITR, RPO <= 24 h) debe mantenerse activa en producción.',
    )
  }

  const passExport = (envMap.BACKUP_EXPORT_PASSPHRASE ?? '').trim()
  const passExportFile = (envMap.BACKUP_EXPORT_PASSPHRASE_FILE ?? '').trim()
  if (passExport.length >= 16 || passExportFile.length > 0) {
    agregar('OK', 'backup_export_passphrase', 'Frase de paso para respaldos portátiles cifrados (.ruizbackup.enc) configurada.')
  } else {
    agregar(
      nivelProd,
      'backup_export_passphrase',
      'BACKUP_EXPORT_PASSPHRASE no definida; en producción es obligatoria (>= 16 chars o BACKUP_EXPORT_PASSPHRASE_FILE) para exportar paquetes .ruizbackup.enc fuera del servidor (D9).',
    )
  }

  return hallazgos
}

export function evaluarGitignore(contenido) {
  const lineas = new Set(
    contenido
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#')),
  )
  const requeridos = ['.env', '.env.*', '.env.bak-*', '.storage', '.backups', 'e2e/.estado', '*.ruizbackup.enc']
  const faltantes = requeridos.filter((r) => !lineas.has(r))
  if (faltantes.length > 0) {
    return [{ estado: 'FALLO', codigo: 'gitignore', mensaje: `.gitignore no excluye: ${faltantes.join(', ')}` }]
  }
  return [{ estado: 'OK', codigo: 'gitignore', mensaje: '.gitignore protege .env, .storage, .backups, e2e/.estado y *.ruizbackup.enc.' }]
}

export function evaluarCaddyfile(contenido) {
  const faltantes = []
  if (!contenido.includes('@cron path /api/cron/*') || !contenido.includes('respond @cron 403')) {
    faltantes.push('bloqueo externo /api/cron/*')
  }
  if ((contenido.match(/header_up -CF-Connecting-IP/g) ?? []).length < 2) {
    faltantes.push('limpieza -CF-Connecting-IP en ambos bloques')
  }
  if ((contenido.match(/header_up X-Forwarded-For \{remote_host\}/g) ?? []).length < 2) {
    faltantes.push('sobrescritura X-Forwarded-For {remote_host}')
  }
  if (!contenido.includes('request>headers>Authorization delete') || !contenido.includes('replace token REDACTED')) {
    faltantes.push('redacción de secretos/tokens en logs')
  }
  if (faltantes.length > 0) {
    return [{ estado: 'FALLO', codigo: 'caddyfile', mensaje: `deploy/Caddyfile incompleto: falta ${faltantes.join(', ')}.` }]
  }
  return [{ estado: 'OK', codigo: 'caddyfile', mensaje: 'deploy/Caddyfile bloquea /api/cron/*, limpia cabeceras IP y redacta secretos en logs.' }]
}

export function evaluarDockerComposeProd(contenido) {
  const faltantes = []
  for (const token of [
    'no-new-privileges:true',
    'cap_drop:',
    'driver: json-file',
    '127.0.0.1:${ADMIN_PORT:-3000}:3000',
    '127.0.0.1:${PORTAL_PORT:-3001}:3001',
    'scripts/hardening-roles-db.sql',
    'password_encryption=scram-sha-256',
    'statement_timeout=30000',
  ]) {
    if (!contenido.includes(token)) faltantes.push(token)
  }
  if (faltantes.length > 0) {
    return [{ estado: 'FALLO', codigo: 'compose_prod', mensaje: `docker-compose.prod.yml carece de: ${faltantes.join(', ')}.` }]
  }
  return [{ estado: 'OK', codigo: 'compose_prod', mensaje: 'docker-compose.prod.yml aplica aislamiento loopback, rotación de logs, mínimo privilegio y hardening SQL.' }]
}

async function evaluarRespaldoLocal(raiz, envMap) {
  const dirBackups = path.resolve(raiz, envMap.BACKUP_DIR || '.backups')
  const llaveHmac = (envMap.LLAVE_HMAC ?? '').trim()
  if (!existsSync(dirBackups)) {
    return [{ estado: 'AVISO', codigo: 'respaldo_local', mensaje: 'Aún no existe carpeta de respaldos (.backups); ejecuta pnpm backup:run -- --verificar.' }]
  }
  const subdirs = (await readdir(dirBackups, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && d.name.startsWith('respaldo-'))
    .map((d) => d.name)
    .sort()
  const ultimo = subdirs.at(-1)
  if (!ultimo) {
    return [{ estado: 'AVISO', codigo: 'respaldo_local', mensaje: 'No hay carpetas respaldo-* en .backups; ejecuta pnpm backup:run -- --verificar.' }]
  }
  const rutaManifiesto = path.join(dirBackups, ultimo, 'manifiesto-integridad.json')
  if (!existsSync(rutaManifiesto)) {
    return [{ estado: 'FALLO', codigo: 'respaldo_local', mensaje: `El respaldo más reciente (${ultimo}) no tiene manifiesto-integridad.json.` }]
  }
  if (!esBase64De32Bytes(llaveHmac)) {
    return [{ estado: 'AVISO', codigo: 'respaldo_local', mensaje: `Último respaldo encontrado (${ultimo}), pero falta LLAVE_HMAC válida para verificar firma.` }]
  }
  try {
    const json = JSON.parse(await readFile(rutaManifiesto, 'utf8'))
    const esperada = Buffer.from(
      createHmac('sha256', Buffer.from(llaveHmac, 'base64')).update(JSON.stringify(json.cuerpo), 'utf8').digest('hex'),
      'hex',
    )
    const recibida = Buffer.from(String(json.hmacSha256 ?? '').toLowerCase(), 'hex')
    if (esperada.length === recibida.length && timingSafeEqual(esperada, recibida)) {
      return [{ estado: 'OK', codigo: 'respaldo_local', mensaje: `Último respaldo verificado por firma HMAC-SHA256 (${ultimo}).` }]
    }
    return [{ estado: 'FALLO', codigo: 'respaldo_local', mensaje: `Firma HMAC inválida en el último respaldo (${ultimo}).` }]
  } catch {
    return [{ estado: 'FALLO', codigo: 'respaldo_local', mensaje: `No se pudo leer o validar el manifiesto de ${ultimo}.` }]
  }
}

async function evaluarPermisosEnvPosix(raiz, { estricto }) {
  if (process.platform === 'win32') return []
  const rutaEnv = path.join(raiz, '.env')
  if (!existsSync(rutaEnv)) return []
  const st = await stat(rutaEnv)
  const modo = st.mode & 0o777
  if ((modo & 0o077) !== 0) {
    return [
      {
        estado: estricto ? 'FALLO' : 'AVISO',
        codigo: 'permisos_env',
        mensaje: `Permisos de .env son 0${modo.toString(8)}; en servidor Linux deben ser 0600 (chmod 600 .env).`,
      },
    ]
  }
  return [{ estado: 'OK', codigo: 'permisos_env', mensaje: 'Permisos POSIX de .env restringidos a 0600.' }]
}

/**
 * Evalúa la fila de privilegios reales devuelta por PostgreSQL (`pg_roles` + `pg_database`)
 * para garantizar en vivo que `DATABASE_URL` no corra como superusuario ni propietario (F-14).
 */
export function evaluarPrivilegiosRolConsultados(fila, { estricto = false } = {}) {
  const nivel = estricto ? 'FALLO' : 'AVISO'
  const riesgos = []
  if (fila.esSuperusuario) riesgos.push('SUPERUSER')
  if (fila.esDuenoBd) riesgos.push('propietario de la base')
  if (fila.puedeCrearRoles) riesgos.push('CREATEROLE')
  if (fila.puedeCrearBd) riesgos.push('CREATEDB')
  if (fila.evadeRls) riesgos.push('BYPASSRLS')

  if (riesgos.length > 0) {
    return {
      estado: nivel,
      codigo: 'db_rol_privilegiado',
      mensaje: `El rol conectado "${fila.usuario}" posee privilegios elevados (${riesgos.join(', ')}); en producción la app debe conectarse como ruiz_app sin privilegios de dueño ni superusuario (F-14).`,
    }
  }
  return {
    estado: 'OK',
    codigo: 'db_rol_privilegiado',
    mensaje: `Rol activo "${fila.usuario}" verificado en vivo sin privilegios de superusuario ni propietario.`,
  }
}

function consultarPrivilegiosRolPsql(databaseUrl) {
  const consulta =
    'SELECT r.rolname, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls, (pg_catalog.pg_get_userbyid(d.datdba) = r.rolname) FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_database d WHERE r.rolname = current_user AND d.datname = current_database();'
  const argsPsql = ['-v', 'ON_ERROR_STOP=1', '-tA', '-F', '|', '-c', consulta]
  const directo = spawnSync('psql', [databaseUrl, ...argsPsql], { encoding: 'utf8', timeout: 10_000 })
  let salida
  if (!directo.error && directo.status === 0) {
    salida = directo.stdout ?? ''
  } else if (directo.error && directo.error.code === 'ENOENT' && esHostLocalUrl(databaseUrl)) {
    const parsed = new globalThis.URL(databaseUrl)
    const dbName = parsed.pathname.replace(/^\/+/, '') || 'ruiz'
    const dbUser = decodeURIComponent(parsed.username || 'ruiz')
    const dbPass = decodeURIComponent(parsed.password || '')
    const viaDocker = spawnSync(
      'docker',
      ['compose', 'exec', '-T', '-e', 'PGPASSWORD', 'db', 'psql', '-U', dbUser, '-d', dbName, ...argsPsql],
      { env: { ...process.env, PGPASSWORD: dbPass }, encoding: 'utf8', timeout: 10_000 },
    )
    if (viaDocker.error) throw viaDocker.error
    if (viaDocker.status !== 0) throw new Error((viaDocker.stderr ?? '').trim() || `psql devolvió código ${viaDocker.status}`)
    salida = viaDocker.stdout ?? ''
  } else {
    throw directo.error ?? new Error((directo.stderr ?? '').trim() || `psql devolvió código ${directo.status}`)
  }

  const linea = salida
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.includes('|'))
  if (!linea) {
    throw new Error('La consulta de privilegios en PostgreSQL no devolvió filas.')
  }
  const [usuario, sup, cdb, crl, brls, dueno] = linea.split('|')
  return {
    usuario: usuario ?? '',
    esSuperusuario: sup === 't',
    puedeCrearBd: cdb === 't',
    puedeCrearRoles: crl === 't',
    evadeRls: brls === 't',
    esDuenoBd: dueno === 't',
  }
}

export async function verificarPrivilegiosRolDbEnVivo(databaseUrl, { estricto = false, ejecutarConsulta } = {}) {
  const nivel = estricto ? 'FALLO' : 'AVISO'
  try {
    const fila = ejecutarConsulta ? await ejecutarConsulta(databaseUrl) : consultarPrivilegiosRolPsql(databaseUrl)
    return evaluarPrivilegiosRolConsultados(fila, { estricto })
  } catch (err) {
    return {
      estado: nivel,
      codigo: 'db_rol_privilegiado',
      mensaje: `No se pudo verificar en vivo los privilegios del rol de DATABASE_URL: ${err instanceof Error ? err.message.slice(0, 160) : 'error de conexión'}.`,
    }
  }
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--')
  if (args.includes('--ayuda') || args.includes('-h')) {
    console.log([
      'Uso: pnpm prod:check [-- --estricto] [--verificar-db] [--json]',
      '',
      'Opciones:',
      '  --estricto      Exige cumplimiento completo de producción (HTTPS, credenciales reales, ruiz_app en vivo, exportación D9, sin correo consola, chmod 600).',
      '  --verificar-db  Consulta en vivo rolsuper/propietario de DATABASE_URL en PostgreSQL (automático con --estricto).',
      '  --json          Emite el reporte en formato JSON estructurado (sin valores secretos).',
    ].join('\n'))
    return
  }

  const estricto = args.includes('--estricto')
  const verificarDb = estricto || args.includes('--verificar-db')
  const comoJson = args.includes('--json')
  const raiz = process.cwd()

  const hallazgos = [
    ...evaluarEntornoProduccion(process.env, { estricto }),
    ...evaluarGitignore(await readFile(path.join(raiz, '.gitignore'), 'utf8')),
    ...evaluarCaddyfile(await readFile(path.join(raiz, 'deploy/Caddyfile'), 'utf8')),
    ...evaluarDockerComposeProd(await readFile(path.join(raiz, 'docker-compose.prod.yml'), 'utf8')),
    ...(await evaluarPermisosEnvPosix(raiz, { estricto })),
    ...(await evaluarRespaldoLocal(raiz, process.env)),
    ...(verificarDb && /^postgres(ql)?:\/\//.test((process.env.DATABASE_URL ?? '').trim())
      ? [await verificarPrivilegiosRolDbEnVivo(process.env.DATABASE_URL.trim(), { estricto })]
      : []),
  ]

  const fallos = hallazgos.filter((h) => h.estado === 'FALLO')
  const avisos = hallazgos.filter((h) => h.estado === 'AVISO')
  const ok = fallos.length === 0

  if (comoJson) {
    console.log(JSON.stringify({ ok, estricto, resumen: { ok: hallazgos.length - fallos.length - avisos.length, avisos: avisos.length, fallos: fallos.length }, hallazgos }, null, 2))
  } else {
    console.log(`=== Verificación pre-salida ruiz-v2 (modo: ${estricto ? 'ESTRICTO PRODUCCIÓN' : 'PRE-VUELO'}) ===`)
    for (const h of hallazgos) {
      const icono = h.estado === 'OK' ? '[OK]   ' : h.estado === 'AVISO' ? '[AVISO]' : '[FALLO]'
      console.log(`${icono} ${h.codigo}: ${h.mensaje}`)
    }
    console.log(`Resumen: ${hallazgos.length - fallos.length - avisos.length} OK · ${avisos.length} avisos · ${fallos.length} fallos`)
  }

  if (!ok) {
    process.exitCode = 1
  }
}

const esEntradaCli =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (esEntradaCli) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
