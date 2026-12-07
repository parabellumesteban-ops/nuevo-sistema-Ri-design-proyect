'use client'
import type { DesarrolloPublico } from '@ruiz/operaciones'
import { GaleriaInmueble, IconoFlecha, IconoLupa, IconoUbicacion, type ImagenGaleria, RevelarScroll, cn } from '@ruiz/ui'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

type Orden = 'recomendado' | 'apartado' | 'disponibles' | 'precio'

function formatoMxn(centavos: number): string {
  return (centavos / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function CatalogoDesarrollos({
  desarrollos,
  galerias,
}: {
  desarrollos: DesarrolloPublico[]
  galerias: ImagenGaleria[][]
}) {
  const [busqueda, setBusqueda] = useState('')
  const [soloDisponibles, setSoloDisponibles] = useState(false)
  const [orden, setOrden] = useState<Orden>('recomendado')
  const [seleccionId, setSeleccionId] = useState<number | null>(null)
  const [filtroUbicacion, setFiltroUbicacion] = useState('')
  const [filtroTipo, setFiltroTipo] = useState('')

  useEffect(() => {
    const manejarFiltroHero = (ev: Event) => {
      const detalle = (ev as CustomEvent<{ ubicacion?: string; tipo?: string }>).detail
      setSeleccionId(null)
      setFiltroUbicacion(detalle?.ubicacion ?? '')
      setFiltroTipo(detalle?.tipo ?? '')
    }
    window.addEventListener('ruiz:filtrar-desarrollos', manejarFiltroHero)
    return () => window.removeEventListener('ruiz:filtrar-desarrollos', manejarFiltroHero)
  }, [])

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda)
    const uq = normalizar(filtroUbicacion)
    const tq = normalizar(filtroTipo)

    const lista = desarrollos
      .map((d, idx) => ({ d, idx, galeria: galerias[idx % galerias.length]! }))
      .filter(({ d }) => {
        if (seleccionId !== null && d.id !== seleccionId) return false
        if (soloDisponibles && d.lotesDisponibles <= 0) return false
        if (uq && !normalizar(d.ubicacion ?? '').includes(uq)) return false
        if (tq && !normalizar(d.tipo ?? 'Desarrollo residencial').includes(tq)) return false
        if (!q) return true
        const texto = normalizar([d.nombre, d.ubicacion, d.tipo, d.descripcion].filter(Boolean).join(' '))
        return texto.includes(q)
      })

    if (orden === 'apartado') {
      lista.sort((a, b) => a.d.montoApartadoCentavos - b.d.montoApartadoCentavos)
    } else if (orden === 'disponibles') {
      lista.sort((a, b) => b.d.lotesDisponibles - a.d.lotesDisponibles)
    } else if (orden === 'precio') {
      lista.sort((a, b) => (a.d.precioDesdeCentavos ?? Number.MAX_SAFE_INTEGER) - (b.d.precioDesdeCentavos ?? Number.MAX_SAFE_INTEGER))
    }
    return lista
  }, [desarrollos, galerias, busqueda, soloDisponibles, orden, seleccionId, filtroUbicacion, filtroTipo])

  const hayFiltros =
    busqueda.trim().length > 0 ||
    soloDisponibles ||
    orden !== 'recomendado' ||
    seleccionId !== null ||
    filtroUbicacion !== '' ||
    filtroTipo !== ''
  const claveTransicion = `${busqueda}|${String(soloDisponibles)}|${orden}|${String(seleccionId)}|${filtroUbicacion}|${filtroTipo}`

  return (
    <div className="mt-8 grid gap-7">
      <div className="grid gap-4 border-b border-sobre-marca/15 pb-5">
        {desarrollos.length > 1 ? (
          <div className="flex flex-wrap items-center gap-6 border-b border-sobre-marca/15" role="group" aria-label="Cambiar desarrollo">
            <button
              type="button"
              aria-pressed={seleccionId === null}
              onClick={() => setSeleccionId(null)}
              className={cn(
                'cursor-pointer border-b-2 pb-2.5 text-sm font-bold tracking-wide transition-colors',
                seleccionId === null
                  ? 'border-acento text-acento'
                  : 'border-transparent text-sobre-marca/80 hover:text-acento',
              )}
            >
              Todos ({desarrollos.length})
            </button>
            {desarrollos.map((d) => {
              const activa = seleccionId === d.id
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => setSeleccionId(d.id)}
                  className={cn(
                    'cursor-pointer border-b-2 pb-2.5 text-sm font-bold tracking-wide transition-colors',
                    activa ? 'border-acento text-acento' : 'border-transparent text-sobre-marca/80 hover:text-acento',
                  )}
                >
                  {d.nombre}
                </button>
              )
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <label htmlFor="buscar-desarrollos" className="sr-only">
              Buscar desarrollos
            </label>
            <IconoLupa className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tenue" />
            <input
              id="buscar-desarrollos"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar desarrollo por nombre, tipo o ubicación…"
              className="h-10 w-full rounded-sm border border-sobre-marca/20 bg-superficie pr-3 pl-9 text-sm text-texto placeholder:text-tenue focus:border-acento focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-acento"
            />
          </div>

          <button
            type="button"
            onClick={() => setSoloDisponibles((v) => !v)}
            aria-pressed={soloDisponibles}
            className={cn(
              'boton-animado inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border px-3.5 text-xs font-semibold',
              soloDisponibles
                ? 'border-acento bg-acento text-texto'
                : 'border-sobre-marca/25 bg-[#3f3e41] text-sobre-marca hover:border-acento hover:text-acento',
            )}
          >
            <span className={cn('size-2 rounded-full', soloDisponibles ? 'bg-texto' : 'bg-acento')} aria-hidden="true" />
            <span>Solo con disponibilidad</span>
          </button>

          <div>
            <label htmlFor="orden-desarrollos" className="sr-only">
              Ordenar desarrollos
            </label>
            <select
              id="orden-desarrollos"
              value={orden}
              onChange={(e) => setOrden(e.target.value as Orden)}
              className="h-10 rounded-sm border border-sobre-marca/20 bg-superficie px-3 text-xs font-medium text-tenue focus:border-acento focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-acento"
            >
              <option value="recomendado">Orden recomendado</option>
              <option value="disponibles">Mayor disponibilidad</option>
              <option value="apartado">Menor apartado</option>
              <option value="precio">Menor precio desde</option>
            </select>
          </div>

          {hayFiltros ? (
            <button
              type="button"
              onClick={() => {
                setBusqueda('')
                setSoloDisponibles(false)
                setOrden('recomendado')
                setSeleccionId(null)
                setFiltroUbicacion('')
                setFiltroTipo('')
              }}
              className="boton-animado cursor-pointer rounded-none border border-sobre-marca/30 px-3 py-2 text-xs font-semibold text-acento hover:border-acento hover:bg-acento hover:text-oscuro"
            >
              Limpiar
            </button>
          ) : null}
        </div>
      </div>

      {filtrados.length === 0 ? (
        <div className="animar-producto-abajo border border-sobre-marca/15 bg-[#3f3e41] p-10 text-center text-sm text-sobre-marca/80">
          Ningún desarrollo coincide con tu búsqueda actual.
        </div>
      ) : (
        <ul key={claveTransicion} className="grid gap-6 md:grid-cols-2">
          {filtrados.map(({ d, idx, galeria }) => {
            const retardo = (([0, 100] as const)[idx % 2])!
            return (
              <li key={d.id} className="animar-producto-abajo">
                <RevelarScroll direccion="abajo" retardo={retardo} className="h-full">
                  <article className="group flex h-full flex-col overflow-hidden rounded-none border border-sobre-marca/12 bg-[#3f3e41] text-sobre-marca transition-colors duration-200 hover:border-acento/60">
                    <div className="relative border-b border-sobre-marca/10 bg-oscuro">
                      <GaleriaInmueble
                        imagenes={galeria.map((img, i) => ({
                          ...img,
                          alt: `${d.nombre} — vista ${i + 1}`,
                        }))}
                        animacion="vertical"
                        aspecto="aspect-[16/10] rounded-none border-0"
                        autoPlayMs={4200 + (idx % 3) * 700}
                        desfaseMs={idx * 1200}
                      />
                    </div>

                    <div className="flex flex-1 flex-col gap-4 p-6">
                      <div className="space-y-1.5">
                        <span className="inline-block text-xs font-normal tracking-wide text-acento">
                          {d.lotesDisponibles > 0 ? 'Disponible' : 'Agotado'}
                        </span>
                        <h3 className="text-lg font-bold tracking-wide uppercase">
                          <Link href={`/desarrollos/${d.id}`} className="text-sobre-marca transition-colors hover:text-acento">
                            {d.nombre}
                          </Link>
                        </h3>
                        {d.ubicacion ? (
                          <p className="flex items-center gap-1.5 text-sm font-light text-sobre-marca/85">
                            <IconoUbicacion className="size-4 text-acento" />
                            <span>{d.ubicacion}</span>
                          </p>
                        ) : null}
                      </div>

                      <p className="text-xs font-bold tracking-wider text-sobre-marca/90 uppercase">
                        {d.tipo ?? 'Desarrollo residencial'}
                      </p>

                      {d.descripcion ? <p className="text-sm leading-relaxed text-sobre-marca/75">{d.descripcion}</p> : null}

                      <dl className="mt-auto grid grid-cols-3 gap-3 border border-sobre-marca/12 bg-oscuro/65 p-3.5 text-sm">
                        <div>
                          <dt className="text-[11px] text-sobre-marca/70">Disponibles</dt>
                          <dd className="cifra mt-0.5 font-bold text-sobre-marca">{d.lotesDisponibles}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-sobre-marca/70">Desde</dt>
                          <dd className="cifra mt-0.5 font-bold text-sobre-marca">
                            {d.precioDesdeCentavos === null ? '—' : formatoMxn(d.precioDesdeCentavos)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-sobre-marca/70">Apartas con</dt>
                          <dd className="cifra mt-0.5 font-bold text-acento">{formatoMxn(d.montoApartadoCentavos)}</dd>
                        </div>
                      </dl>

                      <div className="flex items-center justify-between border-t border-sobre-marca/12 pt-3.5 text-xs">
                        {d.mapsUrl ? (
                          <a
                            href={d.mapsUrl}
                            rel="noopener noreferrer"
                            target="_blank"
                            className="inline-flex items-center gap-1 font-light text-sobre-marca/75 transition-colors hover:text-acento"
                          >
                            <IconoUbicacion className="size-3.5" />
                            <span>Cómo llegar ↗</span>
                          </a>
                        ) : (
                          <span className="text-sobre-marca/65">Planimetría interactiva disponible</span>
                        )}
                        <Link
                          href={`/desarrollos/${d.id}`}
                          className="inline-flex items-center gap-1.5 font-semibold text-[#c6c6c5] transition-colors hover:text-acento"
                        >
                          <span>Ver desarrollo &gt;&gt;</span>
                          <IconoFlecha className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      </div>
                    </div>
                  </article>
                </RevelarScroll>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex justify-center border-t border-sobre-marca/12 pt-6">
        <Link
          href="/desarrollos"
          className="inline-flex items-center gap-2 text-sm font-bold tracking-wide text-[#c6c6c5] transition-colors hover:text-acento"
        >
          <span>Ver catálogo completo y etapas consolidadas &gt;&gt;</span>
          <IconoFlecha className="size-4" />
        </Link>
      </div>
    </div>
  )
}
