'use client'
import type { DesarrolloPublico } from '@ruiz/operaciones'
import { GaleriaInmueble, IconoFlecha, IconoLupa, IconoUbicacion, type ImagenGaleria, cn } from '@ruiz/ui'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { logoDeDesarrollo } from '@/lib/marca-desarrollos'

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

  const limpiar = () => {
    setBusqueda('')
    setSoloDisponibles(false)
    setOrden('recomendado')
    setSeleccionId(null)
    setFiltroUbicacion('')
    setFiltroTipo('')
  }

  return (
    <div className="mt-14 grid grid-cols-1 gap-8">
      <div className="grid grid-cols-1 gap-5">
        {desarrollos.length > 1 ? (
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <div className="flex w-max gap-2" role="group" aria-label="Cambiar desarrollo">
              {[{ id: null as number | null, nombre: `Todos (${desarrollos.length})` }, ...desarrollos.map((d) => ({ id: d.id as number | null, nombre: d.nombre }))].map(
                (op) => {
                  const activa = seleccionId === op.id
                  return (
                    <button
                      key={op.id ?? 'todos'}
                      type="button"
                      aria-pressed={activa}
                      onClick={() => setSeleccionId(op.id)}
                      className={cn(
                        'boton-animado cursor-pointer rounded-pastilla border px-4 py-2 text-sm font-medium whitespace-nowrap',
                        activa
                          ? 'border-acento bg-acento text-texto'
                          : 'border-sobre-marca/25 text-sobre-marca/85 hover:border-sobre-marca/70 hover:text-sobre-marca',
                      )}
                    >
                      {op.nombre}
                    </button>
                  )
                },
              )}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-56 flex-1">
            <label htmlFor="buscar-desarrollos" className="sr-only">
              Buscar desarrollos
            </label>
            <IconoLupa className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-tenue" />
            <input
              id="buscar-desarrollos"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre, tipo o ubicación"
              className="h-11 w-full rounded-pastilla border border-transparent bg-superficie pr-4 pl-10 text-sm text-texto placeholder:text-tenue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
            />
          </div>

          <button
            type="button"
            onClick={() => setSoloDisponibles((v) => !v)}
            aria-pressed={soloDisponibles}
            className={cn(
              'boton-animado inline-flex h-11 cursor-pointer items-center gap-2 rounded-pastilla border px-4 text-sm font-medium',
              soloDisponibles
                ? 'border-acento bg-acento text-texto'
                : 'border-sobre-marca/25 text-sobre-marca hover:border-sobre-marca/70',
            )}
          >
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
              className="h-11 cursor-pointer rounded-pastilla border border-transparent bg-superficie px-4 text-sm font-medium text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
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
              onClick={limpiar}
              className="boton-animado h-11 cursor-pointer rounded-pastilla px-4 text-sm font-semibold text-acento underline-offset-4 hover:underline"
            >
              Limpiar filtros
            </button>
          ) : null}
        </div>
      </div>

      {filtrados.length === 0 ? (
        <div className="animar-entrada grid justify-items-center gap-3 rounded-tarjeta border border-dashed border-sobre-marca/25 p-12 text-center">
          <p className="font-semibold text-sobre-marca">Ningún desarrollo coincide con tu búsqueda.</p>
          <p className="max-w-sm text-sm text-sobre-marca/70">Prueba con otra ubicación o quita los filtros para ver todo el catálogo.</p>
          {hayFiltros ? (
            <button type="button" onClick={limpiar} className="boton-primario mt-2 h-10 cursor-pointer px-5 text-sm">
              Ver todos
            </button>
          ) : null}
        </div>
      ) : (
        <ul key={claveTransicion} className="grid gap-6 md:grid-cols-2">
          {filtrados.map(({ d, idx, galeria }) => {
            const logo = logoDeDesarrollo(d.nombre)
            const disponible = d.lotesDisponibles > 0
            return (
              <li key={d.id} className={cn('animar-entrada', idx % 2 === 1 && 'escalon-1')}>
                <article className="group relative flex h-full flex-col overflow-hidden rounded-tarjeta bg-superficie text-texto sombra-elevada">
                  <div className="relative z-10">
                    <GaleriaInmueble
                      imagenes={galeria.map((img, i) => ({ ...img, alt: `${d.nombre}, vista ${i + 1}` }))}
                      animacion="vertical"
                      aspecto="aspect-[16/10] rounded-none border-0"
                      autoPlayMs={5200 + (idx % 3) * 700}
                      desfaseMs={idx * 1200}
                    />
                    {logo ? (
                      <img
                        src={logo.src}
                        alt=""
                        aria-hidden="true"
                        width={1080}
                        height={1080}
                        className="pointer-events-none absolute top-2 left-3 z-30 h-20 w-auto drop-shadow-[0_2px_10px_rgba(20,28,24,0.6)]"
                      />
                    ) : null}
                  </div>

                  <div className="flex flex-1 flex-col gap-5 p-6">
                    <div className="grid gap-1.5">
                      <p className={cn('text-xs font-semibold', disponible ? 'text-botanico' : 'text-tenue')}>
                        {disponible ? 'Con lotes disponibles' : 'Sin disponibilidad por ahora'}
                        <span className="font-normal text-tenue">, {d.tipo ?? 'Desarrollo residencial'}</span>
                      </p>
                      <h3 className="titulo-seccion text-xl text-texto">
                        <Link href={`/desarrollos/${d.id}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
                          {d.nombre}
                        </Link>
                      </h3>
                      {d.ubicacion ? (
                        <p className="flex items-center gap-1.5 text-sm text-tenue">
                          <IconoUbicacion className="size-4 text-oscuro" />
                          <span>{d.ubicacion}</span>
                        </p>
                      ) : null}
                    </div>

                    {d.descripcion ? <p className="texto-cuerpo line-clamp-3 text-sm text-tenue">{d.descripcion}</p> : null}

                    <dl className="mt-auto grid grid-cols-1 divide-y divide-borde rounded-control bg-superficie-tenue py-1 text-sm sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:py-3.5">
                      <div className="flex items-baseline justify-between gap-3 px-3.5 py-2 sm:block sm:py-0">
                        <dt className="text-xs text-tenue">Disponibles</dt>
                        <dd className="cifra mt-0.5 text-base font-semibold">{d.lotesDisponibles}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 px-3.5 py-2 sm:block sm:py-0">
                        <dt className="text-xs text-tenue">Desde</dt>
                        <dd className="cifra mt-0.5 text-base font-semibold">
                          {d.precioDesdeCentavos === null ? 'Consultar' : formatoMxn(d.precioDesdeCentavos)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 px-3.5 py-2 sm:block sm:py-0">
                        <dt className="text-xs text-tenue">Apartas con</dt>
                        <dd className="cifra mt-0.5 text-base font-semibold">{formatoMxn(d.montoApartadoCentavos)}</dd>
                      </div>
                    </dl>

                    <div className="relative z-10 flex items-center justify-between gap-3 text-sm">
                      {d.mapsUrl ? (
                        <a
                          href={d.mapsUrl}
                          rel="noopener noreferrer"
                          target="_blank"
                          className="inline-flex items-center gap-1.5 text-tenue hover:text-texto"
                        >
                          <IconoUbicacion className="size-3.5" />
                          <span>Cómo llegar</span>
                        </a>
                      ) : (
                        <span className="text-tenue">Plano interactivo</span>
                      )}
                      <span aria-hidden="true" className="inline-flex items-center gap-1.5 font-semibold text-oscuro">
                        <span className="border-b border-acento pb-0.5">Ver plano y lotes</span>
                        <IconoFlecha className="tarjeta-funcion-indicador size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex justify-center pt-2">
        <Link href="/desarrollos" className="boton-claro h-12 px-6 text-sm">
          <span>Ver catálogo completo</span>
          <IconoFlecha className="flecha-cta size-4" />
        </Link>
      </div>
    </div>
  )
}
