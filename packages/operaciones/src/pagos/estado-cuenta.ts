/**
 * @module @ruiz/operaciones/pagos/estado-cuenta
 * Cálculo en tiempo real del estado de cuenta de una venta (`cargarEstadoCuentaEnDb`,
 * `obtenerEstadoCuenta`), integrando recargos moratorios (`A-04`), convenios vigentes,
 * cargos extra y desglose pendiente por cuota.
 */

import { ErrorDePermiso, autorizar } from '@ruiz/auth'
import { type Db, type Tx, esquema } from '@ruiz/db'
import {
  type AjusteParaCalculo,
  type AplicacionParaCalculo,
  type CargoExtraParaCalculo,
  type Centavos,
  ErrorDeNegocio,
  type FechaISO,
  POLITICA_RECARGO_ACTUAL,
  type PoliticaRecargo,
  type SaldoCuota,
  calcularSaldoCuota,
  hoyMx,
  ordenarCuotasParaCobro,
} from '@ruiz/dominio'
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm'
import { id } from '../catalogo/esquemas'
import type { Contexto } from '../contexto'

const { ajustes, aplicacionesPago, cargosExtra, clientes, cuentasBancarias, cuotas, desarrollos, lotes, pagos, traspasos, ventas } = esquema

export interface PagoConAplicaciones {
  id: number
  clienteId: number
  fechaPago: string
  montoCentavos: Centavos
  formaPago: (typeof pagos.$inferSelect)['formaPago']
  origen: (typeof pagos.$inferSelect)['origen']
  referenciaExterna: string | null
  cuentaBancariaNombre: string | null
  cuentaBanco: string | null
  notas: string | null
  estado: (typeof pagos.$inferSelect)['estado']
  canceladoMotivo: string | null
  cobroId: number | null
  aplicaciones: {
    id: number
    cuotaId: number | null
    concepto: (typeof aplicacionesPago.$inferSelect)['concepto']
    montoCentavos: Centavos
    cargoExtraId: number | null
  }[]
}

export interface EstadoCuentaVenta {
  venta: typeof ventas.$inferSelect
  clienteNombre: string
  lote: { id: number; clave: string; manzana: string; numero: string; superficieM2: string }
  desarrollo: { id: number; nombre: string; diasEnganche: number; montoApartadoCentavos: number; engancheMinimoCentavos: number }
  fechaCalculo: FechaISO
  saldos: SaldoCuota[]
  pagos: PagoConAplicaciones[]
  ajustes: (typeof ajustes.$inferSelect)[]
  resumen: {
    precioCentavos: Centavos
    totalPagadoVigenteCentavos: Centavos
    capitalPagadoVigenteCentavos: Centavos
    capitalCubiertoPrecioCentavos: Centavos
    capitalPendienteCentavos: Centavos
    cargosPendientesCentavos: Centavos
    recargoPendienteCentavos: Centavos
    saldoExigibleHoyCentavos: Centavos
    saldoVencidoHoyCentavos: Centavos
    saldoTotalRestanteCentavos: Centavos
    saldoPendientePorFormalizarCentavos: Centavos
    saldoTotalOperacionCentavos: Centavos
    cuotasVencidas: number
  }
}

interface DatosRelacionadosVenta {
  venta: typeof ventas.$inferSelect
  clienteNombre: string
  clientePaterno: string
  clienteMaterno: string | null
  lote: { id: number; clave: string; manzana: string; numero: string; superficieM2: string }
  desarrollo: {
    id: number
    nombre: string
    diasEnganche: number
    montoApartadoCentavos: number
    engancheMinimoCentavos: number
    recargoTarifaCentavos: number | null
    recargoPeriodoDias: number | null
    diasToleranciaDefault: number | null
  }
}

interface FilaAplicacionConPago {
  id: number
  pagoId: number
  cuotaId: number | null
  concepto: (typeof aplicacionesPago.$inferSelect)['concepto']
  montoCentavos: number
  cargoExtraId: number | null
  fechaPago: string
  pagoEstado: (typeof pagos.$inferSelect)['estado']
}

interface FilaPagoConCuenta {
  pago: typeof pagos.$inferSelect
  cuentaBancariaNombre: string | null
  cuentaBanco: string | null
}

function construirEstadoCuenta(p: {
  rel: DatosRelacionadosVenta
  filasCuotas: (typeof cuotas.$inferSelect)[]
  filasCargos: (typeof cargosExtra.$inferSelect)[]
  filasPagos: FilaPagoConCuenta[]
  appsFilas: FilaAplicacionConPago[]
  filasAjustes: (typeof ajustes.$inferSelect)[]
  ahora: Date
  fechaCalculo?: FechaISO
}): EstadoCuentaVenta {
  const { rel, filasCuotas, filasCargos, filasPagos, appsFilas, filasAjustes } = p
  const { venta } = rel
  const hoy = p.fechaCalculo ?? hoyMx(p.ahora)
  const politicaRecargo: PoliticaRecargo = {
    version: `venta-${venta.id}`,
    tarifaCentavos: venta.recargoTarifaCentavos ?? rel.desarrollo.recargoTarifaCentavos ?? POLITICA_RECARGO_ACTUAL.tarifaCentavos,
    periodoDias: venta.recargoPeriodoDias ?? rel.desarrollo.recargoPeriodoDias ?? POLITICA_RECARGO_ACTUAL.periodoDias,
  }
  const diasTolerancia = venta.diasTolerancia ?? rel.desarrollo.diasToleranciaDefault ?? 0

  const cargosDom: CargoExtraParaCalculo[] = filasCargos.map((c) => ({
    id: c.id,
    concepto: c.concepto,
    montoCentavos: c.montoCentavos,
    fechaInicio: c.fechaInicio as FechaISO,
    fechaFin: c.fechaFin as FechaISO | null,
  }))

  const appsVigentesDom: AplicacionParaCalculo[] = appsFilas
    .filter((a) => a.pagoEstado === 'vigente')
    .map((a) => ({
      cuotaId: a.cuotaId,
      concepto: a.concepto,
      montoCentavos: a.montoCentavos,
      cargoExtraId: a.cargoExtraId,
      fechaPago: a.fechaPago as FechaISO,
    }))

  const ajustesDom: AjusteParaCalculo[] = filasAjustes.map((a) => ({
    cuotaId: a.cuotaId,
    tipo: a.tipo,
    montoCentavos: a.montoCentavos,
  }))

  const cuotasOrdenadas = ordenarCuotasParaCobro(
    filasCuotas
      .filter((c) => c.estado === 'vigente')
      .map((c) => ({
        id: c.id,
        tipo: c.tipo,
        numero: c.numero,
        fechaVencimiento: c.fechaVencimiento as FechaISO,
        montoCentavos: c.montoCentavos,
      })),
  )

  const saldos = cuotasOrdenadas.map((cuota) =>
    calcularSaldoCuota({
      cuota,
      hoy,
      diasTolerancia,
      politicaRecargo,
      cargosExtra: cargosDom,
      aplicaciones: appsVigentesDom,
      ajustes: ajustesDom,
      politicaFinanciera: venta.politicaSnapshot ?? undefined,
    }),
  )

  const appsPorPago = new Map<number, PagoConAplicaciones['aplicaciones']>()
  for (const a of appsFilas) {
    const lista = appsPorPago.get(a.pagoId) ?? []
    lista.push({ id: a.id, cuotaId: a.cuotaId, concepto: a.concepto, montoCentavos: a.montoCentavos, cargoExtraId: a.cargoExtraId })
    appsPorPago.set(a.pagoId, lista)
  }

  const pagosConApps: PagoConAplicaciones[] = filasPagos.map(({ pago: pg, cuentaBancariaNombre, cuentaBanco }) => ({
    id: pg.id,
    clienteId: pg.clienteId,
    fechaPago: pg.fechaPago,
    montoCentavos: pg.montoCentavos,
    formaPago: pg.formaPago,
    origen: pg.origen,
    referenciaExterna: pg.referenciaExterna,
    cuentaBancariaNombre,
    cuentaBanco,
    notas: pg.notas,
    estado: pg.estado,
    canceladoMotivo: pg.canceladoMotivo,
    cobroId: pg.cobroId,
    aplicaciones: appsPorPago.get(pg.id) ?? [],
  }))

  const totalPagadoVigenteCentavos = filasPagos
    .filter(({ pago: pg }) => pg.estado === 'vigente')
    .reduce((s, { pago: pg }) => s + pg.montoCentavos, 0)
  const capitalPagadoVigenteCentavos = appsVigentesDom
    .filter((a) => a.concepto === 'apartado' || a.concepto === 'enganche' || a.concepto === 'capital')
    .reduce((s, a) => s + a.montoCentavos, 0)
  const capitalPendienteCentavos = saldos.reduce((s, c) => s + c.capitalPendienteCentavos, 0)
  const cargosPendientesCentavos = saldos.reduce((s, c) => s + c.cargosPendientesCentavos, 0)
  const recargoPendienteCentavos = saldos.reduce((s, c) => s + c.recargoPendienteCentavos, 0)
  const saldoExigibleHoyCentavos = saldos
    .filter((c) => c.estaVencida || c.estado === 'por_vencer' || c.fechaVencimiento <= hoy)
    .reduce((s, c) => s + c.pendienteTotalCentavos, 0)
  const saldoVencidoHoyCentavos = saldos.filter((c) => c.estaVencida).reduce((s, c) => s + c.pendienteTotalCentavos, 0)
  const saldoTotalRestanteCentavos = saldos.reduce((s, c) => s + c.pendienteTotalCentavos, 0)
  const sinFormalizarActiva = venta.estado !== 'cancelada' && venta.formalizadaAt === null
  const capitalCubiertoPrecioCentavos =
    venta.estado === 'cancelada' || venta.formalizadaAt === null
      ? Math.min(venta.precioCentavos, capitalPagadoVigenteCentavos)
      : Math.max(0, Math.min(venta.precioCentavos, venta.precioCentavos - Math.min(venta.precioCentavos, capitalPendienteCentavos)))
  const saldoPendientePorFormalizarCentavos = sinFormalizarActiva
    ? Math.max(0, venta.precioCentavos - Math.min(venta.precioCentavos, capitalPagadoVigenteCentavos) - capitalPendienteCentavos)
    : 0
  const saldoTotalOperacionCentavos = saldoTotalRestanteCentavos + saldoPendientePorFormalizarCentavos
  const cuotasVencidas = saldos.filter((c) => c.estaVencida).length

  return {
    venta,
    clienteNombre: [rel.clienteNombre, rel.clientePaterno, rel.clienteMaterno].filter(Boolean).join(' '),
    lote: rel.lote,
    desarrollo: rel.desarrollo,
    fechaCalculo: hoy,
    saldos,
    pagos: pagosConApps,
    ajustes: filasAjustes,
    resumen: {
      precioCentavos: venta.precioCentavos,
      totalPagadoVigenteCentavos,
      capitalPagadoVigenteCentavos,
      capitalCubiertoPrecioCentavos,
      capitalPendienteCentavos,
      cargosPendientesCentavos,
      recargoPendienteCentavos,
      saldoExigibleHoyCentavos,
      saldoVencidoHoyCentavos,
      saldoTotalRestanteCentavos,
      saldoPendientePorFormalizarCentavos,
      saldoTotalOperacionCentavos,
      cuotasVencidas,
    },
  }
}

/**
 * Carga y calcula el estado de cuenta completo de una venta en servidor, soportando
 * bloqueo pesimista opcional (`FOR UPDATE` sobre venta y cuotas vigentes) para cobros y pagos.
 */
export async function cargarEstadoCuentaEnDb(
  db: Db | Tx,
  ventaId: number,
  ahora: Date,
  opciones: { bloquear?: boolean; fechaCalculo?: FechaISO } = {},
): Promise<EstadoCuentaVenta> {
  const consultaVenta = db.select().from(ventas).where(eq(ventas.id, ventaId))
  const [venta] = opciones.bloquear && 'for' in consultaVenta ? await consultaVenta.for('update') : await consultaVenta
  if (!venta) throw new ErrorDeNegocio('venta_no_encontrada', 'La venta no existe.')

  const [datosRel] = await db
    .select({
      clienteNombre: clientes.nombre,
      clientePaterno: clientes.apellidoPaterno,
      clienteMaterno: clientes.apellidoMaterno,
      lote: { id: lotes.id, clave: lotes.clave, manzana: lotes.manzana, numero: lotes.numero, superficieM2: lotes.superficieM2 },
      desarrollo: {
        id: desarrollos.id,
        nombre: desarrollos.nombre,
        diasEnganche: desarrollos.diasEnganche,
        montoApartadoCentavos: desarrollos.montoApartadoCentavos,
        engancheMinimoCentavos: desarrollos.engancheMinimoCentavos,
        recargoTarifaCentavos: desarrollos.recargoTarifaCentavos,
        recargoPeriodoDias: desarrollos.recargoPeriodoDias,
        diasToleranciaDefault: desarrollos.diasToleranciaDefault,
      },
    })
    .from(clientes)
    .innerJoin(lotes, eq(lotes.id, venta.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(eq(clientes.id, venta.clienteId))

  const consultaCuotas = db
    .select()
    .from(cuotas)
    .where(and(eq(cuotas.ventaId, venta.id), venta.estado === 'cancelada' ? undefined : eq(cuotas.estado, 'vigente')))
    .orderBy(asc(cuotas.fechaVencimiento), asc(cuotas.id))
  const filasCuotas = opciones.bloquear && 'for' in consultaCuotas ? await consultaCuotas.for('update') : await consultaCuotas

  const filasCargos = await db
    .select()
    .from(cargosExtra)
    .where(and(eq(cargosExtra.loteId, venta.loteId), eq(cargosExtra.estado, 'activo'), or(isNull(cargosExtra.ventaId), eq(cargosExtra.ventaId, venta.id))))

  const filasPagos = await db
    .select({
      pago: pagos,
      cuentaBancariaNombre: cuentasBancarias.nombre,
      cuentaBanco: cuentasBancarias.banco,
    })
    .from(pagos)
    .leftJoin(cuentasBancarias, eq(cuentasBancarias.id, pagos.cuentaBancariaId))
    .where(eq(pagos.ventaId, venta.id))
    .orderBy(desc(pagos.fechaPago), desc(pagos.id))

  const appsFilas = await db
    .select({
      id: aplicacionesPago.id,
      pagoId: aplicacionesPago.pagoId,
      cuotaId: aplicacionesPago.cuotaId,
      concepto: aplicacionesPago.concepto,
      montoCentavos: aplicacionesPago.montoCentavos,
      cargoExtraId: aplicacionesPago.cargoExtraId,
      fechaPago: pagos.fechaPago,
      pagoEstado: pagos.estado,
    })
    .from(aplicacionesPago)
    .innerJoin(pagos, eq(pagos.id, aplicacionesPago.pagoId))
    .where(eq(pagos.ventaId, venta.id))

  const filasAjustes = await db
    .select()
    .from(ajustes)
    .where(and(eq(ajustes.ventaId, venta.id), eq(ajustes.estado, 'vigente')))
    .orderBy(asc(ajustes.id))

  return construirEstadoCuenta({
    rel: { venta, ...datosRel! },
    filasCuotas,
    filasCargos,
    filasPagos,
    appsFilas,
    filasAjustes,
    ahora,
    fechaCalculo: opciones.fechaCalculo,
  })
}

/** Carga estados de cuenta para muchas ventas en lote (5 queries totales, evitando N+1). */
export async function cargarEstadosCuentaEnLote(
  db: Db | Tx,
  ventaIds: number[],
  ahora: Date,
  opciones: { fechaCalculo?: FechaISO } = {},
): Promise<EstadoCuentaVenta[]> {
  const idsUnicos = [...new Set(ventaIds)]
  if (idsUnicos.length === 0) return []

  const filasRel = await db
    .select({
      venta: ventas,
      clienteNombre: clientes.nombre,
      clientePaterno: clientes.apellidoPaterno,
      clienteMaterno: clientes.apellidoMaterno,
      lote: { id: lotes.id, clave: lotes.clave, manzana: lotes.manzana, numero: lotes.numero, superficieM2: lotes.superficieM2 },
      desarrollo: {
        id: desarrollos.id,
        nombre: desarrollos.nombre,
        diasEnganche: desarrollos.diasEnganche,
        montoApartadoCentavos: desarrollos.montoApartadoCentavos,
        engancheMinimoCentavos: desarrollos.engancheMinimoCentavos,
        recargoTarifaCentavos: desarrollos.recargoTarifaCentavos,
        recargoPeriodoDias: desarrollos.recargoPeriodoDias,
        diasToleranciaDefault: desarrollos.diasToleranciaDefault,
      },
    })
    .from(ventas)
    .innerJoin(clientes, eq(clientes.id, ventas.clienteId))
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(inArray(ventas.id, idsUnicos))

  const loteIds = [...new Set(filasRel.map((r) => r.venta.loteId))]

  const [todasCuotas, todosCargos, todosPagos, todasApps, todosAjustes] = await Promise.all([
    db
      .select()
      .from(cuotas)
      .where(and(inArray(cuotas.ventaId, idsUnicos), eq(cuotas.estado, 'vigente')))
      .orderBy(asc(cuotas.fechaVencimiento), asc(cuotas.id)),
    loteIds.length > 0
      ? db.select().from(cargosExtra).where(and(inArray(cargosExtra.loteId, loteIds), eq(cargosExtra.estado, 'activo')))
      : Promise.resolve([]),
    db
      .select({
        pago: pagos,
        cuentaBancariaNombre: cuentasBancarias.nombre,
        cuentaBanco: cuentasBancarias.banco,
      })
      .from(pagos)
      .leftJoin(cuentasBancarias, eq(cuentasBancarias.id, pagos.cuentaBancariaId))
      .where(inArray(pagos.ventaId, idsUnicos))
      .orderBy(desc(pagos.fechaPago), desc(pagos.id)),
    db
      .select({
        id: aplicacionesPago.id,
        pagoId: aplicacionesPago.pagoId,
        ventaId: pagos.ventaId,
        cuotaId: aplicacionesPago.cuotaId,
        concepto: aplicacionesPago.concepto,
        montoCentavos: aplicacionesPago.montoCentavos,
        cargoExtraId: aplicacionesPago.cargoExtraId,
        fechaPago: pagos.fechaPago,
        pagoEstado: pagos.estado,
      })
      .from(aplicacionesPago)
      .innerJoin(pagos, eq(pagos.id, aplicacionesPago.pagoId))
      .where(inArray(pagos.ventaId, idsUnicos)),
    db.select().from(ajustes).where(and(inArray(ajustes.ventaId, idsUnicos), eq(ajustes.estado, 'vigente'))).orderBy(asc(ajustes.id)),
  ])

  const agrupar = <T, K>(filas: T[], keyFn: (x: T) => K) => {
    const mapa = new Map<K, T[]>()
    for (const fila of filas) {
      const k = keyFn(fila)
      const lista = mapa.get(k) ?? []
      lista.push(fila)
      mapa.set(k, lista)
    }
    return mapa
  }

  const cuotasPorVenta = agrupar(todasCuotas, (c) => c.ventaId)
  const cargosPorLote = agrupar(todosCargos, (c) => c.loteId)
  const pagosPorVenta = agrupar(todosPagos, (pg) => pg.pago.ventaId)
  const appsPorVenta = agrupar(todasApps, (a) => a.ventaId)
  const ajustesPorVenta = agrupar(todosAjustes, (a) => a.ventaId)

  const porVenta = new Map<number, EstadoCuentaVenta>()
  for (const rel of filasRel) {
    const vid = rel.venta.id
    const cargosLote = (cargosPorLote.get(rel.venta.loteId) ?? []).filter((c) => c.ventaId === null || c.ventaId === vid)
    porVenta.set(
      vid,
      construirEstadoCuenta({
        rel,
        filasCuotas: cuotasPorVenta.get(vid) ?? [],
        filasCargos: cargosLote,
        filasPagos: pagosPorVenta.get(vid) ?? [],
        appsFilas: appsPorVenta.get(vid) ?? [],
        filasAjustes: ajustesPorVenta.get(vid) ?? [],
        ahora,
        fechaCalculo: opciones.fechaCalculo,
      }),
    )
  }

  return idsUnicos.map((vid) => porVenta.get(vid)).filter((c): c is EstadoCuentaVenta => Boolean(c))
}

/** Devuelve la marca temporal del último traspaso de la venta hacia `clienteId`, o `null` si es el titular original. */
export async function obtenerCorteTraspasoCliente(db: Db, ventaId: number, clienteId: number): Promise<Date | null> {
  const [fila] = await db
    .select({ createdAt: traspasos.createdAt })
    .from(traspasos)
    .where(and(eq(traspasos.ventaId, ventaId), eq(traspasos.clienteNuevoId, clienteId)))
    .orderBy(desc(traspasos.id))
    .limit(1)
  return fila?.createdAt ?? null
}

/**
 * Aísla el estado de cuenta para un actor cliente (`F-19`):
 * - Solo expone sus propios pagos.
 * - Si la venta fue recibida por traspaso, oculta ajustes creados antes del traspaso y el motivo personal
 *   del descuento pactado antes del traspaso (conservando el monto económico del descuento).
 */
export function aislarEstadoCuentaParaCliente(
  estado: EstadoCuentaVenta,
  clienteId: number,
  corteTraspaso: Date | null,
): EstadoCuentaVenta {
  const pagosPropios = estado.pagos.filter((p) => p.clienteId === clienteId)
  if (!corteTraspaso) return { ...estado, pagos: pagosPropios }
  const fechaOrigenVenta = estado.venta.formalizadaAt ?? estado.venta.createdAt
  const ocultarMotivoDescuento = fechaOrigenVenta.getTime() < corteTraspaso.getTime()
  return {
    ...estado,
    venta: ocultarMotivoDescuento ? { ...estado.venta, descuentoMotivo: null } : estado.venta,
    pagos: pagosPropios,
    ajustes: estado.ajustes.filter((a) => a.createdAt.getTime() >= corteTraspaso.getTime()),
  }
}

/** Consulta el estado de cuenta de una venta aislando titulares del portal y validando alcance en staff. */
export async function obtenerEstadoCuentaVenta(ctx: Contexto, entrada: unknown): Promise<EstadoCuentaVenta> {
  const ventaId = id.parse(entrada)
  const estado = await cargarEstadoCuentaEnDb(ctx.db, ventaId, ctx.ahora)

  if (ctx.actor.tipo === 'cliente') {
    if (estado.venta.clienteId !== ctx.actor.clienteId) throw new ErrorDePermiso('ver_estado_cuenta')
    const clienteId = ctx.actor.clienteId
    const corteTraspaso = await obtenerCorteTraspasoCliente(ctx.db, ventaId, clienteId)
    return aislarEstadoCuentaParaCliente(estado, clienteId, corteTraspaso)
  }
  autorizar(ctx.actor, 'ver_estado_cuenta', { propietarioUsuarioId: estado.venta.vendedorUsuarioId })
  return estado
}
