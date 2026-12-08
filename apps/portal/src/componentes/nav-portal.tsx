'use client'
import { IconoCerrar, IconoFlecha, IconoMenu, ProgresoScroll, cn } from '@ruiz/ui'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'

export interface EnlaceNavPortal {
  href: string
  etiqueta: string
}

/** Descripciones en lenguaje claro: qué encuentra la persona en cada sección. */
const DESCRIPCION_PORTAL: Record<string, string> = {
  '/': 'Inicio, desarrollos y asesoría',
  '/desarrollos': 'Planos interactivos y disponibilidad por lote',
  '/nosotros': 'Quiénes somos y cómo acompañamos tu compra',
  '/financiamiento': 'Simula tu plan directo de pagos',
  '/noticias': 'Avances de obra y novedades',
  '/home': 'Tu saldo, próximas cuotas y avance',
  '/mis-lotes': 'Tus lotes, contratos y documentos',
  '/mis-pagos': 'Calendario, pago en línea y recibos',
  '/privacidad': 'Tus datos personales y derechos ARCO',
  '/soporte': 'Escríbenos o da seguimiento a tu solicitud',
  '/mi-perfil': 'Datos de contacto, beneficiarios y contraseña',
}

/** Rutas con fotografía de portada a sangre: la cabecera empieza transparente sobre ella. */
function tienePortada(ruta: string): boolean {
  return (
    ruta === '/' ||
    ruta === '/desarrollos' ||
    ruta.startsWith('/desarrollos/') ||
    ruta === '/nosotros' ||
    ruta === '/noticias' ||
    ruta === '/financiamiento'
  )
}

/**
 * Cabecera translúcida. Sobre la portada fotográfica es transparente; en cuanto el contenido pasa
 * por debajo se materializa (blur + velo verde institucional). El cambio lo detecta un centinela
 * con IntersectionObserver, sin listeners de scroll.
 */
export function CabeceraPortalCliente({ children }: { children: ReactNode }) {
  const ruta = usePathname()
  const conPortada = tienePortada(ruta)
  const centinela = useRef<HTMLDivElement>(null)
  const [enCima, setEnCima] = useState(true)

  useEffect(() => {
    const el = centinela.current
    if (!el) return
    const observer = new IntersectionObserver(([entrada]) => setEnCima(Boolean(entrada?.isIntersecting)), {
      threshold: 0,
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <div ref={centinela} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-12" />
      <header
        data-sobre-portada={conPortada && enCima ? 'true' : 'false'}
        className={cn('cabecera-material inset-x-0 top-0 z-40 w-full text-sobre-marca', conPortada ? 'fixed' : 'sticky')}
      >
        {conPortada && enCima ? <div aria-hidden="true" className="velo-portada pointer-events-none absolute inset-x-0 top-0 -z-10 h-32" /> : null}
        {children}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
          <ProgresoScroll />
        </div>
      </header>
    </>
  )
}

export function NavPortal({ enlaces, enlacesMovil }: { enlaces: EnlaceNavPortal[]; enlacesMovil?: EnlaceNavPortal[] }) {
  const ruta = usePathname()
  const [abierto, setAbierto] = useState(false)
  const refBoton = useRef<HTMLButtonElement>(null)
  const itemsMovil = enlacesMovil ?? enlaces

  // Cerrar al navegar.
  useEffect(() => {
    setAbierto(false)
  }, [ruta])

  useEffect(() => {
    if (!abierto) return
    const alTecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setAbierto(false)
        window.requestAnimationFrame(() => refBoton.current?.focus())
      }
    }
    window.addEventListener('keydown', alTecla)
    return () => window.removeEventListener('keydown', alTecla)
  }, [abierto])

  const esActivo = (href: string) => (href === '/' ? ruta === '/' : ruta === href || ruta.startsWith(`${href}/`))

  return (
    <>
      <nav aria-label="Navegación principal" className="hidden items-center gap-7 lg:flex xl:gap-9">
        {enlaces.map((e) => {
          const activo = esActivo(e.href)
          return (
            <Link
              key={e.href}
              href={e.href}
              aria-current={activo ? 'page' : undefined}
              title={DESCRIPCION_PORTAL[e.href]}
              className={cn(
                'enlace-menu-sereno py-1 text-[13px] whitespace-nowrap xl:text-sm',
                activo ? 'font-semibold text-sobre-marca' : 'font-medium text-sobre-marca/80 hover:text-sobre-marca',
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
        className="boton-animado inline-flex size-10 cursor-pointer items-center justify-center rounded-pastilla border border-sobre-marca/30 text-sobre-marca hover:border-sobre-marca lg:hidden"
      >
        {abierto ? <IconoCerrar className="size-4.5" /> : <IconoMenu className="size-4.5" />}
      </button>

      {abierto ? (
        <div
          id="menu-movil-portal"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación"
          className="animar-entrada glass-oscuro fixed inset-x-3 top-[4.75rem] z-30 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-tarjeta p-3 lg:hidden"
        >
          <nav aria-label="Navegación móvil" className="grid gap-1">
            {itemsMovil.map((e) => {
              const activo = esActivo(e.href)
              const descripcion = DESCRIPCION_PORTAL[e.href.split('#')[0] ?? e.href]
              return (
                <Link
                  key={e.href}
                  href={e.href}
                  onClick={() => setAbierto(false)}
                  aria-current={activo ? 'page' : undefined}
                  className={cn(
                    'boton-animado flex items-center justify-between gap-3 rounded-control px-3.5 py-3 text-sm',
                    activo ? 'bg-sobre-marca/12 font-semibold text-sobre-marca' : 'font-medium text-sobre-marca/90 hover:bg-sobre-marca/8',
                  )}
                >
                  <span className="grid gap-0.5">
                    <span>{e.etiqueta}</span>
                    {descripcion ? <span className="text-xs font-normal text-sobre-marca/65">{descripcion}</span> : null}
                  </span>
                  {activo ? <span aria-hidden="true" className="h-5 w-1 rounded-full bg-acento" /> : null}
                </Link>
              )
            })}
          </nav>
        </div>
      ) : null}
    </>
  )
}

/** Acceso a perfil en cabecera, activo cuando la ruta es `/mi-perfil`. */
export function EnlacePerfilPortal({ nombre, iniciales }: { nombre: string; iniciales: string }) {
  const ruta = usePathname()
  const activo = ruta === '/mi-perfil' || ruta.startsWith('/mi-perfil/')
  return (
    <Link
      href="/mi-perfil"
      aria-current={activo ? 'page' : undefined}
      title="Mi perfil, beneficiarios y documentos"
      className={cn(
        'boton-animado hidden items-center gap-2 rounded-pastilla border p-1 sm:inline-flex xl:pr-3',
        activo ? 'border-acento bg-sobre-marca/10' : 'border-sobre-marca/25 hover:border-sobre-marca/60',
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-7 items-center justify-center rounded-full bg-acento text-[11px] font-semibold text-texto"
      >
        {iniciales}
      </span>
      <span className="hidden max-w-36 truncate text-xs font-medium text-sobre-marca xl:inline">{nombre}</span>
      <span className="sr-only xl:hidden">{nombre}</span>
    </Link>
  )
}

/** CTA de acceso al portal para visitantes. */
export function BotonAccesoPortal() {
  const ruta = usePathname()
  // En la propia pantalla de acceso el botón sería redundante.
  if (ruta === '/login') return null
  return (
    <Link href="/login" className="boton-primario h-10 px-4 text-[13px] sm:px-5">
      <span>Iniciar sesión</span>
      <IconoFlecha className="flecha-cta hidden size-3.5 sm:block" />
    </Link>
  )
}
