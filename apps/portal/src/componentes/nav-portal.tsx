'use client'
import {
  IconoCerrar,
  IconoMenu,
  ProgresoScroll,
  cn,
} from '@ruiz/ui'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'

export interface EnlaceNavPortal {
  href: string
  etiqueta: string
}

const DESCRIPCION_PORTAL: Record<string, string> = {
  '/': 'Inicio institucional, desarrollos destacados y asesoría',
  '/desarrollos': 'Catálogo arquitectónico y planos interactivos de lotes',
  '/nosotros': 'Trayectoria, filosofía territorial y respaldo OTRU',
  '/financiamiento': 'Simulador mensual, enganches y planes directos sin banco',
  '/noticias': 'Novedades de obra, infraestructura y lanzamientos',
  '/home': 'Resumen ejecutivo de saldos, cuotas y avance patrimonial',
  '/mis-lotes': 'Contratos digitales PDF, estatus y detalle de escrituración',
  '/mis-pagos': 'Calendario exigible, pago seguro en línea y recibos PDF',
  '/privacidad': 'Resguardo LFPDPPP, derechos ARCO y aviso vigente',
  '/soporte': 'Atención directa, seguimiento de tickets y contacto patrimonial',
  '/mi-perfil': 'Datos personales, beneficiarios, KYC y contraseña',
}

export function CabeceraPortalCliente({ children }: { children: ReactNode }) {
  const ruta = usePathname()
  const esVistaHero =
    ruta === '/' ||
    ruta === '/desarrollos' ||
    ruta.startsWith('/desarrollos/') ||
    ruta === '/nosotros' ||
    ruta === '/noticias' ||
    ruta === '/financiamiento'
  const [scrollAlto, setScrollAlto] = useState(false)

  useEffect(() => {
    const actualizar = () => setScrollAlto(window.scrollY >= 40)
    actualizar()
    window.addEventListener('scroll', actualizar, { passive: true })
    return () => window.removeEventListener('scroll', actualizar)
  }, [])

  return (
    <header
      className={cn(
        'z-40 w-full text-sobre-marca transition-all duration-200 ease-in-out',
        esVistaHero
          ? scrollAlto
            ? 'fixed inset-x-0 top-0 border-b border-sobre-marca/10 bg-oscuro shadow-md'
            : 'cabecera-hero-tya fixed inset-x-0 top-0'
          : 'sticky top-0 border-b border-sobre-marca/10 bg-oscuro shadow-sm',
      )}
    >
      {children}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5">
        <ProgresoScroll />
      </div>
    </header>
  )
}

export function NavPortal({ enlaces, enlacesMovil }: { enlaces: EnlaceNavPortal[]; enlacesMovil?: EnlaceNavPortal[] }) {
  const ruta = usePathname()
  const [abierto, setAbierto] = useState(false)
  const refBoton = useRef<HTMLButtonElement>(null)
  const itemsMovil = enlacesMovil ?? enlaces

  useEffect(() => {
    if (!abierto) return
    const alTecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setAbierto(false)
        if (typeof window !== 'undefined') {
          window.requestAnimationFrame(() => refBoton.current?.focus())
        }
      }
    }
    window.addEventListener('keydown', alTecla)
    return () => window.removeEventListener('keydown', alTecla)
  }, [abierto])

  const esActivo = (href: string) => (href === '/' ? ruta === '/' : ruta === href || ruta.startsWith(`${href}/`))

  return (
    <>
      <nav aria-label="Navegación principal" className="hidden items-center gap-2.5 lg:flex xl:gap-5">
        {enlaces.map((e) => {
          const activo = esActivo(e.href)
          return (
            <Link
              key={e.href}
              href={e.href}
              aria-current={activo ? 'page' : undefined}
              title={DESCRIPCION_PORTAL[e.href]}
              className={cn(
                'enlace-menu-sereno py-1.5 text-xs whitespace-nowrap xl:text-sm',
                activo ? 'font-semibold text-acento' : 'font-normal text-sobre-marca hover:text-acento',
              )}
            >
              {e.etiqueta}
            </Link>
          )
        })}
      </nav>

      <button
        ref={refBoton}
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls="menu-movil-portal"
        aria-label={abierto ? 'Cerrar menú' : 'Abrir menú'}
        className="boton-animado inline-flex size-9 cursor-pointer items-center justify-center rounded-none border border-sobre-marca/30 bg-oscuro/70 text-sobre-marca hover:border-acento hover:text-acento lg:hidden"
      >
        {abierto ? <IconoCerrar className="size-4.5" /> : <IconoMenu className="size-4.5" />}
      </button>

      {abierto ? (
        <div
          id="menu-movil-portal"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación"
          className="animar-entrada pleca-arquitectonica fixed inset-x-0 top-16 z-30 border-b border-sobre-marca/15 bg-oscuro px-4 py-4 shadow-xl lg:hidden"
        >
          <nav aria-label="Navegación móvil" className="grid gap-1.5">
            {itemsMovil.map((e) => {
              const activo = esActivo(e.href)
              const descripcion = DESCRIPCION_PORTAL[e.href]
              return (
                <Link
                  key={e.href}
                  href={e.href}
                  onClick={() => setAbierto(false)}
                  aria-current={activo ? 'page' : undefined}
                  className={cn(
                    'border-l-2 px-3 py-2.5 text-sm transition-colors',
                    activo
                      ? 'border-acento bg-oscuro-suave font-semibold text-acento'
                      : 'border-transparent font-light text-sobre-marca hover:border-acento/60 hover:bg-oscuro-suave/60 hover:text-acento',
                  )}
                >
                  <span className="block">{e.etiqueta}</span>
                  {descripcion ? (
                    <span className="mt-0.5 block text-[11px] font-normal text-sobre-marca/65">{descripcion}</span>
                  ) : null}
                </Link>
              )
            })}
          </nav>
          <p className="mt-3 border-t border-sobre-marca/15 pt-3 text-[11px] tracking-wide text-sobre-marca/70">
            Cifrado AES-256-GCM · Cobranza Quentli · Trazabilidad LFPDPPP
          </p>
        </div>
      ) : null}
    </>
  )
}

/** Enlace de perfil en cabecera con estado activo reactivo en cliente cuando la ruta es `/mi-perfil`. */
export function EnlacePerfilPortal({ nombre, iniciales }: { nombre: string; iniciales: string }) {
  const ruta = usePathname()
  const activo = ruta === '/mi-perfil' || ruta.startsWith('/mi-perfil/')
  return (
    <Link
      href="/mi-perfil"
      aria-current={activo ? 'page' : undefined}
      title="Mi perfil, beneficiarios y documentos"
      className={cn(
        'hidden items-center gap-2 border py-1 pr-2.5 pl-1 transition-colors hover:border-acento sm:inline-flex',
        activo ? 'border-acento bg-oscuro-suave text-acento' : 'border-sobre-marca/25 bg-oscuro-suave/80',
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-6 items-center justify-center bg-acento text-[11px] font-semibold text-oscuro"
      >
        {iniciales}
      </span>
      <span className="max-w-24 truncate text-xs font-medium text-sobre-marca xl:max-w-36">{nombre}</span>
    </Link>
  )
}
