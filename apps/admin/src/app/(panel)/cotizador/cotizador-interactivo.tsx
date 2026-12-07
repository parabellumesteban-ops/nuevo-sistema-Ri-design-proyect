'use client'

/**
 * @module admin/app/(panel)/cotizador/cotizador-interactivo
 * Calculadora comercial interactiva en tiempo real para asesores y gerencia:
 * simula corridas con la matemática exacta de `@ruiz/dominio`, permite seleccionar
 * prospectos/clientes existentes y guarda cotizaciones foliadas listas para PDF.
 */

import { type FechaISO, calcularPlanDeVenta, formatearMxn, sumarMesesAnclado } from '@ruiz/dominio'
import { Alerta, AreaTexto, Boton, Campo, Entrada, Seleccion, Tarjeta } from '@ruiz/ui'
import { useActionState, useMemo, useRef, useState } from 'react'
import { type EstadoCrearCotizacion, cargarLotesDisponiblesDesarrolloAccion, crearCotizacionAccion } from '@/acciones/cotizaciones'
import { SelectorClienteServidor } from '@/componentes/selector-cliente-servidor'

export interface DesarrolloCotizador {
  id: number
  clave: string
  nombre: string
  montoApartadoCentavos: number
  engancheMinimoCentavos: number
}

export interface LoteCotizador {
  id: number
  desarrolloId: number
  clave: string
  manzana: string
  numero: string
  superficieM2: string
  precioM2Centavos: number
  precioCentavos: number
}

export interface ClienteCotizador {
  id: number
  nombreCompleto: string
  telefono: string | null
  email: string | null
}

export interface ProspectoCotizador {
  id: number
  nombre: string
  telefono: string | null
  email: string
  loteInteresId: number | null
}

function dividirNombreProspecto(completo: string): { nombre: string; apellidoPaterno: string; apellidoMaterno: string } {
  const partes = completo.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return { nombre: '', apellidoPaterno: '', apellidoMaterno: '' }
  if (partes.length === 1) return { nombre: partes[0]!, apellidoPaterno: '', apellidoMaterno: '' }
  if (partes.length === 2) return { nombre: partes[0]!, apellidoPaterno: partes[1]!, apellidoMaterno: '' }
  return {
    nombre: partes.slice(0, -2).join(' '),
    apellidoPaterno: partes[partes.length - 2]!,
    apellidoMaterno: partes[partes.length - 1]!,
  }
}

function aCentavosDesdeInput(valor: string): number {
  const limpio = valor.replace(/[$,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(limpio)) return 0
  return Math.round(Number(limpio) * 100)
}

const PORCENTAJES_ENGANCHE = [10, 15, 20, 30] as const
const PLAZOS_SUGERIDOS = [12, 24, 36, 48, 60] as const

const accionCrearCotizacionEstado = (_prev: EstadoCrearCotizacion, form: FormData) => crearCotizacionAccion(form)

export function CotizadorInteractivo({
  desarrollos,
  lotes,
  clientes,
  prospectos,
  puedeAutorizarDescuento,
  fechaHoyMx,
}: {
  desarrollos: DesarrolloCotizador[]
  lotes: LoteCotizador[]
  clientes: ClienteCotizador[]
  prospectos: ProspectoCotizador[]
  puedeAutorizarDescuento: boolean
  fechaHoyMx: FechaISO
}) {
  const [estado, accion, pendiente] = useActionState<EstadoCrearCotizacion, FormData>(accionCrearCotizacionEstado, {})

  const [lotesCatalogo, setLotesCatalogo] = useState<LoteCotizador[]>(lotes)
  const [cargandoLotesDev, setCargandoLotesDev] = useState(false)
  const devFetchSeq = useRef(0)

  const desarrolloInicialId = lotes[0]?.desarrolloId ?? desarrollos[0]?.id ?? 0
  const [desarrolloId, setDesarrolloId] = useState<number>(desarrolloInicialId)

  const lotesDelDesarrollo = useMemo(() => lotesCatalogo.filter((l) => l.desarrolloId === desarrolloId), [lotesCatalogo, desarrolloId])
  const [loteIdSeleccionado, setLoteIdSeleccionado] = useState<number>(lotesDelDesarrollo[0]?.id ?? lotesCatalogo[0]?.id ?? 0)

  const loteActual = useMemo(
    () => lotesDelDesarrollo.find((l) => l.id === loteIdSeleccionado) ?? lotesDelDesarrollo[0] ?? lotesCatalogo.find((l) => l.id === loteIdSeleccionado) ?? null,
    [lotesDelDesarrollo, lotesCatalogo, loteIdSeleccionado],
  )
  const desarrolloActual = useMemo(
    () => desarrollos.find((d) => d.id === (loteActual?.desarrolloId ?? desarrolloId)) ?? null,
    [desarrollos, loteActual, desarrolloId],
  )

  const [modoEnganche, setModoEnganche] = useState<'porcentaje' | 'monto'>('porcentaje')
  const [porcentajeEnganche, setPorcentajeEnganche] = useState<number>(15)
  const [enganchePesos, setEnganchePesos] = useState<string>('50000')
  const [plazoMeses, setPlazoMeses] = useState<number>(36)
  const [fechaPrimeraCuota, setFechaPrimeraCuota] = useState<string>(() => sumarMesesAnclado(fechaHoyMx, 1))
  const [descuentoPesos, setDescuentoPesos] = useState<string>('')
  const [diasVigencia, setDiasVigencia] = useState<number>(7)

  const [clienteId, setClienteId] = useState<string>('')
  const [prospectoId, setProspectoId] = useState<string>('')
  const [nombreCliente, setNombreCliente] = useState<string>('')
  const [apellidoPaternoCliente, setApellidoPaternoCliente] = useState<string>('')
  const [apellidoMaternoCliente, setApellidoMaternoCliente] = useState<string>('')
  const [telefonoCliente, setTelefonoCliente] = useState<string>('')
  const [emailCliente, setEmailCliente] = useState<string>('')

  const vistaPrevia = useMemo(() => {
    if (!loteActual || !desarrolloActual) return { ok: false as const, error: 'Selecciona un desarrollo con lotes disponibles.' }
    const descuentoCentavos = puedeAutorizarDescuento && descuentoPesos.trim() ? aCentavosDesdeInput(descuentoPesos) : 0
    const precioNeto = loteActual.precioCentavos - descuentoCentavos
    const engancheCentavos =
      modoEnganche === 'monto'
        ? aCentavosDesdeInput(enganchePesos)
        : Math.max(desarrolloActual.engancheMinimoCentavos, desarrolloActual.montoApartadoCentavos, Math.round((precioNeto * porcentajeEnganche) / 100))

    try {
      const fechaPrimera = /^\d{4}-\d{2}-\d{2}$/.test(fechaPrimeraCuota) ? (fechaPrimeraCuota as FechaISO) : sumarMesesAnclado(fechaHoyMx, 1)
      const plan = calcularPlanDeVenta({
        precioLista: loteActual.precioCentavos,
        descuento: descuentoCentavos,
        enganche: engancheCentavos,
        apartado: desarrolloActual.montoApartadoCentavos,
        engancheMinimo: desarrolloActual.engancheMinimoCentavos,
        plazoMeses,
        fechaPrimeraCuota: fechaPrimera,
        tasaInteres: 0,
      })
      return { ok: true as const, plan, descuentoCentavos, engancheCentavos }
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Verifica los parámetros de la corrida.' }
    }
  }, [loteActual, desarrolloActual, puedeAutorizarDescuento, descuentoPesos, modoEnganche, enganchePesos, porcentajeEnganche, plazoMeses, fechaPrimeraCuota, fechaHoyMx])

  function seleccionarProspecto(idStr: string) {
    setProspectoId(idStr)
    setClienteId('')
    if (!idStr) return
    const p = prospectos.find((x) => String(x.id) === idStr)
    if (!p) return
    const dividido = dividirNombreProspecto(p.nombre)
    setNombreCliente(dividido.nombre)
    setApellidoPaternoCliente(dividido.apellidoPaterno)
    setApellidoMaternoCliente(dividido.apellidoMaterno)
    setTelefonoCliente(p.telefono ?? '')
    setEmailCliente(p.email.endsWith('.local') ? '' : p.email)
    if (p.loteInteresId) {
      const l = lotesCatalogo.find((x) => x.id === p.loteInteresId)
      if (l) {
        setDesarrolloId(l.desarrolloId)
        setLoteIdSeleccionado(l.id)
      }
    }
  }

  function seleccionarClienteObj(c: ClienteCotizador | null) {
    setClienteId(c ? String(c.id) : '')
    setProspectoId('')
    if (!c) return
    const dividido = dividirNombreProspecto(c.nombreCompleto)
    setNombreCliente(dividido.nombre)
    setApellidoPaternoCliente(dividido.apellidoPaterno)
    setApellidoMaternoCliente(dividido.apellidoMaterno)
    setTelefonoCliente(c.telefono ?? '')
    setEmailCliente(c.email ?? '')
  }

  function cambiarDesarrollo(nuevoDevId: number) {
    setDesarrolloId(nuevoDevId)
    const primeroLocal = lotesCatalogo.find((l) => l.desarrolloId === nuevoDevId)
    if (primeroLocal) setLoteIdSeleccionado(primeroLocal.id)
    const seq = ++devFetchSeq.current
    setCargandoLotesDev(true)
    void cargarLotesDisponiblesDesarrolloAccion(nuevoDevId)
      .then((remotos) => {
        if (devFetchSeq.current !== seq) return
        setLotesCatalogo((prev) => [...prev.filter((x) => x.desarrolloId !== nuevoDevId), ...remotos])
        if (!primeroLocal && remotos[0]) setLoteIdSeleccionado(remotos[0].id)
      })
      .finally(() => {
        if (devFetchSeq.current === seq) setCargandoLotesDev(false)
      })
  }

  if (lotesCatalogo.length === 0 && !cargandoLotesDev) {
    return (
      <Alerta tono="aviso">
        No hay lotes disponibles en este momento para cotizar. Libera o da de alta inventario en Desarrollos antes de generar nuevas cotizaciones.
      </Alerta>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr] lg:items-start">
      <Tarjeta>
        <h2 className="text-lg font-semibold">Generar nueva cotización formal</h2>
        <p className="mt-1 text-xs text-tenue">
          Al guardar la cotización se registra o actualiza automáticamente al prospecto en etapa <strong>Cotizado</strong> dentro de tu cartera y queda disponible su PDF foliado con sello HMAC.
        </p>

        <form action={accion} className="mt-5 grid gap-4">
          <input type="hidden" name="modoEnganche" value={modoEnganche} />
          <input type="hidden" name="clienteId" value={clienteId} />
          <input type="hidden" name="prospectoId" value={prospectoId} />

          {estado.mensaje ? (
            <Alerta tono={estado.ok ? 'exito' : 'error'}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{estado.mensaje}</span>
                {estado.ok && estado.cotizacionId ? (
                  <a
                    href={`/api/cotizaciones/${estado.cotizacionId}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline underline-offset-4"
                  >
                    Descargar PDF #{estado.cotizacionId} →
                    <span className="sr-only"> (se abre en nueva pestaña)</span>
                  </a>
                ) : null}
              </div>
            </Alerta>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Desarrollo" htmlFor="cot_desarrollo">
              <Seleccion
                id="cot_desarrollo"
                value={String(desarrolloId)}
                onChange={(e) => cambiarDesarrollo(Number(e.target.value))}
              >
                {desarrollos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre} ({d.clave})
                  </option>
                ))}
              </Seleccion>
            </Campo>

            <Campo etiqueta="Lote disponible" htmlFor="cot_lote">
              <Seleccion
                id="cot_lote"
                name="loteId"
                required
                value={String(loteActual?.id ?? '')}
                onChange={(e) => setLoteIdSeleccionado(Number(e.target.value))}
              >
                {lotesDelDesarrollo.length === 0 ? (
                  <option value="" disabled>
                    Sin lotes disponibles en este desarrollo
                  </option>
                ) : (
                  lotesDelDesarrollo.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.clave} · {l.superficieM2} m² · {formatearMxn(l.precioCentavos)}
                    </option>
                  ))
                )}
              </Seleccion>
            </Campo>
          </div>

          <div className="rounded-control border border-borde bg-superficie-tenue/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-texto uppercase">Configuración del enganche</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setModoEnganche('porcentaje')}
                  className={`rounded-xs border px-2.5 py-1 text-xs font-medium ${modoEnganche === 'porcentaje' ? 'border-marca bg-marca text-sobre-marca' : 'border-borde bg-superficie text-tenue'}`}
                >
                  Por porcentaje (%)
                </button>
                <button
                  type="button"
                  onClick={() => setModoEnganche('monto')}
                  className={`rounded-xs border px-2.5 py-1 text-xs font-medium ${modoEnganche === 'monto' ? 'border-marca bg-marca text-sobre-marca' : 'border-borde bg-superficie text-tenue'}`}
                >
                  Monto en MXN
                </button>
              </div>
            </div>

            {modoEnganche === 'porcentaje' ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                <div className="flex flex-wrap gap-1.5">
                  {PORCENTAJES_ENGANCHE.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setPorcentajeEnganche(pct)}
                      className={`cifra rounded-xs border px-3 py-1.5 text-xs font-semibold ${porcentajeEnganche === pct ? 'border-marca bg-marca-suave text-marca-fuerte' : 'border-borde bg-superficie text-texto hover:border-marca/60'}`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
                <Campo etiqueta="Porcentaje (%)" htmlFor="cot_pct_eng">
                  <Entrada
                    id="cot_pct_eng"
                    name="porcentajeEnganche"
                    type="number"
                    min={0}
                    max={95}
                    step={0.5}
                    value={porcentajeEnganche}
                    onChange={(e) => setPorcentajeEnganche(Number(e.target.value || 0))}
                  />
                </Campo>
              </div>
            ) : (
              <div className="mt-3">
                <Campo
                  etiqueta="Enganche total en MXN"
                  htmlFor="cot_eng_pesos"
                  ayuda={desarrolloActual ? `Apartado: ${formatearMxn(desarrolloActual.montoApartadoCentavos)} · Mínimo: ${formatearMxn(desarrolloActual.engancheMinimoCentavos)}` : undefined}
                >
                  <Entrada id="cot_eng_pesos" name="enganche" value={enganchePesos} onChange={(e) => setEnganchePesos(e.target.value)} required />
                </Campo>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Campo etiqueta="Plazo (meses)" htmlFor="cot_plazo">
              <Entrada
                id="cot_plazo"
                name="plazoMeses"
                type="number"
                min={1}
                max={360}
                required
                value={plazoMeses}
                onChange={(e) => setPlazoMeses(Math.max(1, Math.min(360, Number(e.target.value || 1))))}
              />
            </Campo>
            <Campo etiqueta="Primera mensualidad" htmlFor="cot_primera_cuota">
              <Entrada
                id="cot_primera_cuota"
                name="fechaPrimeraCuota"
                type="date"
                required
                value={fechaPrimeraCuota}
                onChange={(e) => setFechaPrimeraCuota(e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Vigencia (días)" htmlFor="cot_vigencia">
              <Entrada
                id="cot_vigencia"
                name="diasVigencia"
                type="number"
                min={1}
                max={30}
                required
                value={diasVigencia}
                onChange={(e) => setDiasVigencia(Math.max(1, Math.min(30, Number(e.target.value || 7))))}
              />
            </Campo>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-tenue">Plazos frecuentes:</span>
            {PLAZOS_SUGERIDOS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPlazoMeses(p)}
                className={`cifra rounded-xs border px-2.5 py-1 text-xs font-medium ${plazoMeses === p ? 'border-marca bg-marca-suave text-marca-fuerte' : 'border-borde bg-superficie text-tenue hover:text-texto'}`}
              >
                {p} m
              </button>
            ))}
          </div>

          {puedeAutorizarDescuento ? (
            <Campo etiqueta="Descuento autorizado (MXN, opcional)" htmlFor="cot_descuento">
              <Entrada
                id="cot_descuento"
                name="descuento"
                value={descuentoPesos}
                onChange={(e) => setDescuentoPesos(e.target.value)}
                placeholder="0.00"
              />
            </Campo>
          ) : null}

          <div className="border-t border-borde pt-4">
            <h3 className="text-sm font-semibold">Datos del cliente cotizado</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {prospectos.length > 0 ? (
                <Campo etiqueta="Autocompletar desde prospecto" htmlFor="cot_prospecto_pick">
                  <Seleccion id="cot_prospecto_pick" value={prospectoId} onChange={(e) => seleccionarProspecto(e.target.value)}>
                    <option value="">Nuevo contacto / captura manual</option>
                    {prospectos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} ({p.telefono ?? p.email})
                      </option>
                    ))}
                  </Seleccion>
                </Campo>
              ) : null}

              {clientes.length > 0 ? (
                <Campo etiqueta="O vincular cliente existente" htmlFor="cot_cliente_pick">
                  <SelectorClienteServidor
                    id="cot_cliente_pick"
                    clientesIniciales={clientes}
                    valorControlado={clienteId}
                    textoVacio="Ninguno seleccionado"
                    onSeleccionar={seleccionarClienteObj}
                  />
                </Campo>
              ) : null}
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Campo etiqueta="Nombre(s)" htmlFor="cot_nom">
                <Entrada
                  id="cot_nom"
                  name="nombreCliente"
                  required
                  maxLength={80}
                  value={nombreCliente}
                  onChange={(e) => setNombreCliente(e.target.value)}
                />
              </Campo>
              <Campo etiqueta="Apellido paterno" htmlFor="cot_ap">
                <Entrada
                  id="cot_ap"
                  name="apellidoPaternoCliente"
                  required
                  maxLength={80}
                  value={apellidoPaternoCliente}
                  onChange={(e) => setApellidoPaternoCliente(e.target.value)}
                />
              </Campo>
              <Campo etiqueta="Apellido materno" htmlFor="cot_am">
                <Entrada
                  id="cot_am"
                  name="apellidoMaternoCliente"
                  maxLength={80}
                  value={apellidoMaternoCliente}
                  onChange={(e) => setApellidoMaternoCliente(e.target.value)}
                />
              </Campo>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Teléfono / WhatsApp" htmlFor="cot_tel">
                <Entrada
                  id="cot_tel"
                  name="telefonoCliente"
                  required
                  maxLength={20}
                  placeholder="33 1234 5678"
                  value={telefonoCliente}
                  onChange={(e) => setTelefonoCliente(e.target.value)}
                />
              </Campo>
              <Campo etiqueta="Correo electrónico (opcional)" htmlFor="cot_email">
                <Entrada
                  id="cot_email"
                  name="emailCliente"
                  type="email"
                  maxLength={254}
                  placeholder="cliente@correo.com"
                  value={emailCliente}
                  onChange={(e) => setEmailCliente(e.target.value)}
                />
              </Campo>
            </div>

            <div className="mt-3">
              <Campo etiqueta="Notas / observaciones comerciales" htmlFor="cot_notas">
                <AreaTexto id="cot_notas" name="notas" maxLength={1000} placeholder="Preferencia de ubicación, fecha de visita o acuerdo preliminar" />
              </Campo>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Boton type="submit" cargando={pendiente} disabled={!vistaPrevia.ok}>
              {pendiente ? 'Guardando cotización…' : 'Guardar cotización en cartera'}
            </Boton>
          </div>
        </form>
      </Tarjeta>

      <Tarjeta className="border-marca/30 bg-superficie-tenue/40">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-marca uppercase">Simulación financiera en tiempo real</p>
            <h2 className="mt-1 text-xl font-bold">{loteActual ? `Lote ${loteActual.clave}` : 'Sin lote'}</h2>
            {loteActual && desarrolloActual ? (
              <p className="text-xs text-tenue">
                {desarrolloActual.nombre} · Mza {loteActual.manzana} · #{loteActual.numero} · {loteActual.superficieM2} m² ({formatearMxn(loteActual.precioM2Centavos)}/m²)
              </p>
            ) : null}
          </div>
        </div>

        {!vistaPrevia.ok ? (
          <Alerta className="mt-4">{vistaPrevia.error}</Alerta>
        ) : (
          <div className="mt-5 grid gap-4">
            <dl className="grid gap-2.5 rounded-control border border-borde bg-superficie p-4 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-tenue">Precio de lista</dt>
                <dd className="cifra font-medium">{formatearMxn(loteActual!.precioCentavos)}</dd>
              </div>
              {vistaPrevia.descuentoCentavos > 0 ? (
                <div className="flex justify-between gap-2 text-exito">
                  <dt>Descuento aplicado</dt>
                  <dd className="cifra font-medium">− {formatearMxn(vistaPrevia.descuentoCentavos)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-2 border-t border-borde pt-2 font-semibold">
                <dt>Precio neto</dt>
                <dd className="cifra">{formatearMxn(vistaPrevia.plan.precio)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-tenue">Apartado de bloqueo</dt>
                <dd className="cifra">{formatearMxn(desarrolloActual!.montoApartadoCentavos)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-tenue">Enganche pactado</dt>
                <dd className="cifra font-semibold">{formatearMxn(vistaPrevia.engancheCentavos)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-tenue">Complemento enganche</dt>
                <dd className="cifra">{formatearMxn(vistaPrevia.plan.engancheRestante)}</dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-borde pt-2 font-semibold">
                <dt>Saldo financiado (0% interés)</dt>
                <dd className="cifra text-marca">{formatearMxn(vistaPrevia.plan.saldoFinanciado)}</dd>
              </div>
            </dl>

            <div className="rounded-control border border-marca/40 bg-marca-suave p-4 text-center">
              <p className="text-xs font-semibold text-marca-fuerte uppercase">Mensualidad estimada ({plazoMeses} meses)</p>
              <p className="cifra mt-1 text-3xl font-bold text-oscuro">
                {formatearMxn(vistaPrevia.plan.mensualidades[0]!.montoCentavos)}
              </p>
              {vistaPrevia.plan.mensualidades.at(-1)!.montoCentavos !== vistaPrevia.plan.mensualidades[0]!.montoCentavos ? (
                <p className="cifra mt-1 text-xs text-tenue">
                  Última cuota de ajuste: {formatearMxn(vistaPrevia.plan.mensualidades.at(-1)!.montoCentavos)}
                </p>
              ) : null}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-tenue uppercase">Primeras mensualidades proyectadas</h3>
              <div className="mt-2 overflow-hidden rounded-control border border-borde bg-superficie">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-borde bg-superficie-tenue text-tenue">
                    <tr>
                      <th scope="col" className="px-3 py-2">#</th>
                      <th scope="col" className="px-3 py-2">Vencimiento</th>
                      <th scope="col" className="px-3 py-2 text-right">Importe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vistaPrevia.plan.mensualidades.slice(0, 6).map((m) => (
                      <tr key={m.numero} className="border-b border-borde last:border-0">
                        <td className="cifra px-3 py-1.5 font-medium">{m.numero}</td>
                        <td className="cifra px-3 py-1.5 text-tenue">{m.fechaVencimiento}</td>
                        <td className="cifra px-3 py-1.5 text-right font-medium">{formatearMxn(m.montoCentavos)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Tarjeta>
    </div>
  )
}
