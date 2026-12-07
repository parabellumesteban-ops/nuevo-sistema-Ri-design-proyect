/**
 * @module admin/app/(panel)/cotizador/page
 * Consola comercial del cotizador y cartera del vendedor (`gestionar_cotizaciones`):
 * simula corridas al centavo, genera PDF con sello HMAC, convierte cotizaciones en apartados
 * y muestra los prospectos, clientes y ventas de la cartera del actor.
 */

import { alcanceDe, puede } from '@ruiz/auth'
import { formatearMxn, hoyMx } from '@ruiz/dominio'
import { listarDesarrollos, listarLotesDisponiblesCotizador, obtenerCarteraVendedor } from '@ruiz/operaciones'
import { Boton, Campo, EncabezadoSeccion, Entrada, Insignia, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { convertirCotizacionEnApartadoAccion, descartarCotizacionAccion, extenderVigenciaCotizacionAccion } from '@/acciones/cotizaciones'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { CotizadorInteractivo } from './cotizador-interactivo'

const ETIQUETA_ESTADO_COT: Record<string, { texto: string; tono: 'exito' | 'marca' | 'aviso' | 'peligro' | 'neutro' }> = {
  vigente: { texto: 'Vigente', tono: 'exito' },
  convertida_apartado: { texto: 'Convertida', tono: 'marca' },
  vencida: { texto: 'Vencida', tono: 'aviso' },
  descartada: { texto: 'Descartada', tono: 'neutro' },
}

export default async function PaginaCotizador({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { actor } = await requerirStaff()
  if (!puede(actor, 'gestionar_cotizaciones')) notFound()

  const { q } = await searchParams
  const busqueda = (q ?? '').trim().slice(0, 80)
  const ctx = await contextoDe(actor)
  const soloCarteraPropia = alcanceDe(actor, 'gestionar_cotizaciones') === 'propios'

  const [desarrollos, lotesDisponibles, cartera] = await Promise.all([
    listarDesarrollos(ctx),
    listarLotesDisponiblesCotizador(ctx),
    obtenerCarteraVendedor(ctx, { busqueda: busqueda || undefined }),
  ])

  const desarrollosActivos = desarrollos
    .filter((d) => d.estado === 'activo')
    .map((d) => ({
      id: d.id,
      clave: d.clave,
      nombre: d.nombre,
      montoApartadoCentavos: d.montoApartadoCentavos,
      engancheMinimoCentavos: d.engancheMinimoCentavos,
    }))

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta={soloCarteraPropia ? 'Cartera personal asignada' : 'Área comercial y simulaciones'}
        titulo="Cotizador y cartera comercial"
        subtitulo={
          soloCarteraPropia
            ? 'Visualizando exclusivamente tus prospectos, cotizaciones, clientes y apartados.'
            : 'Simulación financiera al centavo, emisión de cotizaciones PDF y seguimiento de cartera.'
        }
        acciones={
          <form className="flex gap-2" role="search">
            <Entrada name="q" defaultValue={busqueda} placeholder="Buscar cliente, teléfono o lote" aria-label="Buscar en cartera" maxLength={80} />
            <Boton type="submit" variante="secundario">
              Filtrar
            </Boton>
          </form>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Tarjeta>
          <p className="text-xs font-medium text-tenue uppercase">Prospectos activos</p>
          <p className="cifra mt-1 text-2xl font-bold">{cartera.kpis.prospectosActivos}</p>
        </Tarjeta>
        <Tarjeta>
          <p className="text-xs font-medium text-tenue uppercase">Cotizaciones vigentes</p>
          <p className="cifra mt-1 text-2xl font-bold">{cartera.kpis.cotizacionesVigentes}</p>
        </Tarjeta>
        <Tarjeta>
          <p className="text-xs font-medium text-tenue uppercase">Monto cotizado</p>
          <p className="cifra mt-1 text-xl font-bold text-marca">{formatearMxn(cartera.kpis.montoCotizadoVigenteCentavos)}</p>
        </Tarjeta>
        <Tarjeta>
          <p className="text-xs font-medium text-tenue uppercase">Apartados / enganche</p>
          <p className="cifra mt-1 text-2xl font-bold">{cartera.kpis.apartadosVigentes}</p>
        </Tarjeta>
        <Tarjeta>
          <p className="text-xs font-medium text-tenue uppercase">Conversión a apartado</p>
          <p className="cifra mt-1 text-2xl font-bold">{cartera.kpis.tasaConversionPct}%</p>
        </Tarjeta>
      </div>

      <CotizadorInteractivo
        desarrollos={desarrollosActivos}
        lotes={lotesDisponibles}
        clientes={cartera.clientes.map((c) => ({
          id: c.id,
          nombreCompleto: c.nombreCompleto,
          telefono: c.telefono,
          email: c.email,
        }))}
        prospectos={cartera.prospectos
          .filter((p) => p.etapa !== 'descartado' && p.etapa !== 'ganado')
          .map((p) => ({
            id: p.id,
            nombre: p.nombre,
            telefono: p.telefono,
            email: p.email,
            loteInteresId: p.loteInteresId,
          }))}
        puedeAutorizarDescuento={puede(actor, 'autorizar_descuento')}
        fechaHoyMx={hoyMx(ctx.ahora)}
      />

      <Tarjeta className="overflow-x-auto p-0">
        <div className="border-b border-borde px-5 py-4">
          <h2 className="text-lg font-semibold">Cotizaciones en cartera</h2>
          <p className="text-xs text-tenue">
            Cada folio conserva los montos exactos al centavo y su sello digital HMAC verificable para envío al prospecto.
          </p>
        </div>

        <table className="w-full text-left text-xs">
          <thead className="border-b border-borde bg-superficie-tenue/70 text-tenue uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Folio / Sello</th>
              <th scope="col" className="px-4 py-3 font-medium">Cliente cotizado</th>
              <th scope="col" className="px-4 py-3 font-medium">Lote</th>
              <th scope="col" className="px-4 py-3 font-medium">Condiciones</th>
              <th scope="col" className="px-4 py-3 font-medium">Vigencia</th>
              <th scope="col" className="px-4 py-3 font-medium">Estado</th>
              <th scope="col" className="px-4 py-3 font-medium">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {cartera.cotizaciones.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-tenue">
                  {busqueda ? 'Ninguna cotización coincide con tu filtro.' : 'Aún no hay cotizaciones emitidas en esta cartera.'}
                </td>
              </tr>
            ) : (
              cartera.cotizaciones.map((c) => {
                const badge = ETIQUETA_ESTADO_COT[c.estado] ?? { texto: c.estado, tono: 'neutro' as const }
                const convertible = c.estado === 'vigente' && c.loteEstadoActual === 'disponible' && puede(actor, 'apartar_lote')
                return (
                  <tr key={c.id} className="border-b border-borde last:border-0">
                    <td className="px-4 py-3">
                      <p className="cifra font-semibold">#{c.id}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-tenue">{c.selloDigital}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-texto">{c.clienteNombreCompleto}</p>
                      <p className="text-tenue">
                        {c.telefonoCliente}
                        {c.emailCliente ? ` · ${c.emailCliente}` : ''}
                      </p>
                      {!soloCarteraPropia ? <p className="text-[11px] text-tenue">Asesor: {c.vendedorNombre}</p> : null}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{c.loteClave}</p>
                      <p className="text-tenue">{c.desarrolloNombre}</p>
                    </td>
                    <td className="cifra px-4 py-3">
                      <p className="font-semibold">{formatearMxn(c.precioFinalCentavos)}</p>
                      <p className="text-tenue">
                        Enganche {formatearMxn(c.engancheCentavos)} · {c.plazoMeses} m ({formatearMxn(c.mensualidadBaseCentavos)}/mes)
                      </p>
                    </td>
                    <td className="cifra px-4 py-3 whitespace-nowrap text-tenue">{c.vigenciaHasta}</td>
                    <td className="px-4 py-3">
                      <Insignia tono={badge.tono}>{badge.texto}</Insignia>
                      {c.ventaConvertidaId ? (
                        <div className="mt-1">
                          <Link href={`/ventas/${c.ventaConvertidaId}`} className="font-medium text-marca underline underline-offset-4">
                            Venta #{c.ventaConvertidaId}
                          </Link>
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/api/cotizaciones/${c.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-xs border border-borde bg-superficie px-2.5 py-1 text-xs font-medium text-texto hover:border-marca"
                        >
                          PDF
                          <span className="sr-only"> de cotización #{c.id} (se abre en nueva pestaña)</span>
                        </a>

                        {convertible ? (
                          <FormularioAccion
                            accion={convertirCotizacionEnApartadoAccion}
                            textoBoton="Convertir a apartado"
                            textoEnviando="Convirtiendo…"
                            variante="primario"
                            className="flex items-center gap-1"
                          >
                            <input type="hidden" name="cotizacionId" value={c.id} />
                          </FormularioAccion>
                        ) : null}

                        {c.estado === 'vigente' ? (
                          <FormularioAccion
                            accion={descartarCotizacionAccion}
                            textoBoton="Descartar"
                            textoEnviando="…"
                            variante="peligro"
                            className="flex items-center gap-1"
                          >
                            <input type="hidden" name="cotizacionId" value={c.id} />
                            <input type="hidden" name="motivo" value="Descartada desde cartera" />
                          </FormularioAccion>
                        ) : null}

                        {(c.estado === 'vigente' || c.estado === 'vencida') && puede(actor, 'aprobar_extension_vigencia') ? (
                          <details className="text-left">
                            <summary className="cursor-pointer text-xs font-medium text-marca">Extender vigencia</summary>
                            <FormularioAccion accion={extenderVigenciaCotizacionAccion} textoBoton="Aprobar" className="mt-2 grid gap-2">
                              <input type="hidden" name="cotizacionId" value={c.id} />
                              <Campo etiqueta="Vigencia hasta" htmlFor={`cot_vig_${c.id}`}>
                                <Entrada id={`cot_vig_${c.id}`} name="nuevaVigenciaHasta" type="date" min={hoyMx(ctx.ahora)} defaultValue={hoyMx(ctx.ahora)} required />
                              </Campo>
                              <Entrada name="motivo" aria-label={`Motivo autorizado para cotización #${c.id}`} placeholder="Motivo autorizado" minLength={5} maxLength={300} required />
                            </FormularioAccion>
                          </details>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </Tarjeta>

      <div className="grid gap-6 lg:grid-cols-2">
        <Tarjeta className="overflow-x-auto p-0">
          <div className="flex items-center justify-between border-b border-borde px-5 py-4">
            <h2 className="text-base font-semibold">Prospectos en seguimiento ({cartera.prospectos.length})</h2>
            {puede(actor, 'atender_soporte') ? (
              <Link href="/prospectos" className="text-xs font-medium text-marca underline underline-offset-4">
                Abrir CRM completo →
              </Link>
            ) : null}
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borde bg-superficie-tenue/70 text-tenue uppercase">
              <tr>
                <th scope="col" className="px-4 py-2.5">Prospecto</th>
                <th scope="col" className="px-4 py-2.5">Etapa</th>
                <th scope="col" className="px-4 py-2.5">Contacto</th>
              </tr>
            </thead>
            <tbody>
              {cartera.prospectos.slice(0, 12).map((p) => (
                <tr key={p.id} className="border-b border-borde last:border-0">
                  <td className="px-4 py-2 font-medium">{p.nombre}</td>
                  <td className="px-4 py-2">
                    <Insignia tono={p.etapa === 'ganado' ? 'exito' : p.etapa === 'cotizado' ? 'marca' : 'neutro'}>{p.etapa}</Insignia>
                  </td>
                  <td className="px-4 py-2 text-tenue">{p.telefono ?? p.email}</td>
                </tr>
              ))}
              {cartera.prospectos.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-4 text-center text-tenue">
                    Sin prospectos en esta cartera.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Tarjeta>

        <Tarjeta className="overflow-x-auto p-0">
          <div className="flex items-center justify-between border-b border-borde px-5 py-4">
            <h2 className="text-base font-semibold">Clientes y ventas de la cartera</h2>
            {puede(actor, 'ver_clientes') ? (
              <Link href="/clientes" className="text-xs font-medium text-marca underline underline-offset-4">
                Ver clientes →
              </Link>
            ) : null}
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borde bg-superficie-tenue/70 text-tenue uppercase">
              <tr>
                <th scope="col" className="px-4 py-2.5">Cliente</th>
                <th scope="col" className="px-4 py-2.5">Contacto</th>
                <th scope="col" className="px-4 py-2.5">Ventas vinculadas</th>
              </tr>
            </thead>
            <tbody>
              {cartera.clientes.slice(0, 12).map((cli) => {
                const ventasCli = cartera.ventas.filter((v) => v.clienteId === cli.id)
                return (
                  <tr key={cli.id} className="border-b border-borde last:border-0">
                    <td className="px-4 py-2 font-medium">
                      <Link href={`/clientes/${cli.id}`} className="hover:text-marca hover:underline">
                        {cli.nombreCompleto}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-tenue">{cli.telefono ?? cli.email ?? '—'}</td>
                    <td className="px-4 py-2">
                      {ventasCli.length === 0 ? (
                        <span className="text-tenue">Sin apartados aún</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {ventasCli.map((v) => (
                            <Link key={v.id} href={`/ventas/${v.id}`} className="font-medium text-marca underline underline-offset-2">
                              #{v.id} ({v.lote})
                            </Link>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
              {cartera.clientes.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-4 text-center text-tenue">
                    Sin clientes asignados en esta cartera.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Tarjeta>
      </div>
    </div>
  )
}
