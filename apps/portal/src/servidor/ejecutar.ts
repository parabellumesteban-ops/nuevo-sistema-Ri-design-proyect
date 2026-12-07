/**
 * @module portal/servidor/ejecutar
 * Envoltorio seguro de Server Actions del portal que filtra errores no controlados (`A-13`)
 * dejando pasar únicamente mensajes de reglas de negocio y permisos.
 */

import 'server-only'
import { ErrorDePermiso } from '@ruiz/auth'
import { ErrorDeNegocio } from '@ruiz/dominio'
import { extraerErroresZodPorCampo, registrarErrorInesperado } from '@ruiz/operaciones'
import { unstable_rethrow } from 'next/navigation'

export type Resultado<T> =
  | { ok: true; datos: T }
  | { ok: false; mensaje: string; erroresCampo?: Record<string, string> }

export async function ejecutar<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, datos: await fn() }
  } catch (e) {
    unstable_rethrow(e)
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
    const folio = registrarErrorInesperado(e, { app: 'portal', origen: 'accion' }, 'Error inesperado en operación portal')
    return { ok: false, mensaje: `No se pudo completar la solicitud. Intenta de nuevo. Si el problema sigue, repórtalo en Soporte con el folio ${folio}.` }
  }
}
