/**
 * @module @ruiz/dominio/finanzas/terminos-venta
 * Transformación única de términos comerciales (lista, descuento, apartado, enganche, plazo) al plan de venta.
 */
import { type Centavos, centavos } from '../dinero'
import { ErrorDeNegocio } from '../errores'
import type { FechaISO } from '../fechas'
import { type Mensualidad, generarMensualidades } from './plan-pagos'

export const PLAZO_MAXIMO_MESES = 360

export interface TerminosVenta {
  precioLista: Centavos
  /** Descuento autorizado sobre el precio de lista (0 si no hay). */
  descuento: Centavos
  /** Enganche TOTAL pactado. El apartado ya pagado cuenta como parte de él. */
  enganche: Centavos
  apartado: Centavos
  engancheMinimo: Centavos
  plazoMeses: number
  fechaPrimeraCuota: FechaISO
  /** Hoy solo se admite 0: el plan con interés no está definido por negocio. */
  tasaInteres: number
}

export interface PlanDeVenta {
  precio: Centavos
  /** Lo que falta del enganche después del apartado. 0 = el apartado cubre el enganche. */
  engancheRestante: Centavos
  saldoFinanciado: Centavos
  mensualidades: Mensualidad[]
}

/**
 * De los términos pactados al plan de pagos. Es la ÚNICA función que decide cuánto se debe
 * y cuándo: la usan la formalización, la vista previa y, más adelante, el contrato.
 *
 *   precio = lista − descuento
 *   enganche restante = enganche − apartado
 *   saldo = precio − enganche  →  mensualidades (la última absorbe el redondeo)
 */
export function calcularPlanDeVenta(t: TerminosVenta): PlanDeVenta {
  for (const monto of [t.precioLista, t.descuento, t.enganche, t.apartado, t.engancheMinimo]) centavos(monto)

  if (t.tasaInteres !== 0) throw new ErrorDeNegocio('interes_no_soportado', 'Por ahora solo se pueden formalizar ventas sin interés (tasa 0).')
  if (t.precioLista <= 0) throw new ErrorDeNegocio('precio_invalido', 'El precio de lista debe ser mayor que cero.')
  if (t.descuento < 0 || t.descuento >= t.precioLista) throw new ErrorDeNegocio('descuento_invalido', 'El descuento debe ser menor que el precio de lista y no negativo.')
  const precio = t.precioLista - t.descuento

  if (t.apartado < 0) throw new ErrorDeNegocio('apartado_invalido', 'El apartado no puede ser negativo.')
  if (t.enganche < t.apartado) throw new ErrorDeNegocio('enganche_invalido', 'El enganche no puede ser menor que el apartado ya pactado.')
  if (t.enganche < t.engancheMinimo) throw new ErrorDeNegocio('enganche_insuficiente', 'El enganche es menor que el mínimo del desarrollo.')
  if (t.enganche >= precio) throw new ErrorDeNegocio('enganche_invalido', 'El enganche debe ser menor que el precio de venta.')

  if (!Number.isSafeInteger(t.plazoMeses) || t.plazoMeses < 1 || t.plazoMeses > PLAZO_MAXIMO_MESES) {
    throw new ErrorDeNegocio('plazo_invalido', `El plazo debe ser de 1 a ${PLAZO_MAXIMO_MESES} meses.`)
  }

  const saldoFinanciado = precio - t.enganche
  return {
    precio,
    engancheRestante: t.enganche - t.apartado,
    saldoFinanciado,
    mensualidades: generarMensualidades(saldoFinanciado, t.plazoMeses, t.fechaPrimeraCuota),
  }
}

function fnv1a32Hex(texto: string, semilla: number): string {
  let hash = semilla >>> 0
  for (let i = 0; i < texto.length; i++) {
    hash ^= texto.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).toUpperCase().padStart(8, '0')
}

export interface TerminosParaHashFormalizacion {
  ventaId: number
  precioCentavos: Centavos
  descuentoCentavos: Centavos
  engancheRestanteCentavos: Centavos
  apartadoCentavos: Centavos
  plazoMeses: number
  fechaPrimeraCuota: FechaISO
  fechaContrato: FechaISO
}

/**
 * Huella determinista de los términos exactos previsualizados antes de formalizar una venta (`M-38`).
 * Funciona de forma idéntica en servidor y navegador sin dependencias de Node.
 */
export function calcularHashTerminosFormalizacion(p: TerminosParaHashFormalizacion): string {
  const canon = `v1|${p.ventaId}|${p.precioCentavos}|${p.descuentoCentavos}|${p.engancheRestanteCentavos}|${p.apartadoCentavos}|${p.plazoMeses}|${p.fechaPrimeraCuota}|${p.fechaContrato}`
  return `${fnv1a32Hex(canon, 0x811c9dc5)}${fnv1a32Hex(`${canon}#ruiz`, 0x050c5d1f)}`
}

export interface FilaSimulacionDirecta {
  mes: number
  cuotaCentavos: Centavos
  capitalCentavos: Centavos
  interesCentavos: Centavos
  saldoCentavos: Centavos
}

export interface ResultadoSimulacionDirectaPortal {
  engancheTotalCentavos: Centavos
  apartadoAplicadoCentavos: Centavos
  complementoEngancheCentavos: Centavos
  saldoFinanciadoCentavos: Centavos
  mensualidadBaseCentavos: Centavos
  ultimaMensualidadCentavos: Centavos
  totalInteresCentavos: Centavos
  desembolsoTotalCentavos: Centavos
  filas: FilaSimulacionDirecta[]
}

/**
 * Proyección directa a 0 % sin interés para el simulador público del Portal (`M-41` / decisión `D8`),
 * delegando en `calcularPlanDeVenta` como fuente única de verdad financiera.
 */
export function simularPlanDirectoPortal(p: {
  precioCentavos: Centavos
  apartadoCentavos: Centavos
  engancheMinimoCentavos?: Centavos
  pctEnganche: number
  plazoMeses: number
  acreditarApartado: boolean
}): ResultadoSimulacionDirectaPortal {
  const precio = Math.max(10_000, Math.round(p.precioCentavos))
  const apartadoBase = Math.max(0, Math.min(precio - 100, Math.round(p.apartadoCentavos)))
  const engancheMinBase = Math.max(apartadoBase, Math.min(precio - 100, Math.round(p.engancheMinimoCentavos ?? apartadoBase)))
  const engancheDeseado = Math.round((precio * Math.max(0, Math.min(95, p.pctEnganche))) / 100)
  const engancheTotal = Math.min(precio - 100, Math.max(engancheMinBase, engancheDeseado))
  const apartadoAplicado = p.acreditarApartado ? Math.min(apartadoBase, engancheTotal) : 0
  const plazoSeguro = Math.max(1, Math.min(PLAZO_MAXIMO_MESES, Math.round(p.plazoMeses)))

  const plan = calcularPlanDeVenta({
    precioLista: precio,
    descuento: 0,
    enganche: engancheTotal,
    apartado: apartadoAplicado,
    engancheMinimo: Math.min(engancheMinBase, engancheTotal),
    plazoMeses: plazoSeguro,
    fechaPrimeraCuota: '2027-01-01' as FechaISO,
    tasaInteres: 0,
  })

  let saldo = plan.saldoFinanciado
  const filas: FilaSimulacionDirecta[] = plan.mensualidades.map((m) => {
    saldo = Math.max(0, saldo - m.montoCentavos)
    return {
      mes: m.numero,
      cuotaCentavos: m.montoCentavos,
      capitalCentavos: m.montoCentavos,
      interesCentavos: 0,
      saldoCentavos: saldo,
    }
  })

  return {
    engancheTotalCentavos: engancheTotal,
    apartadoAplicadoCentavos: apartadoAplicado,
    complementoEngancheCentavos: plan.engancheRestante,
    saldoFinanciadoCentavos: plan.saldoFinanciado,
    mensualidadBaseCentavos: plan.mensualidades[0]?.montoCentavos ?? 0,
    ultimaMensualidadCentavos: plan.mensualidades.at(-1)?.montoCentavos ?? 0,
    totalInteresCentavos: 0,
    desembolsoTotalCentavos: plan.precio,
    filas,
  }
}
