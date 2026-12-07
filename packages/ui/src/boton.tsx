'use client'

/**
 * @module @ruiz/ui/boton
 * Botón arquitectónico institucional con variantes (`primario`, `secundario`, `peligro`, `texto`),
 * estado de carga accesible y compatibilidad con CSP estricta.
 */

import { type VariantProps, cva } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from './cn'

const estilos = cva(
  'boton-animado inline-flex cursor-pointer items-center justify-center gap-2 rounded-none font-semibold tracking-wide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca disabled:pointer-events-none disabled:opacity-60',
  {
    variants: {
      variante: {
        // Dorado corona con texto carbón (contraste AA); al pasar el cursor, dorado oscuro con texto blanco.
        primario: 'bg-acento font-semibold text-oscuro shadow-xs hover:bg-marca-fuerte hover:text-sobre-marca hover:shadow-sm',
        secundario: 'border border-texto/25 bg-superficie text-texto hover:border-texto hover:bg-superficie-tenue',
        peligro: 'border border-peligro/40 bg-superficie text-peligro hover:bg-peligro-fondo',
        texto: 'text-editorial underline-offset-4 hover:text-marca-fuerte hover:underline',
      },
      tamano: { normal: 'h-10 px-5 text-sm', chico: 'h-8 px-3.5 text-xs sm:text-sm' },
    },
    defaultVariants: { variante: 'primario', tamano: 'normal' },
  },
)

export type PropsBoton = ComponentProps<'button'> &
  VariantProps<typeof estilos> & {
    cargando?: boolean
  }

export function Boton({ className, variante, tamano, type = 'button', cargando = false, disabled, children, ...props }: PropsBoton) {
  return (
    <button
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={cn(estilos({ variante, tamano }), className)}
      {...props}
    >
      {cargando ? (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4 animate-spin">
          <circle cx="12" cy="12" r="9" className="stroke-current/25" strokeWidth="3" />
          <path d="M21 12a9 9 0 0 0-9-9" className="stroke-current" strokeWidth="3" strokeLinecap="round" />
        </svg>
      ) : null}
      {children}
    </button>
  )
}
