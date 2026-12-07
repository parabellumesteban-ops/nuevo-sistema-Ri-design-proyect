/**
 * @module @ruiz/operaciones/catalogo/lotes
 * Casos de uso de inventario de lotes: consulta filtrada por alcance (`alcanceDe`),
 * creación/edición individual, cálculo de precio total (`C-01..C-09`) y transiciones de estado.
 */

import { ErrorDePermiso, alcanceDe, autorizar } from '@ruiz/auth'
import { type Tx, esquema } from '@ruiz/db'
import {
  type EstadoLote,
  ErrorDeNegocio,
  bloqueoVencido,
  calcularPrecioLote,
  centesimasASuperficie,
  estadoEfectivoLote,
  hoyMx,
  validarTransicionLote,
} from '@ruiz/dominio'
import { and, asc, eq, exists, ilike, inArray, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Contexto, idDelActor } from '../contexto'
import { cargarEstadosCuentaEnLote } from '../pagos/estado-cuenta'
import { enTransaccion, registrarBitacora } from '../transaccion'
import { ESTADOS_EDITABLES, figuraMapa, id, linderos, opcional, pesos, superficie, texto, textoLargo } from './esquemas'

const { desarrollos, lotes, propietarios, usuarios, ventas } = esquema

export type Lote = typeof lotes.$inferSelect

const Campos = z.strictObject({
  coto: opcional(texto(30)),
  manzana: texto(30).min(1, 'Captura la manzana.'),
  numero: texto(30).min(1, 'Captura el número de lote.'),
  /** Si no se captura, se arma con coto-manzana-número. */
  clave: opcional(texto(60)),
  tipo: texto(60).default('Habitacional'),
  superficie,
  precioM2: pesos,
  propietario: opcional(texto(120)),
  linderos: linderos.optional(),
  comentariosInternos: opcional(textoLargo(2000)),
  mapaPathId: opcional(figuraMapa),
})

export function claveDeLote(d: { coto: string | null; manzana: string; numero: string }): string {
  return [d.coto, d.manzana, d.numero].filter(Boolean).join('-')
}

/** Busca al propietario por nombre (sin distinguir mayúsculas) o lo crea. */
export async function propietarioPorNombre(tx: Tx, nombre: string | null): Promise<number | null> {
  if (!nombre) return null
  const [existente] = await tx.select({ id: propietarios.id }).from(propietarios).where(sql`lower(${propietarios.nombre}) = lower(${nombre})`)
  if (existente) return existente.id
  const [creado] = await tx.insert(propietarios).values({ nombre }).returning({ id: propietarios.id })
  return creado!.id
}

function valores(d: z.infer<typeof Campos>) {
  return {
    coto: d.coto,
    manzana: d.manzana,
    numero: d.numero,
    clave: d.clave ?? claveDeLote(d),
    tipo: d.tipo,
    superficieM2: centesimasASuperficie(d.superficie),
    precioM2Centavos: d.precioM2,
    precioCentavos: calcularPrecioLote(d.superficie, d.precioM2),
    linderos: d.linderos ?? null,
    comentariosInternos: d.comentariosInternos,
    mapaPathId: d.mapaPathId,
  }
}

/** Traduce las restricciones únicas de la base a mensajes para la persona. */
async function conMensajesDeUnicidad<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    const restriccion = restriccionDe(e)
    if (restriccion === 'lotes_clave_unica') throw new ErrorDeNegocio('lote_duplicado', 'Ya existe un lote con esa clave en el desarrollo.')
    if (restriccion === 'lotes_figura_unica') throw new ErrorDeNegocio('figura_en_uso', 'Esa figura del mapa ya está ligada a otro lote.')
    throw e
  }
}

export function restriccionDe(e: unknown): string | undefined {
  for (let actual: unknown = e, i = 0; actual && i < 4; i++) {
    const c = actual as { constraint_name?: unknown; cause?: unknown }
    if (typeof c.constraint_name === 'string') return c.constraint_name
    actual = c.cause
  }
  return undefined
}

async function exigirFiguraEnMapa(tx: Tx, desarrolloId: number, figura: string | null): Promise<void> {
  const [d] = await tx.select({ mapa: desarrollos.mapa }).from(desarrollos).where(eq(desarrollos.id, desarrolloId))
  if (!d) throw new ErrorDeNegocio('desarrollo_no_encontrado', 'El desarrollo no existe.')
  if (figura !== null && d.mapa && !d.mapa.figuras.some((f) => f.id === figura)) {
    throw new ErrorDeNegocio('figura_inexistente', `El mapa del desarrollo no tiene una figura "${figura}".`)
  }
}

/** Da de alta un lote en un desarrollo verificando clave única y asociación SVG válida si aplica. */
export async function crearLote(ctx: Contexto, entrada: unknown): Promise<Lote> {
  const datos = Campos.extend({ desarrolloId: id }).parse(entrada)
  autorizar(ctx.actor, 'editar_lotes')
  return conMensajesDeUnicidad(() =>
    enTransaccion(ctx, async (tx) => {
      await exigirFiguraEnMapa(tx, datos.desarrolloId, datos.mapaPathId)
      const [creado] = await tx
        .insert(lotes)
        .values({
          ...valores(datos),
          desarrolloId: datos.desarrolloId,
          propietarioId: await propietarioPorNombre(tx, datos.propietario),
          createdBy: idDelActor(ctx.actor),
          createdAt: ctx.ahora,
          updatedAt: ctx.ahora,
        })
        .returning()
      return creado!
    }),
  )
}

const EntradaEditar = Campos.extend({ id, disponibilidad: z.enum(ESTADOS_EDITABLES).optional() })

/**
 * Edita los datos del lote. El estado solo se puede alternar entre disponible y no
 * disponible; apartado, vendido y bloqueado tienen sus propias operaciones.
 * Cambiar el precio no altera ventas ya hechas: la venta guarda su propia copia.
 */
export async function editarLote(ctx: Contexto, entrada: unknown): Promise<Lote> {
  const datos = EntradaEditar.parse(entrada)
  autorizar(ctx.actor, 'editar_lotes')
  return conMensajesDeUnicidad(() =>
    enTransaccion(ctx, async (tx) => {
      const actual = await bloquearLoteParaEscribir(tx, datos.id)
      await exigirFiguraEnMapa(tx, actual.desarrolloId, datos.mapaPathId)

      let estado: EstadoLote = actual.estado
      let limpiarBloqueo = false
      const estadoEfectivo = estadoEfectivoLote(actual, ctx.ahora)
      if (datos.disponibilidad && datos.disponibilidad !== estadoEfectivo) {
        if (actual.estado === 'apartado' || actual.estado === 'vendido') {
          throw new ErrorDeNegocio('lote_en_venta', `Un lote ${actual.estado} no puede cambiar disponibilidad manualmente; gestiona la venta correspondiente.`)
        }
        if (estadoEfectivo === 'bloqueado') {
          throw new ErrorDeNegocio('lote_bloqueado', 'Desbloquea el lote antes de cambiar su disponibilidad.')
        }
        validarTransicionLote(estadoEfectivo, datos.disponibilidad)
        estado = datos.disponibilidad
        if (actual.estado === 'bloqueado') limpiarBloqueo = true
      }
      const [actualizado] = await tx
        .update(lotes)
        .set({
          ...valores(datos),
          estado,
          ...(limpiarBloqueo ? { bloqueadoPor: null, bloqueadoHasta: null, motivoBloqueo: null } : {}),
          propietarioId: await propietarioPorNombre(tx, datos.propietario),
          updatedAt: ctx.ahora,
        })
        .where(eq(lotes.id, datos.id))
        .returning()
      return actualizado!
    }),
  )
}

async function bloquearLoteParaEscribir(tx: Tx, loteId: number): Promise<Lote> {
  const [lote] = await tx.select().from(lotes).where(eq(lotes.id, loteId)).for('update')
  if (!lote) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote no existe.')
  return lote
}

const EntradaBloquear = z.strictObject({
  loteId: id,
  motivo: texto(200).min(3, 'Explica el motivo del bloqueo.'),
  /** Vigencia en días; vacío = sin vencimiento. Solo un `admin` (`aprobar_extension_vigencia`) fija vigencia. */
  dias: opcional(z.coerce.number().int().min(1).max(365)),
})

/**
 * Bloqueo administrativo con responsable y motivo (`C-09`).
 * Fijar vigencia (`dias`) requiere `aprobar_extension_vigencia` (solo `admin`).
 * Ningún bloqueo libera el lote por sí solo al vencer; requiere desbloqueo o extensión de `admin`.
 */
export async function bloquearLote(ctx: Contexto, entrada: unknown): Promise<Lote> {
  const datos = EntradaBloquear.parse(entrada)
  autorizar(ctx.actor, 'bloquear_lote')
  if (datos.dias !== null) autorizar(ctx.actor, 'aprobar_extension_vigencia')
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDeNegocio('sin_responsable', 'Un bloqueo necesita una persona responsable.')

  return enTransaccion(ctx, async (tx) => {
    const actual = await bloquearLoteParaEscribir(tx, datos.loteId)
    if (actual.estado === 'bloqueado') {
      throw new ErrorDeNegocio('lote_bloqueado', 'El lote ya está bloqueado. Solo un administrador puede desbloquearlo o extender su vigencia.')
    }
    validarTransicionLote(estadoEfectivoLote(actual, ctx.ahora), 'bloqueado')
    const hasta = datos.dias ? new Date(ctx.ahora.getTime() + datos.dias * 86_400_000) : null
    const [actualizado] = await tx
      .update(lotes)
      .set({ estado: 'bloqueado', bloqueadoPor: responsable, bloqueadoHasta: hasta, motivoBloqueo: datos.motivo, updatedAt: ctx.ahora })
      .where(eq(lotes.id, datos.loteId))
      .returning()
    return actualizado!
  })
}

const EntradaExtenderBloqueo = z.strictObject({
  loteId: id,
  dias: opcional(z.coerce.number().int().min(1).max(365)),
  motivo: texto(200).min(3, 'Explica el motivo de la extensión o vigencia.'),
})

/** Aprueba o extiende la vigencia de un lote bloqueado. Solo `admin` (`aprobar_extension_vigencia`). */
export async function extenderVigenciaBloqueo(ctx: Contexto, entrada: unknown): Promise<Lote> {
  const datos = EntradaExtenderBloqueo.parse(entrada)
  autorizar(ctx.actor, 'aprobar_extension_vigencia')
  const responsable = idDelActor(ctx.actor)
  if (!responsable) throw new ErrorDePermiso('aprobar_extension_vigencia')

  return enTransaccion(ctx, async (tx) => {
    const actual = await bloquearLoteParaEscribir(tx, datos.loteId)
    if (actual.estado !== 'bloqueado') {
      throw new ErrorDeNegocio('lote_no_bloqueado', 'Solo se puede aprobar o extender vigencia de lotes bloqueados.')
    }
    const hasta = datos.dias ? new Date(ctx.ahora.getTime() + datos.dias * 86_400_000) : null
    const [actualizado] = await tx
      .update(lotes)
      .set({ bloqueadoHasta: hasta, updatedAt: ctx.ahora })
      .where(eq(lotes.id, datos.loteId))
      .returning()
    await registrarBitacora(tx, ctx, {
      accion: 'extension_vigencia_bloqueo',
      tabla: 'lotes',
      registroId: actual.id,
      detalle: {
        anteriorHasta: actual.bloqueadoHasta?.toISOString() ?? null,
        nuevoHasta: hasta?.toISOString() ?? null,
        motivo: datos.motivo,
      },
    })
    return actualizado!
  })
}

/** Libera manualmente un lote bloqueado regresándolo a `disponible` bajo bloqueo `FOR UPDATE` (`C-09`). Solo `admin`. */
export async function desbloquearLote(ctx: Contexto, entrada: unknown): Promise<Lote> {
  const datos = z.strictObject({ loteId: id }).parse(entrada)
  autorizar(ctx.actor, 'desbloquear_lote')
  return enTransaccion(ctx, async (tx) => {
    const actual = await bloquearLoteParaEscribir(tx, datos.loteId)
    validarTransicionLote(actual.estado, 'disponible')
    if (actual.estado !== 'bloqueado') throw new ErrorDeNegocio('lote_no_bloqueado', 'El lote no está bloqueado.')
    const [actualizado] = await tx
      .update(lotes)
      .set({ estado: 'disponible', bloqueadoPor: null, bloqueadoHasta: null, motivoBloqueo: null, updatedAt: ctx.ahora })
      .where(eq(lotes.id, datos.loteId))
      .returning()
    return actualizado!
  })
}

export type MotivoSaldoPendiente = 'apartado_vencido' | 'enganche_vencido' | 'cuotas_vencidas' | 'saldo_pendiente'

/** Lo que ve el staff. Para el vendedor externo los campos internos llegan siempre en null/false (A-07). */
export interface LoteStaff {
  id: number
  desarrolloId: number
  coto: string | null
  manzana: string
  numero: string
  clave: string
  tipo: string
  superficieM2: string
  precioM2Centavos: number
  precioCentavos: number
  estado: EstadoLote
  mapaPathId: string | null
  linderos: esquema.Linderos | null
  propietario: string | null
  comentariosInternos: string | null
  bloqueadoPorNombre: string | null
  bloqueadoHasta: Date | null
  motivoBloqueo: string | null
  bloqueoVencido: boolean
  saldoPendiente: boolean
  ventaVigenteId: number | null
  motivoSaldoPendiente: MotivoSaldoPendiente | null
}

async function cargarSaldosPendientesPorLote(
  ctx: Contexto,
  loteIds: number[],
): Promise<Map<number, { ventaVigenteId: number; saldoPendiente: boolean; motivoSaldoPendiente: MotivoSaldoPendiente }>> {
  const mapa = new Map<number, { ventaVigenteId: number; saldoPendiente: boolean; motivoSaldoPendiente: MotivoSaldoPendiente }>()
  if (loteIds.length === 0) return mapa

  const vigentes = await ctx.db
    .select({ id: ventas.id, loteId: ventas.loteId })
    .from(ventas)
    .where(and(inArray(ventas.loteId, loteIds), inArray(ventas.estado, ['apartada', 'en_enganche', 'activa'])))
  if (vigentes.length === 0) return mapa

  const cuentas = await cargarEstadosCuentaEnLote(
    ctx.db,
    vigentes.map((v) => v.id),
    ctx.ahora,
  )
  const hoy = hoyMx(ctx.ahora)

  for (const cuenta of cuentas) {
    const apartadoVencido =
      cuenta.venta.estado === 'apartada' && !cuenta.venta.formalizadaAt && cuenta.venta.apartadoVenceAt.getTime() <= ctx.ahora.getTime()
    const engancheVencido =
      cuenta.venta.estado === 'en_enganche' && Boolean(cuenta.venta.engancheVenceFecha) && cuenta.venta.engancheVenceFecha! < hoy
    const cuotasVencidas = cuenta.saldos.some((s) => s.estaVencida && s.pendienteTotalCentavos > 0)
    const pendiente = cuenta.resumen.saldoTotalOperacionCentavos > 0 || apartadoVencido || engancheVencido

    if (!pendiente) continue
    const motivo: MotivoSaldoPendiente = apartadoVencido
      ? 'apartado_vencido'
      : engancheVencido
        ? 'enganche_vencido'
        : cuotasVencidas
          ? 'cuotas_vencidas'
          : 'saldo_pendiente'

    mapa.set(cuenta.venta.loteId, { ventaVigenteId: cuenta.venta.id, saldoPendiente: true, motivoSaldoPendiente: motivo })
  }
  return mapa
}

async function consultarLotes(ctx: Contexto, filtro: { desarrolloId: number } | { loteId: number }): Promise<LoteStaff[]> {
  const soloPublico = alcanceDe(ctx.actor, 'ver_datos_internos_lote') !== 'todos'
  const interno = <T>(columna: T) => (soloPublico ? sql<null>`NULL` : columna)

  const filas = await ctx.db
    .select({
      id: lotes.id,
      desarrolloId: lotes.desarrolloId,
      coto: lotes.coto,
      manzana: lotes.manzana,
      numero: lotes.numero,
      clave: lotes.clave,
      tipo: lotes.tipo,
      superficieM2: lotes.superficieM2,
      precioM2Centavos: lotes.precioM2Centavos,
      precioCentavos: lotes.precioCentavos,
      estado: lotes.estado,
      mapaPathId: lotes.mapaPathId,
      linderos: lotes.linderos,
      bloqueadoHasta: lotes.bloqueadoHasta,
      propietario: interno(propietarios.nombre),
      comentariosInternos: interno(lotes.comentariosInternos),
      bloqueadoPorNombre: interno(usuarios.name),
      motivoBloqueo: interno(lotes.motivoBloqueo),
    })
    .from(lotes)
    .leftJoin(propietarios, eq(propietarios.id, lotes.propietarioId))
    .leftJoin(usuarios, eq(usuarios.id, lotes.bloqueadoPor))
    .where('loteId' in filtro ? eq(lotes.id, filtro.loteId) : and(eq(lotes.desarrolloId, filtro.desarrolloId)))
    .orderBy(asc(lotes.coto), asc(sql`length(${lotes.manzana})`), asc(lotes.manzana), asc(sql`length(${lotes.numero})`), asc(lotes.numero))

  const saldos = soloPublico ? new Map() : await cargarSaldosPendientesPorLote(ctx, filas.map((f) => f.id))

  return filas.map((f) => {
    const estado = estadoEfectivoLote(f, ctx.ahora)
    const bloqueado = estado === 'bloqueado'
    const saldoInfo = soloPublico ? undefined : saldos.get(f.id)
    return {
      ...f,
      estado,
      bloqueadoHasta: bloqueado && !soloPublico ? f.bloqueadoHasta : null,
      motivoBloqueo: bloqueado ? f.motivoBloqueo : null,
      bloqueadoPorNombre: bloqueado ? f.bloqueadoPorNombre : null,
      bloqueoVencido: !soloPublico && bloqueoVencido(f, ctx.ahora),
      saldoPendiente: saldoInfo?.saldoPendiente ?? false,
      ventaVigenteId: saldoInfo?.ventaVigenteId ?? null,
      motivoSaldoPendiente: saldoInfo?.motivoSaldoPendiente ?? null,
    }
  })
}

/** Lista lotes de un desarrollo calculando bloqueos vencidos y lotes con saldo pendiente. */
export async function listarLotes(ctx: Contexto, entrada: unknown): Promise<LoteStaff[]> {
  const datos = z.strictObject({ desarrolloId: id }).parse(entrada)
  autorizar(ctx.actor, 'ver_lotes')
  return consultarLotes(ctx, datos)
}

/** Obtiene el detalle de un lote específico enmascarando campos internos si falta `ver_datos_internos_lote`. */
export async function obtenerLote(ctx: Contexto, entrada: unknown): Promise<LoteStaff> {
  const loteId = id.parse(entrada)
  autorizar(ctx.actor, 'ver_lotes')
  const [lote] = await consultarLotes(ctx, { loteId })
  if (!lote) throw new ErrorDeNegocio('lote_no_encontrado', 'El lote no existe.')
  return lote
}

export interface LoteGlobal extends LoteStaff {
  desarrolloNombre: string
  desarrolloClave: string
}

const FiltroLotesGlobal = z.strictObject({
  desarrolloId: opcional(id),
  estado: opcional(z.enum(['disponible', 'apartado', 'vendido', 'bloqueado', 'no_disponible'])),
  soloSaldoPendiente: z.boolean().optional(),
  busqueda: opcional(texto(80)),
})

function escaparLike(s: string): string {
  return s.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')
}

/**
 * Buscador transversal de lotes entre todos los desarrollos.
 * Mantiene el enmascarado de campos internos cuando el actor carece de `ver_datos_internos_lote`.
 */
export async function listarLotesGlobal(ctx: Contexto, filtro?: unknown): Promise<{ lotes: LoteGlobal[]; totalMostrados: number }> {
  const f = FiltroLotesGlobal.parse(filtro ?? {})
  autorizar(ctx.actor, 'ver_lotes')
  const soloPublico = alcanceDe(ctx.actor, 'ver_datos_internos_lote') !== 'todos'
  const interno = <T>(columna: T) => (soloPublico ? sql<null>`NULL` : columna)

  const patron = f.busqueda ? `%${escaparLike(f.busqueda)}%` : null
  const filas = await ctx.db
    .select({
      id: lotes.id,
      desarrolloId: lotes.desarrolloId,
      desarrolloNombre: desarrollos.nombre,
      desarrolloClave: desarrollos.clave,
      coto: lotes.coto,
      manzana: lotes.manzana,
      numero: lotes.numero,
      clave: lotes.clave,
      tipo: lotes.tipo,
      superficieM2: lotes.superficieM2,
      precioM2Centavos: lotes.precioM2Centavos,
      precioCentavos: lotes.precioCentavos,
      estado: lotes.estado,
      mapaPathId: lotes.mapaPathId,
      linderos: lotes.linderos,
      bloqueadoHasta: lotes.bloqueadoHasta,
      propietario: interno(propietarios.nombre),
      comentariosInternos: interno(lotes.comentariosInternos),
      bloqueadoPorNombre: interno(usuarios.name),
      motivoBloqueo: interno(lotes.motivoBloqueo),
    })
    .from(lotes)
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .leftJoin(propietarios, eq(propietarios.id, lotes.propietarioId))
    .leftJoin(usuarios, eq(usuarios.id, lotes.bloqueadoPor))
    .where(
      and(
        f.desarrolloId ? eq(lotes.desarrolloId, f.desarrolloId) : undefined,
        patron ? or(ilike(lotes.clave, patron), ilike(lotes.manzana, patron), ilike(lotes.numero, patron), ilike(desarrollos.nombre, patron)) : undefined,
        f.estado ? eq(lotes.estado, f.estado) : undefined,
        f.soloSaldoPendiente && !soloPublico
          ? exists(
              ctx.db
                .select({ id: ventas.id })
                .from(ventas)
                .where(and(eq(ventas.loteId, lotes.id), inArray(ventas.estado, ['apartada', 'en_enganche', 'activa']))),
            )
          : undefined,
      ),
    )
    .orderBy(asc(desarrollos.nombre), asc(sql`length(${lotes.manzana})`), asc(lotes.manzana), asc(sql`length(${lotes.numero})`), asc(lotes.numero))
    .limit(150)

  const saldos = soloPublico ? new Map() : await cargarSaldosPendientesPorLote(ctx, filas.map((r) => r.id))

  const normalizados: LoteGlobal[] = filas
    .map((row) => {
      const estado = estadoEfectivoLote(row, ctx.ahora)
      const bloqueado = estado === 'bloqueado'
      const saldoInfo = soloPublico ? undefined : saldos.get(row.id)
      return {
        ...row,
        estado,
        bloqueadoHasta: bloqueado && !soloPublico ? row.bloqueadoHasta : null,
        motivoBloqueo: bloqueado ? row.motivoBloqueo : null,
        bloqueadoPorNombre: bloqueado ? row.bloqueadoPorNombre : null,
        bloqueoVencido: !soloPublico && bloqueoVencido(row, ctx.ahora),
        saldoPendiente: saldoInfo?.saldoPendiente ?? false,
        ventaVigenteId: saldoInfo?.ventaVigenteId ?? null,
        motivoSaldoPendiente: saldoInfo?.motivoSaldoPendiente ?? null,
      }
    })
    .filter((row) => (!f.estado || row.estado === f.estado) && (!f.soloSaldoPendiente || row.saldoPendiente))
    .slice(0, 150)

  return { lotes: normalizados, totalMostrados: normalizados.length }
}

export interface LoteCotizadorResumen {
  id: number
  desarrolloId: number
  clave: string
  manzana: string
  numero: string
  superficieM2: string
  precioM2Centavos: number
  precioCentavos: number
}

const FiltroLotesCotizador = z.strictObject({
  desarrolloId: opcional(id),
})

/**
 * Carga los lotes efectivamente disponibles de desarrollos activos para el cotizador (`F-18`)
 * sin el tope de 150 filas de la vista global y sin ejecutar consultas de saldo por lote.
 */
export async function listarLotesDisponiblesCotizador(ctx: Contexto, filtro?: unknown): Promise<LoteCotizadorResumen[]> {
  const f = FiltroLotesCotizador.parse(filtro ?? {})
  autorizar(ctx.actor, 'ver_lotes')

  const base = ctx.db
    .select({
      id: lotes.id,
      desarrolloId: lotes.desarrolloId,
      clave: lotes.clave,
      manzana: lotes.manzana,
      numero: lotes.numero,
      superficieM2: lotes.superficieM2,
      precioM2Centavos: lotes.precioM2Centavos,
      precioCentavos: lotes.precioCentavos,
      estado: lotes.estado,
      bloqueadoHasta: lotes.bloqueadoHasta,
    })
    .from(lotes)
    .innerJoin(desarrollos, eq(desarrollos.id, lotes.desarrolloId))
    .where(
      and(
        eq(desarrollos.estado, 'activo'),
        eq(lotes.estado, 'disponible'),
        f.desarrolloId ? eq(lotes.desarrolloId, f.desarrolloId) : undefined,
      ),
    )
    .orderBy(asc(desarrollos.nombre), asc(sql`length(${lotes.manzana})`), asc(lotes.manzana), asc(sql`length(${lotes.numero})`), asc(lotes.numero))

  const filas = f.desarrolloId ? await base : await base.limit(5000)

  return filas
    .filter((row) => estadoEfectivoLote({ estado: row.estado, bloqueadoHasta: row.bloqueadoHasta }, ctx.ahora) === 'disponible')
    .map((row) => ({
      id: row.id,
      desarrolloId: row.desarrolloId,
      clave: row.clave,
      manzana: row.manzana,
      numero: row.numero,
      superficieM2: row.superficieM2,
      precioM2Centavos: row.precioM2Centavos,
      precioCentavos: row.precioCentavos,
    }))
}

const EntradaAjustePreciosMasivo = z.strictObject({
  desarrolloId: id,
  manzana: opcional(texto(30)),
  tipo: opcional(texto(60)),
  modo: z.enum(['porcentaje', 'monto_m2']),
  /** Para `porcentaje`: p.ej. "5" o "-2.5" (-50% a +200%). Para `monto_m2`: precio objetivo por m² en pesos (p.ej. "2,800.00"). */
  valor: z.string().trim().min(1, 'Captura el valor del ajuste.').max(20),
  motivo: opcional(texto(240)),
  soloVistaPrevia: z.boolean().default(true),
})

export interface LoteAjustePrecioPreview {
  loteId: number
  clave: string
  manzana: string
  superficieM2: string
  precioM2AntesCentavos: number
  precioM2DespuesCentavos: number
  precioAntesCentavos: number
  precioDespuesCentavos: number
}

export interface ResultadoAjustePreciosMasivo {
  desarrolloId: number
  lotesAfectados: LoteAjustePrecioPreview[]
  omitidosPorEstado: number
  aplicada: boolean
}

/**
 * Ajusta el precio por m² (por porcentaje o monto fijo por m²) únicamente en lotes
 * `disponible` sin venta vigente/liquidada, con vista previa obligatoria y motivo auditado.
 */
export async function ajustarPreciosLotesMasivo(ctx: Contexto, entrada: unknown): Promise<ResultadoAjustePreciosMasivo> {
  const datos = EntradaAjustePreciosMasivo.parse(entrada)
  autorizar(ctx.actor, 'editar_lotes')
  if (!datos.soloVistaPrevia && (!datos.motivo || datos.motivo.length < 5)) {
    throw new ErrorDeNegocio('motivo_requerido', 'Captura un motivo de al menos 5 caracteres para aplicar el ajuste masivo.')
  }

  let porcentajeBps = 0
  let montoM2ObjetivoCentavos = 0
  if (datos.modo === 'porcentaje') {
    const pct = Number(datos.valor.replace(',', '.'))
    if (!Number.isFinite(pct) || pct < -50 || pct > 200 || pct === 0) {
      throw new ErrorDeNegocio('porcentaje_invalido', 'El porcentaje debe estar entre -50% y +200% y ser distinto de 0.')
    }
    porcentajeBps = Math.round(pct * 100)
  } else {
    montoM2ObjetivoCentavos = pesos.parse(datos.valor)
    if (montoM2ObjetivoCentavos <= 0) {
      throw new ErrorDeNegocio('precio_invalido', 'El nuevo precio por m² debe ser mayor que cero.')
    }
  }

  const todosLotes = await ctx.db
    .select()
    .from(lotes)
    .where(
      and(
        eq(lotes.desarrolloId, datos.desarrolloId),
        datos.manzana ? eq(lotes.manzana, datos.manzana) : undefined,
        datos.tipo ? eq(lotes.tipo, datos.tipo) : undefined,
      ),
    )
    .orderBy(asc(sql`length(${lotes.manzana})`), asc(lotes.manzana), asc(sql`length(${lotes.numero})`), asc(lotes.numero))

  const ventasActivas = todosLotes.length
    ? await ctx.db
        .select({ loteId: ventas.loteId })
        .from(ventas)
        .where(and(inArray(ventas.loteId, todosLotes.map((l) => l.id)), inArray(ventas.estado, ['apartada', 'en_enganche', 'activa', 'liquidada'])))
    : []
  const conVenta = new Set(ventasActivas.map((v) => v.loteId))

  const elegibles = todosLotes.filter((l) => l.estado === 'disponible' && !conVenta.has(l.id))
  const omitidosPorEstado = todosLotes.length - elegibles.length

  const lotesAfectados: LoteAjustePrecioPreview[] = elegibles.map((l) => {
    const supCentesimas = superficie.parse(l.superficieM2)
    const precioM2Despues =
      datos.modo === 'porcentaje'
        ? Math.max(100, Math.round((l.precioM2Centavos * (10_000 + porcentajeBps)) / 10_000))
        : montoM2ObjetivoCentavos
    const precioDespues = calcularPrecioLote(supCentesimas, precioM2Despues)
    return {
      loteId: l.id,
      clave: l.clave,
      manzana: l.manzana,
      superficieM2: l.superficieM2,
      precioM2AntesCentavos: l.precioM2Centavos,
      precioM2DespuesCentavos: precioM2Despues,
      precioAntesCentavos: l.precioCentavos,
      precioDespuesCentavos: precioDespues,
    }
  })

  if (datos.soloVistaPrevia || lotesAfectados.length === 0) {
    return { desarrolloId: datos.desarrolloId, lotesAfectados, omitidosPorEstado, aplicada: false }
  }

  await enTransaccion(ctx, async (tx) => {
    for (const item of lotesAfectados) {
      const actual = await bloquearLoteParaEscribir(tx, item.loteId)
      if (actual.estado !== 'disponible') {
        throw new ErrorDeNegocio('lote_cambio_estado', `El lote "${actual.clave}" ya no está disponible.`)
      }
      await tx
        .update(lotes)
        .set({
          precioM2Centavos: item.precioM2DespuesCentavos,
          precioCentavos: item.precioDespuesCentavos,
          updatedAt: ctx.ahora,
        })
        .where(eq(lotes.id, item.loteId))
    }

    await registrarBitacora(tx, ctx, {
      accion: 'ajuste_precios_masivo',
      tabla: 'desarrollos',
      registroId: String(datos.desarrolloId),
      detalle: {
        modo: datos.modo,
        valor: datos.valor,
        manzana: datos.manzana,
        tipo: datos.tipo,
        motivo: datos.motivo,
        lotesActualizados: lotesAfectados.length,
        omitidosPorEstado,
      },
    })
  })

  return { desarrolloId: datos.desarrolloId, lotesAfectados, omitidosPorEstado, aplicada: true }
}

function normalizarTokenMapa(valor: string): string {
  return valor
    .trim()
    .toLowerCase()
    .replace(/^(?:f_?lote_|lote[_-]?|f_|path[_-]?)/i, '')
    .replace(/[^a-z0-9]/g, '')
}

const EntradaAutoVincular = z.strictObject({
  desarrolloId: id,
  soloVistaPrevia: z.boolean().default(true),
})

export interface EmparejamientoFiguraMapa {
  loteId: number
  loteClave: string
  figuraId: string
}

export interface ResultadoAutoVincularMapa {
  desarrolloId: number
  emparejamientos: EmparejamientoFiguraMapa[]
  sinEmparejarLotes: number
  sinEmparejarFiguras: number
  aplicada: boolean
}

/**
 * Empareja automáticamente figuras SVG no asignadas con lotes sin figura cuando existe
 * una coincidencia inequívoca (1 a 1) por clave o manzana+número normalizados.
 */
export async function autoVincularFigurasMapa(ctx: Contexto, entrada: unknown): Promise<ResultadoAutoVincularMapa> {
  const datos = EntradaAutoVincular.parse(entrada)
  autorizar(ctx.actor, 'editar_lotes')

  const [des] = await ctx.db.select({ id: desarrollos.id, mapa: desarrollos.mapa }).from(desarrollos).where(eq(desarrollos.id, datos.desarrolloId))
  if (!des) throw new ErrorDeNegocio('desarrollo_no_encontrado', 'El desarrollo no existe.')
  if (!des.mapa || des.mapa.figuras.length === 0) {
    throw new ErrorDeNegocio('mapa_requerido', 'Sube primero un plano SVG antes de auto-vincular figuras.')
  }

  const ls = await ctx.db
    .select({ id: lotes.id, clave: lotes.clave, manzana: lotes.manzana, numero: lotes.numero, mapaPathId: lotes.mapaPathId })
    .from(lotes)
    .where(eq(lotes.desarrolloId, des.id))

  const figurasUsadas = new Set(ls.map((l) => l.mapaPathId).filter((v): v is string => v !== null))
  const figurasLibres = des.mapa.figuras.map((f) => f.id).filter((fid) => !figurasUsadas.has(fid))
  const lotesLibres = ls.filter((l) => l.mapaPathId === null)

  // Construir mapa inverso de tokens -> candidatos de figuras libres (descartando ambigüedades)
  const figurasPorToken = new Map<string, string[]>()
  for (const fid of figurasLibres) {
    const tokens = new Set([fid.toLowerCase(), normalizarTokenMapa(fid)].filter(Boolean))
    for (const t of tokens) {
      figurasPorToken.set(t, [...(figurasPorToken.get(t) ?? []), fid])
    }
  }

  const emparejamientos: EmparejamientoFiguraMapa[] = []
  const figurasAsignadas = new Set<string>()

  for (const l of lotesLibres) {
    const candidatosClave = [
      l.clave.toLowerCase(),
      normalizarTokenMapa(l.clave),
      normalizarTokenMapa(`${l.manzana}-${l.numero}`),
      normalizarTokenMapa(`m${l.manzana}l${l.numero}`),
    ].filter(Boolean)

    let figuraElegida: string | null = null
    for (const tok of candidatosClave) {
      const matches = (figurasPorToken.get(tok) ?? []).filter((fid) => !figurasAsignadas.has(fid))
      if (matches.length === 1) {
        figuraElegida = matches[0]!
        break
      }
    }
    if (figuraElegida) {
      figurasAsignadas.add(figuraElegida)
      emparejamientos.push({ loteId: l.id, loteClave: l.clave, figuraId: figuraElegida })
    }
  }

  const sinEmparejarLotes = lotesLibres.length - emparejamientos.length
  const sinEmparejarFiguras = figurasLibres.length - emparejamientos.length

  if (datos.soloVistaPrevia || emparejamientos.length === 0) {
    return { desarrolloId: des.id, emparejamientos, sinEmparejarLotes, sinEmparejarFiguras, aplicada: false }
  }

  await conMensajesDeUnicidad(() =>
    enTransaccion(ctx, async (tx) => {
      for (const e of emparejamientos) {
        await tx.update(lotes).set({ mapaPathId: e.figuraId, updatedAt: ctx.ahora }).where(eq(lotes.id, e.loteId))
      }
      await registrarBitacora(tx, ctx, {
        accion: 'mapa_autovinculado',
        tabla: 'desarrollos',
        registroId: String(des.id),
        detalle: { vinculados: emparejamientos.length, sinEmparejarLotes, sinEmparejarFiguras },
      })
    }),
  )

  return { desarrolloId: des.id, emparejamientos, sinEmparejarLotes, sinEmparejarFiguras, aplicada: true }
}
