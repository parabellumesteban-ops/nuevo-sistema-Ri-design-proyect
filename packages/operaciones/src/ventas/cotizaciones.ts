/**
 * @module @ruiz/operaciones/ventas/cotizaciones
 * Cotizador patrimonial y gestión de cartera comercial por vendedor: simulación exacta al centavo,
 * guardado de cotizaciones ligadas al pipeline CRM, emisión de PDF con sello HMAC y conversión
 * atómica a cliente y apartado congelando enganche y plazo propuestos.
 */

import { ErrorDePermiso, alcanceDe, autorizar } from '@ruiz/auth'
import { esquema } from '@ruiz/db'
import {
  type EstadoLote,
  ErrorDeNegocio,
  type FechaISO,
  type PlanDeVenta,
  calcularPlanDeVenta,
  esFechaISO,
  estadoEfectivoLote,
  hoyMx,
  sumarDias,
  sumarMesesAnclado,
} from '@ruiz/dominio'
import { and, desc, eq, exists, ilike, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { id, opcional, pesos, texto, textoLargo } from '../catalogo/esquemas'
import { restriccionDe } from '../catalogo/lotes'
import { type ClienteEnLista, listarClientes } from '../clientes/clientes'
import { obtenerConfiguracionPublica } from '../configuracion/sistema'
import { type Contexto, idDelActor } from '../contexto'
import { generarPdfCotizacionLote } from '../infra/pdf/cotizacion-lote'
import { calcularSelloComprobante } from '../pagos/caja'
import { type ProspectoResumen, listarProspectos } from '../portal/prospectos'
import { construirMarcaCustodiaPdf } from '../privacidad/antifiltracion'
import { enTransaccion, registrarBitacora } from '../transaccion'
import { type Venta, type VentaEnLista, listarVentas } from './ventas'

const { clientes, cotizaciones, cuotas, desarrollos, lotes, prospectos, usuarios, ventas } = esquema

export type Cotizacion = typeof cotizaciones.$inferSelect
export type EstadoCotizacion = Cotizacion['estado']

const fecha = z.string().refine(esFechaISO, 'La fecha no es válida.') as unknown as z.ZodType<FechaISO>

const ETIQUETA_ESTADO_COTIZACION: Record<EstadoCotizacion, string> = {
  vigente: 'Vigente',
  convertida_apartado: 'Convertida a apartado',
  vencida: 'Vencida',
  descartada: 'Descartada',
}

function esVendedorRol(actor: Contexto['actor']): boolean {
  return actor.tipo === 'staff' && (actor.rol === 'vendedor' || actor.rol === 'vendedor_externo')
}

function resolverEngancheCentavos(p: {
  engancheCentavosInput?: number | null
  porcentajeEnganche?: number
  precioNetoCentavos: number
  apartadoCentavos: number
  engancheMinimoCentavos: number
}): number {
  if (p.engancheCentavosInput !== undefined && p.engancheCentavosInput !== null) {
    return p.engancheCentavosInput
  }
  const pct = p.porcentajeEnganche ?? 15
  const porPorcentaje = Math.round((p.precioNetoCentavos * pct) / 100)
  return Math.max(p.engancheMinimoCentavos, p.apartadoCentavos, porPorcentaje)
}

const EntradaSimularCotizacion = z.strictObject({
  loteId: id,
  enganche: opcional(pesos),
  porcentajeEnganche: opcional(z.coerce.number().min(0, 'Porcentaje inválido').max(95, 'El enganche no puede exceder 95 %')),
  plazoMeses: z.coerce.number().int().min(1, 'El plazo mínimo es de 1 mes.').max(360, 'El plazo máximo es de 360 meses.'),
  fechaPrimeraCuota: opcional(fecha),
  descuento: opcional(pesos),
})

export interface SimulacionCotizacion {
  lote: {
    id: number
    clave: string
    manzana: string
    numero: string
    superficieM2: string
    precioM2Centavos: number
    precioListaCentavos: number
    estadoEfectivo: EstadoLote
  }
  desarrollo: {
    id: number
    nombre: string
    montoApartadoCentavos: number
    engancheMinimoCentavos: number
  }
  plan: PlanDeVenta
  descuentoCentavos: number
  engancheCentavos: number
  fechaPrimeraCuota: FechaISO
  mensualidadBaseCentavos: number
  ultimaMensualidadCentavos: number
}

/**
 * Simula al centavo una corrida de financiamiento sobre un lote real usando `@ruiz/dominio` (`calcularPlanDeVenta`).
 */
export async function simularCotizacionLote(ctx: Contexto, entrada: unknown): Promise<SimulacionCotizacion> {
  if (alcanceDe(ctx.actor, 'gestionar_cotizaciones') === 'ninguno') {
    throw new ErrorDePermiso('gestionar_cotizaciones')
  }
  const datos = EntradaSimularCotizacion.parse(entrada)

  const [fila] = await ctx.db
    .select({ lote: lotes, desarrollo: desarrollos })
    .from(lotes)
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(eq(lotes.id, datos.loteId))

  if (!fila) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote no existe.')
  if (fila.desarrollo.estado !== 'activo') throw new ErrorDeNegocio('desarrollo_inactivo', 'El desarrollo no está activo.')

  const descuento = datos.descuento ?? 0
  if (descuento > 0) autorizar(ctx.actor, 'autorizar_descuento')
  const precioNeto = fila.lote.precioCentavos - descuento
  if (precioNeto <= 0) throw new ErrorDeNegocio('descuento_invalido', 'El descuento supera el precio de lista.')

  const engancheCentavos = resolverEngancheCentavos({
    engancheCentavosInput: datos.enganche,
    porcentajeEnganche: datos.porcentajeEnganche ?? undefined,
    precioNetoCentavos: precioNeto,
    apartadoCentavos: fila.desarrollo.montoApartadoCentavos,
    engancheMinimoCentavos: fila.desarrollo.engancheMinimoCentavos,
  })

  const hoy = hoyMx(ctx.ahora)
  const primeraCuota = datos.fechaPrimeraCuota ?? sumarMesesAnclado(hoy, 1)

  const plan = calcularPlanDeVenta({
    precioLista: fila.lote.precioCentavos,
    descuento,
    enganche: engancheCentavos,
    apartado: fila.desarrollo.montoApartadoCentavos,
    engancheMinimo: fila.desarrollo.engancheMinimoCentavos,
    plazoMeses: datos.plazoMeses,
    fechaPrimeraCuota: primeraCuota,
    tasaInteres: 0,
  })

  return {
    lote: {
      id: fila.lote.id,
      clave: fila.lote.clave,
      manzana: fila.lote.manzana,
      numero: fila.lote.numero,
      superficieM2: fila.lote.superficieM2,
      precioM2Centavos: fila.lote.precioM2Centavos,
      precioListaCentavos: fila.lote.precioCentavos,
      estadoEfectivo: estadoEfectivoLote(fila.lote, ctx.ahora),
    },
    desarrollo: {
      id: fila.desarrollo.id,
      nombre: fila.desarrollo.nombre,
      montoApartadoCentavos: fila.desarrollo.montoApartadoCentavos,
      engancheMinimoCentavos: fila.desarrollo.engancheMinimoCentavos,
    },
    plan,
    descuentoCentavos: descuento,
    engancheCentavos,
    fechaPrimeraCuota: primeraCuota,
    mensualidadBaseCentavos: plan.mensualidades[0]!.montoCentavos,
    ultimaMensualidadCentavos: plan.mensualidades.at(-1)!.montoCentavos,
  }
}

const EntradaCrearCotizacion = EntradaSimularCotizacion.extend({
  nombreCliente: texto(80).min(1, 'Captura el nombre del cliente cotizado.'),
  apellidoPaternoCliente: texto(80).min(1, 'Captura el apellido paterno del cliente cotizado.'),
  apellidoMaternoCliente: opcional(texto(80)),
  telefonoCliente: z
    .string()
    .trim()
    .regex(/^\+?[\d\s()-]{7,20}$/, 'Captura un teléfono de contacto válido (mínimo 7 dígitos).'),
  emailCliente: opcional(z.email('Captura un correo electrónico válido.').max(254).transform((e) => e.toLowerCase())),
  clienteId: opcional(id),
  prospectoId: opcional(id),
  notas: opcional(textoLargo(1000)),
  diasVigencia: z.coerce.number().int().min(1).max(30).default(7),
})

/**
 * Guarda una cotización comercial congelada al centavo ligada al vendedor actual y crea/actualiza
 * automáticamente el prospecto en etapa `'cotizado'` dentro del CRM.
 */
export async function crearCotizacion(ctx: Contexto, entrada: unknown): Promise<Cotizacion> {
  const alcance = alcanceDe(ctx.actor, 'gestionar_cotizaciones')
  if (alcance === 'ninguno') throw new ErrorDePermiso('gestionar_cotizaciones')
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('gestionar_cotizaciones')

  const datos = EntradaCrearCotizacion.parse(entrada)
  const hoy = hoyMx(ctx.ahora)
  if (datos.fechaPrimeraCuota && datos.fechaPrimeraCuota < hoy) {
    throw new ErrorDeNegocio('fecha_primera_cuota_invalida', 'La primera mensualidad no puede ser anterior a hoy.')
  }
  const sim = await simularCotizacionLote(ctx, {
    loteId: datos.loteId,
    enganche: datos.enganche === null ? null : (datos.enganche / 100).toFixed(2),
    porcentajeEnganche: datos.porcentajeEnganche,
    plazoMeses: datos.plazoMeses,
    fechaPrimeraCuota: datos.fechaPrimeraCuota,
    descuento: datos.descuento === null ? null : (datos.descuento / 100).toFixed(2),
  })

  if (sim.lote.estadoEfectivo !== 'disponible') {
    throw new ErrorDeNegocio('lote_no_disponible', 'El lote seleccionado ya no está disponible para cotización nueva.')
  }

  const vigenciaHasta = sumarDias(hoy, datos.diasVigencia)
  const nombreCompleto = [datos.nombreCliente, datos.apellidoPaternoCliente, datos.apellidoMaternoCliente].filter(Boolean).join(' ')

  return enTransaccion(ctx, async (tx) => {
    if (datos.clienteId) {
      const [cli] = await tx.select().from(clientes).where(eq(clientes.id, datos.clienteId))
      if (!cli || cli.estado !== 'activo') throw new ErrorDeNegocio('cliente_inactivo', 'El cliente seleccionado no está activo.')
      if (alcance === 'propios' && cli.vendedorUsuarioId !== responsable) {
        throw new ErrorDePermiso('gestionar_cotizaciones')
      }
    }

    let prospectoId = datos.prospectoId ?? null
    if (prospectoId) {
      const [p] = await tx.select().from(prospectos).where(eq(prospectos.id, prospectoId)).for('update')
      if (!p) throw new ErrorDeNegocio('prospecto_no_encontrado', 'El prospecto indicado no existe.')
      if (alcance === 'propios' && p.asignadoA !== responsable) throw new ErrorDePermiso('gestionar_cotizaciones')
      await tx
        .update(prospectos)
        .set({
          etapa: p.etapa === 'ganado' ? 'ganado' : 'cotizado',
          loteInteresId: sim.lote.id,
          asignadoA: p.asignadoA ?? responsable,
          updatedAt: ctx.ahora,
        })
        .where(eq(prospectos.id, p.id))
    } else {
      const digitosTel = datos.telefonoCliente.replace(/\D/g, '')
      const emailProspecto = datos.emailCliente ?? `cot.${digitosTel || 'cliente'}@prospecto.ruiz.local`
      const [existente] = datos.emailCliente
        ? await tx
            .select()
            .from(prospectos)
            .where(and(eq(prospectos.asignadoA, responsable), eq(prospectos.email, datos.emailCliente)))
            .orderBy(desc(prospectos.id))
            .limit(1)
        : await tx
            .select()
            .from(prospectos)
            .where(and(eq(prospectos.asignadoA, responsable), eq(prospectos.telefono, datos.telefonoCliente)))
            .orderBy(desc(prospectos.id))
            .limit(1)

      if (existente) {
        prospectoId = existente.id
        await tx
          .update(prospectos)
          .set({
            etapa: existente.etapa === 'ganado' ? 'ganado' : 'cotizado',
            loteInteresId: sim.lote.id,
            updatedAt: ctx.ahora,
          })
          .where(eq(prospectos.id, existente.id))
      } else {
        const [nuevoP] = await tx
          .insert(prospectos)
          .values({
            nombre: nombreCompleto,
            email: emailProspecto,
            telefono: datos.telefonoCliente,
            etapa: 'cotizado',
            origen: 'simulador',
            loteInteresId: sim.lote.id,
            asignadoA: responsable,
            notas: datos.notas ?? `Cotización de lote ${sim.lote.clave} a ${datos.plazoMeses} meses.`,
            createdBy: responsable,
            createdAt: ctx.ahora,
            updatedAt: ctx.ahora,
          })
          .returning()
        prospectoId = nuevoP!.id
      }
    }

    const [creada] = await tx
      .insert(cotizaciones)
      .values({
        vendedorUsuarioId: responsable,
        prospectoId,
        clienteId: datos.clienteId ?? null,
        loteId: sim.lote.id,
        nombreCliente: datos.nombreCliente,
        apellidoPaternoCliente: datos.apellidoPaternoCliente,
        apellidoMaternoCliente: datos.apellidoMaternoCliente,
        emailCliente: datos.emailCliente,
        telefonoCliente: datos.telefonoCliente,
        notas: datos.notas,
        precioListaCentavos: sim.lote.precioListaCentavos,
        descuentoCentavos: sim.descuentoCentavos,
        precioFinalCentavos: sim.plan.precio,
        apartadoCentavos: sim.desarrollo.montoApartadoCentavos,
        engancheCentavos: sim.engancheCentavos,
        saldoFinanciadoCentavos: sim.plan.saldoFinanciado,
        plazoMeses: datos.plazoMeses,
        mensualidadBaseCentavos: sim.mensualidadBaseCentavos,
        ultimaMensualidadCentavos: sim.ultimaMensualidadCentavos,
        fechaPrimeraCuota: sim.fechaPrimeraCuota,
        vigenciaHasta,
        estado: 'vigente',
        createdAt: ctx.ahora,
        updatedAt: ctx.ahora,
      })
      .returning()

    return creada!
  })
}

export interface CotizacionEnLista extends Cotizacion {
  loteClave: string
  loteEstadoActual: EstadoLote
  desarrolloNombre: string
  vendedorNombre: string
  clienteNombreCompleto: string
  selloDigital: string
}

const FiltroListarCotizaciones = z
  .strictObject({
    estado: opcional(z.enum(esquema.estadoCotizacion.enumValues)),
    soloMias: z.boolean().optional(),
    loteId: opcional(id),
    busqueda: opcional(texto(80)),
  })
  .default({ estado: null, soloMias: undefined, loteId: null, busqueda: null })

/**
 * Lista las cotizaciones de la cartera respetando aislamiento estrictamente en SQL (`propios` vs `todos`).
 */
export async function listarCotizaciones(ctx: Contexto, filtro?: unknown): Promise<CotizacionEnLista[]> {
  const alcance = alcanceDe(ctx.actor, 'gestionar_cotizaciones')
  if (alcance === 'ninguno') throw new ErrorDePermiso('gestionar_cotizaciones')
  const f = FiltroListarCotizaciones.parse(filtro ?? {})
  const actorId = idDelActor(ctx.actor) ?? ''
  const hoy = hoyMx(ctx.ahora)
  const qRaw = f.busqueda?.trim()
  const patron = qRaw ? `%${qRaw.replace(/[\\%_]/g, '\\$&')}%` : null
  const nombreCotizadoExpr = sql<string>`concat_ws(' ', ${cotizaciones.nombreCliente}, ${cotizaciones.apellidoPaternoCliente}, ${cotizaciones.apellidoMaternoCliente})`

  const condiciones = [
    ...(alcance === 'propios' || f.soloMias ? [eq(cotizaciones.vendedorUsuarioId, actorId)] : []),
    ...(f.estado === 'vigente'
      ? [and(eq(cotizaciones.estado, 'vigente'), sql`${cotizaciones.vigenciaHasta} >= ${hoy}`)]
      : f.estado === 'vencida'
        ? [or(eq(cotizaciones.estado, 'vencida'), and(eq(cotizaciones.estado, 'vigente'), sql`${cotizaciones.vigenciaHasta} < ${hoy}`))]
        : f.estado
          ? [eq(cotizaciones.estado, f.estado)]
          : []),
    ...(f.loteId ? [eq(cotizaciones.loteId, f.loteId)] : []),
    ...(patron
      ? [
          or(
            sql`${nombreCotizadoExpr} ILIKE ${patron}`,
            ilike(cotizaciones.telefonoCliente, patron),
            ilike(cotizaciones.emailCliente, patron),
            ilike(lotes.clave, patron),
          ),
        ]
      : []),
  ]

  const filas = await ctx.db
    .select({
      cotizacion: cotizaciones,
      loteClave: lotes.clave,
      loteEstado: lotes.estado,
      loteBloqueadoHasta: lotes.bloqueadoHasta,
      desarrolloNombre: desarrollos.nombre,
      vendedorNombre: usuarios.name,
    })
    .from(cotizaciones)
    .innerJoin(lotes, eq(lotes.id, cotizaciones.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .innerJoin(usuarios, eq(usuarios.id, cotizaciones.vendedorUsuarioId))
    .where(condiciones.length > 0 ? and(...condiciones) : undefined)
    .orderBy(desc(cotizaciones.id))
    .limit(200)

  return filas.map((r) => {
    const c = r.cotizacion
    const estadoDerivado: EstadoCotizacion = c.estado === 'vigente' && c.vigenciaHasta < hoy ? 'vencida' : c.estado
    const clienteNombreCompleto = [c.nombreCliente, c.apellidoPaternoCliente, c.apellidoMaternoCliente].filter(Boolean).join(' ')
    const selloDigital = calcularSelloComprobante({
      tipo: 'cotizacion',
      folioId: c.id,
      referenciaId: c.loteId,
      montoCentavos: c.precioFinalCentavos,
      fechaISO: c.vigenciaHasta,
      estado: String(c.engancheCentavos),
    })
    return {
      ...c,
      estado: estadoDerivado,
      loteClave: r.loteClave,
      loteEstadoActual: estadoEfectivoLote({ estado: r.loteEstado, bloqueadoHasta: r.loteBloqueadoHasta }, ctx.ahora),
      desarrolloNombre: r.desarrolloNombre,
      vendedorNombre: r.vendedorNombre,
      clienteNombreCompleto,
      selloDigital,
    }
  })
}

export interface ResumenCarteraVendedor {
  kpis: {
    prospectosActivos: number
    cotizacionesVigentes: number
    montoCotizadoVigenteCentavos: number
    apartadosVigentes: number
    ventasActivasOLiquidadas: number
    tasaConversionPct: number
  }
  cotizaciones: CotizacionEnLista[]
  prospectos: ProspectoResumen[]
  clientes: ClienteEnLista[]
  ventas: VentaEnLista[]
}

/**
 * Consolida los indicadores y listas de la cartera comercial del vendedor (`cotizaciones`, `prospectos`,
 * `clientes` y `ventas`) aplicando el aislamiento RBAC propio del actor.
 */
export async function obtenerCarteraVendedor(
  ctx: Contexto,
  opciones?: { soloMias?: boolean; busqueda?: string },
): Promise<ResumenCarteraVendedor> {
  const alcance = alcanceDe(ctx.actor, 'gestionar_cotizaciones')
  if (alcance === 'ninguno') throw new ErrorDePermiso('gestionar_cotizaciones')
  const soloMias = alcance === 'propios' ? true : (opciones?.soloMias ?? esVendedorRol(ctx.actor))
  const actorId = idDelActor(ctx.actor) ?? ''
  const hoy = hoyMx(ctx.ahora)
  const qRaw = opciones?.busqueda?.trim()
  const patron = qRaw ? `%${qRaw.replace(/[\\%_]/g, '\\$&')}%` : null
  const puedeVentas = alcanceDe(ctx.actor, 'ver_ventas') !== 'ninguno'
  const vendedorVentasFiltro = alcanceDe(ctx.actor, 'ver_ventas') === 'propios' || soloMias ? actorId : null
  const asignadoProspectosFiltro = alcanceDe(ctx.actor, 'atender_soporte') === 'propios' || soloMias ? actorId : null

  const nombreCotizadoExpr = sql<string>`concat_ws(' ', ${cotizaciones.nombreCliente}, ${cotizaciones.apellidoPaternoCliente}, ${cotizaciones.apellidoMaternoCliente})`
  const nombreClienteVentasExpr = sql<string>`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno})`

  const condCotKpi = and(
    soloMias ? eq(cotizaciones.vendedorUsuarioId, actorId) : undefined,
    patron
      ? or(
          sql`${nombreCotizadoExpr} ILIKE ${patron}`,
          ilike(cotizaciones.telefonoCliente, patron),
          ilike(cotizaciones.emailCliente, patron),
          ilike(lotes.clave, patron),
        )
      : undefined,
  )
  const condProsKpi = and(
    asignadoProspectosFiltro ? eq(prospectos.asignadoA, asignadoProspectosFiltro) : undefined,
    patron
      ? or(
          ilike(prospectos.nombre, patron),
          ilike(prospectos.email, patron),
          ilike(prospectos.telefono, patron),
          exists(
            ctx.db
              .select({ id: lotes.id })
              .from(lotes)
              .where(and(eq(lotes.id, prospectos.loteInteresId), ilike(lotes.clave, patron))),
          ),
        )
      : undefined,
  )
  const condVentasKpi = and(
    vendedorVentasFiltro ? eq(ventas.vendedorUsuarioId, vendedorVentasFiltro) : undefined,
    patron ? or(sql`${nombreClienteVentasExpr} ILIKE ${patron}`, ilike(lotes.clave, patron)) : undefined,
  )

  const [cots, pros, clis, vts, kpiCotFilas, kpiProsFilas, kpiVentasFilas] = await Promise.all([
    listarCotizaciones(ctx, { soloMias, busqueda: opciones?.busqueda }),
    listarProspectos(ctx, { busqueda: opciones?.busqueda, asignadoA: soloMias ? actorId : undefined }),
    alcanceDe(ctx.actor, 'ver_clientes') !== 'ninguno'
      ? listarClientes(ctx, { busqueda: opciones?.busqueda, vendedorUsuarioId: soloMias ? actorId : undefined })
      : Promise.resolve([]),
    puedeVentas
      ? listarVentas(ctx, { busqueda: opciones?.busqueda, vendedorUsuarioId: soloMias ? actorId : undefined })
      : Promise.resolve([]),
    ctx.db
      .select({
        total: sql<number>`count(*)::int`,
        vigentes: sql<number>`count(*) FILTER (WHERE ${cotizaciones.estado} = 'vigente' AND ${cotizaciones.vigenciaHasta} >= ${hoy})::int`,
        montoVigente: sql<string>`coalesce(sum(${cotizaciones.precioFinalCentavos}) FILTER (WHERE ${cotizaciones.estado} = 'vigente' AND ${cotizaciones.vigenciaHasta} >= ${hoy}), 0)`,
        convertidas: sql<number>`count(*) FILTER (WHERE ${cotizaciones.estado} = 'convertida_apartado')::int`,
      })
      .from(cotizaciones)
      .innerJoin(lotes, eq(lotes.id, cotizaciones.loteId))
      .where(condCotKpi),
    ctx.db
      .select({
        activos: sql<number>`count(*) FILTER (WHERE ${prospectos.etapa} NOT IN ('ganado', 'descartado'))::int`,
      })
      .from(prospectos)
      .where(condProsKpi),
    puedeVentas
      ? ctx.db
          .select({
            apartados: sql<number>`count(*) FILTER (WHERE ${ventas.estado} IN ('apartada', 'en_enganche'))::int`,
            activasOLiquidadas: sql<number>`count(*) FILTER (WHERE ${ventas.estado} IN ('activa', 'liquidada'))::int`,
          })
          .from(ventas)
          .innerJoin(clientes, eq(clientes.id, ventas.clienteId))
          .innerJoin(lotes, eq(lotes.id, ventas.loteId))
          .where(condVentasKpi)
      : Promise.resolve([{ apartados: 0, activasOLiquidadas: 0 }]),
  ])

  const kpiCot = kpiCotFilas[0]
  const totalBaseConversion = Number(kpiCot?.total ?? 0)
  const cotsConvertidas = Number(kpiCot?.convertidas ?? 0)
  const tasaConversionPct = totalBaseConversion > 0 ? Math.round((cotsConvertidas / totalBaseConversion) * 100) : 0

  return {
    kpis: {
      prospectosActivos: Number(kpiProsFilas[0]?.activos ?? 0),
      cotizacionesVigentes: Number(kpiCot?.vigentes ?? 0),
      montoCotizadoVigenteCentavos: Number(kpiCot?.montoVigente ?? 0),
      apartadosVigentes: Number(kpiVentasFilas[0]?.apartados ?? 0),
      ventasActivasOLiquidadas: Number(kpiVentasFilas[0]?.activasOLiquidadas ?? 0),
      tasaConversionPct,
    },
    cotizaciones: cots,
    prospectos: pros,
    clientes: clis,
    ventas: vts,
  }
}

/**
 * Convierte atómicamente una cotización vigente en cliente (si no existía) y venta `apartada`,
 * congelando `enganchePropuestoCentavos` y `plazoMesesPropuesto`, pasando el lote a `apartado`
 * y marcando cotización y prospecto como convertidos (`C-06`, `A-08`).
 * F-20 (D3): también congela el precio de lista y el descuento cotizados, aunque el lote haya
 * cambiado de precio durante la vigencia.
 */
export async function convertirCotizacionEnApartado(
  ctx: Contexto,
  entrada: unknown,
): Promise<{ venta: Venta; clienteId: number; cotizacionId: number }> {
  const { cotizacionId } = z.strictObject({ cotizacionId: id }).parse(entrada)
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('apartar_lote')

  let marcarVencidaFueraTx = false
  try {
    return await enTransaccion(ctx, async (tx) => {
      const [cot] = await tx.select().from(cotizaciones).where(eq(cotizaciones.id, cotizacionId)).for('update')
      if (!cot) throw new ErrorDeNegocio('cotizacion_no_encontrada', 'La cotización no existe.')

      autorizar(ctx.actor, 'apartar_lote', { propietarioUsuarioId: cot.vendedorUsuarioId })
      if (alcanceDe(ctx.actor, 'gestionar_cotizaciones') === 'propios' && cot.vendedorUsuarioId !== responsable) {
        throw new ErrorDePermiso('gestionar_cotizaciones')
      }

      if (cot.estado !== 'vigente') {
        throw new ErrorDeNegocio('cotizacion_no_vigente', `La cotización ya está en estado "${cot.estado}".`)
      }
      const hoy = hoyMx(ctx.ahora)
      if (cot.vigenciaHasta < hoy) {
        // Diferir el update para después del rollback de `enTransaccion` y evitar deadlock con `.for('update')`.
        marcarVencidaFueraTx = true
        throw new ErrorDeNegocio('cotizacion_vencida', 'La vigencia de esta cotización expiró.')
      }

      const [lote] = await tx.select().from(lotes).where(eq(lotes.id, cot.loteId)).for('update')
      if (!lote) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote ya no existe.')
      if (estadoEfectivoLote(lote, ctx.ahora) !== 'disponible') {
        throw new ErrorDeNegocio('lote_no_disponible', 'El lote ya no está disponible para apartar.')
      }
      // F-20 (D3): la venta usa el precio de la cotización, no el precio actual del lote. Se conserva
      // la protección anterior: si el lote bajó tanto que ya no supera el enganche cotizado, se pide
      // una cotización nueva en lugar de cobrar un precio muy por encima del actual.
      if (cot.engancheCentavos >= lote.precioCentavos) {
        throw new ErrorDeNegocio(
          'precio_lote_modificado',
          'El precio actual del lote cambió y es menor o igual al enganche cotizado; genera una nueva cotización.',
        )
      }

      const [desarrollo] = await tx.select().from(desarrollos).where(eq(desarrollos.id, lote.desarrolloId))
      if (!desarrollo || desarrollo.estado !== 'activo') {
        throw new ErrorDeNegocio('desarrollo_inactivo', 'El desarrollo no está activo.')
      }
      if (desarrollo.montoApartadoCentavos >= cot.precioFinalCentavos) {
        throw new ErrorDeNegocio('apartado_invalido', 'El apartado del desarrollo es mayor o igual que el precio del lote.')
      }

      let clienteId = cot.clienteId
      if (clienteId) {
        const [cliLigado] = await tx.select().from(clientes).where(eq(clientes.id, clienteId))
        if (!cliLigado || cliLigado.estado !== 'activo') {
          throw new ErrorDeNegocio('cliente_inactivo', 'El cliente de la cotización ya no está activo o fue anonimizado.')
        }
      }
      if (!clienteId && cot.emailCliente) {
        const [cliExistente] = await tx
          .select()
          .from(clientes)
          .where(and(eq(clientes.estado, 'activo'), sql`lower(${clientes.email}) = ${cot.emailCliente.toLowerCase()}`))
          .limit(1)
        if (cliExistente) {
          if (alcanceDe(ctx.actor, 'editar_clientes') === 'propios' && cliExistente.vendedorUsuarioId !== responsable) {
            throw new ErrorDeNegocio('email_en_uso', 'Existe un cliente activo asignado a otro vendedor con ese correo.')
          }
          clienteId = cliExistente.id
        }
      }

      if (!clienteId) {
        autorizar(ctx.actor, 'editar_clientes', { propietarioUsuarioId: cot.vendedorUsuarioId })
        const [nuevoCliente] = await tx
          .insert(clientes)
          .values({
            nombre: cot.nombreCliente,
            apellidoPaterno: cot.apellidoPaternoCliente,
            apellidoMaterno: cot.apellidoMaternoCliente,
            email: cot.emailCliente,
            telefono: cot.telefonoCliente,
            vendedorUsuarioId: cot.vendedorUsuarioId,
            createdBy: responsable,
            createdAt: ctx.ahora,
            updatedAt: ctx.ahora,
          })
          .returning()
        clienteId = nuevoCliente!.id
      }

      const vence = new Date(ctx.ahora.getTime() + desarrollo.horasApartado * 3_600_000)
      const origen = ctx.actor.tipo === 'staff' && ctx.actor.rol === 'vendedor_externo' ? 'vendedor_externo' : 'staff'
      const [venta] = await tx
        .insert(ventas)
        .values({
          loteId: lote.id,
          clienteId,
          origen,
          vendedorUsuarioId: cot.vendedorUsuarioId,
          // F-20 (D3): la cotización vigente congela el precio de lista y el descuento de su PDF.
          precioListaCentavos: cot.precioListaCentavos,
          descuentoCentavos: cot.descuentoCentavos,
          descuentoMotivo: cot.descuentoCentavos > 0 ? `Descuento autorizado en la cotización #${cot.id}` : null,
          // Crear una cotización con descuento exige `autorizar_descuento`, y la crea quien queda como vendedor.
          descuentoAutorizadoPor: cot.descuentoCentavos > 0 ? cot.vendedorUsuarioId : null,
          precioCentavos: cot.precioFinalCentavos,
          apartadoCentavos: desarrollo.montoApartadoCentavos,
          apartadoVenceAt: vence,
          enganchePropuestoCentavos: cot.engancheCentavos,
          plazoMesesPropuesto: cot.plazoMeses,
          createdBy: responsable,
          createdAt: ctx.ahora,
          updatedAt: ctx.ahora,
        })
        .returning()

      await tx.insert(cuotas).values({
        ventaId: venta!.id,
        tipo: 'apartado',
        numero: 1,
        fechaVencimiento: hoyMx(vence),
        montoCentavos: desarrollo.montoApartadoCentavos,
        createdAt: ctx.ahora,
      })

      await tx
        .update(lotes)
        .set({ estado: 'apartado', bloqueadoPor: null, bloqueadoHasta: null, motivoBloqueo: null, updatedAt: ctx.ahora })
        .where(eq(lotes.id, lote.id))

      await tx
        .update(cotizaciones)
        .set({
          estado: 'convertida_apartado',
          clienteId,
          ventaConvertidaId: venta!.id,
          updatedAt: ctx.ahora,
        })
        .where(eq(cotizaciones.id, cot.id))

      if (cot.prospectoId) {
        await tx
          .update(prospectos)
          .set({
            etapa: 'ganado',
            clienteConvertidoId: clienteId,
            updatedAt: ctx.ahora,
          })
          .where(eq(prospectos.id, cot.prospectoId))
      }

      return { venta: venta!, clienteId, cotizacionId: cot.id }
    })
  } catch (e) {
    if (marcarVencidaFueraTx) {
      await ctx.db
        .update(cotizaciones)
        .set({ estado: 'vencida', updatedAt: ctx.ahora })
        .where(and(eq(cotizaciones.id, cotizacionId), eq(cotizaciones.estado, 'vigente')))
    }
    const restriccion = restriccionDe(e)
    if (restriccion === 'ventas_un_lote_vigente') throw new ErrorDeNegocio('lote_no_disponible', 'El lote ya no está disponible.')
    if (restriccion === 'clientes_email_unico') throw new ErrorDeNegocio('email_en_uso', 'Ya existe un cliente activo con ese correo.')
    throw e
  }
}

const EntradaExtenderCotizacion = z.strictObject({
  cotizacionId: id,
  nuevaVigenciaHasta: fecha,
  motivo: texto(300).min(5, 'Explica el motivo de la extensión de vigencia.'),
})

/** Aprueba o reactiva la vigencia de una cotización (`vigente` o `vencida`). Solo `admin` (`aprobar_extension_vigencia`). */
export async function extenderVigenciaCotizacion(ctx: Contexto, entrada: unknown): Promise<Cotizacion> {
  const datos = EntradaExtenderCotizacion.parse(entrada)
  autorizar(ctx.actor, 'aprobar_extension_vigencia')
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('aprobar_extension_vigencia')
  const hoy = hoyMx(ctx.ahora)
  if (datos.nuevaVigenciaHasta < hoy) {
    throw new ErrorDeNegocio('fecha_invalida', 'La nueva fecha de vigencia debe ser igual o posterior a hoy.')
  }

  return enTransaccion(ctx, async (tx) => {
    const [cot] = await tx.select().from(cotizaciones).where(eq(cotizaciones.id, datos.cotizacionId)).for('update')
    if (!cot) throw new ErrorDeNegocio('cotizacion_no_encontrada', 'La cotización no existe.')
    if (cot.estado === 'convertida_apartado' || cot.estado === 'descartada') {
      throw new ErrorDeNegocio('cotizacion_no_vigente', `No se puede extender una cotización en estado "${cot.estado}".`)
    }
    const [actualizada] = await tx
      .update(cotizaciones)
      .set({ estado: 'vigente', vigenciaHasta: datos.nuevaVigenciaHasta, updatedAt: ctx.ahora })
      .where(eq(cotizaciones.id, cot.id))
      .returning()
    await registrarBitacora(tx, ctx, {
      accion: 'extension_vigencia_cotizacion',
      tabla: 'cotizaciones',
      registroId: cot.id,
      detalle: { anteriorVigencia: cot.vigenciaHasta, nuevaVigencia: datos.nuevaVigenciaHasta, motivo: datos.motivo },
    })
    return actualizada!
  })
}

/** Descarta una cotización vigente registrando opcionalmente el motivo en notas. */
export async function descartarCotizacion(ctx: Contexto, entrada: unknown): Promise<Cotizacion> {
  const alcance = alcanceDe(ctx.actor, 'gestionar_cotizaciones')
  if (alcance === 'ninguno') throw new ErrorDePermiso('gestionar_cotizaciones')
  const datos = z.strictObject({ cotizacionId: id, motivo: opcional(texto(300)) }).parse(entrada)

  return enTransaccion(ctx, async (tx) => {
    const [cot] = await tx.select().from(cotizaciones).where(eq(cotizaciones.id, datos.cotizacionId)).for('update')
    if (!cot) throw new ErrorDeNegocio('cotizacion_no_encontrada', 'La cotización no existe.')
    if (alcance === 'propios' && cot.vendedorUsuarioId !== idDelActor(ctx.actor)) {
      throw new ErrorDePermiso('gestionar_cotizaciones')
    }
    if (cot.estado === 'convertida_apartado') {
      throw new ErrorDeNegocio('cotizacion_convertida', 'No se puede descartar una cotización ya convertida en apartado.')
    }
    const nuevaNota = datos.motivo ? [cot.notas, `Descartada: ${datos.motivo}`].filter(Boolean).join(' · ') : cot.notas
    const [actualizada] = await tx
      .update(cotizaciones)
      .set({ estado: 'descartada', notas: nuevaNota, updatedAt: ctx.ahora })
      .where(eq(cotizaciones.id, cot.id))
      .returning()
    return actualizada!
  })
}

/**
 * Emite el PDF oficial de una cotización respetando el aislamiento por vendedor y adjuntando
 * el sello digital HMAC-SHA256 verificable en la consola de integridad.
 */
export async function generarCotizacionPdf(ctx: Contexto, entrada: unknown): Promise<{ pdf: Uint8Array; nombreArchivo: string }> {
  const alcance = alcanceDe(ctx.actor, 'gestionar_cotizaciones')
  if (alcance === 'ninguno') throw new ErrorDePermiso('gestionar_cotizaciones')
  const cotizacionId = id.parse(entrada)

  const [fila] = await ctx.db
    .select({
      cotizacion: cotizaciones,
      lote: lotes,
      desarrolloNombre: desarrollos.nombre,
      asesorNombre: usuarios.name,
    })
    .from(cotizaciones)
    .innerJoin(lotes, eq(lotes.id, cotizaciones.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .innerJoin(usuarios, eq(usuarios.id, cotizaciones.vendedorUsuarioId))
    .where(eq(cotizaciones.id, cotizacionId))

  if (!fila) {
    if (alcance !== 'todos') throw new ErrorDePermiso('gestionar_cotizaciones')
    throw new ErrorDeNegocio('cotizacion_no_encontrada', 'La cotización no existe.')
  }
  if (alcance === 'propios' && fila.cotizacion.vendedorUsuarioId !== idDelActor(ctx.actor)) {
    throw new ErrorDePermiso('gestionar_cotizaciones')
  }

  const c = fila.cotizacion
  const hoy = hoyMx(ctx.ahora)
  const estadoDerivado: EstadoCotizacion = c.estado === 'vigente' && c.vigenciaHasta < hoy ? 'vencida' : c.estado
  const plan = calcularPlanDeVenta({
    precioLista: c.precioListaCentavos,
    descuento: c.descuentoCentavos,
    enganche: c.engancheCentavos,
    apartado: c.apartadoCentavos,
    engancheMinimo: 0,
    plazoMeses: c.plazoMeses,
    fechaPrimeraCuota: c.fechaPrimeraCuota as FechaISO,
    tasaInteres: 0,
  })

  const selloDigital = calcularSelloComprobante({
    tipo: 'cotizacion',
    folioId: c.id,
    referenciaId: c.loteId,
    montoCentavos: c.precioFinalCentavos,
    fechaISO: c.vigenciaHasta,
    estado: String(c.engancheCentavos),
  })

  const cfg = await obtenerConfiguracionPublica(ctx.db)
  const pdf = await generarPdfCotizacionLote({
    cotizacionId: c.id,
    fechaEmision: hoyMx(c.createdAt),
    vigenciaHasta: c.vigenciaHasta,
    estadoEtiqueta: ETIQUETA_ESTADO_COTIZACION[estadoDerivado],
    desarrolloNombre: fila.desarrolloNombre,
    loteClave: fila.lote.clave,
    manzana: fila.lote.manzana,
    numero: fila.lote.numero,
    superficieM2: fila.lote.superficieM2,
    precioM2Centavos: fila.lote.precioM2Centavos,
    precioListaCentavos: c.precioListaCentavos,
    descuentoCentavos: c.descuentoCentavos,
    precioFinalCentavos: c.precioFinalCentavos,
    apartadoCentavos: c.apartadoCentavos,
    engancheCentavos: c.engancheCentavos,
    complementoEngancheCentavos: plan.engancheRestante,
    saldoFinanciadoCentavos: c.saldoFinanciadoCentavos,
    plazoMeses: c.plazoMeses,
    mensualidadBaseCentavos: c.mensualidadBaseCentavos,
    ultimaMensualidadCentavos: c.ultimaMensualidadCentavos,
    fechaPrimeraCuota: c.fechaPrimeraCuota,
    clienteNombre: [c.nombreCliente, c.apellidoPaternoCliente, c.apellidoMaternoCliente].filter(Boolean).join(' '),
    clienteTelefono: c.telefonoCliente,
    clienteEmail: c.emailCliente,
    asesorNombre: fila.asesorNombre,
    notas: c.notas,
    primerasMensualidades: plan.mensualidades.slice(0, 12),
    contacto: { telefono: cfg.contacto.telefonoPrincipal, email: cfg.contacto.correoVentas },
    marca: { nombreComercial: cfg.identidad.nombreComercial, razonSocial: cfg.identidad.razonSocial },
    selloDigital,
    marcaCustodia: construirMarcaCustodiaPdf(ctx),
  })

  return { pdf, nombreArchivo: `cotizacion-${c.id}-${fila.lote.clave}.pdf` }
}
