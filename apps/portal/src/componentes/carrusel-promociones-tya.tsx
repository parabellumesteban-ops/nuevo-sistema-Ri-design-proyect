'use client'
import { IconoFlecha, cn } from '@ruiz/ui'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { BannerPromocional } from '@/lib/editorial-desarrollos'

export function CarruselPromocionesTya({ banners }: { banners: BannerPromocional[] }) {
  const [actual, setActual] = useState(0)
  const [pausado, setPausado] = useState(false)
  const [pausaManual, setPausaManual] = useState(false)
  const [movimientoReducido, setMovimientoReducido] = useState(false)
  const total = banners.length
  const idx = total > 0 ? actual % total : 0
  const activo = banners[idx]

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setMovimientoReducido(mq.matches)
    const alCambiar = () => setMovimientoReducido(mq.matches)
    mq.addEventListener('change', alCambiar)
    return () => mq.removeEventListener('change', alCambiar)
  }, [])

  useEffect(() => {
    if (total <= 1 || pausado || pausaManual || movimientoReducido) return
    const timer = window.setInterval(() => {
      setActual((v) => (v + 1) % total)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [total, pausado, pausaManual, movimientoReducido])

  if (!activo) return null

  return (
    <section
      aria-label="Campañas y avisos destacados"
      aria-roledescription="carrusel"
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPausado(false)
      }}
      className="relative mx-auto my-16 h-[420px] w-[calc(100%-2rem)] max-w-7xl overflow-hidden rounded-tarjeta bg-oscuro text-sobre-marca sombra-elevada sm:h-[440px] lg:my-24 lg:w-[calc(100%-4rem)]"
    >
      {banners.map((b, i) => (
        <div
          key={b.id}
          aria-hidden={i !== idx}
          className={cn(
            'absolute inset-0 transition-opacity duration-700 ease-[var(--ease-movimiento)]',
            i === idx ? 'z-10 opacity-100' : 'pointer-events-none z-0 opacity-0',
          )}
        >
          <img src={b.imagen} alt={b.titulo} className="size-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-r from-profundo/90 via-profundo/60 to-profundo/10" />
        </div>
      ))}

      <div className="relative z-20 flex h-full items-center px-8 sm:px-16 lg:px-20">
        <div className="max-w-2xl space-y-4">
          <p className="text-sm font-semibold text-acento">{activo.eyebrow}</p>
          <h2 className="titulo-seccion text-balance text-sobre-marca">
            {activo.titulo}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-sobre-marca/85 sm:text-base">{activo.subtitulo}</p>
          <div className="pt-2">
            <Link
              href={activo.ctaHref}
              className="boton-primario group h-12 px-6 text-sm"
            >
              <span>{activo.ctaTexto}</span>
              <IconoFlecha className="flecha-cta size-4" />
            </Link>
          </div>
        </div>
      </div>

      {total > 1 ? (
        <>
          <button
            type="button"
            onClick={() => setActual((v) => (v - 1 + total) % total)}
            aria-label="Banner anterior"
            className="boton-animado absolute top-1/2 z-30 hidden size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-white/10 text-2xl text-sobre-marca backdrop-blur-md hover:bg-white/20 sm:inline-flex left-4"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={() => setActual((v) => (v + 1) % total)}
            aria-label="Siguiente banner"
            className="boton-animado absolute top-1/2 z-30 hidden size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-white/10 text-2xl text-sobre-marca backdrop-blur-md hover:bg-white/20 sm:inline-flex right-4"
          >
            ›
          </button>

          <div className="absolute bottom-5 left-8 z-30 flex items-center gap-2 sm:left-16 lg:left-20" role="group" aria-label="Seleccionar banner">
            <button
              type="button"
              onClick={() => setPausaManual((v) => !v)}
              aria-pressed={pausaManual}
              aria-label={pausaManual ? 'Reanudar presentación' : 'Pausar presentación'}
              className="boton-animado mr-1 inline-flex h-8 cursor-pointer items-center justify-center rounded-pastilla border border-white/25 bg-white/10 px-3 text-xs font-medium text-sobre-marca backdrop-blur-md hover:bg-white/20"
            >
              {pausaManual ? 'Reanudar' : 'Pausar'}
            </button>
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                aria-current={i === idx ? 'true' : undefined}
                aria-label={`Banner ${i + 1}: ${b.titulo}`}
                onClick={() => setActual(i)}
                className={cn(
                  'min-h-6 cursor-pointer rounded-full p-2 transition-[width,background-color] duration-300 ease-[var(--ease-salida)]',
                  i === idx ? 'w-9 bg-acento' : 'w-6 bg-sobre-marca/55 hover:bg-acento/80',
                )}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  )
}
