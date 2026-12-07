/**
 * @module @ruiz/operaciones/ventas
 * Ciclo de vida completo de ventas y apartados (`apartarLote`, `crearYApartarLote`,
 * `formalizarVenta`, `cancelarVenta`, `vencerApartados`, `listarVentas`, `obtenerVenta`),
 * con bloqueos `FOR UPDATE`, copia inmutable de políticas y generación de corridas.
 */

import { type Actor, ErrorDePermiso, alcanceDe, autorizar } from '@ruiz/auth'
import { type Tx, esquema } from '@ruiz/db'
import {
  ErrorDeNegocio,
  type EstadoVenta,
  type FechaISO,
  type PlanDeVenta,
  calcularHashTerminosFormalizacion,
  calcularPlanDeVenta,
  esFechaISO,
  estadoEfectivoLote,
  hoyMx,
  sumarDias,
  validarTransicionLote,
  validarTransicionVenta,
} from '@ruiz/dominio'
import type { ClienteQuentli } from '@ruiz/quentli'
import { and, asc, desc, eq, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { id, opcional, pesos, texto } from '../catalogo/esquemas'
import { restriccionDe } from '../catalogo/lotes'
import { cargarClienteAutorizado } from '../clientes/clientes'
import { resolverPoliticaFinancieraVigente } from '../configuracion/sistema'
import { type Contexto, idDelActor } from '../contexto'
import { logger } from '../infra/logger'
import { actualizarEstadoVentaPorPagos } from '../pagos/caja'
import { cargarEstadosCuentaEnLote } from '../pagos/estado-cuenta'
import { cancelarFacturasQuentli } from '../pagos/soporte-pasarela'
import { crearDevolucionPorCancelacionEnTx } from '../posventa/devoluciones'
import { enTransaccion, registrarBitacora } from '../transaccion'

const { clientes, cobros, contratos, convenios, cuotas, desarrollos, lotes, ventas } = esquema

export type Venta = typeof ventas.$inferSelect
export type Cuota = typeof cuotas.$inferSelect

const esVendedor = (actor: Actor) => actor.tipo === 'staff' && (actor.rol === 'vendedor' || actor.rol === 'vendedor_externo')
const fecha = z.string().refine(esFechaISO, 'La fecha no es válida.') as unknown as z.ZodType<FechaISO>

async function bloquearVenta(tx: Tx, ventaId: number): Promise<Venta> {
  const [venta] = await tx.select().from(ventas).where(eq(ventas.id, ventaId)).for('update')
  if (!venta) throw new ErrorDeNegocio('venta_no_encontrada', 'La venta no existe.')
  return venta
}

/**
 * Aparta un lote para un cliente: nace la venta `apartada`, el lote pasa a `apartado` y se
 * genera la cuota del apartado. Todo en una transacción, con el lote bloqueado (A-08).
 */
export async function apartarLote(ctx: Contexto, entrada: unknown): Promise<Venta> {
  const datos = z.strictObject({ loteId: id, clienteId: id }).parse(entrada)
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('apartar_lote')

  try {
    return await enTransaccion(ctx, async (tx) => {
      // El alcance "propios" se evalúa sobre el CLIENTE: un externo solo aparta para los suyos.
      const cliente = await cargarClienteAutorizado(ctx, tx, datos.clienteId, 'apartar_lote')
      if (cliente.estado !== 'activo') throw new ErrorDeNegocio('cliente_inactivo', 'El cliente no está activo.')

      const [lote] = await tx.select().from(lotes).where(eq(lotes.id, datos.loteId)).for('update')
      if (!lote) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote no existe.')
      if (estadoEfectivoLote(lote, ctx.ahora) !== 'disponible') throw new ErrorDeNegocio('lote_no_disponible', 'El lote ya no está disponible.')

      const [desarrollo] = await tx.select().from(desarrollos).where(eq(desarrollos.id, lote.desarrolloId))
      if (!desarrollo || desarrollo.estado !== 'activo') throw new ErrorDeNegocio('desarrollo_inactivo', 'El desarrollo no está activo.')
      if (desarrollo.montoApartadoCentavos >= lote.precioCentavos) throw new ErrorDeNegocio('apartado_invalido', 'El apartado del desarrollo es mayor o igual que el precio del lote.')

      const vence = new Date(ctx.ahora.getTime() + desarrollo.horasApartado * 3_600_000)
      const [venta] = await tx
        .insert(ventas)
        .values({
          loteId: lote.id,
          clienteId: cliente.id,
          origen: ctx.actor.tipo === 'staff' && ctx.actor.rol === 'vendedor_externo' ? 'vendedor_externo' : 'staff',
          vendedorUsuarioId: esVendedor(ctx.actor) ? responsable : cliente.vendedorUsuarioId,
          precioListaCentavos: lote.precioCentavos,
          precioCentavos: lote.precioCentavos,
          apartadoCentavos: desarrollo.montoApartadoCentavos,
          apartadoVenceAt: vence,
          createdBy: responsable,
          createdAt: ctx.ahora,
          updatedAt: ctx.ahora,
        })
        .returning()

      await tx.insert(cuotas).values({ ventaId: venta!.id, tipo: 'apartado', numero: 1, fechaVencimiento: hoyMx(vence), montoCentavos: desarrollo.montoApartadoCentavos, createdAt: ctx.ahora })
      // Si venía de un bloqueo vencido, se limpian sus datos (la base exige coherencia).
      await tx.update(lotes).set({ estado: 'apartado', bloqueadoPor: null, bloqueadoHasta: null, motivoBloqueo: null, updatedAt: ctx.ahora }).where(eq(lotes.id, lote.id))
      return venta!
    })
  } catch (e) {
    const restriccion = restriccionDe(e)
    if (restriccion === 'ventas_un_lote_vigente') throw new ErrorDeNegocio('lote_no_disponible', 'El lote ya no está disponible.')
    if (restriccion === 'clientes_email_unico') throw new ErrorDeNegocio('email_en_uso', 'Ya existe un cliente activo con ese correo.')
    throw e
  }
}

const EntradaCrearYApartar = z.strictObject({
  loteId: id,
  nombre: texto(80).min(1, 'Captura el nombre del prospecto.'),
  apellidoPaterno: texto(80).min(1, 'Captura el apellido paterno.'),
  apellidoMaterno: opcional(texto(80)),
  email: opcional(z.email().max(254).transform((e) => e.toLowerCase())),
  telefono: opcional(z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, 'El teléfono no es válido.')),
})

/**
 * Flujo ágil en una sola transacción (p. ej. vendedores externos o sala de ventas):
 * crea el expediente del cliente ligado al vendedor y aparta el lote inmediatamente.
 */
export async function crearYApartarLote(ctx: Contexto, entrada: unknown): Promise<{ venta: Venta; clienteId: number }> {
  const datos = EntradaCrearYApartar.parse(entrada)
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('apartar_lote')
  autorizar(ctx.actor, 'editar_clientes', { propietarioUsuarioId: responsable })
  autorizar(ctx.actor, 'apartar_lote', { propietarioUsuarioId: responsable })

  try {
    return await enTransaccion(ctx, async (tx) => {
      const [lote] = await tx.select().from(lotes).where(eq(lotes.id, datos.loteId)).for('update')
      if (!lote) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote no existe.')
      if (estadoEfectivoLote(lote, ctx.ahora) !== 'disponible') throw new ErrorDeNegocio('lote_no_disponible', 'El lote ya no está disponible.')

      const [desarrollo] = await tx.select().from(desarrollos).where(eq(desarrollos.id, lote.desarrolloId))
      if (!desarrollo || desarrollo.estado !== 'activo') throw new ErrorDeNegocio('desarrollo_inactivo', 'El desarrollo no está activo.')
      if (desarrollo.montoApartadoCentavos >= lote.precioCentavos) throw new ErrorDeNegocio('apartado_invalido', 'El apartado del desarrollo es mayor o igual que el precio del lote.')

      const [cliente] = await tx
        .insert(clientes)
        .values({
          nombre: datos.nombre,
          apellidoPaterno: datos.apellidoPaterno,
          apellidoMaterno: datos.apellidoMaterno,
          email: datos.email,
          telefono: datos.telefono,
          vendedorUsuarioId: esVendedor(ctx.actor) ? responsable : null,
          createdBy: responsable,
          createdAt: ctx.ahora,
          updatedAt: ctx.ahora,
        })
        .returning()

      const vence = new Date(ctx.ahora.getTime() + desarrollo.horasApartado * 3_600_000)
      const [venta] = await tx
        .insert(ventas)
        .values({
          loteId: lote.id,
          clienteId: cliente!.id,
          origen: ctx.actor.tipo === 'staff' && ctx.actor.rol === 'vendedor_externo' ? 'vendedor_externo' : 'staff',
          vendedorUsuarioId: esVendedor(ctx.actor) ? responsable : null,
          precioListaCentavos: lote.precioCentavos,
          precioCentavos: lote.precioCentavos,
          apartadoCentavos: desarrollo.montoApartadoCentavos,
          apartadoVenceAt: vence,
          createdBy: responsable,
          createdAt: ctx.ahora,
          updatedAt: ctx.ahora,
        })
        .returning()

      await tx.insert(cuotas).values({ ventaId: venta!.id, tipo: 'apartado', numero: 1, fechaVencimiento: hoyMx(vence), montoCentavos: desarrollo.montoApartadoCentavos, createdAt: ctx.ahora })
      await tx.update(lotes).set({ estado: 'apartado', bloqueadoPor: null, bloqueadoHasta: null, motivoBloqueo: null, updatedAt: ctx.ahora }).where(eq(lotes.id, lote.id))
      return { venta: venta!, clienteId: cliente!.id }
    })
  } catch (e) {
    const restriccion = restriccionDe(e)
    if (restriccion === 'ventas_un_lote_vigente') throw new ErrorDeNegocio('lote_no_disponible', 'El lote ya no está disponible.')
    if (restriccion === 'clientes_email_unico') throw new ErrorDeNegocio('email_en_uso', 'Ya existe un cliente activo con ese correo.')
    throw e
  }
}

const EntradaFormalizar = z.strictObject({
  ventaId: id,
  enganche: pesos,
  plazoMeses: z.coerce.number().int().min(1).max(360),
  fechaPrimeraCuota: fecha,
  fechaContrato: opcional(fecha),
  descuento: opcional(pesos),
  descuentoMotivo: opcional(texto(200)),
  /** `true` = solo calcula y devuelve el plan; no escribe nada. */
  soloVistaPrevia: z.boolean().default(false),
  /** M-38: huella de los términos previsualizados que el operador confirmó. */
  hashTerminosPrevisualizados: opcional(texto(64)),
  /** M-38: cuando es `true`, obliga a que `hashTerminosPrevisualizados` coincida con los términos actuales. */
  exigirHashVistaPrevia: z.boolean().default(false),
})

export interface ResultadoFormalizar {
  plan: PlanDeVenta
  engancheVenceFecha: FechaISO
  hashTerminos: string
  /** `null` en vista previa. */
  venta: Venta | null
}

/**
 * Fija los términos de la venta y genera el plan de pagos (enganche + mensualidades).
 * Una venta se formaliza UNA vez. La política de recargo y la tolerancia se copian del
 * desarrollo en este momento; el descuento exige `autorizar_descuento` y un motivo.
 *
 * F-20 (D3): si la venta viene de una cotización con descuento, ese descuento ya está autorizado y
 * se conserva cuando no se captura otro. Cambiarlo o quitarlo exige `autorizar_descuento`.
 */
export async function formalizarVenta(ctx: Contexto, entrada: unknown): Promise<ResultadoFormalizar> {
  const datos = EntradaFormalizar.parse(entrada)
  autorizar(ctx.actor, 'formalizar_venta')
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('formalizar_venta')

  return enTransaccion(ctx, async (tx) => {
    const venta = await bloquearVenta(tx, datos.ventaId)
    if (venta.estado === 'cancelada' || venta.estado === 'liquidada') throw new ErrorDeNegocio('venta_cerrada', `Una venta ${venta.estado} no se puede formalizar.`)
    if (venta.formalizadaAt) throw new ErrorDeNegocio('venta_ya_formalizada', 'Esta venta ya está formalizada.')

    const descuentoCotizado = venta.descuentoCentavos
    const descuento = datos.descuento ?? descuentoCotizado
    const conservaCotizado = descuento === descuentoCotizado
    if (!conservaCotizado) {
      autorizar(ctx.actor, 'autorizar_descuento')
      if (descuento > 0 && (!datos.descuentoMotivo || datos.descuentoMotivo.length < 5)) {
        throw new ErrorDeNegocio('descuento_sin_motivo', 'Un descuento necesita un motivo.')
      }
    }

    const [lote] = await tx.select().from(lotes).where(eq(lotes.id, venta.loteId)).for('update')
    const [desarrollo] = await tx.select().from(desarrollos).where(eq(desarrollos.id, lote!.desarrolloId))
    const hoy = hoyMx(ctx.ahora)
    if (datos.fechaPrimeraCuota < hoy) throw new ErrorDeNegocio('fecha_pasada', 'La primera mensualidad no puede ser anterior a hoy.')

    const plan = calcularPlanDeVenta({
      precioLista: venta.precioListaCentavos,
      descuento,
      enganche: datos.enganche,
      apartado: venta.apartadoCentavos,
      engancheMinimo: desarrollo!.engancheMinimoCentavos,
      plazoMeses: datos.plazoMeses,
      fechaPrimeraCuota: datos.fechaPrimeraCuota,
      tasaInteres: 0,
    })
    const engancheVenceFecha = sumarDias(hoy, desarrollo!.diasEnganche)
    const fechaContratoEfectiva = datos.fechaContrato ?? hoy
    const hashTerminos = calcularHashTerminosFormalizacion({
      ventaId: venta.id,
      precioCentavos: plan.precio,
      descuentoCentavos: descuento,
      engancheRestanteCentavos: plan.engancheRestante,
      apartadoCentavos: venta.apartadoCentavos,
      plazoMeses: datos.plazoMeses,
      fechaPrimeraCuota: datos.fechaPrimeraCuota,
      fechaContrato: fechaContratoEfectiva,
    })
    if (datos.soloVistaPrevia) return { plan, engancheVenceFecha, hashTerminos, venta: null }

    if (datos.exigirHashVistaPrevia && !datos.hashTerminosPrevisualizados) {
      throw new ErrorDeNegocio(
        'vista_previa_requerida',
        'Calcula y revisa la vista previa del plan antes de formalizar la venta.',
      )
    }
    if (datos.hashTerminosPrevisualizados && datos.hashTerminosPrevisualizados !== hashTerminos) {
      throw new ErrorDeNegocio(
        'terminos_modificados_tras_vista_previa',
        'Los términos cambiaron respecto a la vista previa calculada. Revisa nuevamente el plan y vuelve a confirmar.',
      )
    }

    const politicaSnapshot = await resolverPoliticaFinancieraVigente(ctx.db, desarrollo!.id)

    const [actualizada] = await tx
      .update(ventas)
      .set({
        descuentoCentavos: descuento,
        descuentoMotivo: descuento === 0 ? null : conservaCotizado ? venta.descuentoMotivo : (datos.descuentoMotivo ?? null),
        descuentoAutorizadoPor: descuento === 0 ? null : conservaCotizado ? venta.descuentoAutorizadoPor : responsable,
        precioCentavos: plan.precio,
        engancheCentavos: datos.enganche,
        engancheVenceFecha,
        plazoMeses: datos.plazoMeses,
        fechaPrimeraCuota: datos.fechaPrimeraCuota,
        diasTolerancia: desarrollo!.diasToleranciaDefault,
        recargoTarifaCentavos: desarrollo!.recargoTarifaCentavos,
        recargoPeriodoDias: desarrollo!.recargoPeriodoDias,
        fechaContrato: datos.fechaContrato ?? hoy,
        formalizadaAt: ctx.ahora,
        formalizadaPor: responsable,
        politicaSnapshot,
        updatedAt: ctx.ahora,
      })
      .where(eq(ventas.id, venta.id))
      .returning()

    const nuevas: (typeof cuotas.$inferInsert)[] = plan.mensualidades.map((m) => ({
      ventaId: venta.id,
      tipo: 'mensualidad',
      numero: m.numero,
      fechaVencimiento: m.fechaVencimiento,
      montoCentavos: m.montoCentavos,
      createdAt: ctx.ahora,
    }))
    if (plan.engancheRestante > 0) nuevas.unshift({ ventaId: venta.id, tipo: 'enganche', numero: 1, fechaVencimiento: engancheVenceFecha, montoCentavos: plan.engancheRestante, createdAt: ctx.ahora })
    await tx.insert(cuotas).values(nuevas)

    validarTransicionLote(lote!.estado, 'vendido')
    await tx.update(lotes).set({ estado: 'vendido', updatedAt: ctx.ahora }).where(eq(lotes.id, lote!.id))
    const nuevoEstado = await actualizarEstadoVentaPorPagos(tx, ctx, venta.id)
    return { plan, engancheVenceFecha, hashTerminos, venta: { ...actualizada!, estado: nuevoEstado } }
  })
}

/** Cancela dentro de una transacción ya abierta: venta, cuotas vigentes, cobros, convenios y lote, juntos. */
async function cancelarEnTx(
  tx: Tx,
  ctx: Contexto,
  venta: Venta,
  motivo: string,
  devolucionOpciones?: { numeroParcialidades?: number; primeraFecha?: FechaISO },
): Promise<{ venta: Venta; facturasCancelarIds: (string | null)[] }> {
  validarTransicionVenta(venta.estado, 'cancelada')
  const [lote] = await tx.select().from(lotes).where(eq(lotes.id, venta.loteId)).for('update')
  validarTransicionLote(lote!.estado, 'disponible')

  const [cancelada] = await tx
    .update(ventas)
    .set({ estado: 'cancelada', canceladaAt: ctx.ahora, motivoCancelacion: motivo, canceladaPor: idDelActor(ctx.actor), updatedAt: ctx.ahora })
    .where(eq(ventas.id, venta.id))
    .returning()
  await tx.update(cuotas).set({ estado: 'cancelada' }).where(and(eq(cuotas.ventaId, venta.id), eq(cuotas.estado, 'vigente')))
  const cobrosCancelados = await tx
    .update(cobros)
    .set({ estado: 'cancelado', updatedAt: ctx.ahora })
    .where(and(eq(cobros.ventaId, venta.id), eq(cobros.estado, 'pendiente')))
    .returning({ pasarelaObjetoId: cobros.pasarelaObjetoId })
  await tx
    .update(convenios)
    .set({ estado: 'cancelado', canceladoMotivo: motivo, canceladoPor: idDelActor(ctx.actor), canceladoAt: ctx.ahora, updatedAt: ctx.ahora })
    .where(and(eq(convenios.ventaId, venta.id), eq(convenios.estado, 'vigente')))
  await tx
    .update(contratos)
    .set({ estado: 'cancelado', canceladoAt: ctx.ahora, canceladoMotivo: motivo, canceladoPor: idDelActor(ctx.actor) })
    .where(and(eq(contratos.ventaId, venta.id), inArray(contratos.estado, ['borrador', 'generado', 'firmado'])))
  await tx.update(lotes).set({ estado: 'disponible', updatedAt: ctx.ahora }).where(eq(lotes.id, lote!.id))

  if (ctx.actor.tipo === 'staff') {
    await crearDevolucionPorCancelacionEnTx(tx, ctx, {
      ventaId: venta.id,
      precioCentavos: venta.precioCentavos,
      formalizada: venta.formalizadaAt !== null,
      motivo,
      numeroParcialidades: devolucionOpciones?.numeroParcialidades,
      primeraFecha: devolucionOpciones?.primeraFecha,
      politicaDevolucion: venta.politicaSnapshot?.devolucion,
    })
  }
  return { venta: cancelada!, facturasCancelarIds: cobrosCancelados.map((c) => c.pasarelaObjetoId) }
}

/**
 * Cancela una venta: no se borra, queda con motivo y responsable, y el lote vuelve a estar
 * disponible. Si está formalizada y pagó más del 20% del precio, genera automáticamente la
 * devolución programada (Fase 4).
 */
export async function cancelarVenta(ctx: Contexto, entrada: unknown, quentli?: ClienteQuentli | null): Promise<Venta> {
  const datos = z
    .strictObject({
      ventaId: id,
      motivo: texto(300).min(5, 'Explica el motivo de la cancelación.'),
      numeroParcialidades: opcional(z.coerce.number().int().min(1).max(60)),
      primeraFechaDevolucion: opcional(fecha),
    })
    .parse(entrada)
  const res = await enTransaccion(ctx, async (tx) => {
    const venta = await bloquearVenta(tx, datos.ventaId)
    autorizar(ctx.actor, venta.formalizadaAt ? 'cancelar_venta' : 'cancelar_apartado')
    return cancelarEnTx(tx, ctx, venta, datos.motivo, {
      numeroParcialidades: datos.numeroParcialidades ?? undefined,
      primeraFecha: datos.primeraFechaDevolucion ?? undefined,
    })
  })
  await cancelarFacturasQuentli(quentli, res.facturasCancelarIds)
  return res.venta
}

/**
 * Tarea programada de solo alerta: detecta apartados SIN formalizar cuyo plazo venció.
 * Por política operativa, nunca cancela ventas ni libera lotes automáticamente; solo el
 * personal autorizado cancela ventas o un administrador aprueba extensión de vigencia.
 */
export async function vencerApartados(
  ctx: Contexto,
): Promise<{ vencidos: number; alertados: number; ventasPendientesIds: number[] }> {
  if (ctx.actor.tipo !== 'sistema' || ctx.actor.proceso !== 'cron') throw new ErrorDePermiso('cancelar_apartado')
  const candidatas = await ctx.db
    .select({ id: ventas.id })
    .from(ventas)
    .where(and(eq(ventas.estado, 'apartada'), isNull(ventas.formalizadaAt), lte(ventas.apartadoVenceAt, ctx.ahora)))
    .orderBy(asc(ventas.id))
    .limit(500)

  const ventasPendientesIds = candidatas.map((c) => c.id)
  if (ventasPendientesIds.length > 0) {
    logger.warn(
      { cantidad: ventasPendientesIds.length, ventasPendientesIds },
      'Apartados con plazo vencido requieren revisión del personal o extensión de vigencia por administrador',
    )
  }

  return { vencidos: 0, alertados: ventasPendientesIds.length, ventasPendientesIds }
}

const EntradaExtenderVigenciaVenta = z.strictObject({
  ventaId: id,
  tipo: z.enum(['apartado', 'enganche']),
  horasAdicionales: opcional(z.coerce.number().int().min(1).max(720)),
  nuevaFechaEnganche: opcional(fecha),
  motivo: texto(300).min(5, 'Explica el motivo de la extensión o prórroga.'),
})

/** Aprueba extensión de vigencia para apartado o enganche vencido/vigente. Solo `admin` (`aprobar_extension_vigencia`). */
export async function extenderVigenciaVenta(ctx: Contexto, entrada: unknown): Promise<Venta> {
  const datos = EntradaExtenderVigenciaVenta.parse(entrada)
  autorizar(ctx.actor, 'aprobar_extension_vigencia')
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('aprobar_extension_vigencia')

  return enTransaccion(ctx, async (tx) => {
    const venta = await bloquearVenta(tx, datos.ventaId)
    if (datos.tipo === 'apartado') {
      if (venta.estado !== 'apartada' || venta.formalizadaAt !== null) {
        throw new ErrorDeNegocio('venta_no_elegible', 'Solo se puede extender la vigencia del apartado en ventas apartadas sin formalizar.')
      }
      if (!datos.horasAdicionales) {
        throw new ErrorDeNegocio('horas_requeridas', 'Captura las horas adicionales para extender la vigencia del apartado.')
      }
      const base = venta.apartadoVenceAt.getTime() > ctx.ahora.getTime() ? venta.apartadoVenceAt : ctx.ahora
      const nuevoVence = new Date(base.getTime() + datos.horasAdicionales * 3_600_000)
      const [actualizada] = await tx
        .update(ventas)
        .set({ apartadoVenceAt: nuevoVence, updatedAt: ctx.ahora })
        .where(eq(ventas.id, venta.id))
        .returning()
      await registrarBitacora(tx, ctx, {
        accion: 'extension_vigencia_apartado',
        tabla: 'ventas',
        registroId: venta.id,
        detalle: {
          anteriorVence: venta.apartadoVenceAt.toISOString(),
          nuevoVence: nuevoVence.toISOString(),
          motivo: datos.motivo,
        },
      })
      return actualizada!
    }

    if (venta.estado !== 'en_enganche') {
      throw new ErrorDeNegocio('venta_no_elegible', 'Solo se puede extender la fecha límite de enganche en ventas en enganche.')
    }
    const hoy = hoyMx(ctx.ahora)
    if (!datos.nuevaFechaEnganche || datos.nuevaFechaEnganche < hoy) {
      throw new ErrorDeNegocio('fecha_invalida', 'La nueva fecha límite de enganche debe ser igual o posterior a hoy.')
    }
    const [actualizada] = await tx
      .update(ventas)
      .set({ engancheVenceFecha: datos.nuevaFechaEnganche, updatedAt: ctx.ahora })
      .where(eq(ventas.id, venta.id))
      .returning()
    await tx
      .update(cuotas)
      .set({ fechaVencimiento: datos.nuevaFechaEnganche })
      .where(and(eq(cuotas.ventaId, venta.id), eq(cuotas.tipo, 'enganche'), eq(cuotas.estado, 'vigente')))
    await registrarBitacora(tx, ctx, {
      accion: 'extension_vigencia_enganche',
      tabla: 'ventas',
      registroId: venta.id,
      detalle: {
        anteriorFecha: venta.engancheVenceFecha,
        nuevaFecha: datos.nuevaFechaEnganche,
        motivo: datos.motivo,
      },
    })
    return actualizada!
  })
}

export interface VentaEnLista {
  id: number
  estado: EstadoVenta
  formalizada: boolean
  cliente: string
  clienteId: number
  vendedorUsuarioId: string | null
  lote: string
  desarrollo: string
  precioCentavos: number
  totalPagadoCentavos: number
  capitalCubiertoCentavos: number
  saldoRestanteCentavos: number
  saldoPendiente: boolean
  plazoVencido: boolean
  createdAt: Date
}

const nombreCliente = sql<string>`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno})`

const EntradaListarVentas = z.strictObject({
  clienteId: id.optional(),
  vendedorUsuarioId: opcional(texto(120)),
  estado: z.enum(esquema.estadoVenta.enumValues).optional(),
  busqueda: opcional(texto(120)),
})

const EntradaListarVentasPaginado = EntradaListarVentas.extend({
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  porPagina: z.coerce.number().int().min(10).max(200).optional(),
})

export interface ContadoresVentas {
  total: number
  apartadasOEnganche: number
  activas: number
  liquidadas: number
  canceladas: number
}

export interface VentasPaginadas {
  ventas: VentaEnLista[]
  totalFiltrado: number
  pagina: number
  porPagina: number
  totalPaginas: number
  contadores: ContadoresVentas
}

function escaparIlikeVentas(valor: string): string {
  return valor.replace(/[\\%_]/g, '\\$&')
}

async function hidratarVentasEnLista(
  ctx: Contexto,
  filas: {
    id: number
    estado: Venta['estado']
    formalizada: boolean
    cliente: string
    clienteId: number
    vendedorUsuarioId: string | null
    lote: string
    desarrollo: string
    precioCentavos: number
    createdAt: Date
  }[],
): Promise<VentaEnLista[]> {
  const idsConCuenta = filas.map((v) => v.id)
  const cuentas = idsConCuenta.length > 0 ? await cargarEstadosCuentaEnLote(ctx.db, idsConCuenta, ctx.ahora) : []
  const mapaCuentas = new Map(cuentas.map((c) => [c.venta.id, c]))
  const hoy = hoyMx(ctx.ahora)

  return filas.map((v) => {
    const c = mapaCuentas.get(v.id)
    if (!c) {
      return {
        ...v,
        totalPagadoCentavos: 0,
        capitalCubiertoCentavos: 0,
        saldoRestanteCentavos: 0,
        saldoPendiente: false,
        plazoVencido: false,
      }
    }
    const esActiva = c.venta.estado === 'apartada' || c.venta.estado === 'en_enganche' || c.venta.estado === 'activa'
    const apartadoVencido = c.venta.estado === 'apartada' && !c.venta.formalizadaAt && c.venta.apartadoVenceAt.getTime() <= ctx.ahora.getTime()
    const engancheVencido = c.venta.estado === 'en_enganche' && Boolean(c.venta.engancheVenceFecha) && c.venta.engancheVenceFecha! < hoy
    const cuotasVencidas = esActiva && c.saldos.some((s) => s.estaVencida && s.pendienteTotalCentavos > 0)
    const saldoRestanteCentavos = c.venta.estado === 'cancelada' ? 0 : c.resumen.saldoTotalOperacionCentavos
    const saldoPendiente = esActiva && (c.resumen.saldoTotalOperacionCentavos > 0 || apartadoVencido || engancheVencido)
    return {
      ...v,
      totalPagadoCentavos: c.resumen.totalPagadoVigenteCentavos,
      capitalCubiertoCentavos: c.resumen.capitalCubiertoPrecioCentavos,
      saldoRestanteCentavos,
      saldoPendiente,
      plazoVencido: esActiva && (apartadoVencido || engancheVencido || cuotasVencidas),
    }
  })
}

function construirCondicionesVentas(
  alcance: 'todos' | 'propios',
  actorId: string,
  filtro: z.infer<typeof EntradaListarVentas>,
) {
  const vendedorEfectivo = alcance === 'propios' ? actorId : (filtro.vendedorUsuarioId ?? null)
  const q = filtro.busqueda?.trim()
  const patron = q ? `%${escaparIlikeVentas(q)}%` : null
  const folioNumerico = q && /^#?\d+$/.test(q) ? Number(q.replace(/^#/, '')) : null

  const condicionAlcance = vendedorEfectivo ? eq(ventas.vendedorUsuarioId, vendedorEfectivo) : undefined
  const condicionFiltros = and(
    condicionAlcance,
    filtro.clienteId ? eq(ventas.clienteId, filtro.clienteId) : undefined,
    filtro.estado ? eq(ventas.estado, filtro.estado) : undefined,
    patron
      ? or(
        folioNumerico !== null && Number.isSafeInteger(folioNumerico) ? eq(ventas.id, folioNumerico) : undefined,
        sql`${nombreCliente} ILIKE ${patron}`,
        ilike(lotes.clave, patron),
        ilike(desarrollos.nombre, patron),
      )
      : undefined,
  )
  return { condicionAlcance, condicionFiltros }
}

/** Lista paginada de ventas con contadores globales calculados en SQL (`COUNT ... FILTER`, F-18). */
export async function listarVentasPaginado(ctx: Contexto, entrada?: unknown): Promise<VentasPaginadas> {
  const filtro = EntradaListarVentasPaginado.parse(entrada ?? {})
  const alcance = alcanceDe(ctx.actor, 'ver_ventas')
  if (alcance === 'ninguno') throw new ErrorDePermiso('ver_ventas')

  const pagina = filtro.pagina ?? 1
  const porPagina = filtro.porPagina ?? 50
  const offset = (pagina - 1) * porPagina
  const { condicionAlcance, condicionFiltros } = construirCondicionesVentas(alcance, idDelActor(ctx.actor) ?? '', filtro)

  const [contFilas, totalFilas, filas] = await Promise.all([
    ctx.db
      .select({
        total: sql<number>`count(*)::int`,
        apartadasOEnganche: sql<number>`count(*) FILTER (WHERE ${ventas.estado} IN ('apartada', 'en_enganche'))::int`,
        activas: sql<number>`count(*) FILTER (WHERE ${ventas.estado} = 'activa')::int`,
        liquidadas: sql<number>`count(*) FILTER (WHERE ${ventas.estado} = 'liquidada')::int`,
        canceladas: sql<number>`count(*) FILTER (WHERE ${ventas.estado} = 'cancelada')::int`,
      })
      .from(ventas)
      .where(condicionAlcance),
    ctx.db
      .select({ total: sql<number>`count(*)::int` })
      .from(ventas)
      .innerJoin(clientes, eq(clientes.id, ventas.clienteId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .where(condicionFiltros),
    ctx.db
      .select({
        id: ventas.id,
        estado: ventas.estado,
        formalizada: sql<boolean>`${ventas.formalizadaAt} IS NOT NULL`,
        cliente: nombreCliente,
        clienteId: ventas.clienteId,
        vendedorUsuarioId: ventas.vendedorUsuarioId,
        lote: lotes.clave,
        desarrollo: desarrollos.nombre,
        precioCentavos: ventas.precioCentavos,
        createdAt: ventas.createdAt,
      })
      .from(ventas)
      .innerJoin(clientes, eq(clientes.id, ventas.clienteId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .where(condicionFiltros)
      .orderBy(desc(ventas.id))
      .limit(porPagina)
      .offset(offset),
  ])

  const totalFiltrado = Number(totalFilas[0]?.total ?? 0)
  const cont = contFilas[0]
  return {
    ventas: await hidratarVentasEnLista(ctx, filas),
    totalFiltrado,
    pagina,
    porPagina,
    totalPaginas: Math.max(1, Math.ceil(totalFiltrado / porPagina)),
    contadores: {
      total: Number(cont?.total ?? 0),
      apartadasOEnganche: Number(cont?.apartadasOEnganche ?? 0),
      activas: Number(cont?.activas ?? 0),
      liquidadas: Number(cont?.liquidadas ?? 0),
      canceladas: Number(cont?.canceladas ?? 0),
    },
  }
}

/** Con alcance "propios" (vendedor externo) solo salen de la base las ventas que él trajo. */
export async function listarVentas(ctx: Contexto, entrada?: unknown): Promise<VentaEnLista[]> {
  const filtro = EntradaListarVentas.parse(entrada ?? {})
  const res = await listarVentasPaginado(ctx, { ...filtro, pagina: 1, porPagina: 200 })
  return res.ventas
}

export interface VentaDetalle {
  venta: Venta
  cliente: string
  lote: { id: number; clave: string; superficieM2: string }
  desarrollo: { id: number; nombre: string; engancheMinimoCentavos: number; diasEnganche: number }
  cuotas: Pick<Cuota, 'id' | 'tipo' | 'numero' | 'fechaVencimiento' | 'montoCentavos' | 'estado'>[]
}

/** Obtiene el detalle completo de una venta, su lote, desarrollo y corrida vigente bajo alcance RBAC. */
export async function obtenerVenta(ctx: Contexto, entrada: unknown): Promise<VentaDetalle> {
  const ventaId = id.parse(entrada)
  const [fila] = await ctx.db
    .select({
      venta: ventas,
      cliente: nombreCliente,
      lote: { id: lotes.id, clave: lotes.clave, superficieM2: lotes.superficieM2 },
      desarrollo: { id: desarrollos.id, nombre: desarrollos.nombre, engancheMinimoCentavos: desarrollos.engancheMinimoCentavos, diasEnganche: desarrollos.diasEnganche },
    })
    .from(ventas)
    .innerJoin(clientes, eq(clientes.id, ventas.clienteId))
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(eq(ventas.id, ventaId))
  if (!fila) {
    if (alcanceDe(ctx.actor, 'ver_ventas') !== 'todos') throw new ErrorDePermiso('ver_ventas')
    throw new ErrorDeNegocio('venta_no_encontrada', 'La venta no existe.')
  }
  autorizar(ctx.actor, 'ver_ventas', { propietarioUsuarioId: fila.venta.vendedorUsuarioId })

  const plan = await ctx.db
    .select({ id: cuotas.id, tipo: cuotas.tipo, numero: cuotas.numero, fechaVencimiento: cuotas.fechaVencimiento, montoCentavos: cuotas.montoCentavos, estado: cuotas.estado })
    .from(cuotas)
    .where(and(eq(cuotas.ventaId, ventaId), fila.venta.estado === 'cancelada' ? undefined : eq(cuotas.estado, 'vigente')))
    .orderBy(asc(cuotas.fechaVencimiento), asc(cuotas.id))
  return { ...fila, cuotas: plan }
}
