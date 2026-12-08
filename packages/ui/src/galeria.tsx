'use client'

/**
 * @module @ruiz/ui/galeria
 * Galería y fondo arquitectónico (`FondoCrossfade`) con transición de doble capa y efecto
 * Ken Burns sin atributos `style` en línea para cumplir CSP estricta.
 */

import { useEffect, useState } from 'react'
import { cn } from './cn'

export interface ImagenGaleria {
  src: string
  alt: string
  titulo?: string
  subtitulo?: string
}

/**
 * Fondo arquitectónico a pantalla completa con crossfade simultáneo de doble capa y movimiento
 * Ken Burns automático (100% compatible con CSP estricta, sin atributos `style`).
 */
export function FondoCrossfade({
  imagenes,
  intervaloMs = 5500,
  className,
}: {
  imagenes: ImagenGaleria[]
  intervaloMs?: number
  className?: string
}) {
  const [indice, setIndice] = useState(0)
  const total = imagenes.length
  const actualIdx = total > 0 ? indice % total : 0

  useEffect(() => {
    if (total <= 1 || intervaloMs <= 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => {
      setIndice((i) => (i + 1) % total)
    }, intervaloMs)
    return () => window.clearInterval(timer)
  }, [total, intervaloMs])

  if (total === 0) return null

  return (
    <div className={cn('pointer-events-none absolute inset-0 overflow-hidden select-none', className)} aria-hidden="true">
      {imagenes.map((img, i) => {
        const activa = i === actualIdx
        return (
          <div
            key={img.src + String(i)}
            className={cn(
              'absolute inset-0 transition-opacity duration-1000 ease-in-out',
              activa ? 'z-10 opacity-100' : 'z-0 opacity-0',
            )}
          >
            <img src={img.src} alt="" className={cn('size-full object-cover', activa && 'animar-kenburns')} />
          </div>
        )
      })}
    </div>
  )
}

/**
 * Carrusel de fotografías de inmuebles con transición vertical de arriba hacia abajo (`vertical`)
 * o crossfade clásico, movimiento automático, pausa al cursor y botones con animación táctil.
 */
export function GaleriaInmueble({
  imagenes,
  aspecto = 'aspect-[16/10]',
  miniaturas = false,
  autoPlayMs = 5000,
  desfaseMs = 0,
  animacion = 'vertical',
  className,
}: {
  imagenes: ImagenGaleria[]
  aspecto?: string
  miniaturas?: boolean
  autoPlayMs?: number
  desfaseMs?: number
  animacion?: 'vertical' | 'crossfade'
  className?: string
}) {
  const [estado, setEstado] = useState<{ actual: number; previo: number | null }>({ actual: 0, previo: null })
  const [pausado, setPausado] = useState(false)

  const total = imagenes.length
  const actualIdx = total > 0 ? estado.actual % total : 0
  const previoIdx = estado.previo !== null && total > 0 ? estado.previo % total : null
  const actual = imagenes[actualIdx]

  useEffect(() => {
    if (total <= 1 || pausado || autoPlayMs <= 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let intervalId: number | undefined
    const delayId = window.setTimeout(() => {
      if (desfaseMs > 0) {
        setEstado((s) => ({ actual: (s.actual + 1) % total, previo: s.actual % total }))
      }
      intervalId = window.setInterval(() => {
        setEstado((s) => ({ actual: (s.actual + 1) % total, previo: s.actual % total }))
      }, autoPlayMs)
    }, Math.max(0, desfaseMs))

    return () => {
      window.clearTimeout(delayId)
      if (intervalId !== undefined) window.clearInterval(intervalId)
    }
  }, [total, pausado, autoPlayMs, desfaseMs])

  if (!actual) return null

  const irA = (nuevo: number) => {
    const objetivo = ((nuevo % total) + total) % total
    setEstado((s) => (s.actual === objetivo ? s : { actual: objetivo, previo: s.actual }))
  }

  return (
    <div
      className={cn('group relative grid gap-2.5', className)}
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
    >
      <div className={cn('relative overflow-hidden rounded-tarjeta bg-profundo', aspecto)}>
        {imagenes.map((img, i) => {
          const activa = i === actualIdx
          const saliente = i === previoIdx && !activa
          return (
            <div
              key={img.src + String(i)}
              aria-hidden={!activa}
              className={cn(
                'absolute inset-0 transition-[opacity,transform] duration-700 ease-[var(--ease-salida)] motion-reduce:transition-opacity',
                activa && animacion === 'vertical' && 'z-20 opacity-100',
                activa && animacion === 'crossfade' && 'z-20 opacity-100 duration-1000',
                saliente && animacion === 'vertical' && 'z-10 translate-y-4 opacity-0 motion-reduce:translate-y-0',
                saliente && animacion === 'crossfade' && 'z-10 opacity-0 duration-1000',
                !activa && !saliente && 'pointer-events-none z-0 opacity-0',
              )}
            >
              <img
                src={img.src}
                alt={img.alt}
                className={cn(
                  'size-full object-cover',
                  activa && (animacion === 'vertical' ? 'animar-foto-abajo' : 'animar-kenburns'),
                )}
              />
            </div>
          )
        })}

        {(actual.titulo || actual.subtitulo) ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 bg-linear-to-t from-profundo/85 via-profundo/35 to-transparent px-4 pt-14 pb-9 text-sobre-marca sm:px-5">
            {actual.titulo ? (
              <p className="text-sm font-semibold">{actual.titulo}</p>
            ) : null}
            {actual.subtitulo ? <p className="mt-0.5 text-xs leading-snug text-sobre-marca/80">{actual.subtitulo}</p> : null}
          </div>
        ) : null}

        {total > 1 ? (
          <>
            <button
              type="button"
              onClick={() => irA(actualIdx - 1)}
              aria-label="Imagen anterior"
              className="boton-animado absolute top-1/2 left-2.5 z-30 inline-flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center glass-oscuro rounded-full text-lg leading-none text-sobre-marca opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => irA(actualIdx + 1)}
              aria-label="Siguiente imagen"
              className="boton-animado absolute top-1/2 right-2.5 z-30 inline-flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center glass-oscuro rounded-full text-lg leading-none text-sobre-marca opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            >
              ›
            </button>

            {autoPlayMs > 0 ? (
              <button
                type="button"
                aria-pressed={pausado}
                aria-label={pausado ? 'Reanudar presentación' : 'Pausar presentación'}
                onClick={() => setPausado((p) => !p)}
                className="boton-animado glass-oscuro absolute top-3 right-3 z-30 inline-flex h-7 cursor-pointer items-center justify-center rounded-pastilla px-3 text-[11px] font-medium text-sobre-marca"
              >
                {pausado ? 'Reanudar' : 'Pausar'}
              </button>
            ) : null}

            <div className="absolute right-4 bottom-2 z-30 flex items-center gap-0.5" role="group" aria-label="Seleccionar imagen">
              {imagenes.map((img, i) => (
                <button
                  key={img.src + String(i)}
                  type="button"
                  aria-current={i === actualIdx ? 'true' : undefined}
                  aria-label={`Ver imagen ${i + 1}`}
                  onClick={() => irA(i)}
                  className="boton-animado inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center p-1.5"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'block h-1.5 rounded-full transition-[width,background-color] duration-300 ease-[var(--ease-salida)]',
                      i === actualIdx ? 'w-6 bg-acento' : 'w-2 bg-sobre-marca/60',
                    )}
                  />
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>

      {miniaturas && total > 1 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {imagenes.map((img, i) => (
            <button
              key={img.src + String(i)}
              type="button"
              onClick={() => irA(i)}
              aria-current={i === actualIdx ? 'true' : undefined}
              aria-label={`Miniatura ${i + 1}: ${img.alt}`}
              className={cn(
                'boton-animado cursor-pointer overflow-hidden rounded-control border',
                i === actualIdx ? 'border-acento ring-2 ring-acento/40' : 'border-borde opacity-70 hover:opacity-100',
              )}
            >
              <img src={img.src} alt="" className="aspect-[16/10] w-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
