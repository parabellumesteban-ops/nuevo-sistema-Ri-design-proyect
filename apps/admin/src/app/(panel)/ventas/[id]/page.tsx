import { puede } from '@ruiz/auth'
import { formatearMxn, hoyMx } from '@ruiz/dominio'
import {
  ETIQUETA_FORMA_PAGO,
  listarClientes,
  listarCobrosPendientesVenta,
  listarContratosVenta,
  listarConvenios,
  listarCuentasBancarias,
  listarPlantillasContrato,
  listarTraspasos,
  obtenerDevolucionDeVenta,
  obtenerEstadoCuentaVenta,
  obtenerVenta,
} from '@ruiz/operaciones'
import {
  Alerta,
  BarraProgreso,
  BotonCopiar,
  Campo,
  EncabezadoSeccion,
  Entrada,
  Insignia,
  LineaTiempoPasos,
  type PasoLineaTiempo,
  Seleccion,
  Tarjeta,
} from '@ruiz/ui'
import Link from 'next/link'
import {
  cancelarContratoAccion,
  cancelarConvenioAccion,
  cancelarPagoAccion,
  condonarRecargoAccion,
  generarContratoVentaAccion,
  pagarParcialidadDevolucionAccion,
  registrarPagoCajaAccion,
  subirContratoFirmadoAccion,
  traspasarVentaAccion,
  verificarCobroStaffAccion,
} from '@/acciones/pagos'
import { cancelarVentaAccion, extenderVigenciaVentaAccion } from '@/acciones/ventas'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { SelectorClienteServidor } from '@/componentes/selector-cliente-servidor'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { oNoEncontrado } from '@/servidor/paginas'
import { ETIQUETA_ESTADO_VENTA, ETIQUETA_TIPO_CUOTA, formatearFecha } from '../etiquetas'
import { FormularioConvenio } from './convenio-form'
import { FormularioFormalizar } from './formalizar'

const fechaHora = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' })

const ETIQUETA_ESTADO_CUOTA = {
  pagada: 'Pagada',
  parcial: 'Parcial',
  vencida: 'Vencida',
  por_vencer: 'Por vencer',
  pendiente: 'Pendiente',
} as const

const ETIQUETA_CONCEPTO_APP = {
  apartado: 'Apartado',
  enganche: 'Enganche',
  capital: 'Capital',
  recargo: 'Recargo',
  cargo_extra: 'Cargo extra',
  servicios: 'Servicios',
} as const

const ORDEN_ETAPAS = ['apartada', 'en_enganche', 'activa', 'liquidada'] as const

function pasosDeVenta(estado: keyof typeof ETIQUETA_ESTADO_VENTA): PasoLineaTiempo[] {
  if (estado === 'cancelada') {
    return [
      { clave: 'apartada', etiqueta: 'Apartada', estado: 'cancelado' },
      { clave: 'en_enganche', etiqueta: 'En enganche', estado: 'pendiente' },
      { clave: 'activa', etiqueta: 'Activa', estado: 'pendiente' },
      { clave: 'liquidada', etiqueta: 'Liquidada', estado: 'pendiente' },
    ]
  }
  const actualIdx = ORDEN_ETAPAS.indexOf(estado)
  return ORDEN_ETAPAS.map((clave, i) => ({
    clave,
    etiqueta: ETIQUETA_ESTADO_VENTA[clave],
    estado: estado === 'liquidada' || i < actualIdx ? 'completado' : i === actualIdx ? 'actual' : 'pendiente',
  }))
}

export default async function PaginaVenta({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requerirStaff()
  const { id } = await params
  const ctx = await contextoDe(actor)
  const { venta, cliente, lote, desarrollo, cuotas } = await oNoEncontrado(async () => obtenerVenta(ctx, id))

  const verCuenta = puede(actor, 'ver_estado_cuenta')
  const verPagos = puede(actor, 'ver_pagos')
  const cuenta = verCuenta ? await obtenerEstadoCuentaVenta(ctx, venta.id) : null
  const cuentasBancarias = verPagos ? await listarCuentasBancarias(ctx, true) : []
  const devolucion = verPagos && venta.estado === 'cancelada' ? await obtenerDevolucionDeVenta(ctx, venta.id) : null
  const convenios = await listarConvenios(ctx, { ventaId: venta.id })
  const contratos = await listarContratosVenta(ctx, venta.id)
  const plantillas = puede(actor, 'generar_contrato') ? await listarPlantillasContrato(ctx) : []
  const traspasos = await listarTraspasos(ctx, { ventaId: venta.id })
  const clientesDisponibles = puede(actor, 'traspasar_venta') ? await listarClientes(ctx, { soloActivos: true, limite: 50 }) : []

  const vigente = venta.estado !== 'cancelada' && venta.estado !== 'liquidada'
  const cobrosPendientes = verPagos && vigente ? await listarCobrosPendientesVenta(ctx, { ventaId: venta.id }) : []
  const formalizada = venta.formalizadaAt !== null
  const puedeCancelar = vigente && puede(actor, formalizada ? 'cancelar_venta' : 'cancelar_apartado')
  const total = cuotas.filter((c) => c.estado === 'vigente').reduce((s, c) => s + c.montoCentavos, 0)
  const hoy = hoyMx(ctx.ahora)
  const cuotaPorId = new Map(cuotas.map((c) => [c.id, c]))

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta={
          <Link href="/ventas" className="text-acento underline-offset-4 hover:underline">
            ← Ventas
          </Link>
        }
        titulo={
          <span className="flex flex-wrap items-center gap-3">
            Venta {venta.id}{' '}
            <Insignia tono={venta.estado === 'cancelada' ? 'peligro' : venta.estado === 'liquidada' ? 'exito' : 'neutro'}>
              {ETIQUETA_ESTADO_VENTA[venta.estado]}
            </Insignia>
            {vigente ? <Insignia tono="aviso">Saldo pendiente</Insignia> : null}
          </span>
        }
        subtitulo={
          <>
            <Link href={`/clientes/${venta.clienteId}`} className="text-sobre-marca underline-offset-4 hover:text-acento hover:underline">
              {cliente}
            </Link>{' '}
            ·{' '}
            <Link href={`/lotes/${lote.id}`} className="text-sobre-marca underline-offset-4 hover:text-acento hover:underline">
              {desarrollo.nombre} · lote {lote.clave}
            </Link>{' '}
            · {lote.superficieM2} m²
          </>
        }
      />

      {venta.estado === 'cancelada' ? <Alerta>Cancelada el {fechaHora.format(venta.canceladaAt!)}: «{venta.motivoCancelacion}».</Alerta> : null}
      {venta.estado === 'apartada' && !formalizada ? (
        <Alerta tono="aviso">
          Apartado sin formalizar (vigencia al {fechaHora.format(venta.apartadoVenceAt)}). Por política, el terreno{' '}
          <strong>no se libera automáticamente</strong>; queda marcado con <strong>saldo pendiente</strong> hasta cancelación manual del personal o extensión aprobada por administrador.
        </Alerta>
      ) : null}
      {venta.estado === 'en_enganche' ? (
        <Alerta tono="aviso">
          Venta en etapa de enganche{venta.engancheVenceFecha ? ` (límite ${formatearFecha(venta.engancheVenceFecha)})` : ''}. El terreno permanece marcado con{' '}
          <strong>saldo pendiente</strong> y no se libera automáticamente; únicamente un administrador aprueba extensiones de vigencia.
        </Alerta>
      ) : null}
      {vigente && (venta.estado === 'apartada' || venta.estado === 'en_enganche') && puede(actor, 'aprobar_extension_vigencia') ? (
        <Tarjeta>
          <h2 className="mb-3 font-semibold">
            {venta.estado === 'apartada' && !formalizada
              ? 'Aprobar extensión de vigencia de apartado (Admin)'
              : 'Aprobar extensión de fecha límite de enganche (Admin)'}
          </h2>
          <FormularioAccion accion={extenderVigenciaVentaAccion} textoBoton="Aprobar extensión" className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="ventaId" value={venta.id} />
            <input type="hidden" name="tipo" value={venta.estado === 'apartada' && !formalizada ? 'apartado' : 'enganche'} />
            {venta.estado === 'apartada' && !formalizada ? (
              <Campo etiqueta="Horas adicionales" htmlFor="ext_horas">
                <Entrada id="ext_horas" name="horasAdicionales" type="number" min={1} max={720} defaultValue={48} required />
              </Campo>
            ) : (
              <Campo etiqueta="Nueva fecha límite de enganche" htmlFor="ext_fecha_eng">
                <Entrada id="ext_fecha_eng" name="nuevaFechaEnganche" type="date" min={hoy} defaultValue={hoy} required />
              </Campo>
            )}
            <div className="sm:col-span-2">
              <Campo etiqueta="Motivo autorizado" htmlFor="ext_motivo_venta">
                <Entrada id="ext_motivo_venta" name="motivo" required minLength={5} maxLength={300} />
              </Campo>
            </div>
          </FormularioAccion>
        </Tarjeta>
      ) : null}

      <Tarjeta className="grid gap-4">
        <LineaTiempoPasos pasos={pasosDeVenta(venta.estado)} />
        {cuenta && venta.precioCentavos > 0 ? (
          <BarraProgreso
            porcentaje={(cuenta.resumen.capitalCubiertoPrecioCentavos / venta.precioCentavos) * 100}
            etiqueta="Capital cubierto sobre el precio pactado"
            detalle={`${formatearMxn(cuenta.resumen.capitalCubiertoPrecioCentavos)} de ${formatearMxn(venta.precioCentavos)}`}
          />
        ) : null}
        <nav
          className="degradado-oscuro relative flex flex-wrap items-center gap-2 overflow-hidden rounded-lg border border-oscuro-suave px-3 py-2.5 text-xs text-sobre-marca"
          aria-label="Secciones de la venta"
        >
          <a
            href="#terminos"
            className="relative z-10 rounded-full border border-sobre-marca/25 bg-oscuro/60 px-2.5 py-1 text-sobre-marca/90 transition-colors hover:bg-sobre-marca/15 hover:text-sobre-marca"
          >
            Términos
          </a>
          {cuenta ? (
            <>
              <a
                href="#cuotas"
                className="relative z-10 rounded-full border border-sobre-marca/25 bg-oscuro/60 px-2.5 py-1 text-sobre-marca/90 transition-colors hover:bg-sobre-marca/15 hover:text-sobre-marca"
              >
                Estado de cuenta
              </a>
              <a
                href={`/api/ventas/${venta.id}/estado-cuenta/pdf`}
                className="relative z-10 rounded-full border border-acento/45 bg-oscuro/60 px-2.5 py-1 font-medium text-acento transition-colors hover:bg-acento hover:text-oscuro"
              >
                Descargar estado de cuenta PDF
              </a>
            </>
          ) : null}
          {verPagos && cuenta ? (
            <a
              href="#pagos"
              className="relative z-10 rounded-full border border-sobre-marca/25 bg-oscuro/60 px-2.5 py-1 text-sobre-marca/90 transition-colors hover:bg-sobre-marca/15 hover:text-sobre-marca"
            >
              Pagos ({cuenta.pagos.length})
            </a>
          ) : null}
          <a
            href="#plan"
            className="relative z-10 rounded-full border border-sobre-marca/25 bg-oscuro/60 px-2.5 py-1 text-sobre-marca/90 transition-colors hover:bg-sobre-marca/15 hover:text-sobre-marca"
          >
            Plan de pagos
          </a>
          {formalizada ? (
            <a
              href="#contratos"
              className="relative z-10 rounded-full border border-sobre-marca/25 bg-oscuro/60 px-2.5 py-1 text-sobre-marca/90 transition-colors hover:bg-sobre-marca/15 hover:text-sobre-marca"
            >
              Contratos ({contratos.length})
            </a>
          ) : null}
        </nav>
      </Tarjeta>

      <Tarjeta id="terminos" className="scroll-mt-6">
        <h2 className="mb-3 font-semibold">Términos</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <Dato etiqueta="Precio de lista" valor={formatearMxn(venta.precioListaCentavos)} />
          <Dato etiqueta="Descuento" valor={venta.descuentoCentavos > 0 ? `${formatearMxn(venta.descuentoCentavos)} (${venta.descuentoMotivo})` : '—'} />
          <Dato etiqueta="Precio de venta" valor={formatearMxn(venta.precioCentavos)} fuerte />
          <Dato etiqueta="Apartado" valor={formatearMxn(venta.apartadoCentavos)} />
          {formalizada ? (
            <>
              <Dato etiqueta="Enganche total" valor={formatearMxn(venta.engancheCentavos!)} />
              <Dato etiqueta="Plazo" valor={`${venta.plazoMeses} meses, sin interés`} />
              <Dato etiqueta="Contrato" valor={formatearFecha(venta.fechaContrato!)} />
              <Dato etiqueta="Recargo por mora" valor={`${formatearMxn(venta.recargoTarifaCentavos!)} cada ${venta.recargoPeriodoDias} días, tras ${venta.diasTolerancia} de tolerancia`} />
            </>
          ) : null}
          {cuenta ? (
            <>
              <Dato etiqueta="Total pagado vigente" valor={formatearMxn(cuenta.resumen.totalPagadoVigenteCentavos)} fuerte />
              <Dato etiqueta="Exigible al día de hoy" valor={formatearMxn(cuenta.resumen.saldoExigibleHoyCentavos)} />
              <Dato
                etiqueta="Saldo total restante"
                valor={formatearMxn(venta.estado === 'cancelada' ? 0 : cuenta.resumen.saldoTotalOperacionCentavos)}
                fuerte
              />
              {cuenta.resumen.saldoPendientePorFormalizarCentavos > 0 ? (
                <Dato etiqueta="Saldo por formalizar" valor={formatearMxn(cuenta.resumen.saldoPendientePorFormalizarCentavos)} />
              ) : null}
              <Dato etiqueta="Cuotas vencidas" valor={String(cuenta.resumen.cuotasVencidas)} />
            </>
          ) : null}
        </dl>
      </Tarjeta>

      {vigente && !formalizada && puede(actor, 'formalizar_venta') ? (
        <Tarjeta>
          <h2 className="mb-4 font-semibold">Formalizar</h2>
          <FormularioFormalizar
            ventaId={venta.id}
            precioListaCentavos={venta.precioListaCentavos}
            apartadoCentavos={venta.apartadoCentavos}
            engancheMinimoCentavos={desarrollo.engancheMinimoCentavos}
            engancheMinimo={formatearMxn(desarrollo.engancheMinimoCentavos)}
            diasEnganche={desarrollo.diasEnganche}
            fechaHoyMx={hoy}
            puedeDescontar={puede(actor, 'autorizar_descuento')}
            enganchePropuesto={venta.enganchePropuestoCentavos ? (venta.enganchePropuestoCentavos / 100).toFixed(2) : undefined}
            plazoPropuesto={venta.plazoMesesPropuesto ?? undefined}
            descuentoCotizadoCentavos={venta.descuentoCentavos}
            descuentoCotizado={venta.descuentoCentavos > 0 ? (venta.descuentoCentavos / 100).toFixed(2) : undefined}
            descuentoMotivoCotizado={venta.descuentoMotivo ?? undefined}
          />
        </Tarjeta>
      ) : null}

      {verPagos && cobrosPendientes.length > 0 ? (
        <Tarjeta className="grid gap-3">
          <div>
            <h2 className="font-semibold">Cobros en línea pendientes en Quentli ({cobrosPendientes.length})</h2>
            <p className="text-xs text-tenue">
              Consulta directamente a Quentli si el cliente ya liquidó alguno de estos cobros antes de recibir efectivo en caja.
            </p>
          </div>
          <ul className="grid gap-2 text-sm">
            {cobrosPendientes.map((cp) => (
              <li key={cp.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-aviso/40 bg-aviso/10 p-3">
                <div>
                  <p className="font-medium">
                    Cobro #{cp.id} ({cp.cuotaId === null ? 'Varias cuotas' : cp.tipo}) ·{' '}
                    <span className="cifra font-semibold">{formatearMxn(cp.montoCentavos)}</span>
                  </p>
                  <p className="font-mono text-xs text-tenue">
                    {cp.pasarelaObjetoId ?? 'Sin objeto asignado'} · Creado {fechaHora.format(cp.createdAt)}
                  </p>
                </div>
                {puede(actor, 'registrar_pago') ? (
                  <FormularioAccion
                    accion={verificarCobroStaffAccion}
                    textoBoton="Verificar en Quentli"
                    textoEnviando="Verificando…"
                    variante="secundario"
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input type="hidden" name="cobroId" value={cp.id} />
                  </FormularioAccion>
                ) : null}
              </li>
            ))}
          </ul>
        </Tarjeta>
      ) : null}

      {vigente && puede(actor, 'registrar_pago') ? (
        <Tarjeta>
          <h2 className="mb-4 font-semibold">Registrar pago en caja</h2>
          {cobrosPendientes.length > 0 ? (
            <Alerta tono="aviso" className="mb-4">
              Esta venta tiene {cobrosPendientes.length} cobro(s) en línea pendiente(s) en Quentli. Verifica arriba si el cliente ya pagó antes de cobrar en caja; al registrar en caja las facturas abiertas de las cuotas cubiertas se cancelarán automáticamente.
            </Alerta>
          ) : null}
          <FormularioAccion accion={registrarPagoCajaAccion} textoBoton="Registrar pago" textoEnviando="Registrando…" limpiarAlTerminar idempotente className="grid gap-4 sm:grid-cols-3">
            <input type="hidden" name="ventaId" value={venta.id} />
            <Campo etiqueta="Monto (pesos)" htmlFor="pago_monto">
              <Entrada id="pago_monto" name="monto" inputMode="decimal" required />
            </Campo>
            <Campo etiqueta="Forma de pago" htmlFor="pago_forma">
              <Seleccion id="pago_forma" name="formaPago" defaultValue="efectivo">
                {Object.entries(ETIQUETA_FORMA_PAGO).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Seleccion>
            </Campo>
            <Campo etiqueta="Fecha del pago" htmlFor="pago_fecha">
              <Entrada id="pago_fecha" name="fechaPago" type="date" defaultValue={hoy} max={hoy} />
            </Campo>
            <Campo etiqueta="Aplicar a cuota" htmlFor="pago_cuota" ayuda="Automático respeta recargo → cargos → capital.">
              <Seleccion id="pago_cuota" name="cuotaObjetivoId" defaultValue="">
                <option value="">Automático (más antigua pendiente)</option>
                {(cuenta?.saldos ?? [])
                  .filter((s) => s.pendienteTotalCentavos > 0)
                  .map((s) => (
                    <option key={s.cuotaId} value={s.cuotaId}>
                      {ETIQUETA_TIPO_CUOTA[s.tipo]}
                      {s.tipo === 'mensualidad' || s.tipo === 'convenio' ? ` ${s.numero}` : ''} · pendiente {formatearMxn(s.pendienteTotalCentavos)}
                    </option>
                  ))}
              </Seleccion>
            </Campo>
            <Campo etiqueta="Cuenta bancaria (si aplica)" htmlFor="pago_cuenta">
              <Seleccion id="pago_cuenta" name="cuentaBancariaId" defaultValue="">
                <option value="">No aplica / caja efectivo</option>
                {cuentasBancarias.map((cb) => (
                  <option key={cb.id} value={cb.id}>
                    {cb.banco} · {cb.nombre}
                  </option>
                ))}
              </Seleccion>
            </Campo>
            <Campo etiqueta="Referencia / folio" htmlFor="pago_ref">
              <Entrada id="pago_ref" name="referenciaExterna" maxLength={120} />
            </Campo>
            <div className="sm:col-span-3">
              <Campo etiqueta="Notas" htmlFor="pago_notas">
                <Entrada id="pago_notas" name="notas" maxLength={400} />
              </Campo>
            </div>
          </FormularioAccion>
        </Tarjeta>
      ) : null}

      {cuenta ? (
        <Tarjeta id="cuotas" className="scroll-mt-6 overflow-x-auto p-0">
          <table className="w-full text-left text-sm" data-testid="estado-cuenta-cuotas">
            <caption className="px-4 pt-4 text-left font-semibold">Estado de cuenta por cuota (al {formatearFecha(cuenta.fechaCalculo)})</caption>
            <thead className="border-b border-borde text-xs text-tenue uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Concepto</th>
                <th scope="col" className="px-4 py-3 font-medium">Vence</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Original</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Cargos</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Recargo</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Pagado</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Pendiente</th>
                <th scope="col" className="px-4 py-3 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {cuenta.saldos.map((s) => (
                <tr key={s.cuotaId} className="border-b border-borde last:border-0">
                  <td className="px-4 py-2">
                    {ETIQUETA_TIPO_CUOTA[s.tipo]}
                    {s.tipo === 'mensualidad' || s.tipo === 'convenio' ? ` ${s.numero}` : ''}
                  </td>
                  <td className="px-4 py-2">{formatearFecha(s.fechaVencimiento)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatearMxn(s.capitalOriginalCentavos)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.cargosPendientesCentavos > 0 ? formatearMxn(s.cargosPendientesCentavos) : '—'}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-peligro">{s.recargoPendienteCentavos > 0 ? formatearMxn(s.recargoPendienteCentavos) : '—'}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatearMxn(s.totalPagadoCentavos)}</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatearMxn(s.pendienteTotalCentavos)}</td>
                  <td className="px-4 py-2">
                    <Insignia tono={s.estado === 'pagada' ? 'exito' : s.estado === 'vencida' ? 'peligro' : 'neutro'}>{ETIQUETA_ESTADO_CUOTA[s.estado]}</Insignia>
                    {vigente && puede(actor, 'condonar_recargo') && s.recargoPendienteCentavos > 0 ? (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-marca">Condonar</summary>
                        <FormularioAccion accion={condonarRecargoAccion} textoBoton="Condonar" className="mt-2 grid gap-2">
                          <input type="hidden" name="ventaId" value={venta.id} />
                          <input type="hidden" name="cuotaId" value={s.cuotaId} />
                          <Entrada name="monto" inputMode="decimal" defaultValue={(s.recargoPendienteCentavos / 100).toFixed(2)} required />
                          <Entrada name="motivo" placeholder="Motivo" minLength={5} maxLength={300} required />
                        </FormularioAccion>
                      </details>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta>
      ) : null}

      {verPagos && cuenta ? (
        <Tarjeta id="pagos" className="scroll-mt-6 overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <caption className="px-4 pt-4 text-left font-semibold">Historial de pagos ({cuenta.pagos.length})</caption>
            <thead className="border-b border-borde text-xs text-tenue uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Folio</th>
                <th scope="col" className="px-4 py-3 font-medium">Fecha</th>
                <th scope="col" className="px-4 py-3 font-medium">Forma / origen</th>
                <th scope="col" className="px-4 py-3 font-medium">Aplicado a</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Monto</th>
                <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {cuenta.pagos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-tenue">
                    Aún no hay pagos registrados.
                  </td>
                </tr>
              ) : null}
              {cuenta.pagos.map((p) => (
                <tr key={p.id} className="border-b border-borde transition-colors hover:bg-fondo/60 last:border-0">
                  <td className="px-4 py-2 font-mono">#{p.id}</td>
                  <td className="px-4 py-2">{formatearFecha(p.fechaPago)}</td>
                  <td className="px-4 py-2">
                    {ETIQUETA_FORMA_PAGO[p.formaPago]} · <span className="text-xs text-tenue">{p.origen}</span>
                    {p.cuentaBancariaNombre ? (
                      <p className="text-xs text-tenue">
                        {[p.cuentaBanco, p.cuentaBancariaNombre].filter(Boolean).join(' · ')}
                      </p>
                    ) : null}
                    {p.referenciaExterna ? (
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-tenue">{p.referenciaExterna}</span>
                        <BotonCopiar texto={p.referenciaExterna} etiqueta="Copiar" />
                      </div>
                    ) : null}
                    {p.notas ? <p className="mt-0.5 text-xs text-tenue">{p.notas}</p> : null}
                  </td>
                  <td className="px-4 py-2 text-xs text-tenue">
                    {p.aplicaciones.length > 0 ? (
                      <ul className="grid gap-0.5">
                        {p.aplicaciones.map((app) => {
                          const cuota = app.cuotaId ? cuotaPorId.get(app.cuotaId) : undefined
                          const prefijoCuota = cuota
                            ? `${ETIQUETA_TIPO_CUOTA[cuota.tipo]}${cuota.tipo === 'mensualidad' || cuota.tipo === 'convenio' ? ` ${cuota.numero}` : ''} · `
                            : ''
                          return (
                            <li key={app.id}>
                              {prefijoCuota}
                              {ETIQUETA_CONCEPTO_APP[app.concepto]}:{' '}
                              <span className="cifra font-medium text-texto">{formatearMxn(app.montoCentavos)}</span>
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatearMxn(p.montoCentavos)}</td>
                  <td className="px-4 py-2">
                    <Insignia tono={p.estado === 'vigente' ? 'exito' : 'peligro'}>{p.estado}</Insignia>
                    {p.estado === 'cancelado' && p.canceladoMotivo ? (
                      <p className="mt-1 max-w-48 text-xs text-peligro">{p.canceladoMotivo}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <a href={`/api/pagos/${p.id}/recibo`} className="text-marca underline-offset-4 hover:underline">
                        Recibo PDF
                      </a>
                      {p.estado === 'vigente' && puede(actor, 'cancelar_pago') && venta.estado !== 'cancelada' ? (
                        <details className="text-left">
                          <summary className="cursor-pointer text-xs text-peligro">Cancelar</summary>
                          <FormularioAccion accion={cancelarPagoAccion} textoBoton="Confirmar" variante="peligro" className="mt-2 grid gap-2">
                            <input type="hidden" name="pagoId" value={p.id} />
                            <Entrada name="motivo" placeholder="Motivo de cancelación" minLength={5} maxLength={300} required />
                          </FormularioAccion>
                        </details>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta>
      ) : null}

      <Tarjeta id="plan" className="scroll-mt-6 overflow-x-auto p-0">
        <table className="w-full text-left text-sm" data-testid="plan-de-pagos">
          <caption className="px-4 pt-4 text-left font-semibold">Plan de pagos</caption>
          <thead className="border-b border-borde text-xs text-tenue uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Concepto</th>
              <th scope="col" className="px-4 py-3 font-medium">Vence</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Monto</th>
            </tr>
          </thead>
          <tbody>
            {cuotas.map((c) => (
              <tr key={c.id} className={c.estado === 'vigente' ? 'border-b border-borde' : 'border-b border-borde text-tenue line-through'}>
                <td className="px-4 py-2">
                  {ETIQUETA_TIPO_CUOTA[c.tipo]}
                  {c.tipo === 'mensualidad' || c.tipo === 'convenio' ? ` ${c.numero}` : ''}
                </td>
                <td className="px-4 py-2">{formatearFecha(c.fechaVencimiento)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatearMxn(c.montoCentavos)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="px-4 py-3" colSpan={2}>
                Total
              </td>
              <td className="px-4 py-3 text-right tabular-nums">{formatearMxn(total)}</td>
            </tr>
          </tfoot>
        </table>
      </Tarjeta>

      {formalizada ? (
        <Tarjeta id="contratos" className="scroll-mt-6">
          <h2 className="mb-3 font-semibold">Contratos ({contratos.length})</h2>
          {contratos.length > 0 ? (
            <div className="mb-4 grid gap-3">
              {contratos.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-borde p-3 text-sm">
                  <div>
                    <span className="font-medium">Contrato #{c.id}</span> · v{c.plantillaVersion}{' '}
                    <Insignia tono={c.estado === 'firmado' ? 'exito' : c.estado === 'cancelado' ? 'peligro' : 'neutro'}>{c.estado}</Insignia>
                    {c.estado === 'cancelado' && c.canceladoMotivo ? <p className="mt-1 text-xs text-tenue">Motivo: {c.canceladoMotivo}</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {c.estado !== 'cancelado' && puede(actor, 'ver_datos_sensibles') ? (
                      <a href={`/api/contratos/${c.id}/pdf`} className="font-medium text-marca underline-offset-4 hover:underline">
                        Descargar PDF
                      </a>
                    ) : null}
                    {puede(actor, 'generar_contrato') && c.estado === 'generado' ? (
                      <FormularioAccion accion={subirContratoFirmadoAccion} textoBoton="Subir firmado" className="flex items-center gap-2">
                        <input type="hidden" name="contratoId" value={c.id} />
                        <Entrada name="archivo" type="file" accept="application/pdf" required className="max-w-52" />
                      </FormularioAccion>
                    ) : null}
                    {puede(actor, 'generar_contrato') && c.estado !== 'cancelado' ? (
                      <details className="text-left">
                        <summary className="cursor-pointer text-xs text-peligro">Cancelar contrato</summary>
                        <FormularioAccion accion={cancelarContratoAccion} textoBoton="Confirmar cancelación" variante="peligro" className="mt-2 flex items-center gap-2">
                          <input type="hidden" name="contratoId" value={c.id} />
                          <Entrada name="motivo" placeholder="Motivo de cancelación" minLength={5} maxLength={300} required className="max-w-52" />
                        </FormularioAccion>
                      </details>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mb-4 text-sm text-tenue">No se ha generado un contrato PDF para esta venta.</p>
          )}
          {puede(actor, 'generar_contrato') ? (
            <FormularioAccion accion={generarContratoVentaAccion} textoBoton="Generar contrato PDF" textoEnviando="Generando…" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="ventaId" value={venta.id} />
              <Campo etiqueta="Plantilla (opcional)" htmlFor="plantillaId">
                <Seleccion id="plantillaId" name="plantillaId" defaultValue="">
                  <option value="">Activa predeterminada</option>
                  {plantillas
                    .filter((p) => p.activa && p.tipo === 'venta' && (p.desarrolloId === null || p.desarrolloId === desarrollo.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} (v{p.version})
                      </option>
                    ))}
                </Seleccion>
              </Campo>
            </FormularioAccion>
          ) : null}
        </Tarjeta>
      ) : null}

      {(convenios.length > 0 || (vigente && formalizada && puede(actor, 'crear_convenio'))) ? (
        <Tarjeta>
          <h2 className="mb-3 font-semibold">Convenios de reestructura ({convenios.length})</h2>
          {convenios.length > 0 ? (
            <ul className="mb-4 grid gap-2 text-sm">
              {convenios.map((conv) => (
                <li key={conv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-borde p-3">
                  <div>
                    <span className="font-medium">Convenio #{conv.id}</span> · {conv.meses} meses × {formatearMxn(conv.montoMensualCentavos)} ·{' '}
                    <Insignia tono={conv.estado === 'cumplido' ? 'exito' : conv.estado === 'incumplido' ? 'peligro' : 'neutro'}>{conv.estado}</Insignia>
                    <p className="text-xs text-tenue">{conv.motivo}</p>
                  </div>
                  {conv.estado === 'vigente' && puede(actor, 'crear_convenio') ? (
                    <FormularioAccion accion={cancelarConvenioAccion} textoBoton="Cancelar" variante="peligro" className="flex items-center gap-2">
                      <input type="hidden" name="convenioId" value={conv.id} />
                      <Entrada name="motivo" placeholder="Motivo" minLength={5} maxLength={300} required className="max-w-48" />
                    </FormularioAccion>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {vigente && formalizada && puede(actor, 'crear_convenio') ? <FormularioConvenio ventaId={venta.id} fechaDefault={hoy} /> : null}
        </Tarjeta>
      ) : null}

      {devolucion ? (
        <Tarjeta>
          <h2 className="mb-3 font-semibold">
            Devolución por cancelación · {formatearMxn(devolucion.devolucion.montoTotalCentavos)} ({devolucion.devolucion.reglaAplicada})
          </h2>
          <div className="grid gap-2 text-sm">
            {devolucion.parcialidades.map((par) => (
              <div key={par.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-borde p-3">
                <div>
                  Parcialidad #{par.numero} · {formatearFecha(par.fechaProgramada)} · <strong>{formatearMxn(par.montoCentavos)}</strong>{' '}
                  <Insignia tono={par.estado === 'pagada' ? 'exito' : 'neutro'}>{par.estado}</Insignia>
                  {par.estado === 'pagada' && (par.fechaPago || par.referencia) ? (
                    <p className="mt-1 text-xs text-tenue">
                      {[par.fechaPago ? `Pagada el ${formatearFecha(par.fechaPago)}` : null, par.referencia ? `Ref: ${par.referencia}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}
                </div>
                {par.estado === 'pendiente' && puede(actor, 'cancelar_venta') ? (
                  <FormularioAccion accion={pagarParcialidadDevolucionAccion} textoBoton="Marcar pagada" className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="parcialidadId" value={par.id} />
                    <Entrada name="fechaPago" type="date" defaultValue={hoy} max={hoy} aria-label="Fecha real de devolución" className="max-w-40" />
                    <Entrada name="referencia" placeholder="Referencia transferencia" maxLength={120} />
                  </FormularioAccion>
                ) : null}
              </div>
            ))}
          </div>
        </Tarjeta>
      ) : null}

      {(traspasos.length > 0 || (vigente && puede(actor, 'traspasar_venta'))) ? (
        <Tarjeta>
          <h2 className="mb-3 font-semibold">Traspasos de titular ({traspasos.length})</h2>
          {traspasos.length > 0 ? (
            <ul className="mb-4 grid gap-2 text-sm">
              {traspasos.map((t) => (
                <li key={t.id} className="rounded-control border border-borde p-3">
                  Fecha {formatearFecha(t.fecha)} · Cliente #{t.clienteAnteriorId} → #{t.clienteNuevoId} · {t.notas}
                </li>
              ))}
            </ul>
          ) : null}
          {vigente && puede(actor, 'traspasar_venta') ? (
            <FormularioAccion accion={traspasarVentaAccion} textoBoton="Traspasar titular" className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="ventaId" value={venta.id} />
              <Campo etiqueta="Nuevo titular" htmlFor="tras_cli">
                <SelectorClienteServidor
                  id="tras_cli"
                  name="clienteNuevoId"
                  requerido
                  clientesIniciales={clientesDisponibles.map((c) => ({
                    id: c.id,
                    nombreCompleto: c.nombreCompleto,
                    telefono: c.telefono,
                    email: c.email,
                  }))}
                  excluirClienteId={venta.clienteId}
                  textoVacio="Elige cliente destino"
                  mostrarDetalleCorreo
                />
              </Campo>
              <Campo etiqueta="Fecha del traspaso" htmlFor="tras_fecha">
                <Entrada id="tras_fecha" name="fecha" type="date" defaultValue={hoy} />
              </Campo>
              <div className="sm:col-span-3">
                <Campo etiqueta="Notas / fundamento" htmlFor="tras_notas">
                  <Entrada id="tras_notas" name="notas" minLength={5} maxLength={500} required />
                </Campo>
              </div>
            </FormularioAccion>
          ) : null}
        </Tarjeta>
      ) : null}

      {puedeCancelar ? (
        <Tarjeta>
          <details>
            <summary className="cursor-pointer font-semibold text-peligro">Cancelar esta venta</summary>
            <p className="mt-2 text-sm text-tenue">La venta no se borra: queda cancelada con tu nombre y el motivo, y el lote vuelve a estar disponible.</p>
            <FormularioAccion accion={cancelarVentaAccion} textoBoton="Cancelar venta" variante="peligro" className="mt-4 grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="ventaId" value={venta.id} />
              <Campo etiqueta="Motivo de la cancelación" htmlFor="motivo">
                <Entrada id="motivo" name="motivo" required minLength={5} maxLength={300} />
              </Campo>
              {formalizada ? (
                <Campo etiqueta="Parcialidades de devolución (si aplica >20%)" htmlFor="numeroParcialidades">
                  <Entrada id="numeroParcialidades" name="numeroParcialidades" type="number" min={1} max={60} defaultValue={1} />
                </Campo>
              ) : null}
            </FormularioAccion>
          </details>
        </Tarjeta>
      ) : null}
    </div>
  )
}

function Dato({ etiqueta, valor, fuerte }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-tenue">{etiqueta}</dt>
      <dd className={fuerte ? 'font-semibold tabular-nums' : 'tabular-nums'}>{valor}</dd>
    </div>
  )
}
