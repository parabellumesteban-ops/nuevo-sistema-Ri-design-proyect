/**
 * @module @ruiz/operaciones/infra/alertas
 * Monitoreo operativo, sonda profunda (`/api/salud?profundo=1`) y alertas deduplicadas
 * por correo SMTP/Resend (`F-26` y `M-50`) sin dependencia de SaaS externos ni fuga de PII.
 */

import { existsSync } from 'node:fs'
import { readdir, readFile, statfs } from 'node:fs/promises'
import path from 'node:path'
import { type Db, esquema } from '@ruiz/db'
import { and, count, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm'
import type { ServicioCorreo } from './correo'
import { logger } from './logger'

export const UMBRAL_RESPALDO_ATRASADO_HORAS = 26
export const UMBRAL_EVENTO_ATORADO_MINUTOS = 15
export const UMBRAL_DISCO_ALERTA_PCT = 80
export const ENFRIAMIENTO_ALERTA_MS_DEFAULT = 6 * 3_600_000

export type CodigoAnomaliaOperativa =
  | 'error_runner_respaldo'
  | 'respaldo_atrasado'
  | 'job_con_error'
  | 'conciliacion_diferencias'
  | 'eventos_atorados'
  | 'cobros_en_revision'
  | 'disco_alto'

export interface EstadoDiscoRespaldos {
  usadoPct: number | null
  libreBytes: number | null
  alerta: boolean
}

export interface ErrorRunnerRespaldo {
  ocurridoAt: string
  etapa: string
  mensaje: string
}

export interface EstadoRespaldosLocal {
  presente: boolean
  carpeta: string | null
  generadoAt: string | null
  antiguedadHoras: number | null
  alDia: boolean
  ultimoErrorRunner: ErrorRunnerRespaldo | null
}

export interface DiagnosticoSaludProfunda {
  okSaludProfunda: boolean
  respaldo: EstadoRespaldosLocal
  jobs: {
    ultimoAt: string | null
    antiguedadMinutos: number | null
    erroresUltimas24h: number
  }
  disco: EstadoDiscoRespaldos
  eventosAtorados: number
  cobrosEnRevision: number
  conciliacionConDiferencias: boolean
  anomalias: { codigo: CodigoAnomaliaOperativa; detalle: string }[]
}

/** Mide porcentaje ocupado y bytes libres del volumen donde residen los respaldos (M-50). */
export async function medirEstadoDiscoRespaldos(directorio: string): Promise<EstadoDiscoRespaldos> {
  try {
    const objetivo = existsSync(/*turbopackIgnore: true*/ directorio) ? directorio : path.dirname(directorio)
    const info = await statfs(objetivo)
    const total = Number(info.blocks) * Number(info.bsize)
    const libre = Number(info.bavail) * Number(info.bsize)
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(libre)) {
      return { usadoPct: null, libreBytes: null, alerta: false }
    }
    const usadoPct = Math.round(((total - libre) / total) * 1000) / 10
    return {
      usadoPct,
      libreBytes: libre,
      alerta: usadoPct >= UMBRAL_DISCO_ALERTA_PCT,
    }
  } catch {
    return { usadoPct: null, libreBytes: null, alerta: false }
  }
}

function parsearTimestampCarpeta(nombre: string): number | null {
  const m = /^respaldo-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(nombre)
  if (!m) return null
  const ms = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`)
  return Number.isFinite(ms) ? ms : null
}

/** Revisa antigüedad del último respaldo local y posibles errores del planificador (F-26). */
export async function inspeccionarEstadoRespaldosLocal(
  dirRespaldos: string,
  ahora: Date = new Date(),
): Promise<EstadoRespaldosLocal> {
  let ultimoErrorRunner: ErrorRunnerRespaldo | null = null
  const rutaError = path.join(dirRespaldos, '.ultimo-error-respaldo.json')
  if (existsSync(/*turbopackIgnore: true*/ rutaError)) {
    try {
      const crudo = JSON.parse(await readFile(rutaError, 'utf8')) as Partial<ErrorRunnerRespaldo>
      if (typeof crudo.ocurridoAt === 'string' && typeof crudo.etapa === 'string' && typeof crudo.mensaje === 'string') {
        const tsErr = Date.parse(crudo.ocurridoAt)
        if (Number.isFinite(tsErr) && ahora.getTime() - tsErr <= 24 * 3_600_000) {
          ultimoErrorRunner = { ocurridoAt: crudo.ocurridoAt, etapa: crudo.etapa, mensaje: crudo.mensaje.slice(0, 240) }
        }
      }
    } catch {
      // Ignorar archivo corrupto
    }
  }

  if (!existsSync(/*turbopackIgnore: true*/ dirRespaldos)) {
    return { presente: false, carpeta: null, generadoAt: null, antiguedadHoras: null, alDia: false, ultimoErrorRunner }
  }

  const dirs = (await readdir(/*turbopackIgnore: true*/ dirRespaldos, { withFileTypes: true }).catch(() => []))
    .filter((d) => d.isDirectory() && d.name.startsWith('respaldo-'))
    .map((d) => d.name)
    .sort()
  const ultimo = dirs.at(-1) ?? null
  if (!ultimo) {
    return { presente: false, carpeta: null, generadoAt: null, antiguedadHoras: null, alDia: false, ultimoErrorRunner }
  }

  let generadoAt: string | null = null
  try {
    const raw = await readFile(path.join(dirRespaldos, ultimo, 'manifiesto-integridad.json'), 'utf8')
    const json = JSON.parse(raw) as { cuerpo?: { generadoAt?: string } }
    if (typeof json.cuerpo?.generadoAt === 'string') {
      generadoAt = json.cuerpo.generadoAt
    }
  } catch {
    // Fallback al timestamp de carpeta si el manifiesto no es legible
  }

  const tsGenerado = generadoAt ? Date.parse(generadoAt) : parsearTimestampCarpeta(ultimo)
  if (tsGenerado === null || !Number.isFinite(tsGenerado)) {
    return { presente: true, carpeta: ultimo, generadoAt, antiguedadHoras: null, alDia: false, ultimoErrorRunner }
  }

  // Si hubo un respaldo exitoso posterior al error registrado, ignorar el error viejo
  if (ultimoErrorRunner) {
    const tsErr = Date.parse(ultimoErrorRunner.ocurridoAt)
    if (Number.isFinite(tsErr) && tsGenerado >= tsErr) {
      ultimoErrorRunner = null
    }
  }

  const antiguedadHoras = Math.max(0, Math.round(((ahora.getTime() - tsGenerado) / 3_600_000) * 10) / 10)
  return {
    presente: true,
    carpeta: ultimo,
    generadoAt: generadoAt ?? new Date(tsGenerado).toISOString(),
    antiguedadHoras,
    alDia: antiguedadHoras <= UMBRAL_RESPALDO_ATRASADO_HORAS,
    ultimoErrorRunner,
  }
}

function resumenTieneDiferenciasConciliacion(resumen: unknown): boolean {
  if (!resumen || typeof resumen !== 'object' || Array.isArray(resumen)) return false
  const r = resumen as Record<string, unknown>
  if (r.ok === false) return true
  if (typeof r.diferencias === 'number' && r.diferencias > 0) return true
  if (Array.isArray(r.diferencias) && r.diferencias.length > 0) return true
  if (typeof r.errores === 'number' && r.errores > 0) return true
  return false
}

/**
 * Recopila estado profundo sin exponer PII ni secretos para `/api/salud?profundo=1`
 * y para la evaluación periódica de alertas operativas SMTP (`F-26`, `M-50`).
 */
export async function diagnosticarSaludProfunda(p: {
  db: Db
  dirRespaldos: string
  ahora?: Date
  exigirRespaldoReciente?: boolean
}): Promise<DiagnosticoSaludProfunda> {
  const ahora = p.ahora ?? new Date()
  const hace24h = new Date(ahora.getTime() - 24 * 3_600_000)
  const hace15m = new Date(ahora.getTime() - UMBRAL_EVENTO_ATORADO_MINUTOS * 60_000)

  const [ultimoJobRows, erroresJobRows, ultimaConciliacionRows, eventosAtoradosRows, cobrosRevisionRows, respaldo, disco] =
    await Promise.all([
      p.db
        .select({ iniciadoAt: esquema.jobRuns.iniciadoAt, terminadoAt: esquema.jobRuns.terminadoAt })
        .from(esquema.jobRuns)
        .orderBy(desc(esquema.jobRuns.iniciadoAt), desc(esquema.jobRuns.id))
        .limit(1),
      p.db
        .select({ total: count() })
        .from(esquema.jobRuns)
        .where(and(eq(esquema.jobRuns.estado, 'error'), gte(esquema.jobRuns.iniciadoAt, hace24h))),
      p.db
        .select({ estado: esquema.jobRuns.estado, resumen: esquema.jobRuns.resumen })
        .from(esquema.jobRuns)
        .where(
          and(
            eq(esquema.jobRuns.job, 'conciliar_quentli'),
            inArray(esquema.jobRuns.estado, ['ok', 'parcial', 'error']),
            gte(esquema.jobRuns.iniciadoAt, hace24h),
          ),
        )
        .orderBy(desc(esquema.jobRuns.iniciadoAt), desc(esquema.jobRuns.id))
        .limit(1),
      p.db
        .select({ total: count() })
        .from(esquema.eventosPasarela)
        .where(and(isNull(esquema.eventosPasarela.procesadoAt), lt(esquema.eventosPasarela.recibidoAt, hace15m))),
      p.db.select({ total: count() }).from(esquema.cobros).where(eq(esquema.cobros.estado, 'en_revision')),
      inspeccionarEstadoRespaldosLocal(p.dirRespaldos, ahora),
      medirEstadoDiscoRespaldos(p.dirRespaldos),
    ])

  const ultimoJob = ultimoJobRows[0]
  const ultimoTs = ultimoJob?.terminadoAt ?? ultimoJob?.iniciadoAt ?? null
  const antiguedadMinutos = ultimoTs ? Math.max(0, Math.round((ahora.getTime() - ultimoTs.getTime()) / 60_000)) : null
  const erroresUltimas24h = Number(erroresJobRows[0]?.total ?? 0)
  const ultimaConc = ultimaConciliacionRows[0]
  const conciliacionConDiferencias = ultimaConc
    ? ultimaConc.estado === 'error' || resumenTieneDiferenciasConciliacion(ultimaConc.resumen)
    : false
  const eventosAtorados = Number(eventosAtoradosRows[0]?.total ?? 0)
  const cobrosEnRevision = Number(cobrosRevisionRows[0]?.total ?? 0)

  const anomalias: { codigo: CodigoAnomaliaOperativa; detalle: string }[] = []
  if (respaldo.ultimoErrorRunner) {
    anomalias.push({
      codigo: 'error_runner_respaldo',
      detalle: `Error reciente en el planificador de respaldos (${respaldo.ultimoErrorRunner.etapa}): ${respaldo.ultimoErrorRunner.mensaje}`,
    })
  }
  if ((p.exigirRespaldoReciente && !respaldo.alDia) || (respaldo.presente && !respaldo.alDia)) {
    anomalias.push({
      codigo: 'respaldo_atrasado',
      detalle: respaldo.presente
        ? `El último respaldo tiene ${respaldo.antiguedadHoras ?? '?'} h (umbral máximo: ${UMBRAL_RESPALDO_ATRASADO_HORAS} h).`
        : `No se encontraron respaldos locales en el directorio configurado (umbral máximo: ${UMBRAL_RESPALDO_ATRASADO_HORAS} h).`,
    })
  }
  if (erroresUltimas24h > 0) {
    anomalias.push({
      codigo: 'job_con_error',
      detalle: `Se registraron ${erroresUltimas24h} corrida(s) de tareas programadas con estado "error" en las últimas 24 h.`,
    })
  }
  if (conciliacionConDiferencias) {
    anomalias.push({
      codigo: 'conciliacion_diferencias',
      detalle: 'La última conciliación con Quentli reportó diferencias o error.',
    })
  }
  if (eventosAtorados > 0) {
    anomalias.push({
      codigo: 'eventos_atorados',
      detalle: `Hay ${eventosAtorados} evento(s) de pasarela sin procesar desde hace más de ${UMBRAL_EVENTO_ATORADO_MINUTOS} minutos.`,
    })
  }
  if (cobrosEnRevision > 0) {
    anomalias.push({
      codigo: 'cobros_en_revision',
      detalle: `Hay ${cobrosEnRevision} cobro(s) en estado "en_revision" pendientes de atención en /pagos?tab=revision.`,
    })
  }
  if (disco.alerta) {
    anomalias.push({
      codigo: 'disco_alto',
      detalle: `Uso de disco en ${disco.usadoPct ?? '?'} % (umbral de alerta: ${UMBRAL_DISCO_ALERTA_PCT} %).`,
    })
  }

  const okSaludProfunda =
    !disco.alerta &&
    erroresUltimas24h === 0 &&
    eventosAtorados === 0 &&
    !respaldo.ultimoErrorRunner &&
    (!p.exigirRespaldoReciente || respaldo.alDia)

  return {
    okSaludProfunda,
    respaldo,
    jobs: {
      ultimoAt: ultimoTs ? ultimoTs.toISOString() : null,
      antiguedadMinutos,
      erroresUltimas24h,
    },
    disco,
    eventosAtorados,
    cobrosEnRevision,
    conciliacionConDiferencias,
    anomalias,
  }
}

async function resolverDestinatarioAlertas(db: Db, env: { ALERTA_EMAIL?: string; EMAIL_SOPORTE?: string }): Promise<string | null> {
  if (env.ALERTA_EMAIL) return env.ALERTA_EMAIL
  if (env.EMAIL_SOPORTE) return env.EMAIL_SOPORTE
  const [admin] = await db
    .select({ email: esquema.usuarios.email })
    .from(esquema.perfilesStaff)
    .innerJoin(esquema.usuarios, eq(esquema.usuarios.id, esquema.perfilesStaff.usuarioId))
    .where(and(eq(esquema.perfilesStaff.rol, 'admin'), eq(esquema.perfilesStaff.activo, true)))
    .limit(1)
  return admin?.email ?? null
}

async function enEnfriamientoYRegistrar(db: Db, claveId: string, ahoraMs: number, enfriamientoMs: number): Promise<boolean> {
  const [actual] = await db
    .select({ lastRequest: esquema.limitesPeticiones.lastRequest })
    .from(esquema.limitesPeticiones)
    .where(eq(esquema.limitesPeticiones.id, claveId))
    .limit(1)

  if (actual && ahoraMs - Number(actual.lastRequest) < enfriamientoMs) {
    return true
  }

  await db
    .insert(esquema.limitesPeticiones)
    .values({ id: claveId, key: claveId, count: 1, lastRequest: ahoraMs })
    .onConflictDoUpdate({
      target: esquema.limitesPeticiones.id,
      set: { count: 1, lastRequest: ahoraMs },
    })
  return false
}

/**
 * Evalúa anomalías operativas (respaldos, jobs, conciliación, webhooks, cobros en revisión y disco)
 * y envía un correo consolidado vía SMTP/Resend respetando enfriamiento en PostgreSQL (`F-26`).
 */
export async function evaluarYEnviarAlertasOperativas(p: {
  db: Db
  correo: ServicioCorreo
  env: { ALERTA_EMAIL?: string; EMAIL_SOPORTE?: string }
  dirRespaldos: string
  ahora?: Date
  enfriamientoMs?: number
  exigirRespaldoReciente?: boolean
}): Promise<{ enviadas: number; codigosNotificados: CodigoAnomaliaOperativa[]; anomaliasDetectadas: CodigoAnomaliaOperativa[] }> {
  const ahora = p.ahora ?? new Date()
  const enfriamientoMs = p.enfriamientoMs ?? ENFRIAMIENTO_ALERTA_MS_DEFAULT
  const diag = await diagnosticarSaludProfunda({
    db: p.db,
    dirRespaldos: p.dirRespaldos,
    ahora,
    exigirRespaldoReciente: p.exigirRespaldoReciente,
  })

  const anomaliasDetectadas = diag.anomalias.map((a) => a.codigo)
  if (diag.anomalias.length === 0) {
    return { enviadas: 0, codigosNotificados: [], anomaliasDetectadas }
  }

  const destinatario = await resolverDestinatarioAlertas(p.db, p.env)
  if (!destinatario) {
    logger.warn({ anomalias: anomaliasDetectadas }, 'Anomalías operativas detectadas sin ALERTA_EMAIL/admin activo para notificar')
    return { enviadas: 0, codigosNotificados: [], anomaliasDetectadas }
  }

  const pendientesNotificar: { codigo: CodigoAnomaliaOperativa; detalle: string }[] = []
  for (const anomalia of diag.anomalias) {
    const enfriada = await enEnfriamientoYRegistrar(p.db, `alerta_op:${anomalia.codigo}`, ahora.getTime(), enfriamientoMs)
    if (!enfriada) {
      pendientesNotificar.push(anomalia)
    }
  }

  if (pendientesNotificar.length === 0) {
    return { enviadas: 0, codigosNotificados: [], anomaliasDetectadas }
  }

  const cuerpo = [
    `RuizOS detectó ${pendientesNotificar.length} anomalía(s) operativa(s) (${ahora.toISOString()}):`,
    '',
    ...pendientesNotificar.map((a) => `- [${a.codigo}] ${a.detalle}`),
    '',
    'Revisa la consola /integridad y /pagos?tab=revision en el panel administrativo.',
  ].join('\n')

  await p.correo.enviar({
    para: destinatario,
    asunto: `[RuizOS · Alerta Operativa] ${pendientesNotificar.length} anomalía(s) detectada(s)`,
    texto: cuerpo,
  })

  return {
    enviadas: 1,
    codigosNotificados: pendientesNotificar.map((a) => a.codigo),
    anomaliasDetectadas,
  }
}

/**
 * Registra en `job_runs` un intento `401` sobre `/api/cron/*` (con tope 1 fila / 15 min por job)
 * y envía alerta operativa deduplicada para detectar `CRON_SECRET` desalineado (`F-26`).
 */
export async function registrarRechazoAuthCronYAlertar(p: {
  db: Db
  correo: ServicioCorreo
  env: { ALERTA_EMAIL?: string; EMAIL_SOPORTE?: string }
  job: string
  ahora?: Date
}): Promise<{ registradoEnJobRuns: boolean; alertaEnviada: boolean }> {
  const ahora = p.ahora ?? new Date()
  const omitidoPorVentana = await enEnfriamientoYRegistrar(p.db, `cron_401:${p.job}`, ahora.getTime(), 15 * 60_000)
  if (omitidoPorVentana) {
    return { registradoEnJobRuns: false, alertaEnviada: false }
  }

  await p.db.insert(esquema.jobRuns).values({
    job: 'auth_cron_rechazada',
    iniciadoAt: ahora,
    terminadoAt: ahora,
    estado: 'error',
    error: `HTTP 401 en ${p.job}: CRON_SECRET inválido o ausente`,
  })

  let alertaEnviada = false
  const destinatario = await resolverDestinatarioAlertas(p.db, p.env)
  if (destinatario) {
    const enfriada = await enEnfriamientoYRegistrar(p.db, 'alerta_op:cron_401', ahora.getTime(), ENFRIAMIENTO_ALERTA_MS_DEFAULT)
    if (!enfriada) {
      await p.correo.enviar({
        para: destinatario,
        asunto: `[RuizOS · Alerta Cron 401] Rechazo de autenticación en ${p.job}`,
        texto: `Se rechazó una petición a /api/cron/* (${p.job}) con HTTP 401 el ${ahora.toISOString()}. Verifica que CRON_SECRET coincida entre admin y el planificador cron.`,
      })
      alertaEnviada = true
    }
  }

  return { registradoEnJobRuns: true, alertaEnviada }
}

/** Envía una alerta inmediata (enfriamiento 15 min por job) cuando una tarea cron falla con HTTP 500 (`F-26`). */
export async function notificarFalloInmediatoCron(p: {
  db: Db
  correo: ServicioCorreo
  env: { ALERTA_EMAIL?: string; EMAIL_SOPORTE?: string }
  job: string
  folio: string
  ahora?: Date
}): Promise<boolean> {
  const ahora = p.ahora ?? new Date()
  const enfriada = await enEnfriamientoYRegistrar(p.db, `alerta_op:cron_500:${p.job}`, ahora.getTime(), 15 * 60_000)
  if (enfriada) return false
  const destinatario = await resolverDestinatarioAlertas(p.db, p.env)
  if (!destinatario) return false
  await p.correo.enviar({
    para: destinatario,
    asunto: `[RuizOS · Error en Cron] Fallo en ${p.job} (${p.folio})`,
    texto: `La tarea programada "${p.job}" terminó con error inesperado el ${ahora.toISOString()}. Folio de rastreo en logs: ${p.folio}. Revisa /integridad?tab=crons.`,
  })
  return true
}
