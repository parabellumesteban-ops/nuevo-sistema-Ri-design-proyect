/**
 * @module @ruiz/operaciones/pagos/estado-cuenta-pdf
 * Ensamblado de datos y renderizado PDF de estados de cuenta oficiales para
 * administración y portal de clientes (`obtenerPdfEstadoCuenta`).
 */

import { ErrorDePermiso, autorizar } from '@ruiz/auth'
import { hoyMx } from '@ruiz/dominio'
import { id } from '../catalogo/esquemas'
import { obtenerConfiguracionPublica } from '../configuracion/sistema'
import type { Contexto } from '../contexto'
import { exigirDentroDeLimite } from '../infra/limites'
import { type DatosEstadoCuentaPdf, generarPdfEstadoCuenta } from '../infra/pdf/estado-cuenta'
import { construirMarcaCustodiaPdf } from '../privacidad/antifiltracion'
import { ETIQUETA_FORMA_PAGO, calcularSelloComprobante } from './caja'
import { aislarEstadoCuentaParaCliente, cargarEstadoCuentaEnDb, obtenerCorteTraspasoCliente } from './estado-cuenta'

const ETIQUETA_ESTADO_VENTA: Record<string, string> = {
  apartada: 'Apartada',
  en_enganche: 'En enganche',
  activa: 'Activa',
  liquidada: 'Liquidada',
  cancelada: 'Cancelada',
}

const ETIQUETA_AJUSTE: Record<string, string> = {
  condonacion_recargo: 'Condonación de recargo',
  descuento: 'Descuento',
}

/**
 * Ensambla los datos del PDF del estado de cuenta aplicando aislamiento post-traspaso (`F-19`):
 * para un actor cliente oculta ajustes y motivos de descuento anteriores al traspaso y expone
 * únicamente el total agregado pagado por titulares anteriores.
 */
export async function ensamblarDatosEstadoCuentaPdf(ctx: Contexto, entrada: unknown): Promise<DatosEstadoCuentaPdf> {
  const ventaId = id.parse(entrada)
  const cuentaOriginal = await cargarEstadoCuentaEnDb(ctx.db, ventaId, ctx.ahora)

  let cuenta = cuentaOriginal
  let pagadoTitularesAnterioresCentavos = 0

  if (ctx.actor.tipo === 'cliente') {
    if (cuentaOriginal.venta.clienteId !== ctx.actor.clienteId) throw new ErrorDePermiso('ver_estado_cuenta')
    const clienteIdActor = ctx.actor.clienteId
    pagadoTitularesAnterioresCentavos = cuentaOriginal.pagos
      .filter((p) => p.estado === 'vigente' && p.clienteId !== clienteIdActor)
      .reduce((s, p) => s + p.montoCentavos, 0)
    const corteTraspaso = await obtenerCorteTraspasoCliente(ctx.db, cuentaOriginal.venta.id, clienteIdActor)
    cuenta = aislarEstadoCuentaParaCliente(cuentaOriginal, clienteIdActor, corteTraspaso)
  } else {
    autorizar(ctx.actor, 'ver_estado_cuenta', { propietarioUsuarioId: cuentaOriginal.venta.vendedorUsuarioId })
  }

  const selloDigital = calcularSelloComprobante({
    tipo: 'estado_cuenta',
    folioId: cuenta.venta.id,
    referenciaId: cuenta.venta.loteId,
    montoCentavos: cuenta.resumen.saldoTotalOperacionCentavos,
    fechaISO: cuenta.fechaCalculo,
    estado: cuenta.venta.estado,
  })

  const cfg = await obtenerConfiguracionPublica(ctx.db)
  return {
    ventaId: cuenta.venta.id,
    estadoVentaEtiqueta: ETIQUETA_ESTADO_VENTA[cuenta.venta.estado] ?? cuenta.venta.estado,
    fechaCalculo: cuenta.fechaCalculo,
    clienteNombre: cuenta.clienteNombre,
    desarrolloNombre: cuenta.desarrollo.nombre,
    loteClave: cuenta.lote.clave,
    superficieM2: cuenta.lote.superficieM2,
    precioListaCentavos: cuenta.venta.precioListaCentavos,
    descuentoCentavos: cuenta.venta.descuentoCentavos,
    motivoDescuento: cuenta.venta.descuentoMotivo,
    precioCentavos: cuenta.resumen.precioCentavos,
    totalPagadoCentavos: cuenta.resumen.totalPagadoVigenteCentavos,
    exigibleHoyCentavos: cuenta.resumen.saldoExigibleHoyCentavos,
    saldoTotalRestanteCentavos: cuenta.resumen.saldoTotalOperacionCentavos,
    saldoPendientePorFormalizarCentavos: cuenta.resumen.saldoPendientePorFormalizarCentavos,
    pagadoTitularesAnterioresCentavos: pagadoTitularesAnterioresCentavos > 0 ? pagadoTitularesAnterioresCentavos : undefined,
    cuotasVencidas: cuenta.resumen.cuotasVencidas,
    saldos: cuenta.saldos,
    pagos: cuenta.pagos.map((p) => ({
      id: p.id,
      fechaPago: p.fechaPago,
      formaPago: ETIQUETA_FORMA_PAGO[p.formaPago],
      referenciaExterna: p.referenciaExterna,
      montoCentavos: p.montoCentavos,
      estado: p.estado,
    })),
    ajustes: cuenta.ajustes
      .filter((a) => a.estado === 'vigente')
      .map((a) => ({
        id: a.id,
        fecha: hoyMx(a.createdAt),
        tipoEtiqueta: ETIQUETA_AJUSTE[a.tipo] ?? a.tipo,
        motivo: a.motivo,
        montoCentavos: a.montoCentavos,
      })),
    contacto: { telefono: cfg.contacto.telefonoPrincipal, email: cfg.contacto.correoVentas },
    marca: { nombreComercial: cfg.identidad.nombreComercial, razonSocial: cfg.identidad.razonSocial },
    selloDigital,
    marcaCustodia: construirMarcaCustodiaPdf(ctx),
  }
}

/**
 * Genera el estado de cuenta PDF de una venta con límite de tasa por actor y fechas en zona de México (PQ-19 / A-06).
 */
export async function generarEstadoCuentaVentaPdf(ctx: Contexto, entrada: unknown): Promise<{ pdf: Uint8Array; nombreArchivo: string }> {
  const ventaId = id.parse(entrada)
  if (ctx.actor.tipo === 'cliente') {
    await exigirDentroDeLimite({ db: ctx.db, clave: `pdf_cuenta:cliente:${ctx.actor.clienteId}`, ventanaSegundos: 60, maximo: 15, ahora: ctx.ahora })
  } else if (ctx.actor.tipo === 'staff') {
    await exigirDentroDeLimite({ db: ctx.db, clave: `pdf_cuenta:staff:${ctx.actor.usuarioId}`, ventanaSegundos: 60, maximo: 30, ahora: ctx.ahora })
  }
  const datos = await ensamblarDatosEstadoCuentaPdf(ctx, ventaId)
  const pdf = await generarPdfEstadoCuenta(datos)
  return { pdf, nombreArchivo: `estado-cuenta-venta-${datos.ventaId}.pdf` }
}
