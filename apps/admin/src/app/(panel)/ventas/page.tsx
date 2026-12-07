import { formatearMxn } from '@ruiz/dominio'
import { listarVentasPaginado } from '@ruiz/operaciones'
import { Boton, EncabezadoSeccion, Entrada, Insignia, Seleccion, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { oNoEncontrado } from '@/servidor/paginas'
import { ETIQUETA_ESTADO_VENTA } from './etiquetas'

const ESTADOS_VENTA_VALIDOS = new Set(['apartada', 'en_enganche', 'activa', 'liquidada', 'cancelada'])

export default async function PaginaVentas({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; estado?: string; pagina?: string }>
}) {
  const { actor } = await requerirStaff()
  const sp = await searchParams
  const busqueda = (sp.q ?? '').trim().slice(0, 120)
  const estado = sp.estado && ESTADOS_VENTA_VALIDOS.has(sp.estado) ? sp.estado : ''
  const pagina = sp.pagina && /^\d+$/.test(sp.pagina) ? Math.max(1, Number(sp.pagina)) : 1

  const resultado = await oNoEncontrado(async () =>
    listarVentasPaginado(await contextoDe(actor), {
      busqueda: busqueda || undefined,
      estado: estado || undefined,
      pagina,
      porPagina: 50,
    }),
  )
  const { ventas, contadores, totalFiltrado, pagina: paginaActual, totalPaginas } = resultado

  const urlPagina = (p: number) => {
    const qs = new URLSearchParams()
    if (busqueda) qs.set('q', busqueda)
    if (estado) qs.set('estado', estado)
    if (p > 1) qs.set('pagina', String(p))
    const str = qs.toString()
    return str ? `/ventas?${str}` : '/ventas'
  }

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta="Operación patrimonial"
        titulo="Ventas"
        subtitulo="Para iniciar una venta, abre el expediente del cliente y aparta un lote."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta interactiva className="animar-entrada escalon-1 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Total operaciones</p>
          <p className="cifra mt-1.5 text-2xl font-bold">{contadores.total}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-2 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Apartadas / En enganche</p>
          <p className="cifra mt-1.5 text-2xl font-bold text-aviso">{contadores.apartadasOEnganche}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-3 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Activas</p>
          <p className="cifra mt-1.5 text-2xl font-bold text-botanico">{contadores.activas}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-4 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Liquidadas</p>
          <p className="cifra mt-1.5 text-2xl font-bold text-exito">{contadores.liquidadas}</p>
        </Tarjeta>
      </div>

      <form className="flex flex-wrap items-center gap-2" role="search">
        <Entrada name="q" defaultValue={busqueda} placeholder="Buscar por #venta, cliente, lote o desarrollo" aria-label="Buscar ventas" maxLength={120} className="min-w-60 flex-1" />
        <Seleccion name="estado" defaultValue={estado} aria-label="Filtrar por estado" className="w-auto">
          <option value="">Todos los estados</option>
          <option value="apartada">Apartada</option>
          <option value="en_enganche">En enganche</option>
          <option value="activa">Activa</option>
          <option value="liquidada">Liquidada</option>
          <option value="cancelada">Cancelada</option>
        </Seleccion>
        <Boton type="submit" variante="secundario">
          Filtrar
        </Boton>
        {busqueda || estado ? (
          <Link href="/ventas" className="inline-flex h-10 items-center rounded-control border border-borde px-3 text-xs font-medium text-tenue hover:text-texto">
            Limpiar
          </Link>
        ) : null}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-tenue">
        <p>
          Mostrando <strong className="text-texto">{ventas.length}</strong> de <strong className="text-texto">{totalFiltrado}</strong>{' '}
          {totalFiltrado === 1 ? 'operación' : 'operaciones'}
          {totalPaginas > 1 ? ` · Página ${paginaActual} de ${totalPaginas}` : ''}
        </p>
        {totalPaginas > 1 ? (
          <div className="flex items-center gap-2">
            {paginaActual > 1 ? (
              <Link href={urlPagina(paginaActual - 1)} className="rounded-control border border-borde px-2.5 py-1 font-medium text-texto hover:bg-fondo">
                ← Anterior
              </Link>
            ) : null}
            {paginaActual < totalPaginas ? (
              <Link href={urlPagina(paginaActual + 1)} className="rounded-control border border-borde px-2.5 py-1 font-medium text-texto hover:bg-fondo">
                Siguiente →
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      <Tarjeta className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-borde bg-superficie-tenue/70 text-xs text-tenue uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Venta</th>
              <th scope="col" className="px-4 py-3 font-medium">Cliente</th>
              <th scope="col" className="px-4 py-3 font-medium">Lote</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Precio</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Pagado</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Saldo restante</th>
              <th scope="col" className="px-4 py-3 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {ventas.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-tenue">
                  Aún no hay ventas.
                </td>
              </tr>
            ) : null}
            {ventas.map((v) => (
              <tr key={v.id} className="border-b border-borde transition-colors hover:bg-fondo/60 last:border-0">
                <td className="px-4 py-2.5">
                  <Link href={`/ventas/${v.id}`} className="font-medium text-marca underline-offset-4 hover:underline">
                    Venta {v.id}
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <Link href={`/clientes/${v.clienteId}`} className="underline-offset-4 hover:underline">
                    {v.cliente}
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  {v.desarrollo} · {v.lote}
                </td>
                <td className="cifra px-4 py-2.5 text-right">{formatearMxn(v.precioCentavos)}</td>
                <td className="cifra px-4 py-2.5 text-right text-exito">{formatearMxn(v.totalPagadoCentavos)}</td>
                <td className="cifra px-4 py-2.5 text-right font-semibold">{formatearMxn(v.saldoRestanteCentavos)}</td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Insignia punto tono={v.estado === 'cancelada' ? 'peligro' : v.estado === 'liquidada' ? 'exito' : 'neutro'}>
                      {ETIQUETA_ESTADO_VENTA[v.estado]}
                    </Insignia>
                    {v.saldoPendiente ? (
                      <Insignia tono={v.plazoVencido ? 'peligro' : 'aviso'}>Saldo pendiente</Insignia>
                    ) : null}
                    {!v.formalizada && v.estado !== 'cancelada' ? <span className="text-xs text-tenue">sin formalizar</span> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Tarjeta>
    </div>
  )
}
