'use client'

/**
 * @module @ruiz/ui/tarjeta
 * Superficies estructuradas de presentación y mensajes de retroalimentación (`Tarjeta`, `Alerta`).
 */

import type { ComponentProps, ReactNode } from 'react'
import { cn } from './cn'

export function Tarjeta({ className, interactiva = false, ...props }: ComponentProps<'section'> & { interactiva?: boolean }) {
  return (
    <section
      className={cn(
        'animar-entrada rounded-tarjeta border border-borde bg-superficie p-6 sombra-tarjeta',
        interactiva && 'tarjeta-interactiva',
        className,
      )}
      {...props}
    />
  )
}

/** Cabecera arquitectónica unificada para páginas del Panel Administrativo y Portal de Clientes. */
export function EncabezadoSeccion({
  etiqueta,
  titulo,
  subtitulo,
  acciones,
  className,
  children,
}: {
  etiqueta?: ReactNode
  titulo: ReactNode
  subtitulo?: ReactNode
  acciones?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <section
      className={cn(
        'animar-entrada degradado-oscuro sombra-elevada relative isolate overflow-hidden rounded-tarjeta p-6 text-sobre-marca sm:p-8',
        className,
      )}
    >
      <div aria-hidden="true" className="textura-topografica-clara pointer-events-none absolute inset-0 -z-10" />
      <img src="/marca/corona.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-6 -bottom-8 -z-10 h-40 w-auto opacity-[0.07]" />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          {etiqueta ? (
            <p className="text-xs font-semibold text-acento">{etiqueta}</p>
          ) : null}
          <h1 className="titulo-seccion text-2xl text-sobre-marca sm:text-3xl">{titulo}</h1>
          {subtitulo ? <p className="texto-cuerpo max-w-3xl text-sm text-sobre-marca/80">{subtitulo}</p> : null}
        </div>
        {acciones ? <div className="flex shrink-0 flex-wrap items-center gap-2">{acciones}</div> : null}
      </div>
      {children ? <div className="mt-4 border-t border-sobre-marca/15 pt-4">{children}</div> : null}
    </section>
  )
}

const tonos = {
  error: 'border-peligro/30 bg-peligro-fondo text-peligro',
  exito: 'border-exito/30 bg-exito-fondo text-exito',
  aviso: 'border-acento/40 bg-aviso-fondo text-texto',
} as const

export function Alerta({ tono = 'error', className, children, ...props }: ComponentProps<'div'> & { tono?: keyof typeof tonos }) {
  return (
    <div
      role={tono === 'error' ? 'alert' : 'status'}
      aria-atomic="true"
      className={cn('animar-entrada flex items-start gap-2.5 rounded-control border px-3.5 py-2.5 text-sm', tonos[tono], className)}
      {...props}
    >
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="mt-0.5 size-4 shrink-0">
        {tono === 'exito' ? (
          <>
            <circle cx="8" cy="8" r="6.25" className="stroke-current" strokeWidth="1.4" />
            <path d="M5.5 8.2L7.2 9.9L10.7 6.3" className="stroke-current" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : tono === 'aviso' ? (
          <>
            <path d="M8 2.2L14 13.2H2L8 2.2Z" className="stroke-aviso" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M8 6.4V9.4M8 11.4V11.5" className="stroke-aviso" strokeWidth="1.5" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="8" cy="8" r="6.25" className="stroke-current" strokeWidth="1.4" />
            <path d="M8 4.8V8.4M8 10.9V11" className="stroke-current" strokeWidth="1.5" strokeLinecap="round" />
          </>
        )}
      </svg>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Insignia({
  tono = 'neutro',
  punto = false,
  className,
  children,
  ...props
}: ComponentProps<'span'> & { tono?: 'neutro' | 'exito' | 'peligro' | 'aviso' | 'marca' | 'info'; punto?: boolean }) {
  const clases = {
    neutro: 'bg-superficie-tenue text-tenue border-borde',
    info: 'bg-cielo-suave text-cielo-texto border-cielo/40',
    exito: 'bg-exito-fondo text-exito border-exito/30',
    peligro: 'bg-peligro-fondo text-peligro border-peligro/30',
    aviso: 'bg-aviso-fondo text-aviso border-aviso/30',
    marca: 'bg-marca-suave text-oscuro border-acento/60',
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-pastilla border px-2.5 py-0.5 text-xs font-medium', clases[tono], className)} {...props}>
      {punto ? <span className="size-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      {children}
    </span>
  )
}
