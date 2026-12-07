/**
 * @module @ruiz/operaciones/infra/errores
 * F-13: descripción de errores sin datos personales para logs y `job_runs`, y folio de error que se le
 * muestra al usuario para que lo anote en su ticket de soporte.
 *
 * Un error de base de datos trae en su mensaje los parámetros de la consulta (`Failed query: …
 * params: …`) y PostgreSQL repite valores en el suyo (`invalid input syntax …: "correo"`). Por eso,
 * de un error de base solo se conservan el tipo, el SQLSTATE, la restricción, la tabla y la columna.
 */

import { randomInt } from 'node:crypto'

/** Lo que se puede registrar de un error sin exponer datos personales. */
export interface ErrorSeguro {
  tipo: string
  sqlstate?: string
  restriccion?: string
  tabla?: string
  columna?: string
  codigo?: string
  mensaje?: string
}

const RE_SQLSTATE = /^[0-9A-Z]{5}$/
const RE_CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const RE_TELEFONO = /\+?\d[\d\s-]{8,}\d/g
const RE_CURP_RFC = /\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3,8}\b/g
const LARGO_MAXIMO = 300

/** Sin letras ni números que se confundan al dictarlos (0/O, 1/I/L, U/V). */
const ALFABETO_FOLIO = '23456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Folio corto para que el usuario reporte un error y se encuentre en el log, por ejemplo `E-7K3Q9P`. */
export function crearFolioError(): string {
  let folio = 'E-'
  for (let i = 0; i < 6; i++) folio += ALFABETO_FOLIO[randomInt(ALFABETO_FOLIO.length)]
  return folio
}

/** Quita de un texto de error los parámetros SQL, correos, teléfonos, CURP y RFC. */
export function limpiarTextoError(texto: string, largoMaximo = LARGO_MAXIMO): string {
  let limpio = texto
  const corte = limpio.search(/\bparams:/i)
  if (corte >= 0) limpio = `${limpio.slice(0, corte)}[parámetros omitidos]`
  limpio = limpio.replace(RE_CORREO, '[correo]').replace(RE_CURP_RFC, '[identificador]').replace(RE_TELEFONO, '[número]')
  return limpio.length > largoMaximo ? `${limpio.slice(0, largoMaximo)}…` : limpio
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null
}

function textoCorto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.length > 0 && valor.length <= 80 ? valor : undefined
}

function tipoDe(e: Record<string, unknown>): string {
  const constructor = (e as { constructor?: { name?: unknown } }).constructor?.name
  if (typeof constructor === 'string' && constructor !== 'Object' && constructor !== 'Error') return constructor
  return textoCorto(e.name) ?? 'Error'
}

/** Recorre el error y sus causas buscando el error de PostgreSQL (el que trae SQLSTATE). */
function errorDePostgres(e: Record<string, unknown>): Record<string, unknown> | null {
  let actual: unknown = e
  for (let nivel = 0; nivel < 5 && esObjeto(actual); nivel++) {
    if (typeof actual.code === 'string' && RE_SQLSTATE.test(actual.code) && ('severity' in actual || 'routine' in actual)) return actual
    actual = actual.cause
  }
  return null
}

/** Un error de consulta (Drizzle trae `query` y `params`) o uno de PostgreSQL, en cualquier nivel de causa. */
function esErrorDeBase(e: Record<string, unknown>): boolean {
  let actual: unknown = e
  for (let nivel = 0; nivel < 5 && esObjeto(actual); nivel++) {
    if ('params' in actual || 'query' in actual) return true
    actual = actual.cause
  }
  return errorDePostgres(e) !== null
}

/**
 * Describe un error sin datos personales. De un error de base no se toma ningún mensaje; de los
 * demás, el mensaje pasa por `limpiarTextoError`.
 */
export function describirErrorSeguro(e: unknown): ErrorSeguro {
  if (!esObjeto(e)) return { tipo: typeof e === 'string' ? 'texto' : 'desconocido', mensaje: typeof e === 'string' ? limpiarTextoError(e) : undefined }
  const tipo = tipoDe(e)
  if (esErrorDeBase(e)) {
    const pg = errorDePostgres(e)
    const causa = esObjeto(e.cause) ? e.cause : null
    return {
      tipo,
      sqlstate: pg ? (pg.code as string) : undefined,
      restriccion: pg ? textoCorto(pg.constraint_name) : undefined,
      tabla: pg ? textoCorto(pg.table_name) : undefined,
      columna: pg ? textoCorto(pg.column_name) : undefined,
      // Sin SQLSTATE: falla de conexión u otra (por ejemplo, ECONNREFUSED); el código no trae datos.
      codigo: pg ? undefined : textoCorto(causa?.code),
    }
  }
  const mensaje = typeof e.message === 'string' ? limpiarTextoError(e.message) : undefined
  return { tipo, codigo: textoCorto(e.codigo) ?? textoCorto(e.code), mensaje }
}

/** La misma descripción en una sola línea (`Tipo: detalle`, como antes), para `job_runs.error`. */
export function textoErrorSeguro(e: unknown): string {
  const d = describirErrorSeguro(e)
  const detalle = [
    d.sqlstate && `SQLSTATE ${d.sqlstate}`,
    d.restriccion && `restricción ${d.restriccion}`,
    d.tabla && `tabla ${d.tabla}`,
    d.columna && `columna ${d.columna}`,
    d.codigo && `código ${d.codigo}`,
    d.mensaje,
  ]
    .filter(Boolean)
    .join(' · ')
  return detalle ? `${d.tipo}: ${detalle}` : d.tipo
}

const MENSAJES_ZOD_INGLES = /^(Invalid input|Required|Expected |Too small|Too big|Invalid string|Invalid enum|Unrecognized key)/i

/**
 * Extrae los mensajes de validación en español por campo de un `ZodError` sin exponer PII (`M-37`).
 * Traduce los mensajes técnicos por defecto en inglés a una descripción clara en español.
 */
export function extraerErroresZodPorCampo(e: unknown): Record<string, string> {
  if (!esObjeto(e) || e.name !== 'ZodError' || !Array.isArray(e.issues)) return {}
  const salida: Record<string, string> = {}
  for (const issue of e.issues) {
    if (!esObjeto(issue)) continue
    const pathArr = Array.isArray(issue.path) ? issue.path : []
    const clave = pathArr.length > 0 ? pathArr.map(String).join('.') : '_general'
    if (clave in salida) continue
    const msgCrudo = typeof issue.message === 'string' ? issue.message.trim() : ''
    const msg =
      !msgCrudo || MENSAJES_ZOD_INGLES.test(msgCrudo)
        ? 'Dato inválido o incompleto.'
        : limpiarTextoError(msgCrudo, 180)
    salida[clave] = msg
  }
  return salida
}

export const MENSAJE_FALLO_RED_ACCION = 'No se pudo conectar con el servidor. Verifica tu conexión e intenta de nuevo.'

/** Detecta errores internos de control de flujo de Next.js App Router (`redirect` / `notFound`). */
export function esErrorNavegacionNext(e: unknown): boolean {
  if (!esObjeto(e) || typeof e.digest !== 'string') return false
  return e.digest.startsWith('NEXT_REDIRECT') || e.digest.startsWith('NEXT_HTTP_ERROR_FALLBACK')
}

/**
 * Ejecuta una Server Action de formulario atrapando rechazos de red (`M-39`) sin tragarse
 * redirecciones legítimas de Next.js (`NEXT_REDIRECT`).
 */
export async function capturarRechazoRedAccion<E extends { ok?: boolean; mensaje?: string }>(
  fn: () => Promise<E>,
): Promise<E> {
  try {
    return await fn()
  } catch (err) {
    if (esErrorNavegacionNext(err)) throw err
    return { ok: false, mensaje: MENSAJE_FALLO_RED_ACCION } as E
  }
}

/** Serializador de Pino para `err` y `error`: limpia el error, venga como objeto o como texto. */
export function serializarErrorParaLog(valor: unknown): unknown {
  if (typeof valor === 'string') return limpiarTextoError(valor)
  if (esObjeto(valor)) return describirErrorSeguro(valor)
  return valor
}

const MARCA_CONSOLA = Symbol.for('ruiz.consolaDeErroresProtegida')

function argumentoSeguroParaConsola(a: unknown): unknown {
  if (typeof a === 'string') return limpiarTextoError(a, 4000)
  if (a instanceof Error || (esObjeto(a) && ('params' in a || 'query' in a))) {
    const digest = esObjeto(a) && typeof a.digest === 'string' ? ` (folio ${a.digest})` : ''
    // De la pila solo se conservan los marcos (`at …`): la primera línea repite el mensaje crudo.
    const pila = a instanceof Error && typeof a.stack === 'string' ? a.stack.split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 10) : []
    return [`${textoErrorSeguro(a)}${digest}`, ...pila].join('\n')
  }
  return a
}

/**
 * F-13: Next.js imprime por su cuenta (`console.error`) los errores de página con el mensaje crudo,
 * que en un error de base trae los parámetros de la consulta. En producción, `instrumentation.ts`
 * envuelve `console.error` para que salgan la descripción segura, el folio (`digest`) y la pila.
 * Envolver dos veces no tiene efecto.
 */
export function protegerConsolaDeErrores(consola: { error: (...args: unknown[]) => void } = console): void {
  const marcada = consola as typeof consola & { [MARCA_CONSOLA]?: true }
  if (marcada[MARCA_CONSOLA]) return
  const original = consola.error.bind(consola)
  consola.error = (...args: unknown[]) => original(...args.map(argumentoSeguroParaConsola))
  marcada[MARCA_CONSOLA] = true
}
