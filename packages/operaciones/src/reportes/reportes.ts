/**
 * @module @ruiz/operaciones/reportes
 * Consultas analíticas, bitácora pública/admin, exportación CSV segura y reportes
 * de cobranza, cartera vencida e ingresos por periodo y desarrollo.
 */

import { autorizar, puede } from '@ruiz/auth'
import { esquema } from '@ruiz/db'
import { esFechaISO, hoyMx } from '@ruiz/dominio'
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { celdaCsv } from '../catalogo/csv'
import { type CambioAudit, calcularCambiosAudit } from '../catalogo/auditoria'
import { id, opcional, texto } from '../catalogo/esquemas'
import { type Contexto } from '../contexto'
import { cargarEstadosCuentaEnLote } from '../pagos/estado-cuenta'
import { controlarAccesoSensibleStaff } from '../privacidad/antifiltracion'
import { enTransaccion, registrarBitacora } from '../transaccion'

const { auditLog, clientes, cobros, cuentasBancarias, desarrollos, lotes, pagos, solicitudesArco, usuarios, ventas } = esquema

const fechaFiltro = opcional(z.string().refine(esFechaISO, 'La fecha no es válida.'))

const FiltroPagosSchema = z.strictObject({
  desde: fechaFiltro,
  hasta: fechaFiltro,
  desarrolloId: opcional(id),
  todoElHistorial: z.boolean().optional(),
})

function restarDiasIso(fechaIso: string, dias: number): string {
  const [anioStr, mesStr, diaStr] = fechaIso.split('-')
  const base = new Date(Date.UTC(Number(anioStr), Number(mesStr) - 1, Number(diaStr) - dias))
  const anio = String(base.getUTCFullYear()).padStart(4, '0')
  const mes = String(base.getUTCMonth() + 1).padStart(2, '0')
  const dia = String(base.getUTCDate()).padStart(2, '0')
  return `${anio}-${mes}-${dia}`
}

const FiltroPagosListadoSchema = FiltroPagosSchema.extend({
  busqueda: opcional(texto(120)),
  origen: opcional(z.enum(esquema.origenPago.enumValues)),
  estado: opcional(z.enum(esquema.estadoPago.enumValues)),
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  porPagina: z.coerce.number().int().min(10).max(250).optional(),
})

function escaparIlike(valor: string): string {
  return valor.replace(/[\\%_]/g, '\\$&')
}

function construirFiltroPagosSql(f: z.infer<typeof FiltroPagosListadoSchema>) {
  const q = f.busqueda?.trim()
  const patron = q ? `%${escaparIlike(q)}%` : null
  const folioNumerico = q && /^#?\d+$/.test(q) ? Number(q.replace(/^#/, '')) : null
  return and(
    f.desde ? gte(pagos.fechaPago, f.desde) : undefined,
    f.hasta ? lte(pagos.fechaPago, f.hasta) : undefined,
    f.desarrolloId ? eq(desarrollos.id, f.desarrolloId) : undefined,
    f.origen ? eq(pagos.origen, f.origen) : undefined,
    f.estado ? eq(pagos.estado, f.estado) : undefined,
    patron
      ? or(
        folioNumerico !== null && Number.isSafeInteger(folioNumerico) ? eq(pagos.id, folioNumerico) : undefined,
        ilike(pagos.referenciaExterna, patron),
        ilike(lotes.clave, patron),
        sql`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno}) ILIKE ${patron}`,
      )
      : undefined,
  )
}

export interface PagoReporte {
  id: number
  ventaId: number
  clienteId: number
  clienteNombre: string
  desarrolloId: number
  desarrolloNombre: string
  loteClave: string
  fechaPago: string
  montoCentavos: number
  formaPago: (typeof pagos.$inferSelect)['formaPago']
  origen: (typeof pagos.$inferSelect)['origen']
  referenciaExterna: string | null
  cuentaBancariaNombre: string | null
  cuentaBanco: string | null
  estado: (typeof pagos.$inferSelect)['estado']
}

export interface AnaliticaCobranza {
  resumen: { totalPagos: number; montoTotalCentavos: number; cajaCentavos: number; pasarelaCentavos: number }
  serieDiaria: { fecha: string; pagos: number; cajaCentavos: number; pasarelaCentavos: number; totalCentavos: number }[]
  porFormaPago: { formaPago: (typeof pagos.$inferSelect)['formaPago']; pagos: number; montoCentavos: number }[]
  porCuenta: { cuentaNombre: string; banco: string; pagos: number; montoCentavos: number }[]
  periodoAplicado: { desde: string | null; hasta: string | null; porDefecto90Dias: boolean }
}

export interface CuotaPendienteReporte {
  ventaId: number
  clienteId: number
  clienteNombre: string
  desarrolloId: number
  desarrolloNombre: string
  loteClave: string
  cuotaId: number
  tipo: string
  numero: number
  fechaVencimiento: string
  estaVencida: boolean
  estado: string
  capitalPendienteCentavos: number
  cargosPendientesCentavos: number
  recargoPendienteCentavos: number
  pendienteTotalCentavos: number
}

export interface ResumenDashboard {
  fechaMexico: string
  lotes: { disponibles: number; apartados: number; vendidos: number; bloqueados: number; noDisponibles: number }
  ventas: { apartadas: number; enEnganche: number; activas: number; liquidadas: number; canceladas: number }
  recaudadoMesCentavos: number
  carteraVencidaCentavos: number
  ventasConAtraso: number
  cobrosEnRevision: number
  solicitudesArcoPendientes: number
}

/**
 * Calcula los KPIs del dashboard administrativo (inventario de lotes, ventas vigentes, cobranza del mes,
 * cartera vencida y pendientes ARCO) filtrando cifras financieras según las capacidades del actor.
 */
export async function obtenerResumenDashboard(ctx: Contexto): Promise<ResumenDashboard> {
  const hoy = hoyMx(ctx.ahora)
  const inicioMes = `${hoy.slice(0, 7)}-01`

  const [conteoLotes] = await ctx.db
    .select({
      disponibles: sql<number>`count(*) FILTER (WHERE ${lotes.estado} = 'disponible')::int`,
      apartados: sql<number>`count(*) FILTER (WHERE ${lotes.estado} = 'apartado')::int`,
      vendidos: sql<number>`count(*) FILTER (WHERE ${lotes.estado} = 'vendido')::int`,
      bloqueados: sql<number>`count(*) FILTER (WHERE ${lotes.estado} = 'bloqueado')::int`,
      noDisponibles: sql<number>`count(*) FILTER (WHERE ${lotes.estado} = 'no_disponible')::int`,
    })
    .from(lotes)

  const ventasBase = { apartadas: 0, enEnganche: 0, activas: 0, liquidadas: 0, canceladas: 0 }
  if (puede(ctx.actor, 'ver_ventas')) {
    const cv = await ctx.db
      .select({ estado: ventas.estado, total: sql<number>`count(*)::int` })
      .from(ventas)
      .where(ctx.actor.tipo === 'staff' && ctx.actor.rol === 'vendedor_externo' ? eq(ventas.vendedorUsuarioId, ctx.actor.usuarioId) : undefined)
      .groupBy(ventas.estado)
    const mv = new Map(cv.map((r) => [r.estado, r.total]))
    ventasBase.apartadas = mv.get('apartada') ?? 0
    ventasBase.enEnganche = mv.get('en_enganche') ?? 0
    ventasBase.activas = mv.get('activa') ?? 0
    ventasBase.liquidadas = mv.get('liquidada') ?? 0
    ventasBase.canceladas = mv.get('cancelada') ?? 0
  }

  let recaudadoMesCentavos = 0
  let carteraVencidaCentavos = 0
  let ventasConAtraso = 0
  let cobrosEnRevision = 0

  if (puede(ctx.actor, 'ver_pagos')) {
    const [rec] = await ctx.db
      .select({ total: sql<number>`coalesce(sum(${pagos.montoCentavos}), 0)::bigint` })
      .from(pagos)
      .where(and(eq(pagos.estado, 'vigente'), gte(pagos.fechaPago, inicioMes), lte(pagos.fechaPago, hoy)))
    recaudadoMesCentavos = Number(rec?.total ?? 0)

    const [rev] = await ctx.db
      .select({ total: sql<number>`count(*)::int` })
      .from(cobros)
      .where(sql`${cobros.estado} = 'en_revision' OR ${cobros.revisarReembolso} = true`)
    cobrosEnRevision = rev?.total ?? 0

    const ventasVigentes = await ctx.db
      .select({ id: ventas.id })
      .from(ventas)
      .where(inArray(ventas.estado, ['en_enganche', 'activa']))
      .orderBy(asc(ventas.id))
    for (let i = 0; i < ventasVigentes.length; i += 250) {
      const loteIds = ventasVigentes.slice(i, i + 250).map((v) => v.id)
      const cuentas = await cargarEstadosCuentaEnLote(ctx.db, loteIds, ctx.ahora)
      for (const cuenta of cuentas) {
        const vencido = cuenta.saldos.filter((s) => s.estaVencida).reduce((s, c) => s + c.pendienteTotalCentavos, 0)
        if (vencido > 0) {
          carteraVencidaCentavos += vencido
          ventasConAtraso++
        }
      }
    }
  }

  let solicitudesArcoPendientes = 0
  if (puede(ctx.actor, 'gestionar_arco')) {
    const [arco] = await ctx.db
      .select({ total: sql<number>`count(*)::int` })
      .from(solicitudesArco)
      .where(inArray(solicitudesArco.estado, ['pendiente', 'en_proceso']))
    solicitudesArcoPendientes = arco?.total ?? 0
  }

  return {
    fechaMexico: hoy,
    lotes: conteoLotes ?? { disponibles: 0, apartados: 0, vendidos: 0, bloqueados: 0, noDisponibles: 0 },
    ventas: ventasBase,
    recaudadoMesCentavos,
    carteraVencidaCentavos,
    ventasConAtraso,
    cobrosEnRevision,
    solicitudesArcoPendientes,
  }
}

/** Consulta los últimos 200 registros de la bitácora inmutable `audit_log` bajo permiso `ver_bitacora`. */
export async function listarBitacora(ctx: Contexto, filtro?: unknown) {
  const f = z.strictObject({ tabla: opcional(texto(60)), accion: opcional(texto(60)) }).parse(filtro ?? {})
  autorizar(ctx.actor, 'ver_bitacora')
  return ctx.db
    .select()
    .from(auditLog)
    .where(and(f.tabla ? eq(auditLog.tabla, f.tabla) : undefined, f.accion ? eq(auditLog.accion, f.accion) : undefined))
    .orderBy(desc(auditLog.id))
    .limit(200)
}

export interface EventoBitacoraDetallado {
  id: number
  ocurridoAt: Date
  accion: string
  tabla: string | null
  registroId: string | null
  tipoActor: string
  usuarioId: string | null
  actorNombre: string | null
  actorEmail: string | null
  ip: string | null
  antes: unknown
  despues: unknown
  cambios: CambioAudit[]
}

export interface BitacoraPaginada {
  eventos: EventoBitacoraDetallado[]
  total: number
  pagina: number
  porPagina: number
  totalPaginas: number
}

const FiltroBitacoraPaginada = z.strictObject({
  tabla: opcional(texto(60)),
  accion: opcional(texto(60)),
  registroId: opcional(texto(80)),
  usuarioId: opcional(texto(80)),
  desde: fechaFiltro,
  hasta: fechaFiltro,
  pagina: z.coerce.number().int().min(1).max(10_000).default(1),
  porPagina: z.coerce.number().int().min(10).max(200).default(50),
})

/** Consulta paginada de `audit_log` con filtros por tabla, registro, actor, acción, fechas y diff estructurado. */
export async function listarBitacoraPaginada(ctx: Contexto, filtro?: unknown): Promise<BitacoraPaginada> {
  autorizar(ctx.actor, 'ver_bitacora')
  const f = FiltroBitacoraPaginada.parse(filtro ?? {})

  const desdeTs = f.desde ? new Date(`${f.desde}T00:00:00-06:00`) : undefined
  const hastaTs = f.hasta ? new Date(`${f.hasta}T23:59:59.999-06:00`) : undefined
  const condicion = and(
    f.tabla ? eq(auditLog.tabla, f.tabla) : undefined,
    f.accion ? eq(auditLog.accion, f.accion) : undefined,
    f.registroId ? eq(auditLog.registroId, f.registroId) : undefined,
    f.usuarioId ? eq(auditLog.usuarioId, f.usuarioId) : undefined,
    desdeTs ? gte(auditLog.ocurridoAt, desdeTs) : undefined,
    hastaTs ? lte(auditLog.ocurridoAt, hastaTs) : undefined,
  )

  const [conteo] = await ctx.db.select({ total: sql<number>`count(*)::int` }).from(auditLog).where(condicion)
  const total = conteo?.total ?? 0
  const totalPaginas = Math.max(1, Math.ceil(total / f.porPagina))
  const pagina = Math.min(f.pagina, totalPaginas)
  const offset = (pagina - 1) * f.porPagina

  const filas = await ctx.db
    .select({
      id: auditLog.id,
      ocurridoAt: auditLog.ocurridoAt,
      accion: auditLog.accion,
      tabla: auditLog.tabla,
      registroId: auditLog.registroId,
      tipoActor: auditLog.tipoActor,
      usuarioId: auditLog.usuarioId,
      actorNombre: usuarios.name,
      actorEmail: usuarios.email,
      ip: auditLog.ip,
      antes: auditLog.antes,
      despues: auditLog.despues,
    })
    .from(auditLog)
    .leftJoin(usuarios, eq(usuarios.id, auditLog.usuarioId))
    .where(condicion)
    .orderBy(desc(auditLog.id))
    .limit(f.porPagina)
    .offset(offset)

  return {
    eventos: filas.map((r) => ({
      ...r,
      cambios: calcularCambiosAudit(r.antes, r.despues),
    })),
    total,
    pagina,
    porPagina: f.porPagina,
    totalPaginas,
  }
}

/**
 * Exportación CSV segura (privacidad-datos-ruiz regla 9): sin datos restringidos (CURP,
 * RFC, clave de elector), protege contra CSV injection y registra en `audit_log`.
 */
export async function exportarReportePagosCsv(ctx: Contexto, filtro?: unknown): Promise<{ csv: string; filas: number }> {
  autorizar(ctx.actor, 'exportar_datos')
  await controlarAccesoSensibleStaff(ctx, {
    categoria: 'exportacion_masiva',
    recurso: 'pagos',
    detalle: { operacion: 'exportarReportePagosCsv' },
  })
  const f = FiltroPagosListadoSchema.parse(filtro ?? {})
  const condicion = construirFiltroPagosSql(f)

  const filas = await ctx.db
    .select({
      pagoId: pagos.id,
      ventaId: pagos.ventaId,
      fechaPago: pagos.fechaPago,
      montoCentavos: pagos.montoCentavos,
      formaPago: pagos.formaPago,
      origen: pagos.origen,
      estado: pagos.estado,
      referencia: pagos.referenciaExterna,
      cliente: sql<string>`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno})`,
      desarrollo: desarrollos.nombre,
      lote: lotes.clave,
    })
    .from(pagos)
    .innerJoin(clientes, eq(clientes.id, pagos.clienteId))
    .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(condicion)
    .orderBy(desc(pagos.fechaPago), desc(pagos.id))
    .limit(5000)

  await enTransaccion(ctx, (tx) => registrarBitacora(tx, ctx, { accion: 'exportar_datos', tabla: 'pagos', detalle: { filas: filas.length, tipo: 'pagos' } }))

  const seguroCsv = (v: string) => {
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
    return celdaCsv(s)
  }
  const encabezado = ['pago_id', 'venta_id', 'fecha_pago', 'monto_pesos', 'forma_pago', 'origen', 'estado', 'referencia', 'cliente', 'desarrollo', 'lote'].join(',')
  const cuerpo = filas.map((r) =>
    [
      String(r.pagoId),
      String(r.ventaId),
      r.fechaPago,
      (r.montoCentavos / 100).toFixed(2),
      r.formaPago,
      r.origen,
      r.estado,
      seguroCsv(r.referencia ?? ''),
      seguroCsv(r.cliente),
      seguroCsv(r.desarrollo),
      seguroCsv(r.lote),
    ].join(','),
  )

  return { csv: `\uFEFF${[encabezado, ...cuerpo].join('\r\n')}\r\n`, filas: filas.length }
}

export interface PagosReportePaginado {
  pagos: PagoReporte[]
  total: number
  pagina: number
  porPagina: number
  totalPaginas: number
}

/** Lista pagos filtrados con paginación y conteo total para conciliación y búsqueda operativa. */
export async function listarPagosReportePaginado(ctx: Contexto, filtro?: unknown): Promise<PagosReportePaginado> {
  autorizar(ctx.actor, 'ver_pagos')
  const f = FiltroPagosListadoSchema.parse(filtro ?? {})
  const condicion = construirFiltroPagosSql(f)
  const porPagina = f.porPagina ?? 50
  const paginaSolicitada = f.pagina ?? 1

  const [conteo] = await ctx.db
    .select({ total: sql<number>`count(*)::int` })
    .from(pagos)
    .innerJoin(clientes, eq(clientes.id, pagos.clienteId))
    .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(condicion)

  const total = conteo?.total ?? 0
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina))
  const pagina = Math.min(paginaSolicitada, totalPaginas)
  const offset = (pagina - 1) * porPagina

  const filas = await ctx.db
    .select({
      id: pagos.id,
      ventaId: pagos.ventaId,
      clienteId: pagos.clienteId,
      clienteNombre: sql<string>`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno})`,
      desarrolloId: desarrollos.id,
      desarrolloNombre: desarrollos.nombre,
      loteClave: lotes.clave,
      fechaPago: pagos.fechaPago,
      montoCentavos: pagos.montoCentavos,
      formaPago: pagos.formaPago,
      origen: pagos.origen,
      referenciaExterna: pagos.referenciaExterna,
      cuentaBancariaNombre: cuentasBancarias.nombre,
      cuentaBanco: cuentasBancarias.banco,
      estado: pagos.estado,
    })
    .from(pagos)
    .innerJoin(clientes, eq(clientes.id, pagos.clienteId))
    .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .leftJoin(cuentasBancarias, eq(cuentasBancarias.id, pagos.cuentaBancariaId))
    .where(condicion)
    .orderBy(desc(pagos.fechaPago), desc(pagos.id))
    .limit(porPagina)
    .offset(offset)

  return { pagos: filas, total, pagina, porPagina, totalPaginas }
}

/** Lista pagos filtrados por fecha, desarrollo, búsqueda, origen y estado para reportes y conciliación visual. */
export async function listarPagosReporte(ctx: Contexto, filtro?: unknown): Promise<PagoReporte[]> {
  const f = FiltroPagosListadoSchema.parse(filtro ?? {})
  const res = await listarPagosReportePaginado(ctx, { ...f, porPagina: f.porPagina ?? 250, pagina: f.pagina ?? 1 })
  return res.pagos
}

/**
 * Agrega pagos vigentes en SQL (`SUM`/`COUNT ... GROUP BY`) por fecha, forma de pago y cuenta receptora
 * sin truncamiento en memoria (`F-17`). Cuando no se indican `desde` ni `hasta` (y `todoElHistorial` no es true),
 * aplica una ventana por defecto de 90 días terminando en la fecha actual de México.
 */
export async function obtenerAnaliticaCobranza(ctx: Contexto, filtro?: unknown): Promise<AnaliticaCobranza> {
  autorizar(ctx.actor, 'ver_pagos')
  const f = FiltroPagosSchema.parse(filtro ?? {})

  const porDefecto90Dias = !f.desde && !f.hasta && !f.todoElHistorial
  const hastaEfectivo = porDefecto90Dias ? hoyMx(ctx.ahora) : (f.hasta ?? null)
  const desdeEfectivo = porDefecto90Dias ? restarDiasIso(hastaEfectivo!, 89) : (f.desde ?? null)

  const condicion = and(
    eq(pagos.estado, 'vigente'),
    desdeEfectivo ? gte(pagos.fechaPago, desdeEfectivo) : undefined,
    hastaEfectivo ? lte(pagos.fechaPago, hastaEfectivo) : undefined,
    f.desarrolloId ? eq(desarrollos.id, f.desarrolloId) : undefined,
  )

  const totalMontoExpr = sql<string>`coalesce(sum(${pagos.montoCentavos}), 0)`
  const pasarelaMontoExpr = sql<string>`coalesce(sum(${pagos.montoCentavos}) FILTER (WHERE ${pagos.origen} = 'pasarela'), 0)`
  const cajaMontoExpr = sql<string>`coalesce(sum(${pagos.montoCentavos}) FILTER (WHERE ${pagos.origen} <> 'pasarela'), 0)`
  const conteoExpr = sql<number>`count(*)::int`

  const [resumenFilas, serieDesc, formaFilas, cuentaFilas] = await Promise.all([
    ctx.db
      .select({
        totalPagos: conteoExpr,
        montoTotalCentavos: totalMontoExpr,
        cajaCentavos: cajaMontoExpr,
        pasarelaCentavos: pasarelaMontoExpr,
      })
      .from(pagos)
      .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .where(condicion),
    ctx.db
      .select({
        fecha: pagos.fechaPago,
        pagos: conteoExpr,
        cajaCentavos: cajaMontoExpr,
        pasarelaCentavos: pasarelaMontoExpr,
        totalCentavos: totalMontoExpr,
      })
      .from(pagos)
      .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .where(condicion)
      .groupBy(pagos.fechaPago)
      .orderBy(desc(pagos.fechaPago))
      .limit(31),
    ctx.db
      .select({
        formaPago: pagos.formaPago,
        pagos: conteoExpr,
        montoCentavos: totalMontoExpr,
      })
      .from(pagos)
      .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .where(condicion)
      .groupBy(pagos.formaPago)
      .orderBy(desc(totalMontoExpr)),
    ctx.db
      .select({
        cuentaNombre: cuentasBancarias.nombre,
        banco: cuentasBancarias.banco,
        pagos: conteoExpr,
        montoCentavos: totalMontoExpr,
      })
      .from(pagos)
      .innerJoin(ventas, eq(ventas.id, pagos.ventaId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .leftJoin(cuentasBancarias, eq(cuentasBancarias.id, pagos.cuentaBancariaId))
      .where(condicion)
      .groupBy(cuentasBancarias.nombre, cuentasBancarias.banco)
      .orderBy(desc(totalMontoExpr)),
  ])

  const res = resumenFilas[0]
  return {
    resumen: {
      totalPagos: Number(res?.totalPagos ?? 0),
      montoTotalCentavos: Number(res?.montoTotalCentavos ?? 0),
      cajaCentavos: Number(res?.cajaCentavos ?? 0),
      pasarelaCentavos: Number(res?.pasarelaCentavos ?? 0),
    },
    serieDiaria: serieDesc
      .reverse()
      .map((d) => ({
        fecha: d.fecha,
        pagos: Number(d.pagos),
        cajaCentavos: Number(d.cajaCentavos),
        pasarelaCentavos: Number(d.pasarelaCentavos),
        totalCentavos: Number(d.totalCentavos),
      })),
    porFormaPago: formaFilas.map((fp) => ({
      formaPago: fp.formaPago,
      pagos: Number(fp.pagos),
      montoCentavos: Number(fp.montoCentavos),
    })),
    porCuenta: cuentaFilas.map((ct) => ({
      cuentaNombre: ct.cuentaNombre ?? 'Caja / Sin cuenta',
      banco: ct.banco ?? 'Operación interna',
      pagos: Number(ct.pagos),
      montoCentavos: Number(ct.montoCentavos),
    })),
    periodoAplicado: {
      desde: desdeEfectivo,
      hasta: hastaEfectivo,
      porDefecto90Dias,
    },
  }
}

/** Lista cuotas con saldo pendiente o vencido calculado con las reglas exactas de `@ruiz/dominio`. */
export async function listarCuotasPendientesYVencidas(
  ctx: Contexto,
  filtro?: unknown,
): Promise<{ cuotas: CuotaPendienteReporte[]; totalPendienteCentavos: number; totalVencidoCentavos: number; countVencidas: number }> {
  autorizar(ctx.actor, 'ver_pagos')
  const f = FiltroPagosSchema.extend({ soloVencidas: z.boolean().optional() }).parse(filtro ?? {})

  const ventasVigentes = await ctx.db
    .select({ id: ventas.id })
    .from(ventas)
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .where(and(inArray(ventas.estado, ['apartada', 'en_enganche', 'activa']), f.desarrolloId ? eq(lotes.desarrolloId, f.desarrolloId) : undefined))
    .orderBy(asc(ventas.id))

  const cuotasResultado: CuotaPendienteReporte[] = []
  let totalPendienteCentavos = 0
  let totalVencidoCentavos = 0
  let countVencidas = 0

  for (let i = 0; i < ventasVigentes.length; i += 250) {
    const loteIds = ventasVigentes.slice(i, i + 250).map((v) => v.id)
    const cuentas = await cargarEstadosCuentaEnLote(ctx.db, loteIds, ctx.ahora)
    for (const cuenta of cuentas) {
      for (const s of cuenta.saldos) {
        if (s.pendienteTotalCentavos <= 0) continue
        if (f.soloVencidas && !s.estaVencida) continue
        if (f.desde && s.fechaVencimiento < f.desde) continue
        if (f.hasta && s.fechaVencimiento > f.hasta) continue

        totalPendienteCentavos += s.pendienteTotalCentavos
        if (s.estaVencida) {
          totalVencidoCentavos += s.pendienteTotalCentavos
          countVencidas++
        }

        cuotasResultado.push({
          ventaId: cuenta.venta.id,
          clienteId: cuenta.venta.clienteId,
          clienteNombre: cuenta.clienteNombre,
          desarrolloId: cuenta.desarrollo.id,
          desarrolloNombre: cuenta.desarrollo.nombre,
          loteClave: cuenta.lote.clave,
          cuotaId: s.cuotaId,
          tipo: s.tipo,
          numero: s.numero,
          fechaVencimiento: s.fechaVencimiento,
          estaVencida: s.estaVencida,
          estado: s.estado,
          capitalPendienteCentavos: s.capitalPendienteCentavos,
          cargosPendientesCentavos: s.cargosPendientesCentavos,
          recargoPendienteCentavos: s.recargoPendienteCentavos,
          pendienteTotalCentavos: s.pendienteTotalCentavos,
        })
      }
    }
  }

  cuotasResultado.sort((a, b) => {
    if (a.estaVencida && !b.estaVencida) return -1
    if (!a.estaVencida && b.estaVencida) return 1
    return a.fechaVencimiento.localeCompare(b.fechaVencimiento) || a.ventaId - b.ventaId
  })

  return { cuotas: cuotasResultado, totalPendienteCentavos, totalVencidoCentavos, countVencidas }
}

/** Exporta cuotas pendientes y vencidas en CSV protegido contra fórmulas e inyección. */
export async function exportarCuotasPendientesCsv(ctx: Contexto, filtro?: unknown): Promise<{ csv: string; filas: number }> {
  autorizar(ctx.actor, 'exportar_datos')
  await controlarAccesoSensibleStaff(ctx, {
    categoria: 'exportacion_masiva',
    recurso: 'cuotas',
    detalle: { operacion: 'exportarCuotasPendientesCsv' },
  })
  const reporte = await listarCuotasPendientesYVencidas(ctx, filtro)
  await enTransaccion(ctx, (tx) => registrarBitacora(tx, ctx, { accion: 'exportar_datos', tabla: 'cuotas', detalle: { filas: reporte.cuotas.length, tipo: 'cartera_pendiente' } }))

  const seguroCsv = (v: string) => {
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
    return celdaCsv(s)
  }
  const encabezado = ['venta_id', 'cliente', 'desarrollo', 'lote', 'tipo_cuota', 'numero', 'vencimiento', 'estado', 'capital_pesos', 'cargos_pesos', 'recargo_pesos', 'pendiente_total_pesos'].join(',')
  const cuerpo = reporte.cuotas.map((c) =>
    [
      String(c.ventaId),
      seguroCsv(c.clienteNombre),
      seguroCsv(c.desarrolloNombre),
      seguroCsv(c.loteClave),
      c.tipo,
      String(c.numero),
      c.fechaVencimiento,
      c.estado,
      (c.capitalPendienteCentavos / 100).toFixed(2),
      (c.cargosPendientesCentavos / 100).toFixed(2),
      (c.recargoPendienteCentavos / 100).toFixed(2),
      (c.pendienteTotalCentavos / 100).toFixed(2),
    ].join(','),
  )

  return { csv: `\uFEFF${[encabezado, ...cuerpo].join('\r\n')}\r\n`, filas: reporte.cuotas.length }
}
