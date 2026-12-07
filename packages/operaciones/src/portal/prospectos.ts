/**
 * @module @ruiz/operaciones/portal/prospectos
 * Captación pública de prospectos comerciales (`registrarProspecto`) con rate limit
 * anti-spam y pipeline CRM para seguimiento y asignación por parte de vendedores y admins.
 */

import { ErrorDePermiso, alcanceDe, autorizar } from '@ruiz/auth'
import { type Db, esquema } from '@ruiz/db'
import { ErrorDeNegocio } from '@ruiz/dominio'
import { and, asc, desc, eq, exists, ilike, inArray, ne, or } from 'drizzle-orm'
import { z } from 'zod'
import { id, opcional, texto, textoLargo } from '../catalogo/esquemas'
import { type Contexto, idDelActor } from '../contexto'
import { enTransaccion } from '../transaccion'

const { clientes, desarrollos, lotes, mensajesSoporte, prospectos, ticketsSoporte, usuarios } = esquema

export type EtapaProspecto = (typeof prospectos.$inferSelect)['etapa']
export type OrigenProspecto = (typeof prospectos.$inferSelect)['origen']

export interface ProspectoResumen {
  id: number
  nombre: string
  email: string
  telefono: string | null
  etapa: EtapaProspecto
  origen: OrigenProspecto
  loteInteresId: number | null
  loteClave: string | null
  desarrolloNombre: string | null
  asignadoA: string | null
  asignadoNombre: string | null
  clienteConvertidoId: number | null
  ticketOrigenId: number | null
  notas: string | null
  motivoDescarte: string | null
  proximoSeguimientoAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface DatosPrecargaCliente {
  nombre: string
  email: string
  telefono: string | null
  loteId: number | null
  prospectoId: number | null
  ticketId: number | null
}

/**
 * Carga en el servidor los datos de contacto de un prospecto o ticket por su ID para precargar
 * el formulario de alta de cliente sin exponer PII en parámetros de URL (`M-20`).
 */
export async function obtenerDatosPrecargaCliente(ctx: Contexto, entrada: unknown): Promise<DatosPrecargaCliente | null> {
  const alcance = alcanceProspectos(ctx.actor)
  if (alcance === 'ninguno') return null
  const f = z
    .strictObject({
      prospectoId: opcional(id),
      ticketId: opcional(id),
    })
    .parse(entrada ?? {})

  const actorId = idDelActor(ctx.actor) ?? ''

  if (f.prospectoId) {
    const [p] = await ctx.db.select().from(prospectos).where(eq(prospectos.id, f.prospectoId)).limit(1)
    if (!p) return null
    if (alcance === 'propios' && p.asignadoA !== null && p.asignadoA !== actorId) return null
    return {
      nombre: p.nombre,
      email: p.email.endsWith('.local') ? '' : p.email,
      telefono: p.telefono,
      loteId: p.loteInteresId,
      prospectoId: p.id,
      ticketId: p.ticketOrigenId,
    }
  }

  if (f.ticketId) {
    const [tk] = await ctx.db.select().from(ticketsSoporte).where(eq(ticketsSoporte.id, f.ticketId)).limit(1)
    if (!tk) return null
    if (alcance === 'propios' && tk.asignadoA !== null && tk.asignadoA !== actorId) return null
    const mensajes = await ctx.db
      .select({ cuerpo: mensajesSoporte.cuerpo })
      .from(mensajesSoporte)
      .where(eq(mensajesSoporte.ticketId, tk.id))
      .orderBy(asc(mensajesSoporte.id))
    let telefono: string | null = null
    for (const m of mensajes) {
      const encontrado = extraerTelefonoDeTexto(m.cuerpo)
      if (encontrado) {
        telefono = encontrado
        break
      }
    }
    return {
      nombre: tk.nombre,
      email: tk.email,
      telefono,
      loteId: tk.loteId,
      prospectoId: null,
      ticketId: tk.id,
    }
  }

  return null
}

/** Extrae el primer número telefónico legible desde el mensaje de un visitante/prospecto. */
export function extraerTelefonoDeTexto(cuerpo: string): string | null {
  const match = cuerpo.match(/(?:Tel[eé]fono|Tel|WhatsApp)\s*:\s*([+\d\s()-]{7,20})/i)
  const limpio = match?.[1]?.trim()
  return limpio && limpio.length >= 7 ? limpio.slice(0, 20) : null
}

const EntradaCrearProspecto = z.strictObject({
  nombre: texto(120).min(2, 'Captura el nombre del prospecto.'),
  email: z.email('Captura un correo electrónico válido.').max(254).transform((e) => e.toLowerCase()),
  telefono: opcional(z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, 'Captura un teléfono válido (mínimo 7 dígitos).')),
  origen: z.enum(esquema.origenProspecto.enumValues).default('manual'),
  loteInteresId: opcional(id),
  notas: opcional(textoLargo(2000)),
  proximoSeguimientoAt: z.coerce.date().nullable().optional(),
})

function alcanceProspectos(actor: Contexto['actor']): 'todos' | 'propios' | 'ninguno' {
  const soporte = alcanceDe(actor, 'atender_soporte')
  if (soporte !== 'ninguno') return soporte
  return alcanceDe(actor, 'gestionar_cotizaciones')
}

/** Registra manualmente un prospecto en el pipeline CRM comercial bajo permiso `atender_soporte` o `gestionar_cotizaciones`. */
export async function crearProspecto(ctx: Contexto, entrada: unknown): Promise<typeof prospectos.$inferSelect> {
  if (alcanceProspectos(ctx.actor) === 'ninguno') throw new ErrorDePermiso('atender_soporte')
  const datos = EntradaCrearProspecto.parse(entrada)

  return enTransaccion(ctx, async (tx) => {
    if (datos.loteInteresId) {
      const [lote] = await tx.select({ id: lotes.id }).from(lotes).where(eq(lotes.id, datos.loteInteresId))
      if (!lote) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote de interés no existe.')
    }

    const [creado] = await tx
      .insert(prospectos)
      .values({
        nombre: datos.nombre,
        email: datos.email,
        telefono: datos.telefono ?? null,
        etapa: 'nuevo',
        origen: datos.origen,
        loteInteresId: datos.loteInteresId ?? null,
        asignadoA: ctx.actor.tipo === 'staff' ? ctx.actor.usuarioId : null,
        notas: datos.notas ?? null,
        proximoSeguimientoAt: datos.proximoSeguimientoAt ?? null,
        createdBy: idDelActor(ctx.actor),
        createdAt: ctx.ahora,
        updatedAt: ctx.ahora,
      })
      .returning()

    return creado!
  })
}

async function hidratarProspectos(db: Db, filas: (typeof prospectos.$inferSelect)[]): Promise<ProspectoResumen[]> {
  if (filas.length === 0) return []
  const loteIds = [...new Set(filas.map((p) => p.loteInteresId).filter((x): x is number => x !== null))]
  const asignadoIds = [...new Set(filas.map((p) => p.asignadoA).filter((x): x is string => x !== null))]

  const [infoLotes, infoStaff] = await Promise.all([
    loteIds.length > 0
      ? db
        .select({ id: lotes.id, clave: lotes.clave, desarrolloNombre: desarrollos.nombre })
        .from(lotes)
        .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
        .where(inArray(lotes.id, loteIds))
      : Promise.resolve([]),
    asignadoIds.length > 0
      ? db.select({ id: usuarios.id, name: usuarios.name }).from(usuarios).where(inArray(usuarios.id, asignadoIds))
      : Promise.resolve([]),
  ])

  const lotePorId = new Map(infoLotes.map((l) => [l.id, l]))
  const staffPorId = new Map(infoStaff.map((u) => [u.id, u.name]))

  return filas.map((p) => {
    const l = p.loteInteresId ? lotePorId.get(p.loteInteresId) : undefined
    return {
      id: p.id,
      nombre: p.nombre,
      email: p.email,
      telefono: p.telefono,
      etapa: p.etapa,
      origen: p.origen,
      loteInteresId: p.loteInteresId,
      loteClave: l?.clave ?? null,
      desarrolloNombre: l?.desarrolloNombre ?? null,
      asignadoA: p.asignadoA,
      asignadoNombre: p.asignadoA ? (staffPorId.get(p.asignadoA) ?? null) : null,
      clienteConvertidoId: p.clienteConvertidoId,
      ticketOrigenId: p.ticketOrigenId,
      notas: p.notas,
      motivoDescarte: p.motivoDescarte,
      proximoSeguimientoAt: p.proximoSeguimientoAt,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }
  })
}

export async function listarProspectos(ctx: Contexto, filtro?: unknown): Promise<ProspectoResumen[]> {
  const alcance = alcanceProspectos(ctx.actor)
  if (alcance === 'ninguno') throw new ErrorDePermiso('atender_soporte')
  const f = z
    .strictObject({
      etapa: opcional(z.enum(esquema.etapaProspecto.enumValues)),
      soloActivos: z.boolean().optional(),
      busqueda: opcional(texto(80)),
      asignadoA: opcional(texto(120)),
    })
    .parse(filtro ?? {})

  const asignadoEfectivo = alcance === 'propios' ? (idDelActor(ctx.actor) ?? '') : (f.asignadoA ?? null)
  const q = f.busqueda?.trim()
  const patron = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null

  const condiciones = [
    ...(asignadoEfectivo ? [eq(prospectos.asignadoA, asignadoEfectivo)] : []),
    ...(f.etapa ? [eq(prospectos.etapa, f.etapa)] : []),
    ...(f.soloActivos ? [ne(prospectos.etapa, 'ganado'), ne(prospectos.etapa, 'descartado')] : []),
    ...(patron
      ? [
        or(
          ilike(prospectos.nombre, patron),
          ilike(prospectos.email, patron),
          ilike(prospectos.telefono, patron),
          exists(
            ctx.db
              .select({ id: lotes.id })
              .from(lotes)
              .where(and(eq(lotes.id, prospectos.loteInteresId), ilike(lotes.clave, patron))),
          ),
        ),
      ]
      : []),
  ]

  const filas = await ctx.db
    .select()
    .from(prospectos)
    .where(condiciones.length > 0 ? and(...condiciones) : undefined)
    .orderBy(desc(prospectos.updatedAt), desc(prospectos.id))
    .limit(150)

  return hidratarProspectos(ctx.db, filas)
}

/** Avanza o descarta un prospecto en el pipeline comercial sincronizando su ticket origen si existe. */
export async function actualizarSeguimientoProspecto(ctx: Contexto, entrada: unknown): Promise<typeof prospectos.$inferSelect> {
  const alcance = alcanceProspectos(ctx.actor)
  if (alcance === 'ninguno') throw new ErrorDePermiso('atender_soporte')
  const datos = z
    .strictObject({
      prospectoId: id,
      etapa: z.enum(esquema.etapaProspecto.enumValues),
      notas: z.preprocess((v) => (v === '' ? null : v), textoLargo(2000).nullable()).optional(),
      motivoDescarte: opcional(texto(300)),
      proximoSeguimientoAt: z.coerce.date().nullable().optional(),
    })
    .parse(entrada)

  if (datos.etapa === 'descartado' && (!datos.motivoDescarte || datos.motivoDescarte.trim().length < 3)) {
    throw new ErrorDeNegocio('motivo_descarte_requerido', 'Indica el motivo por el cual se descarta el prospecto.')
  }

  return enTransaccion(ctx, async (tx) => {
    const [actual] = await tx.select().from(prospectos).where(eq(prospectos.id, datos.prospectoId)).for('update')
    if (!actual) throw new ErrorDeNegocio('prospecto_no_encontrado', 'El prospecto no existe.')
    if (alcance === 'propios' && (!actual.asignadoA || actual.asignadoA !== idDelActor(ctx.actor))) {
      throw new ErrorDePermiso('gestionar_cotizaciones')
    }

    const asignadoA = ctx.actor.tipo === 'staff' ? (actual.asignadoA ?? ctx.actor.usuarioId) : actual.asignadoA
    const [actualizado] = await tx
      .update(prospectos)
      .set({
        etapa: datos.etapa,
        asignadoA,
        ...(datos.notas !== undefined ? { notas: datos.notas } : {}),
        motivoDescarte: datos.etapa === 'descartado' ? datos.motivoDescarte : null,
        ...(datos.proximoSeguimientoAt !== undefined ? { proximoSeguimientoAt: datos.proximoSeguimientoAt } : {}),
        updatedAt: ctx.ahora,
      })
      .where(eq(prospectos.id, actual.id))
      .returning()

    if (actual.ticketOrigenId) {
      const estadoTicket =
        datos.etapa === 'descartado'
          ? ('cerrado' as const)
          : datos.etapa === 'ganado'
            ? ('resuelto' as const)
            : datos.etapa === 'nuevo'
              ? undefined
              : ('en_revision' as const)
      if (estadoTicket) {
        await tx
          .update(ticketsSoporte)
          .set({ estado: estadoTicket, asignadoA, updatedAt: ctx.ahora })
          .where(eq(ticketsSoporte.id, actual.ticketOrigenId))
      }
    }

    return actualizado!
  })
}

/** Convierte un prospecto en cliente formalizado marcando etapa `ganado` y ligando su ticket origen. */
export async function vincularProspectoACliente(ctx: Contexto, entrada: unknown): Promise<void> {
  if (ctx.actor.tipo !== 'staff') throw new ErrorDePermiso('atender_soporte')
  autorizar(ctx.actor, 'atender_soporte')
  const staffUsuarioId = ctx.actor.usuarioId
  const datos = z.strictObject({ prospectoId: id, clienteId: id }).parse(entrada)

  await enTransaccion(ctx, async (tx) => {
    const [p] = await tx.select().from(prospectos).where(eq(prospectos.id, datos.prospectoId)).for('update')
    if (!p) throw new ErrorDeNegocio('prospecto_no_encontrado', 'El prospecto no existe.')
    const [cli] = await tx.select({ id: clientes.id }).from(clientes).where(eq(clientes.id, datos.clienteId))
    if (!cli) throw new ErrorDeNegocio('cliente_no_encontrado', 'El cliente no existe.')

    const asignadoA = p.asignadoA ?? staffUsuarioId
    await tx
      .update(prospectos)
      .set({
        etapa: 'ganado',
        clienteConvertidoId: cli.id,
        asignadoA,
        updatedAt: ctx.ahora,
      })
      .where(or(eq(prospectos.id, p.id), p.ticketOrigenId ? eq(prospectos.ticketOrigenId, p.ticketOrigenId) : eq(prospectos.id, p.id)))

    if (p.ticketOrigenId) {
      await tx
        .update(ticketsSoporte)
        .set({ clienteId: cli.id, asignadoA, updatedAt: ctx.ahora })
        .where(eq(ticketsSoporte.id, p.ticketOrigenId))
    }
  })
}
