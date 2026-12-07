/**
 * @module @ruiz/config/env
 * Validación estricta *fail-fast* de variables de entorno del servidor mediante Zod.
 * Garantiza que en producción existan credenciales reales de pasarela, correo,
 * almacenamiento privado y orígenes separados para Portal y Admin sin filtrar secretos (N-02).
 */
import { z } from 'zod'

const LLAVE_CIFRADO_DEMO = 'cnVpei1kZW1vLWxvY2FsLWNpcGhlci1rZXktMDAwMDE='
const LLAVE_HMAC_DEMO = 'cnVpei1kZW1vLWxvY2FsLWhtYWMta2V5LTAwMDAwMDI='

const llave32 = (nombre: string) =>
  z.string().refine((v) => /^[A-Za-z0-9+/]{43}=$/.test(v) && Buffer.from(v, 'base64').length === 32, `${nombre} debe ser una llave de 32 bytes en base64 (openssl rand -base64 32)`)

const opcionalVacio = <T extends z.ZodTypeAny>(esquema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), esquema.optional())

/**
 * Variables de entorno del servidor, validadas al arrancar.
 * Si falta una obligatoria, la app no arranca (mejor que fallar a media operación).
 */
const EsquemaEnv = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'DATABASE_URL debe ser una URL de Postgres'),
    DB_PREPARE: opcionalVacio(z.enum(['true', 'false'])),
    DB_MAX_CONNECTIONS: opcionalVacio(z.coerce.number().int().min(1).max(100)),
    BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET debe tener al menos 32 caracteres'),
    ADMIN_URL: z.url(),
    PORTAL_URL: z.url(),
    LOG_LEVEL: opcionalVacio(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])),
    TRUST_CLOUDFLARE: opcionalVacio(z.enum(['true', 'false'])),
    /**
     * Llaves de cifrado de datos restringidos (CURP, RFC, clave de elector), por versión:
     * `v1:<base64>,v2:<base64>`. Se cifra con la ÚLTIMA; las anteriores solo descifran.
     * Para rotar: agrega una versión al final, vuelve a cifrar y luego retira la vieja.
     */
    LLAVES_CIFRADO: z
      .string()
      .transform((v) => v.split(',').map((par) => par.trim().split(':') as [string, string]))
      .refine((pares) => pares.length > 0 && pares.every(([version, llave]) => /^v\d+$/.test(version ?? '') && llave32('').safeParse(llave).success), 'LLAVES_CIFRADO debe tener la forma v1:<llave de 32 bytes en base64>[,v2:…]')
      .refine((pares) => new Set(pares.map(([v]) => v)).size === pares.length, 'LLAVES_CIFRADO repite una versión'),
    /** Llave del índice de búsqueda (HMAC) de CURP y RFC. Distinta de las de cifrado. No se rota sin recalcular los índices. */
    LLAVE_HMAC: llave32('LLAVE_HMAC'),
    /** Secreto de las rutas /api/cron/*. */
    CRON_SECRET: z.string().min(32, 'CRON_SECRET debe tener al menos 32 caracteres'),

    /** Quentli: sin valores por defecto para no apuntar al entorno demo por accidente en producción. */
    QUENTLI_API_URL: opcionalVacio(z.url()),
    QUENTLI_API_KEY: opcionalVacio(z.string().min(1)),
    QUENTLI_WEBHOOK_SECRET: opcionalVacio(z.string().min(16, 'QUENTLI_WEBHOOK_SECRET debe medir al menos 16 caracteres')),

    /** Correo transaccional y alertas operativas (F-26): Resend, SMTP o consola en local. */
    EMAIL_FROM: z.string().trim().min(3).default('Ruiz Inmobiliaria <no-responder@ruiz.local>'),
    EMAIL_SOPORTE: opcionalVacio(z.email()),
    ALERTA_EMAIL: opcionalVacio(z.email()),
    HEARTBEAT_SECRET: opcionalVacio(z.string().min(16, 'HEARTBEAT_SECRET debe medir al menos 16 caracteres')),
    ALLOW_CONSOLE_EMAIL: opcionalVacio(z.enum(['true', 'false'])),
    RESEND_API_KEY: opcionalVacio(z.string().min(1)),
    SMTP_HOST: opcionalVacio(z.string().min(1)),
    SMTP_PORT: opcionalVacio(z.coerce.number().int().positive()),
    SMTP_USER: opcionalVacio(z.string().min(1)),
    SMTP_PASS: opcionalVacio(z.string().min(1)),
    SMTP_SECURE: opcionalVacio(z.enum(['true', 'false'])),

    /** Almacenamiento privado de documentos y contratos y carpeta de respaldos. */
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    /** Relativa a la raíz del monorepo (el admin y el portal comparten la carpeta) o absoluta. */
    STORAGE_LOCAL_DIR: z.string().trim().min(1).default('.storage'),
    BACKUP_DIR: z.string().trim().min(1).default('.backups'),
    STORAGE_ENCRYPT_AT_REST: opcionalVacio(z.enum(['true', 'false'])),
    STORAGE_URL_SECRET: opcionalVacio(z.string().min(32)),
    STORAGE_S3_ENDPOINT: opcionalVacio(z.url()),
    STORAGE_S3_REGION: opcionalVacio(z.string().min(1)),
    STORAGE_S3_BUCKET: opcionalVacio(z.string().min(1)),
    STORAGE_S3_ACCESS_KEY_ID: opcionalVacio(z.string().min(1)),
    STORAGE_S3_SECRET_ACCESS_KEY: opcionalVacio(z.string().min(1)),

    /** Privacidad y retención (pendiente de confirmar por el área legal si no se define). */
    AVISO_PRIVACIDAD_VERSION: z.string().trim().min(1).default('JU-FO-001 REV 1'),
    RETENCION_MESES_INACTIVIDAD: opcionalVacio(z.coerce.number().int().min(1).max(240)),

    /** Calibración opcional de umbrales anti-filtración para staff (acotados por seguridad). */
    ANTIFILTRACION_PII_POR_MIN: opcionalVacio(z.coerce.number().int().min(1).max(120)),
    ANTIFILTRACION_PII_POR_HORA: opcionalVacio(z.coerce.number().int().min(1).max(600)),
    ANTIFILTRACION_EXPORT_POR_15M: opcionalVacio(z.coerce.number().int().min(1).max(100)),
    ANTIFILTRACION_EXPORT_POR_HORA: opcionalVacio(z.coerce.number().int().min(1).max(250)),
  })
  .superRefine((d, ctx) => {
    if (
      d.ANTIFILTRACION_PII_POR_MIN !== undefined &&
      d.ANTIFILTRACION_PII_POR_HORA !== undefined &&
      d.ANTIFILTRACION_PII_POR_HORA < d.ANTIFILTRACION_PII_POR_MIN
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTIFILTRACION_PII_POR_HORA'],
        message: 'Debe ser mayor o igual que ANTIFILTRACION_PII_POR_MIN',
      })
    }
    if (
      d.ANTIFILTRACION_EXPORT_POR_15M !== undefined &&
      d.ANTIFILTRACION_EXPORT_POR_HORA !== undefined &&
      d.ANTIFILTRACION_EXPORT_POR_HORA < d.ANTIFILTRACION_EXPORT_POR_15M
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTIFILTRACION_EXPORT_POR_HORA'],
        message: 'Debe ser mayor o igual que ANTIFILTRACION_EXPORT_POR_15M',
      })
    }
    if (d.STORAGE_PROVIDER === 's3') {
      for (const k of ['STORAGE_S3_ENDPOINT', 'STORAGE_S3_REGION', 'STORAGE_S3_BUCKET', 'STORAGE_S3_ACCESS_KEY_ID', 'STORAGE_S3_SECRET_ACCESS_KEY'] as const) {
        if (!d[k]) ctx.addIssue({ code: 'custom', path: [k], message: 'Obligatoria cuando STORAGE_PROVIDER=s3' })
      }
    }

    if (d.SMTP_USER && !d.SMTP_PASS) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_PASS'], message: 'SMTP_USER y SMTP_PASS deben configurarse juntos' })
    } else if (!d.SMTP_USER && d.SMTP_PASS) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_USER'], message: 'SMTP_USER y SMTP_PASS deben configurarse juntos' })
    }

    if (d.NODE_ENV === 'production') {
      if (!d.QUENTLI_API_URL) ctx.addIssue({ code: 'custom', path: ['QUENTLI_API_URL'], message: 'Obligatoria en producción (sin default a demo)' })
      if (!d.QUENTLI_API_KEY) ctx.addIssue({ code: 'custom', path: ['QUENTLI_API_KEY'], message: 'Obligatoria en producción' })
      if (!d.QUENTLI_WEBHOOK_SECRET) ctx.addIssue({ code: 'custom', path: ['QUENTLI_WEBHOOK_SECRET'], message: 'Obligatoria en producción (PQ-17)' })

      if (d.LLAVES_CIFRADO.some(([, k]) => k === LLAVE_CIFRADO_DEMO)) {
        ctx.addIssue({ code: 'custom', path: ['LLAVES_CIFRADO'], message: 'No se permite la llave demo de .env.example en producción' })
      }
      if (d.LLAVE_HMAC === LLAVE_HMAC_DEMO) {
        ctx.addIssue({ code: 'custom', path: ['LLAVE_HMAC'], message: 'No se permite LLAVE_HMAC demo de .env.example en producción' })
      }
      if (d.BETTER_AUTH_SECRET.includes('cambia-esto')) {
        ctx.addIssue({ code: 'custom', path: ['BETTER_AUTH_SECRET'], message: 'No se permite placeholder demo en producción' })
      }
      if (d.CRON_SECRET.includes('genera-un-secreto')) {
        ctx.addIssue({ code: 'custom', path: ['CRON_SECRET'], message: 'No se permite placeholder demo en producción' })
      }
      if (d.QUENTLI_API_KEY === 'llave-ficticia-mock-local') {
        ctx.addIssue({ code: 'custom', path: ['QUENTLI_API_KEY'], message: 'No se permite credencial demo de mock local en producción' })
      }
      if (d.QUENTLI_WEBHOOK_SECRET === 'secreto-webhook-ficticio-local-1234') {
        ctx.addIssue({ code: 'custom', path: ['QUENTLI_WEBHOOK_SECRET'], message: 'No se permite secreto webhook demo de mock local en producción' })
      }
      if (!d.RESEND_API_KEY && !d.SMTP_HOST && d.ALLOW_CONSOLE_EMAIL !== 'true') {
        ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'Configura RESEND_API_KEY o SMTP_HOST en producción' })
      }
    }
  })

export type Env = z.infer<typeof EsquemaEnv>

export function leerEnv(fuente: Record<string, string | undefined> = process.env): Env {
  if (typeof (globalThis as { window?: unknown }).window !== 'undefined') {
    throw new Error('@ruiz/config/env solo puede ejecutarse en servidor.')
  }
  const r = EsquemaEnv.safeParse(fuente)
  if (!r.success) {
    // Solo nombres y motivos: nunca los valores.
    const detalle = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Variables de entorno inválidas — ${detalle}`)
  }
  if (r.data.NODE_ENV === 'production' && new URL(r.data.ADMIN_URL).origin === new URL(r.data.PORTAL_URL).origin) {
    throw new Error('ADMIN_URL y PORTAL_URL deben ser orígenes distintos en producción')
  }
  return r.data
}

let cache: Env | undefined
export function env(): Env {
  return (cache ??= leerEnv())
}
