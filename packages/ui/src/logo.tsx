'use client'

/**
 * @module @ruiz/ui/logo
 * Identidad gráfica institucional: el monograma "RI" con corona de ruizinmobiliaria.com.
 * Los SVG viven en `public/marca/` de cada app (mismo origen, compatible con la CSP `img-src 'self'`).
 */

import { cn } from './cn'

/** Rutas públicas de la marca. Cada app las sirve desde `public/marca/`. */
export const MARCA = {
  monogramaClaro: '/marca/ri-corona-claro.svg',
  monogramaOscuro: '/marca/ri-corona-oscuro.svg',
  enmarcadoClaro: '/marca/ri-enmarcado-claro.svg',
  enmarcadoOscuro: '/marca/ri-enmarcado-oscuro.svg',
  corona: '/marca/corona.svg',
} as const

/** Monograma "RI" con corona dorada. `claro` = letras blancas, para fondos oscuros. */
export function IsotipoRuiz({ className, claro = false }: { className?: string; claro?: boolean }) {
  return (
    <img
      src={claro ? MARCA.monogramaClaro : MARCA.monogramaOscuro}
      alt=""
      aria-hidden="true"
      width={60}
      height={100}
      className={cn('h-11 w-auto shrink-0 object-contain', className)}
    />
  )
}

/** Logotipo enmarcado "RI · RUIZ INMOBILIARIA" (pie de página y portadas). */
export function LogoEnmarcadoRuiz({ className, claro = false }: { className?: string; claro?: boolean }) {
  return (
    <img
      src={claro ? MARCA.enmarcadoClaro : MARCA.enmarcadoOscuro}
      alt="Ruiz Inmobiliaria"
      width={94}
      height={181}
      className={cn('h-36 w-auto object-contain', className)}
    />
  )
}

export function LogotipoRuiz({ subtitulo, claro = false, className }: { subtitulo?: string; claro?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <IsotipoRuiz claro={claro} />
      <span className="grid leading-tight">
        <span className={cn('text-sm font-semibold tracking-[0.12em] uppercase', claro ? 'text-sobre-marca' : 'text-texto')}>
          Ruiz Inmobiliaria
        </span>
        {subtitulo ? (
          <span className={cn('text-[10px] font-medium tracking-[0.18em] uppercase', claro ? 'text-acento' : 'text-tenue')}>{subtitulo}</span>
        ) : null}
      </span>
    </span>
  )
}

export function SelloSeguridad({ texto = 'Operación cifrada y auditable', className }: { texto?: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-pastilla border border-naturaleza/50 bg-naturaleza-suave px-2.5 py-1 text-xs font-medium text-botanico',
        className,
      )}
    >
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="size-3.5 shrink-0">
        <path
          d="M8 1.5L13 3.5V7.5C13 10.9 10.9 13.7 8 14.5C5.1 13.7 3 10.9 3 7.5V3.5L8 1.5Z"
          className="stroke-current"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M5.8 8.1L7.3 9.6L10.3 6.5" className="stroke-current" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{texto}</span>
    </span>
  )
}
