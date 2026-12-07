'use client'
import {
  IconoBancos,
  IconoBitacora,
  IconoBrillo,
  IconoCargos,
  IconoCerrar,
  IconoClientes,
  IconoContrato,
  IconoConvenios,
  IconoDesarrollos,
  IconoEscudo,
  IconoFlecha,
  IconoInicio,
  IconoLotes,
  IconoLupa,
  IconoMenu,
  IconoPagos,
  IconoSoporte,
  IconoUsuarios,
  IconoVendedores,
  IconoVentas,
  LogotipoRuiz,
  cn,
} from '@ruiz/ui'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type ComponentType, type ReactNode, useEffect, useRef, useState } from 'react'

export interface EnlaceSidebar {
  href: string
  etiqueta: string
  grupo: 'Operación' | 'Tesorería' | 'Gobierno'
}

export const DESCRIPCION_RUTA: Record<string, string> = {
  '/': 'Resumen ejecutivo, alertas operativas y directorio de módulos',
  '/desarrollos': 'Fraccionamientos, planos interactivos y disponibilidad comercial',
  '/lotes': 'Inventario parcelario, precios vigentes, bloqueos e importación CSV',
  '/clientes': 'Expedientes patrimoniales, KYC e invitaciones al portal',
  '/cotizador': 'Cotizador formal, cartera de clientes cotizados y folios PDF',
  '/ventas-externas': 'Alta guiada de apartados para asesores y canales externos',
  '/ventas': 'Apartados vigentes, enganches, liquidaciones y corridas financieras',
  '/contratos': 'Plantillas legales, emisión y descarga de contratos PDF',
  '/prospectos': 'Embudo comercial, seguimiento CRM y conversión a cliente',
  '/soporte': 'Mesa de atención, solicitudes de clientes y escalamiento',
  '/pagos': 'Registro de caja, conciliación Quentli y recibos cifrados',
  '/convenios': 'Reestructuras autorizadas, planes de pago y prórrogas',
  '/cuentas-bancarias': 'Cuentas SPEI beneficiarias y vigencia bancaria',
  '/cargos-extra': 'Cargos adicionales, intereses y ajustes en contrato',
  '/privacidad': 'Solicitudes ARCO, resguardo LFPDPPP y trazabilidad legal',
  '/integridad': 'Verificación de cadena criptográfica, respaldos e integridad',
  '/bitacora': 'Registro cronológico inmutable de eventos sensibles',
  '/usuarios': 'Personal interno, permisos RBAC y autenticación de doble factor',
  '/mi-cuenta': 'Seguridad personal, rotación de contraseña y TOTP 2FA',
}

function esRutaActiva(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)
}

export function BarraContextualAdmin({ enlaces }: { enlaces: EnlaceSidebar[] }) {
  const pathname = usePathname()
  const [mapaAbierto, setMapaAbierto] = useState(false)
  const [consulta, setConsulta] = useState('')
  const refBusqueda = useRef<HTMLInputElement>(null)
  const refBotonMapa = useRef<HTMLButtonElement>(null)
  const refDialogoMapa = useRef<HTMLDivElement>(null)

  const cerrarMapa = () => {
    setMapaAbierto(false)
    setConsulta('')
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => refBotonMapa.current?.focus())
    }
  }

  useEffect(() => {
    if (!mapaAbierto) return
    refBusqueda.current?.focus()
    const alTecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        cerrarMapa()
        return
      }
      if (ev.key === 'Tab' && refDialogoMapa.current) {
        const enfocables = Array.from(
          refDialogoMapa.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        )
        if (enfocables.length === 0) return
        const primero = enfocables[0]
        const ultimo = enfocables[enfocables.length - 1]
        if (!primero || !ultimo) return
        if (ev.shiftKey && document.activeElement === primero) {
          ev.preventDefault()
          ultimo.focus()
        } else if (!ev.shiftKey && document.activeElement === ultimo) {
          ev.preventDefault()
          primero.focus()
        }
      }
    }
    window.addEventListener('keydown', alTecla)
    return () => window.removeEventListener('keydown', alTecla)
  }, [mapaAbierto])

  const enlaceActivo = enlaces.find((e) => esRutaActiva(pathname, e.href)) ?? enlaces[0]
  const descripcionActiva = enlaceActivo ? DESCRIPCION_RUTA[enlaceActivo.href] : undefined
  const termino = consulta.trim().toLowerCase()
  const enlacesFiltrados = termino
    ? enlaces.filter((e) => {
        const desc = DESCRIPCION_RUTA[e.href] ?? ''
        return `${e.etiqueta} ${e.grupo} ${desc}`.toLowerCase().includes(termino)
      })
    : enlaces

  const gruposFiltrados = (['Operación', 'Tesorería', 'Gobierno'] as const)
    .map((g) => ({ nombre: g, items: enlacesFiltrados.filter((e) => e.grupo === g) }))
    .filter((g) => g.items.length > 0)

  return (
    <>
      <div className="flex min-w-0 items-center gap-3">
        {enlaceActivo ? (
          <div className="flex min-w-0 items-center gap-2.5 text-xs">
            <span className="shrink-0 border border-acento/35 bg-oscuro-suave px-2 py-0.5 text-[10px] font-semibold tracking-wider text-acento uppercase">
              {enlaceActivo.grupo}
            </span>
            {/* Se recorta en anchos de tableta en vez de quedar debajo del botón "Mapa de funciones". */}
            <span className="min-w-0 truncate font-semibold text-sobre-marca">{enlaceActivo.etiqueta}</span>
            {descripcionActiva ? (
              <span className="hidden truncate text-sobre-marca/65 xl:inline">· {descripcionActiva}</span>
            ) : null}
          </div>
        ) : (
          <p className="text-xs font-medium text-sobre-marca/90">OTRU ASOCIADOS S.A. DE C.V. · Consola operativa y financiera</p>
        )}

        <button
          ref={refBotonMapa}
          type="button"
          onClick={() => setMapaAbierto(true)}
          aria-expanded={mapaAbierto}
          className="boton-animado inline-flex shrink-0 cursor-pointer items-center gap-1.5 border border-sobre-marca/25 bg-oscuro-suave px-2.5 py-1 text-xs font-medium text-sobre-marca/90 transition-colors hover:border-acento hover:text-acento"
        >
          <IconoLupa className="size-3.5 text-acento" />
          <span>Mapa de funciones</span>
        </button>
      </div>

      {mapaAbierto ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mapa de funciones del panel administrativo"
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-16 pb-8"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label="Cerrar mapa de funciones"
            onClick={cerrarMapa}
            className="fixed inset-0 cursor-default bg-oscuro/70 backdrop-blur-[2px]"
          />
          <div
            ref={refDialogoMapa}
            className="animar-entrada sombra-elevada relative z-10 grid max-h-[82vh] w-full max-w-4xl gap-5 overflow-y-auto border border-borde bg-superficie p-6 text-texto"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-borde pb-4">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-botanico uppercase">
                  <IconoBrillo className="size-3.5" />
                  <span>Navegación por bloques</span>
                </p>
                <h2 className="mt-1 text-lg font-bold tracking-tight uppercase">Mapa de funciones y módulos</h2>
                <p className="mt-0.5 text-xs text-tenue">
                  Solo se muestran los módulos habilitados para tu rol actual.
                </p>
              </div>
              <button
                type="button"
                onClick={cerrarMapa}
                aria-label="Cerrar mapa de funciones"
                className="boton-animado inline-flex cursor-pointer items-center gap-1.5 border border-borde bg-fondo px-3 py-1.5 text-xs font-medium text-texto hover:border-marca/50"
              >
                <IconoCerrar className="size-3.5" />
                <span>Cerrar (Esc)</span>
              </button>
            </div>

            <div className="relative">
              <IconoLupa className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tenue" />
              <input
                ref={refBusqueda}
                type="search"
                value={consulta}
                onChange={(ev) => setConsulta(ev.target.value)}
                placeholder="Buscar módulo, función o área (ej. cotizador, pagos, integridad)..."
                aria-label="Filtrar módulos del mapa de funciones"
                className="w-full border border-borde bg-fondo py-2.5 pr-3 pl-9 text-sm text-texto placeholder:text-tenue focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
              />
            </div>

            {gruposFiltrados.length === 0 ? (
              <p aria-live="polite" className="border border-borde bg-fondo p-6 text-center text-sm text-tenue">
                No hay módulos habilitados que coincidan con “{consulta}”.
              </p>
            ) : (
              <div className="grid gap-5 md:grid-cols-3">
                {gruposFiltrados.map((g) => (
                  <div key={g.nombre} className="grid content-start gap-2.5">
                    <div className="flex items-center justify-between border-b border-borde pb-1.5">
                      <span className="text-xs font-bold tracking-wider text-botanico uppercase">{g.nombre}</span>
                      <span className="text-[11px] text-tenue">{g.items.length}</span>
                    </div>
                    <div className="grid gap-2">
                      {g.items.map((item) => {
                        const Icono = ICONOS_RUTA[item.href] ?? IconoInicio
                        const activo = esRutaActiva(pathname, item.href)
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={cerrarMapa}
                            aria-current={activo ? 'page' : undefined}
                            className={cn(
                              'tarjeta-funcion group flex items-start gap-2.5 border p-2.5 text-left',
                              activo
                                ? 'border-marca/50 bg-marca-suave/50'
                                : 'border-borde bg-fondo hover:bg-superficie',
                            )}
                          >
                            <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center bg-oscuro text-acento">
                              <Icono className="size-3.5" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-1 text-xs font-semibold text-texto">
                                <span className="truncate">{item.etiqueta}</span>
                                <IconoFlecha className="tarjeta-funcion-indicador size-3 shrink-0 text-tenue group-hover:text-marca" />
                              </span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-tenue">
                                {DESCRIPCION_RUTA[item.href]}
                              </span>
                            </span>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}

const ICONOS_RUTA: Record<string, ComponentType<{ className?: string }>> = {
  '/': IconoInicio,
  '/desarrollos': IconoDesarrollos,
  '/lotes': IconoLotes,
  '/clientes': IconoClientes,
  '/cotizador': IconoVendedores,
  '/ventas-externas': IconoVendedores,
  '/ventas': IconoVentas,
  '/contratos': IconoContrato,
  '/prospectos': IconoVendedores,
  '/soporte': IconoSoporte,
  '/pagos': IconoPagos,
  '/convenios': IconoConvenios,
  '/cuentas-bancarias': IconoBancos,
  '/cargos-extra': IconoCargos,
  '/privacidad': IconoEscudo,
  '/integridad': IconoEscudo,
  '/bitacora': IconoBitacora,
  '/usuarios': IconoUsuarios,
  '/mi-cuenta': IconoEscudo,
}

function inicialesDe(nombre: string): string {
  return nombre
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

export function SidebarPanel({
  enlaces,
  nombre,
  etiquetaRol,
  botonSalir,
}: {
  enlaces: EnlaceSidebar[]
  nombre: string
  etiquetaRol: string
  botonSalir: ReactNode
}) {
  const pathname = usePathname()
  const [menuMovil, setMenuMovil] = useState(false)
  const refBotonMovil = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuMovil) return
    const alTecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setMenuMovil(false)
        if (typeof window !== 'undefined') {
          window.requestAnimationFrame(() => refBotonMovil.current?.focus())
        }
      }
    }
    window.addEventListener('keydown', alTecla)
    return () => window.removeEventListener('keydown', alTecla)
  }, [menuMovil])

  const grupos = (['Operación', 'Tesorería', 'Gobierno'] as const)
    .map((g) => ({ nombre: g, items: enlaces.filter((e) => e.grupo === g) }))
    .filter((g) => g.items.length > 0)

  const listaGrupos = (alNavegar?: () => void, conDescripcion = false) => (
    <nav className="grid gap-5" aria-label="Navegación principal">
      {grupos.map((g) => (
        <div key={g.nombre} className="grid gap-1">
          <p className="border-b border-sobre-marca/10 px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-acento uppercase">
            {g.nombre}
          </p>
          {g.items.map((item) => {
            const esActivo = esRutaActiva(pathname, item.href)
            const Icono = ICONOS_RUTA[item.href] ?? IconoInicio
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={alNavegar}
                aria-current={esActivo ? 'page' : undefined}
                title={DESCRIPCION_RUTA[item.href]}
                className={cn(
                  'boton-animado animar-lateral flex items-center gap-2.5 rounded-none border-l-2 px-2.5 py-2 text-sm',
                  esActivo
                    ? 'border-acento bg-superficie font-semibold text-texto shadow-xs'
                    : 'border-transparent text-sobre-marca/85 hover:bg-oscuro-suave hover:text-sobre-marca',
                )}
              >
                <Icono className={cn('size-4 shrink-0', esActivo ? 'text-texto' : 'text-acento')} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{item.etiqueta}</span>
                  {conDescripcion ? (
                    <span className={cn('block truncate text-[11px]', esActivo ? 'text-tenue' : 'text-sobre-marca/60')}>
                      {DESCRIPCION_RUTA[item.href]}
                    </span>
                  ) : null}
                </span>
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )

  return (
    <>
      {/* Cabecera móvil */}
      <header className="pleca-arquitectonica sticky top-0 z-20 flex h-16 items-center justify-between border-b border-oscuro-suave bg-oscuro px-4 text-sobre-marca md:hidden">
        <Link href="/" className="relative z-10 inline-flex items-center">
          <LogotipoRuiz subtitulo="Administración" claro />
        </Link>
        <button
          ref={refBotonMovil}
          type="button"
          onClick={() => setMenuMovil((v) => !v)}
          aria-expanded={menuMovil}
          aria-controls="menu-movil-admin"
          aria-label={menuMovil ? 'Cerrar menú' : 'Abrir menú'}
          className="boton-animado relative z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-none border border-sobre-marca/25 bg-oscuro-suave px-3 py-1.5 text-sm font-medium text-sobre-marca"
        >
          {menuMovil ? <IconoCerrar className="size-4" /> : <IconoMenu className="size-4" />}
          <span>{menuMovil ? 'Cerrar' : 'Menú'}</span>
        </button>
      </header>

      {menuMovil ? (
        <div
          id="menu-movil-admin"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación"
          className="animar-entrada relative border-b border-oscuro-suave bg-oscuro px-4 py-4 text-sobre-marca shadow-md md:hidden"
        >
          <div>
            {listaGrupos(() => setMenuMovil(false), true)}
            <div className="mt-4 flex items-center justify-between border-t border-sobre-marca/15 pt-3 text-sm">
              <Link
                href="/mi-cuenta"
                onClick={() => setMenuMovil(false)}
                aria-current={esRutaActiva(pathname, '/mi-cuenta') ? 'page' : undefined}
                className="font-medium text-sobre-marca underline-offset-4 hover:text-acento hover:underline"
              >
                {nombre} <span className="text-acento">· {etiquetaRol}</span>
              </Link>
              {botonSalir}
            </div>
          </div>
        </div>
      ) : null}

      {/* Sidebar fijo de escritorio carbón corporativo sólido */}
      <aside className="pleca-arquitectonica relative hidden w-64 shrink-0 flex-col justify-between border-r border-oscuro-suave bg-oscuro px-4 py-5 text-sobre-marca md:sticky md:top-0 md:flex md:h-dvh">
        <div className="grid gap-6 overflow-y-auto pr-1">
          <Link href="/" className="px-1 transition-opacity hover:opacity-90">
            <LogotipoRuiz subtitulo="Administración" claro />
          </Link>
          {listaGrupos()}
        </div>

        <div className="mt-4 grid gap-3 border-t border-sobre-marca/15 pt-4 text-sm">
          <Link
            href="/mi-cuenta"
            aria-current={esRutaActiva(pathname, '/mi-cuenta') ? 'page' : undefined}
            title="Mi cuenta y seguridad 2FA"
            className="flex items-center gap-2.5 rounded-none border border-sobre-marca/15 bg-oscuro-suave px-2.5 py-2 transition-colors hover:border-acento"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-xs bg-acento text-xs font-semibold text-oscuro"
            >
              {inicialesDe(nombre)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-sobre-marca">{nombre}</p>
              <p className="truncate text-xs text-acento">· {etiquetaRol}</p>
            </div>
          </Link>
          {botonSalir}
        </div>
      </aside>
    </>
  )
}
