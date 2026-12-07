/**
 * @module admin/servidor/ejecutar
 * Envoltorio seguro de Server Actions administrativas que distingue errores de negocio
 * y permisos de fallos internos opacos (`A-13`), propagando `redirect`/`notFound`.
 */

import 'server-only'
import { ErrorDePermiso } from '@ruiz/auth'
import { ErrorDeNegocio } from '@ruiz/dominio'
import { extraerErroresZodPorCampo, registrarErrorInesperado } from '@ruiz/operaciones'
import { unstable_rethrow } from 'next/navigation'

export type Resultado<T> =
  | { ok: true; datos: T }
  | { ok: false; mensaje: string; erroresCampo?: Record<string, string> }

/**
 * Corre una operación y traduce los errores: solo las reglas de negocio llevan su
 * mensaje al usuario; todo lo demás se registra y se responde genérico (A-13).
 */
export async function ejecutar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, datos: await fn() }
  } catch (e) {
    unstable_rethrow(e) // redirect() y notFound() deben seguir su camino
    if (e instanceof ErrorDeNegocio) return { ok: false, mensaje: e.message }
    if (e instanceof ErrorDePermiso) return { ok: false, mensaje: e.message }
    if (e instanceof Error && e.name === 'ZodError') {
      const erroresCampo = extraerErroresZodPorCampo(e)
      return {
        ok: false,
        mensaje: 'Revisa los datos capturados.',
        ...(Object.keys(erroresCampo).length > 0 ? { erroresCampo } : {}),
      }
    }
    // F-13: el log no guarda datos personales; el folio permite encontrar este error desde un ticket.
    const folio = registrarErrorInesperado(e, { app: 'admin', origen: 'accion' }, 'Error inesperado en operación admin')
    return { ok: false, mensaje: `No se pudo completar la operación. Intenta de nuevo. Folio del error: ${folio}` }
  }
}
