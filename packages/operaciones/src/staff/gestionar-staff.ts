/**
 * @module @ruiz/operaciones/staff/gestionar-staff
 * Administración de usuarios internos (listado, cambio de rol, activación/suspensión),
 * aplicación de `requiereCambioPassword`, verificación de estado 2FA TOTP y cierre forzado de sesiones.
 */

import { ErrorDePermiso, ROLES_STAFF, autorizar } from '@ruiz/auth'
import type { Auth } from '@ruiz/auth/servidor'
import { type Db, type Tx, esquema } from '@ruiz/db'
import { ErrorDeNegocio } from '@ruiz/dominio'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { opcional, texto } from '../catalogo/esquemas'
import { type Contexto, idDelActor } from '../contexto'
import { exigirDentroDeLimite } from '../infra/limites'
import { enTransaccion, registrarBitacora } from '../transaccion'

const { cuentas, dosFactores, perfilesStaff, sesiones, usuarios } = esquema

const EntradaAsignarRol = z.object({
  usuarioId: z.string().min(1).max(64),
  rol: z.enum(ROLES_STAFF),
  motivo: opcional(texto(300)),
  exigirMotivo: z.boolean().default(false),
})
const EntradaDesactivar = z.object({
  usuarioId: z.string().min(1).max(64),
  motivo: opcional(texto(300)),
  exigirMotivo: z.boolean().default(false),
})

function validarMotivoStaffSiAplica(exigirMotivo: boolean, motivo: string | null | undefined): void {
  if (exigirMotivo && (!motivo || motivo.trim().length < 5)) {
    throw new ErrorDeNegocio('motivo_requerido', 'Captura el motivo de la acción (mínimo 5 caracteres).')
  }
}

export type PerfilStaff = typeof perfilesStaff.$inferSelect

/**
 * Da de alta a un usuario existente como staff, le cambia el rol o lo reactiva.
 * Cambiar el rol revoca sus sesiones: el permiso nuevo aplica desde la siguiente petición.
 */
export async function asignarRolStaff(ctx: Contexto, entrada: unknown): Promise<PerfilStaff> {
  const datos = EntradaAsignarRol.parse(entrada)
  autorizar(ctx.actor, 'administrar_usuarios')
  validarMotivoStaffSiAplica(datos.exigirMotivo, datos.motivo)

  return enTransaccion(ctx, async (tx) => {
    const admins = await bloquearAdminsActivos(tx)
    const [usuario] = await tx.select({ id: usuarios.id }).from(usuarios).where(eq(usuarios.id, datos.usuarioId))
    if (!usuario) throw new ErrorDeNegocio('usuario_no_encontrado', 'El usuario no existe.')

    const [actual] = await tx.select().from(perfilesStaff).where(eq(perfilesStaff.usuarioId, datos.usuarioId)).for('update')

    if (!actual) {
      const [creado] = await tx
        .insert(perfilesStaff)
        .values({ usuarioId: datos.usuarioId, rol: datos.rol, createdBy: idDelActor(ctx.actor), createdAt: ctx.ahora, updatedAt: ctx.ahora })
        .returning()
      if (datos.motivo) {
        await registrarBitacora(tx, ctx, {
          accion: 'asignar_rol_staff',
          tabla: 'perfiles_staff',
          registroId: creado!.id,
          detalle: { usuarioId: datos.usuarioId, rol: datos.rol, motivo: datos.motivo },
        })
      }
      return creado!
    }

    if (actual.rol === datos.rol && actual.activo) return actual

    const dejaDeSerAdmin = actual.activo && actual.rol === 'admin' && datos.rol !== 'admin'
    if (dejaDeSerAdmin) exigirOtroAdmin(admins, datos.usuarioId)

    const esReactivacion = !actual.activo
    const [actualizado] = await tx
      .update(perfilesStaff)
      .set({ rol: datos.rol, activo: true, desactivadoAt: null, desactivadoPor: null, updatedAt: ctx.ahora })
      .where(eq(perfilesStaff.id, actual.id))
      .returning()
    await tx.delete(sesiones).where(eq(sesiones.userId, datos.usuarioId))
    if (datos.motivo) {
      await registrarBitacora(tx, ctx, {
        accion: esReactivacion ? 'reactivar_staff' : 'asignar_rol_staff',
        tabla: 'perfiles_staff',
        registroId: actualizado!.id,
        detalle: {
          usuarioId: datos.usuarioId,
          rolAnterior: actual.rol,
          rolNuevo: datos.rol,
          motivo: datos.motivo,
        },
      })
    }
    return actualizado!
  })
}

/** Baja del staff: no se borra, se desactiva (M-06) y pierde sus sesiones de inmediato. */
export async function desactivarStaff(ctx: Contexto, entrada: unknown): Promise<PerfilStaff> {
  const datos = EntradaDesactivar.parse(entrada)
  autorizar(ctx.actor, 'administrar_usuarios')
  validarMotivoStaffSiAplica(datos.exigirMotivo, datos.motivo)

  return enTransaccion(ctx, async (tx) => {
    const admins = await bloquearAdminsActivos(tx)
    const [actual] = await tx.select().from(perfilesStaff).where(eq(perfilesStaff.usuarioId, datos.usuarioId)).for('update')
    if (!actual) throw new ErrorDeNegocio('perfil_no_encontrado', 'El usuario no es parte del staff.')
    if (!actual.activo) return actual
    if (actual.rol === 'admin') exigirOtroAdmin(admins, datos.usuarioId)

    const [actualizado] = await tx
      .update(perfilesStaff)
      .set({ activo: false, desactivadoAt: ctx.ahora, desactivadoPor: idDelActor(ctx.actor), updatedAt: ctx.ahora })
      .where(eq(perfilesStaff.id, actual.id))
      .returning()
    await tx.delete(sesiones).where(eq(sesiones.userId, datos.usuarioId))
    await registrarBitacora(tx, ctx, {
      accion: 'desactivar_staff',
      tabla: 'perfiles_staff',
      registroId: actualizado!.id,
      detalle: { usuarioId: datos.usuarioId, ...(datos.motivo ? { motivo: datos.motivo } : {}) },
    })
    return actualizado!
  })
}

/**
 * Bloquea las filas de los admins activos. Dos bajas simultáneas se serializan aquí:
 * la segunda espera, vuelve a leer y ya no encuentra "otro admin".
 */
async function bloquearAdminsActivos(tx: Tx): Promise<string[]> {
  const filas = await tx
    .select({ usuarioId: perfilesStaff.usuarioId })
    .from(perfilesStaff)
    .where(and(eq(perfilesStaff.rol, 'admin'), eq(perfilesStaff.activo, true)))
    .orderBy(perfilesStaff.id)
    .for('update')
  return filas.map((f) => f.usuarioId)
}

function exigirOtroAdmin(adminsActivos: string[], usuarioId: string): void {
  if (!adminsActivos.some((id) => id !== usuarioId)) {
    throw new ErrorDeNegocio('ultimo_admin', 'No se puede quitar al último administrador activo.')
  }
}

/** Restablece el 2FA de un colaborador y revoca sus sesiones: volverá a configurarlo al iniciar sesión. */
export async function restablecer2faStaff(ctx: Contexto, entrada: unknown): Promise<void> {
  const datos = EntradaDesactivar.parse(entrada)
  autorizar(ctx.actor, 'administrar_usuarios')
  validarMotivoStaffSiAplica(datos.exigirMotivo, datos.motivo)
  if (idDelActor(ctx.actor) === datos.usuarioId) {
    throw new ErrorDeNegocio('auto_reset_2fa', 'No puedes restablecer tu propio segundo factor desde aquí.')
  }

  await enTransaccion(ctx, async (tx) => {
    const [perfil] = await tx.select().from(perfilesStaff).where(eq(perfilesStaff.usuarioId, datos.usuarioId)).for('update')
    if (!perfil) throw new ErrorDeNegocio('perfil_no_encontrado', 'El usuario no es parte del staff.')

    await tx.delete(dosFactores).where(eq(dosFactores.userId, datos.usuarioId))
    await tx.update(usuarios).set({ twoFactorEnabled: false, updatedAt: ctx.ahora }).where(eq(usuarios.id, datos.usuarioId))
    await tx.delete(sesiones).where(eq(sesiones.userId, datos.usuarioId))
    await registrarBitacora(tx, ctx, {
      accion: 'restablecer_2fa',
      tabla: 'perfiles_staff',
      registroId: perfil.id,
      detalle: { usuarioId: datos.usuarioId, ...(datos.motivo ? { motivo: datos.motivo } : {}) },
    })
  })
}

/** Indica si un usuario tiene perfil staff activo (para guardas de sesión en portal/APIs). */
export async function esStaffActivo(db: Db, usuarioId: string): Promise<boolean> {
  const [fila] = await db
    .select({ id: perfilesStaff.id })
    .from(perfilesStaff)
    .where(and(eq(perfilesStaff.usuarioId, usuarioId), eq(perfilesStaff.activo, true)))
    .limit(1)
  return Boolean(fila)
}

const EntradaCambioPassword = z.strictObject({
  passwordActual: z.string().min(1, 'Captura tu contraseña actual.').max(128),
  passwordNueva: z.string().min(12, 'La nueva clave debe tener al menos 12 caracteres.').max(128),
  revocarOtrasSesiones: z.boolean().default(false),
})

const EntradaRotar2fa = z.strictObject({
  passwordActual: z.string().min(1, 'Captura tu contraseña actual.').max(128),
})

/**
 * Cambia la contraseña del colaborador en el servidor y, solo tras validar la contraseña
 * actual y persistir el cambio en Better Auth, limpia `requiere_cambio_password`.
 */
export async function cambiarPasswordStaff(
  ctx: Contexto,
  authAdmin: Auth,
  reqHeaders: Headers,
  entrada: unknown,
): Promise<{ setCookies: string[] }> {
  if (ctx.actor.tipo !== 'staff') throw new ErrorDePermiso('administrar_usuarios')
  const usuarioId = ctx.actor.usuarioId
  await exigirDentroDeLimite({ db: ctx.db, clave: `cambio_pwd:staff:${usuarioId}`, ventanaSegundos: 60, maximo: 5, ahora: ctx.ahora })
  const datos = EntradaCambioPassword.parse(entrada)
  if (datos.passwordActual === datos.passwordNueva) {
    throw new ErrorDeNegocio('password_igual', 'La nueva contraseña debe ser distinta a la contraseña actual.')
  }

  let setCookies: string[]
  try {
    const res = await authAdmin.api.changePassword({
      body: {
        currentPassword: datos.passwordActual,
        newPassword: datos.passwordNueva,
        revokeOtherSessions: datos.revocarOtrasSesiones,
      },
      headers: reqHeaders,
      returnHeaders: true,
    })
    setCookies = res.headers?.getSetCookie?.() ?? []
  } catch {
    throw new ErrorDeNegocio('password_actual_invalida', 'Verifica tu clave actual e intenta de nuevo.')
  }

  await enTransaccion(ctx, async (tx) => {
    const [perfil] = await tx
      .update(perfilesStaff)
      .set({ requiereCambioPassword: false, updatedAt: ctx.ahora })
      .where(eq(perfilesStaff.usuarioId, usuarioId))
      .returning({ id: perfilesStaff.id })
    await registrarBitacora(tx, ctx, {
      accion: 'cambio_password_inicial',
      tabla: 'perfiles_staff',
      registroId: perfil?.id,
      detalle: { usuarioId },
    })
  })
  return { setCookies }
}

/**
 * Permite al colaborador rotar su propio autenticador TOTP verificando su contraseña actual.
 * Borra `dos_factores` y pone `twoFactorEnabled = false`, obligando a re-enrolar en `/activar-2fa`.
 */
export async function rotar2faPropioStaff(ctx: Contexto, authAdmin: Auth, entrada: unknown): Promise<void> {
  if (ctx.actor.tipo !== 'staff') throw new ErrorDePermiso('administrar_usuarios')
  const usuarioId = ctx.actor.usuarioId
  await exigirDentroDeLimite({ db: ctx.db, clave: `rotar_2fa:staff:${usuarioId}`, ventanaSegundos: 60, maximo: 5, ahora: ctx.ahora })
  const datos = EntradaRotar2fa.parse(entrada)

  const [cuenta] = await ctx.db
    .select({ passwordHash: cuentas.password })
    .from(cuentas)
    .where(and(eq(cuentas.userId, usuarioId), eq(cuentas.providerId, 'credential')))
    .limit(1)
  if (!cuenta?.passwordHash) {
    throw new ErrorDeNegocio('password_actual_invalida', 'Verifica tu contraseña actual para reconfigurar tu autenticador.')
  }

  const authCtx = await authAdmin.$context
  const valida = await authCtx.password.verify({ hash: cuenta.passwordHash, password: datos.passwordActual })
  if (!valida) {
    throw new ErrorDeNegocio('password_actual_invalida', 'Verifica tu contraseña actual para reconfigurar tu autenticador.')
  }

  await enTransaccion(ctx, async (tx) => {
    const [perfil] = await tx.select().from(perfilesStaff).where(eq(perfilesStaff.usuarioId, usuarioId)).for('update')
    if (!perfil || !perfil.activo) throw new ErrorDeNegocio('perfil_no_encontrado', 'El usuario no es parte del staff activo.')

    await tx.delete(dosFactores).where(eq(dosFactores.userId, usuarioId))
    await tx.update(usuarios).set({ twoFactorEnabled: false, updatedAt: ctx.ahora }).where(eq(usuarios.id, usuarioId))
    await registrarBitacora(tx, ctx, {
      accion: 'rotacion_2fa_propio',
      tabla: 'perfiles_staff',
      registroId: perfil.id,
      detalle: { usuarioId },
    })
  })
}

/** Limpia la bandera de cambio obligatorio tras verificar que la contraseña realmente fue actualizada. */
export async function confirmarCambioPasswordStaff(ctx: Contexto): Promise<void> {
  if (ctx.actor.tipo !== 'staff') throw new ErrorDePermiso('administrar_usuarios')
  const usuarioId = ctx.actor.usuarioId
  const [cuenta] = await ctx.db
    .select({ createdAt: cuentas.createdAt, updatedAt: cuentas.updatedAt })
    .from(cuentas)
    .where(and(eq(cuentas.userId, usuarioId), eq(cuentas.providerId, 'credential')))
    .limit(1)
  if (!cuenta || cuenta.updatedAt.getTime() <= cuenta.createdAt.getTime()) {
    throw new ErrorDeNegocio('password_no_actualizada', 'Debes actualizar tu contraseña antes de confirmar el cambio.')
  }

  await enTransaccion(ctx, async (tx) => {
    const [perfil] = await tx
      .update(perfilesStaff)
      .set({ requiereCambioPassword: false, updatedAt: ctx.ahora })
      .where(eq(perfilesStaff.usuarioId, usuarioId))
      .returning({ id: perfilesStaff.id })
    await registrarBitacora(tx, ctx, {
      accion: 'cambio_password_inicial',
      tabla: 'perfiles_staff',
      registroId: perfil?.id,
      detalle: { usuarioId },
    })
  })
}
