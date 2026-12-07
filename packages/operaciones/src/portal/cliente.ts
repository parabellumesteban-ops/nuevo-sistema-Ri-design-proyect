/**
 * @module @ruiz/operaciones/portal/cliente
 * Casos de uso exclusivos del portal para el cliente titular autenticado:
 * consulta de lotes propios, historial de pagos, recibos y perfil sin fuga entre titulares.
 */

import { ErrorDePermiso } from '@ruiz/auth'
import { esquema } from '@ruiz/db'
import { ErrorDeNegocio, hoyMx } from '@ruiz/dominio'
import { and, asc, desc, eq, inArray, or } from 'drizzle-orm'
import { z } from 'zod'
import { id, opcional, texto } from '../catalogo/esquemas'
import type { Contexto } from '../contexto'
import { exigirDentroDeLimite } from '../infra/limites'
import {
  type EstadoCuentaVenta,
  aislarEstadoCuentaParaCliente,
  cargarEstadoCuentaEnDb,
  cargarEstadosCuentaEnLote,
  obtenerCorteTraspasoCliente,
} from '../pagos/estado-cuenta'
import { enTransaccion } from '../transaccion'

const { beneficiarios, clientes, cobros, contratos, desarrollos, documentos, lotes, traspasos, ventas } = esquema

function exigirCliente(ctx: Contexto): number {
  if (ctx.actor.tipo !== 'cliente') throw new ErrorDePermiso('ver_ventas')
  return ctx.actor.clienteId
}

export interface LoteDeCliente {
  ventaId: number
  loteId: number
  estadoVenta: (typeof ventas.$inferSelect)['estado']
  formalizada: boolean
  desarrolloNombre: string
  desarrolloUbicacion: string | null
  loteClave: string
  manzana: string
  numero: string
  tipoLote: string | null
  superficieM2: string
  precioM2Centavos: number
  linderos: (typeof lotes.$inferSelect)['linderos']
  precioCentavos: number
  apartadoCentavos: number
  engancheCentavos: number | null
  plazoMeses: number | null
  fechaContrato: string | null
  apartadoVenceAt: Date
  engancheVenceFecha: string | null
  cobroPendienteId: number | null
  cobroPendienteUrl: string | null
  cobroPendienteTipo: (typeof cobros.$inferSelect)['tipo'] | null
  cobroPendienteMontoCentavos: number | null
  primeraCuotaPendiente: { cuotaId: number; tipo: string; montoCentavos: number } | null
  resumen: EstadoCuentaVenta['resumen']
}

/** Lista exclusivamente las ventas, saldos en vivo y cobros pendientes pertenecientes al cliente autenticado. */
export async function listarMisLotesPortal(ctx: Contexto): Promise<LoteDeCliente[]> {
  const clienteId = exigirCliente(ctx)

  const filas = await ctx.db
    .select({
      venta: ventas,
      loteClave: lotes.clave,
      manzana: lotes.manzana,
      numero: lotes.numero,
      tipoLote: lotes.tipo,
      superficieM2: lotes.superficieM2,
      precioM2Centavos: lotes.precioM2Centavos,
      linderos: lotes.linderos,
      desarrolloNombre: desarrollos.nombre,
      desarrolloUbicacion: desarrollos.ubicacion,
    })
    .from(ventas)
    .innerJoin(lotes, eq(lotes.id, ventas.loteId))
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(eq(ventas.clienteId, clienteId))
    .orderBy(desc(ventas.id))

  const cobrosPendientes = await ctx.db
    .select()
    .from(cobros)
    .where(and(eq(cobros.clienteId, clienteId), eq(cobros.estado, 'pendiente')))
    .orderBy(desc(cobros.id))

  const cobroPorVenta = new Map<number, (typeof cobros.$inferSelect)>()
  for (const c of cobrosPendientes) {
    if (!cobroPorVenta.has(c.ventaId)) cobroPorVenta.set(c.ventaId, c)
  }

  const cuentas = await cargarEstadosCuentaEnLote(
    ctx.db,
    filas.map((f) => f.venta.id),
    ctx.ahora,
  )
  const cuentaPorVenta = new Map(cuentas.map((c) => [c.venta.id, c]))

  const resultado: LoteDeCliente[] = []
  for (const f of filas) {
    const cuenta = cuentaPorVenta.get(f.venta.id)
    if (!cuenta) continue
    const pend = cuenta.saldos.find((s) => s.pendienteTotalCentavos > 0)
    const cp = cobroPorVenta.get(f.venta.id)
    resultado.push({
      ventaId: f.venta.id,
      loteId: f.venta.loteId,
      estadoVenta: f.venta.estado,
      formalizada: f.venta.formalizadaAt !== null,
      desarrolloNombre: f.desarrolloNombre,
      desarrolloUbicacion: f.desarrolloUbicacion,
      loteClave: f.loteClave,
      manzana: f.manzana,
      numero: f.numero,
      tipoLote: f.tipoLote,
      superficieM2: f.superficieM2,
      precioM2Centavos: f.precioM2Centavos,
      linderos: f.linderos,
      precioCentavos: f.venta.precioCentavos,
      apartadoCentavos: f.venta.apartadoCentavos,
      engancheCentavos: f.venta.engancheCentavos,
      plazoMeses: f.venta.plazoMeses,
      fechaContrato: f.venta.fechaContrato,
      apartadoVenceAt: f.venta.apartadoVenceAt,
      engancheVenceFecha: f.venta.engancheVenceFecha,
      cobroPendienteId: cp?.id ?? null,
      cobroPendienteUrl: cp?.urlPago ?? null,
      cobroPendienteTipo: cp?.tipo ?? null,
      cobroPendienteMontoCentavos: cp?.montoCentavos ?? null,
      primeraCuotaPendiente: pend ? { cuotaId: pend.cuotaId, tipo: pend.tipo, montoCentavos: pend.pendienteTotalCentavos } : null,
      resumen: cuenta.resumen,
    })
  }
  return resultado
}

export async function obtenerMiVentaPortal(ctx: Contexto, entrada: unknown): Promise<EstadoCuentaVenta> {
  const clienteId = exigirCliente(ctx)
  const ventaId = id.parse(entrada)
  const [cuenta, corteTraspaso] = await Promise.all([
    cargarEstadoCuentaEnDb(ctx.db, ventaId, ctx.ahora),
    obtenerCorteTraspasoCliente(ctx.db, ventaId, clienteId),
  ])
  if (cuenta.venta.clienteId !== clienteId) throw new ErrorDePermiso('ver_estado_cuenta')
  return aislarEstadoCuentaParaCliente(cuenta, clienteId, corteTraspaso)
}

export interface CobroPendientePortal {
  id: number
  ventaId: number
  cuotaId: number | null
  tipo: (typeof cobros.$inferSelect)['tipo']
  montoCentavos: number
  urlPago: string | null
  createdAt: Date
}

export async function listarMisPagosPortal(ctx: Contexto) {
  const clienteId = exigirCliente(ctx)
  const misVentas = await ctx.db.select({ id: ventas.id }).from(ventas).where(eq(ventas.clienteId, clienteId)).orderBy(desc(ventas.id))
  const ids = misVentas.map((v) => v.id)
  const [cuentas, cobrosPendientes, cortes] = await Promise.all([
    cargarEstadosCuentaEnLote(ctx.db, ids, ctx.ahora),
    ids.length > 0
      ? ctx.db
        .select({
          id: cobros.id,
          ventaId: cobros.ventaId,
          cuotaId: cobros.cuotaId,
          tipo: cobros.tipo,
          montoCentavos: cobros.montoCentavos,
          urlPago: cobros.urlPago,
          createdAt: cobros.createdAt,
        })
        .from(cobros)
        .where(and(eq(cobros.clienteId, clienteId), eq(cobros.estado, 'pendiente'), inArray(cobros.ventaId, ids)))
        .orderBy(desc(cobros.id))
      : Promise.resolve([]),
    mapaCortesTraspasoCliente(ctx.db, clienteId),
  ])
  const cobrosPorVenta = new Map<number, CobroPendientePortal[]>()
  for (const cp of cobrosPendientes) {
    const lista = cobrosPorVenta.get(cp.ventaId) ?? []
    lista.push(cp)
    cobrosPorVenta.set(cp.ventaId, lista)
  }
  return {
    fechaMexico: hoyMx(ctx.ahora),
    cuentas: cuentas.map((c) => ({
      ...aislarEstadoCuentaParaCliente(c, clienteId, cortes.get(c.venta.id) ?? null),
      cobrosPendientes: cobrosPorVenta.get(c.venta.id) ?? [],
    })),
  }
}

async function mapaCortesTraspasoCliente(db: Contexto['db'], clienteId: number): Promise<Map<number, Date>> {
  const filas = await db
    .select({ ventaId: traspasos.ventaId, createdAt: traspasos.createdAt })
    .from(traspasos)
    .where(eq(traspasos.clienteNuevoId, clienteId))
    .orderBy(desc(traspasos.id))
  const mapa = new Map<number, Date>()
  for (const f of filas) {
    if (!mapa.has(f.ventaId)) mapa.set(f.ventaId, f.createdAt)
  }
  return mapa
}

export async function listarMisContratosPortal(ctx: Contexto) {
  const clienteId = exigirCliente(ctx)
  const [filas, cortes] = await Promise.all([
    ctx.db
      .select({
        contratoId: contratos.id,
        ventaId: contratos.ventaId,
        estado: contratos.estado,
        plantillaVersion: contratos.plantillaVersion,
        firmadoAt: contratos.firmadoAt,
        firmadoDocumentoId: contratos.firmadoDocumentoId,
        createdAt: contratos.createdAt,
        loteClave: lotes.clave,
        desarrolloNombre: desarrollos.nombre,
      })
      .from(contratos)
      .innerJoin(ventas, eq(ventas.id, contratos.ventaId))
      .innerJoin(lotes, eq(lotes.id, ventas.loteId))
      .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
      .where(eq(ventas.clienteId, clienteId))
      .orderBy(desc(contratos.id)),
    mapaCortesTraspasoCliente(ctx.db, clienteId),
  ])

  return filas.filter((f) => {
    if (f.estado === 'cancelado') return false
    const corte = cortes.get(f.ventaId)
    return !corte || f.createdAt >= corte
  })
}

export async function obtenerResumenPortal(ctx: Contexto) {
  const clienteId = exigirCliente(ctx)
  const misLotes = await listarMisLotesPortal(ctx)
  const vigentes = misLotes.filter((l) => l.estadoVenta !== 'cancelada')
  const saldoTotal = vigentes.reduce((s, l) => s + l.resumen.saldoTotalOperacionCentavos, 0)
  const exigibleHoy = vigentes.reduce((s, l) => s + l.resumen.saldoExigibleHoyCentavos, 0)
  const vencidas = vigentes.reduce((s, l) => s + l.resumen.cuotasVencidas, 0)
  const contratosDisponibles = await listarMisContratosPortal(ctx)
  return {
    clienteId,
    fechaMexico: hoyMx(ctx.ahora),
    lotesVigentes: vigentes.length,
    saldoTotalCentavos: saldoTotal,
    exigibleHoyCentavos: exigibleHoy,
    cuotasVencidas: vencidas,
    contratosCount: contratosDisponibles.length,
    contratos: contratosDisponibles,
    lotes: vigentes,
  }
}

export function asegurarClientePropioVenta(clienteIdActor: number, ventaClienteId: number) {
  if (clienteIdActor !== ventaClienteId) throw new ErrorDeNegocio('sin_acceso', 'No tienes acceso a esta venta.')
}

export interface DocumentoResumenPortal {
  id: number
  entidad: (typeof documentos.$inferSelect)['entidad']
  entidadId: number
  tipo: string
  nombreOriginal: string
  mime: string
  tamanoBytes: number
  createdAt: Date
}

export interface MiPerfilPortal {
  id: number
  nombre: string
  apellidoPaterno: string
  apellidoMaterno: string | null
  email: string | null
  telefono: string | null
  telefonoAlt: string | null
  estadoCivil: string | null
  regimenMatrimonial: string | null
  conyugeNombre: string | null
  lugarNacimiento: string | null
  domicilio: (typeof clientes.$inferSelect)['domicilio']
  domicilioCobro: (typeof clientes.$inferSelect)['domicilioCobro']
  tieneCurp: boolean
  tieneRfc: boolean
  tieneClaveElector: boolean
  createdAt: Date
  updatedAt: Date
  beneficiarios: (typeof beneficiarios.$inferSelect)[]
  documentos: DocumentoResumenPortal[]
}

/** Obtiene el perfil del cliente autenticado junto con beneficiarios y documentos activos (sin descifrar PII restringida). */
export async function obtenerMiPerfilPortal(ctx: Contexto): Promise<MiPerfilPortal> {
  const clienteId = exigirCliente(ctx)
  const [c] = await ctx.db.select().from(clientes).where(eq(clientes.id, clienteId))
  if (!c) throw new ErrorDeNegocio('cliente_no_encontrado', 'Tu expediente no está disponible.')

  const [bens, misVentas, misContratos, cortes] = await Promise.all([
    ctx.db.select().from(beneficiarios).where(eq(beneficiarios.clienteId, clienteId)).orderBy(asc(beneficiarios.id)),
    ctx.db.select({ id: ventas.id }).from(ventas).where(eq(ventas.clienteId, clienteId)),
    listarMisContratosPortal(ctx),
    mapaCortesTraspasoCliente(ctx.db, clienteId),
  ])

  const filtrosDoc = [and(eq(documentos.entidad, 'cliente'), eq(documentos.entidadId, clienteId))]
  const ventaIds = misVentas.map((v) => v.id)
  if (ventaIds.length > 0) filtrosDoc.push(and(eq(documentos.entidad, 'venta'), inArray(documentos.entidadId, ventaIds)))
  const contratoIds = misContratos.map((ct) => ct.contratoId)
  if (contratoIds.length > 0) filtrosDoc.push(and(eq(documentos.entidad, 'contrato'), inArray(documentos.entidadId, contratoIds)))

  const docsCrudos = await ctx.db
    .select({
      id: documentos.id,
      entidad: documentos.entidad,
      entidadId: documentos.entidadId,
      tipo: documentos.tipo,
      nombreOriginal: documentos.nombreOriginal,
      mime: documentos.mime,
      tamanoBytes: documentos.tamanoBytes,
      createdAt: documentos.createdAt,
    })
    .from(documentos)
    .where(and(eq(documentos.estado, 'activo'), or(...filtrosDoc)))
    .orderBy(desc(documentos.id))

  const docs = docsCrudos.filter((d) => {
    if (d.entidad !== 'venta') return true
    const corte = cortes.get(d.entidadId)
    return !corte || d.createdAt >= corte
  })

  return {
    id: c.id,
    nombre: c.nombre,
    apellidoPaterno: c.apellidoPaterno,
    apellidoMaterno: c.apellidoMaterno,
    email: c.email,
    telefono: c.telefono,
    telefonoAlt: c.telefonoAlt,
    estadoCivil: c.estadoCivil,
    regimenMatrimonial: c.regimenMatrimonial,
    conyugeNombre: c.conyugeNombre,
    lugarNacimiento: c.lugarNacimiento,
    domicilio: c.domicilio,
    domicilioCobro: c.domicilioCobro,
    tieneCurp: c.curpCifrado !== null,
    tieneRfc: c.rfcCifrado !== null,
    tieneClaveElector: c.claveElectorCifrada !== null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    beneficiarios: bens,
    documentos: docs,
  }
}

const domicilioPortal = z.strictObject({
  calle: opcional(texto(120)),
  numeroExterior: opcional(texto(20)),
  numeroInterior: opcional(texto(20)),
  colonia: opcional(texto(120)),
  municipio: opcional(texto(120)),
  estado: opcional(texto(60)),
  codigoPostal: opcional(z.string().trim().regex(/^\d{5}$/, 'El código postal debe tener exactamente 5 dígitos.')),
})

const telefonoPortal = z
  .string()
  .trim()
  .regex(/^\+?[\d\s()-]{7,20}$/, 'Captura un teléfono válido (mínimo 7 dígitos).')

const campoEscalarOpcional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === undefined ? undefined : v === null || (typeof v === 'string' && v.trim() === '') ? null : v), schema.nullable().optional())

const EntradaContactoPortal = z.strictObject({
  telefono: campoEscalarOpcional(telefonoPortal),
  telefonoAlt: campoEscalarOpcional(telefonoPortal),
  estadoCivil: campoEscalarOpcional(texto(40)),
  domicilio: domicilioPortal.optional(),
  domicilioCobro: domicilioPortal.optional(),
})

function limpiarDomicilioPortal(dom: z.infer<typeof domicilioPortal> | undefined) {
  return dom && Object.values(dom).some((v) => v !== null) ? dom : null
}

/** Permite al titular autenticado actualizar únicamente su teléfono, estado civil y domicilios bajo rate limit. */
export async function actualizarMiContactoPortal(ctx: Contexto, entrada: unknown): Promise<void> {
  const clienteId = exigirCliente(ctx)
  await exigirDentroDeLimite({ db: ctx.db, clave: `perfil_contacto:cliente:${clienteId}`, ventanaSegundos: 60, maximo: 10, ahora: ctx.ahora })
  const datos = EntradaContactoPortal.parse(entrada)
  const actualizaciones: Partial<typeof clientes.$inferInsert> = {
    updatedAt: ctx.ahora,
  }
  if (datos.telefono !== undefined) actualizaciones.telefono = datos.telefono
  if (datos.telefonoAlt !== undefined) actualizaciones.telefonoAlt = datos.telefonoAlt
  if (datos.estadoCivil !== undefined) actualizaciones.estadoCivil = datos.estadoCivil
  if (datos.domicilio !== undefined) {
    actualizaciones.domicilio = limpiarDomicilioPortal(datos.domicilio)
  }
  if (datos.domicilioCobro !== undefined) {
    actualizaciones.domicilioCobro = limpiarDomicilioPortal(datos.domicilioCobro)
  }

  await enTransaccion(ctx, async (tx) => {
    await tx.update(clientes).set(actualizaciones).where(eq(clientes.id, clienteId))
  })
}
