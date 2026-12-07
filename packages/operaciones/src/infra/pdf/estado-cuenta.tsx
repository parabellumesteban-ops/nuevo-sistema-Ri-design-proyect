/**
 * @module @ruiz/operaciones/infra/pdf/estado-cuenta
 * Plantilla React-PDF del Estado de Cuenta de una venta, mostrando KPIs financieros,
 * desglose por cuota (capital, recargo, cargos extra), historial de pagos y ajustes.
 */

import 'server-only'
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { type Centavos, type SaldoCuota, formatearMxn } from '@ruiz/dominio'

const estilos = StyleSheet.create({
  pagina: { padding: 34, fontSize: 9.5, fontFamily: 'Helvetica', color: '#1f2937' },
  encabezado: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: '#292c36',
    paddingBottom: 10,
    marginBottom: 14,
  },
  marca: { fontSize: 15, fontWeight: 'bold', color: '#292c36' },
  sub: { fontSize: 8, color: '#5c5c5c', marginTop: 2 },
  tituloDerecha: { textAlign: 'right' },
  folio: { fontSize: 12, fontWeight: 'bold', color: '#292c36' },
  resumenGrid: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  kpi: { flex: 1, borderWidth: 1, borderColor: '#e2e8f0', padding: 8, backgroundColor: '#f8fafc' },
  kpiLabel: { fontSize: 7.5, color: '#5c5c5c', textTransform: 'uppercase' },
  kpiVal: { fontSize: 10.5, fontWeight: 'bold', color: '#000000', marginTop: 3 },
  seccion: { marginTop: 12, marginBottom: 6, fontSize: 10.5, fontWeight: 'bold', color: '#292c36' },
  filaDato: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e5e7eb', paddingVertical: 3.5 },
  etiqueta: { width: '32%', color: '#5c5c5c' },
  valor: { width: '68%', fontWeight: 'bold' },
  tablaHeader: {
    flexDirection: 'row',
    backgroundColor: '#292c36',
    color: '#ffffff',
    paddingHorizontal: 6,
    paddingVertical: 5,
    fontWeight: 'bold',
    fontSize: 8,
  },
  tablaFila: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e5e7eb', paddingHorizontal: 6, paddingVertical: 4.5, fontSize: 8.5 },
  colConcepto: { width: '26%' },
  colVence: { width: '16%' },
  colCapital: { width: '15%', textAlign: 'right' },
  colExtra: { width: '14%', textAlign: 'right' },
  colPend: { width: '15%', textAlign: 'right', fontWeight: 'bold' },
  colEstado: { width: '14%', textAlign: 'right' },
  colPagoFolio: { width: '15%' },
  colPagoFecha: { width: '20%' },
  colPagoForma: { width: '25%' },
  colPagoRef: { width: '22%' },
  colPagoMonto: { width: '18%', textAlign: 'right', fontWeight: 'bold' },
  colAjFecha: { width: '18%' },
  colAjTipo: { width: '24%' },
  colAjMotivo: { width: '40%' },
  colAjMonto: { width: '18%', textAlign: 'right', fontWeight: 'bold' },
  pie: { marginTop: 18, fontSize: 7.5, color: '#5c5c5c', borderTopWidth: 1, borderTopColor: '#e5e7eb', paddingTop: 8 },
})

const ETIQUETA_TIPO: Record<SaldoCuota['tipo'], string> = {
  apartado: 'Apartado',
  enganche: 'Enganche',
  mensualidad: 'Mensualidad',
  convenio: 'Convenio',
}

const ETIQUETA_ESTADO: Record<SaldoCuota['estado'], string> = {
  pagada: 'Pagada',
  parcial: 'Parcial',
  vencida: 'Vencida',
  por_vencer: 'Por vencer',
  pendiente: 'Pendiente',
}

export interface DatosEstadoCuentaPdf {
  ventaId: number
  estadoVentaEtiqueta: string
  fechaCalculo: string
  clienteNombre: string
  desarrolloNombre: string
  loteClave: string
  superficieM2: string
  precioListaCentavos: Centavos
  descuentoCentavos: Centavos
  motivoDescuento: string | null
  precioCentavos: Centavos
  totalPagadoCentavos: Centavos
  exigibleHoyCentavos: Centavos
  saldoTotalRestanteCentavos: Centavos
  saldoPendientePorFormalizarCentavos?: Centavos
  pagadoTitularesAnterioresCentavos?: Centavos
  cuotasVencidas: number
  saldos: SaldoCuota[]
  pagos: {
    id: number
    fechaPago: string
    formaPago: string
    referenciaExterna: string | null
    montoCentavos: Centavos
    estado: 'vigente' | 'cancelado'
  }[]
  ajustes: {
    id: number
    fecha: string
    tipoEtiqueta: string
    motivo: string
    montoCentavos: Centavos
  }[]
  contacto: { telefono: string; email: string }
  marca?: { nombreComercial: string; razonSocial: string }
  selloDigital?: string
  marcaCustodia?: string
}

export async function generarPdfEstadoCuenta(d: DatosEstadoCuentaPdf): Promise<Uint8Array> {
  const nombreComercial = d.marca?.nombreComercial ?? 'Ruiz Inmobiliaria'
  const razonSocial = d.marca?.razonSocial ?? 'OTRU ASOCIADOS S.A. DE C.V.'
  const vigentes = d.pagos.filter((p) => p.estado === 'vigente')
  const datosGenerales: [string, string][] = [
    ['Titular', d.clienteNombre],
    ['Desarrollo', d.desarrolloNombre],
    ['Lote y superficie', `${d.loteClave} · ${d.superficieM2} m²`],
    ['Precio de lista', formatearMxn(d.precioListaCentavos)],
    ...(d.descuentoCentavos > 0
      ? ([['Descuento autorizado', `-${formatearMxn(d.descuentoCentavos)}${d.motivoDescuento ? ` (${d.motivoDescuento})` : ''}`]] as [string, string][])
      : []),
    ['Precio pactado final', formatearMxn(d.precioCentavos)],
    ...(d.saldoPendientePorFormalizarCentavos && d.saldoPendientePorFormalizarCentavos > 0
      ? ([['Saldo por formalizar (plan de pagos)', formatearMxn(d.saldoPendientePorFormalizarCentavos)]] as [string, string][])
      : []),
    ...(d.pagadoTitularesAnterioresCentavos && d.pagadoTitularesAnterioresCentavos > 0
      ? ([['Pagado por titulares anteriores', formatearMxn(d.pagadoTitularesAnterioresCentavos)]] as [string, string][])
      : []),
    ['Cuotas vencidas', `${d.cuotasVencidas}`],
  ]

  const doc = (
    <Document title={`Estado de cuenta · Venta #${d.ventaId}`} creator={nombreComercial} producer={nombreComercial}>
      <Page size="LETTER" style={estilos.pagina}>
        <View style={estilos.encabezado}>
          <View>
            <Text style={estilos.marca}>{nombreComercial.toUpperCase()}</Text>
            <Text style={estilos.sub}>{razonSocial} · Estado de cuenta patrimonial</Text>
          </View>
          <View style={estilos.tituloDerecha}>
            <Text style={estilos.folio}>Venta #{d.ventaId}</Text>
            <Text style={estilos.sub}>Fecha de corte: {d.fechaCalculo}</Text>
            <Text style={estilos.sub}>Estatus: {d.estadoVentaEtiqueta}</Text>
          </View>
        </View>

        <View style={estilos.resumenGrid}>
          <View style={estilos.kpi}>
            <Text style={estilos.kpiLabel}>Precio pactado</Text>
            <Text style={estilos.kpiVal}>{formatearMxn(d.precioCentavos)}</Text>
          </View>
          <View style={estilos.kpi}>
            <Text style={estilos.kpiLabel}>Total pagado</Text>
            <Text style={estilos.kpiVal}>{formatearMxn(d.totalPagadoCentavos)}</Text>
          </View>
          <View style={estilos.kpi}>
            <Text style={estilos.kpiLabel}>Exigible al corte</Text>
            <Text style={estilos.kpiVal}>{formatearMxn(d.exigibleHoyCentavos)}</Text>
          </View>
          <View style={estilos.kpi}>
            <Text style={estilos.kpiLabel}>Saldo restante</Text>
            <Text style={estilos.kpiVal}>{formatearMxn(d.saldoTotalRestanteCentavos)}</Text>
          </View>
        </View>

        <Text style={estilos.seccion}>Datos generales del expediente</Text>
        <View>
          {datosGenerales.map(([k, v]) => (
            <View key={k} style={estilos.filaDato}>
              <Text style={estilos.etiqueta}>{k}</Text>
              <Text style={estilos.valor}>{v}</Text>
            </View>
          ))}
        </View>

        <Text style={estilos.seccion}>Calendario de cuotas y saldos</Text>
        <View style={estilos.tablaHeader}>
          <Text style={estilos.colConcepto}>Concepto</Text>
          <Text style={estilos.colVence}>Vencimiento</Text>
          <Text style={estilos.colCapital}>Original</Text>
          <Text style={estilos.colExtra}>Cargos/Rec.</Text>
          <Text style={estilos.colPend}>Pendiente</Text>
          <Text style={estilos.colEstado}>Estado</Text>
        </View>
        {d.saldos.map((s) => (
          <View key={s.cuotaId} style={estilos.tablaFila} wrap={false}>
            <Text style={estilos.colConcepto}>
              {ETIQUETA_TIPO[s.tipo]}
              {s.tipo === 'mensualidad' || s.tipo === 'convenio' ? ` ${s.numero}` : ''}
            </Text>
            <Text style={estilos.colVence}>{s.fechaVencimiento}</Text>
            <Text style={estilos.colCapital}>{formatearMxn(s.capitalOriginalCentavos)}</Text>
            <Text style={estilos.colExtra}>{formatearMxn(s.cargosPendientesCentavos + s.recargoPendienteCentavos)}</Text>
            <Text style={estilos.colPend}>{formatearMxn(s.pendienteTotalCentavos)}</Text>
            <Text style={estilos.colEstado}>{ETIQUETA_ESTADO[s.estado]}</Text>
          </View>
        ))}

        {vigentes.length > 0 ? (
          <>
            <Text style={estilos.seccion}>Pagos aplicados vigentes ({vigentes.length})</Text>
            <View style={estilos.tablaHeader}>
              <Text style={estilos.colPagoFolio}>Folio</Text>
              <Text style={estilos.colPagoFecha}>Fecha</Text>
              <Text style={estilos.colPagoForma}>Forma de pago</Text>
              <Text style={estilos.colPagoRef}>Referencia</Text>
              <Text style={estilos.colPagoMonto}>Monto</Text>
            </View>
            {vigentes.map((p) => (
              <View key={p.id} style={estilos.tablaFila} wrap={false}>
                <Text style={estilos.colPagoFolio}>#{p.id}</Text>
                <Text style={estilos.colPagoFecha}>{p.fechaPago}</Text>
                <Text style={estilos.colPagoForma}>{p.formaPago}</Text>
                <Text style={estilos.colPagoRef}>{p.referenciaExterna ?? '—'}</Text>
                <Text style={estilos.colPagoMonto}>{formatearMxn(p.montoCentavos)}</Text>
              </View>
            ))}
          </>
        ) : null}

        {d.ajustes.length > 0 ? (
          <>
            <Text style={estilos.seccion}>Ajustes y condonaciones ({d.ajustes.length})</Text>
            <View style={estilos.tablaHeader}>
              <Text style={estilos.colAjFecha}>Fecha</Text>
              <Text style={estilos.colAjTipo}>Tipo</Text>
              <Text style={estilos.colAjMotivo}>Motivo</Text>
              <Text style={estilos.colAjMonto}>Monto</Text>
            </View>
            {d.ajustes.map((a) => (
              <View key={a.id} style={estilos.tablaFila} wrap={false}>
                <Text style={estilos.colAjFecha}>{a.fecha}</Text>
                <Text style={estilos.colAjTipo}>{a.tipoEtiqueta}</Text>
                <Text style={estilos.colAjMotivo}>{a.motivo}</Text>
                <Text style={estilos.colAjMonto}>{formatearMxn(a.montoCentavos)}</Text>
              </View>
            ))}
          </>
        ) : null}

        <Text style={estilos.pie}>
          Documento informativo emitido con base en los registros del sistema al {d.fechaCalculo}. No constituye comprobante fiscal. Atención y aclaraciones:{' '}
          {d.contacto.telefono} · {d.contacto.email}.
          {d.selloDigital ? `\nSello digital HMAC (Venta #${d.ventaId}): ${d.selloDigital}` : ''}
          {d.marcaCustodia ? `\n${d.marcaCustodia}` : ''}
        </Text>
      </Page>
    </Document>
  )
  return new Uint8Array(await renderToBuffer(doc))
}
