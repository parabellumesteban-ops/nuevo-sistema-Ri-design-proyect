'use server'

/**
 * @module admin/acciones/staff
 * Server Actions de administración de cuentas de personal interno: alta con contraseña
 * temporal, cambio/reactivación de rol, desactivación, restablecimiento de 2FA y cambio inicial.
 */

import {
  asignarRolStaff,
  cambiarPasswordStaff,
  darDeAltaStaff,
  desactivarStaff,
  infra,
  logger,
  restablecer2faStaff,
  rotar2faPropioStaff,
} from '@ruiz/operaciones'
import { revalidatePath } from 'next/cache'
import { cookies, headers } from 'next/headers'
import type { EstadoForm } from '@/componentes/formulario-accion'
import { auth, contextoDe, requerirStaff } from '@/servidor/auth'
import { ejecutar } from '@/servidor/ejecutar'

export type EstadoAlta = { mensaje?: string; alta?: { email: string; passwordInicial: string } }

export async function darDeAltaStaffAccion(_previo: EstadoAlta, form: FormData): Promise<EstadoAlta> {
  const { actor } = await requerirStaff()
  const r = await ejecutar(async () =>
    darDeAltaStaff(await contextoDe(actor), auth(), {
      nombre: form.get('nombre'),
      email: form.get('email'),
      rol: form.get('rol'),
    }),
  )
  if (!r.ok) return { mensaje: r.mensaje }
  revalidatePath('/usuarios')
  return { alta: { email: String(form.get('email')).toLowerCase(), passwordInicial: r.datos.passwordInicial } }
}

export async function desactivarStaffAccion(form: FormData): Promise<EstadoForm> {
  const { actor } = await requerirStaff()
  const r = await ejecutar(async () =>
    desactivarStaff(await contextoDe(actor), {
      usuarioId: form.get('usuarioId'),
      motivo: form.get('motivo'),
      exigirMotivo: true,
    }),
  )
  if (!r.ok) return r
  revalidatePath('/usuarios')
  return { ok: true, mensaje: 'Usuario desactivado y sesiones revocadas.' }
}

export async function restablecer2faStaffAccion(form: FormData): Promise<EstadoForm> {
  const { actor } = await requerirStaff()
  const r = await ejecutar(async () =>
    restablecer2faStaff(await contextoDe(actor), {
      usuarioId: form.get('usuarioId'),
      motivo: form.get('motivo'),
      exigirMotivo: true,
    }),
  )
  if (!r.ok) return r
  revalidatePath('/usuarios')
  return { ok: true, mensaje: '2FA restablecido y sesiones revocadas.' }
}

export async function reactivarStaffAccion(form: FormData): Promise<EstadoForm> {
  const { actor } = await requerirStaff()
  const r = await ejecutar(async () =>
    asignarRolStaff(await contextoDe(actor), {
      usuarioId: form.get('usuarioId'),
      rol: form.get('rol'),
      motivo: form.get('motivo'),
      exigirMotivo: true,
    }),
  )
  if (!r.ok) return r
  revalidatePath('/usuarios')
  return { ok: true, mensaje: 'Usuario reactivado.' }
}

export async function cambiarRolStaffAccion(form: FormData): Promise<EstadoForm> {
  const { actor } = await requerirStaff()
  const r = await ejecutar(async () =>
    asignarRolStaff(await contextoDe(actor), {
      usuarioId: form.get('usuarioId'),
      rol: form.get('rol'),
      motivo: form.get('motivo'),
      exigirMotivo: true,
    }),
  )
  if (!r.ok) return r
  revalidatePath('/usuarios')
  return { ok: true, mensaje: 'Rol de usuario actualizado.' }
}

async function aplicarCookiesSetHeader(setCookies: string[]) {
  if (setCookies.length === 0) return
  const store = await cookies()
  for (const linea of setCookies) {
    const partes = linea.split(';').map((p) => p.trim())
    const primero = partes[0]
    if (!primero) continue
    const eqIdx = primero.indexOf('=')
    if (eqIdx <= 0) continue
    const nombre = primero.slice(0, eqIdx)
    const valor = decodeURIComponent(primero.slice(eqIdx + 1))
    const opciones: Parameters<typeof store.set>[2] = {}
    for (const attr of partes.slice(1)) {
      const [kRaw, vRaw] = attr.split('=')
      const k = kRaw?.trim().toLowerCase()
      const v = vRaw?.trim()
      if (k === 'path' && v) opciones.path = v
      else if (k === 'httponly') opciones.httpOnly = true
      else if (k === 'secure') opciones.secure = true
      else if (k === 'samesite' && v && ['lax', 'strict', 'none'].includes(v.toLowerCase())) {
        opciones.sameSite = v.toLowerCase() as 'lax' | 'strict' | 'none'
      } else if (k === 'max-age' && v && Number.isFinite(Number(v))) opciones.maxAge = Number(v)
      else if (k === 'expires' && v && !Number.isNaN(Date.parse(v))) opciones.expires = new Date(v)
    }
    store.set(nombre, valor, opciones)
  }
}

export async function cambiarPasswordStaffAccion(entrada: {
  passwordActual: string
  passwordNueva: string
  revocarOtrasSesiones: boolean
}): Promise<{ ok: boolean; mensaje?: string }> {
  const { actor, nombre, email } = await requerirStaff({ permitirCambioPasswordPendiente: true })
  const ctx = await contextoDe(actor)
  const h = new Headers(await headers())
  const r = await ejecutar(() => cambiarPasswordStaff(ctx, auth(), h, entrada))
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  await aplicarCookiesSetHeader(r.datos.setCookies)
  try {
    await infra().correo.enviar({
      para: email,
      asunto: 'Alerta de seguridad · Cambio de contraseña en Administración',
      texto: `Hola ${nombre},\n\nTe confirmamos que tu contraseña de acceso al panel de Administración de Ruiz Inmobiliaria fue actualizada correctamente.\n\nSi no realizaste este cambio, contacta de inmediato al administrador para revocar sesiones y restablecer accesos.`,
    })
  } catch (e) {
    logger.warn({ usuarioId: actor.usuarioId, err: e instanceof Error ? e.message : 'correo' }, 'No se pudo enviar alerta de cambio de contraseña')
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}

export async function rotar2faPropioStaffAccion(entrada: { passwordActual: string }): Promise<{ ok: boolean; mensaje?: string }> {
  const { actor } = await requerirStaff()
  const ctx = await contextoDe(actor)
  const r = await ejecutar(() => rotar2faPropioStaff(ctx, auth(), entrada))
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  revalidatePath('/', 'layout')
  return { ok: true }
}
