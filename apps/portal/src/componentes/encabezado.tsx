import { IconoFlecha, IsotipoRuiz, LogotipoRuiz } from '@ruiz/ui'
import Link from 'next/link'
import { actorCliente } from '@/servidor/auth'
import { CabeceraPortalCliente, type EnlaceNavPortal, EnlacePerfilPortal, NavPortal } from './nav-portal'
import { BotonSalir } from './salir'

function inicialesDe(nombre: string): string {
  return nombre
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

export async function EncabezadoPortal() {
  const sesion = await actorCliente()
  const autenticado = sesion.estado === 'ok'

  const enlaces: EnlaceNavPortal[] = autenticado
    ? [
      { href: '/desarrollos', etiqueta: 'Desarrollos' },
      { href: '/home', etiqueta: 'Resumen' },
      { href: '/mis-lotes', etiqueta: 'Mis lotes' },
      { href: '/mis-lotes#mis-contratos', etiqueta: 'Mis contratos' },
      { href: '/mis-pagos', etiqueta: 'Mis pagos' },
      { href: '/privacidad', etiqueta: 'Privacidad' },
      { href: '/soporte', etiqueta: 'Soporte' },
    ]
    : [
      { href: '/desarrollos', etiqueta: 'Desarrollos' },
      { href: '/nosotros', etiqueta: 'Conoce Ruiz' },
      { href: '/financiamiento', etiqueta: 'Financiamiento' },
      { href: '/noticias', etiqueta: 'Noticias' },
      { href: '/soporte', etiqueta: 'Contacto' },
    ]

  const enlacesMovil: EnlaceNavPortal[] = autenticado
    ? [
      { href: '/', etiqueta: 'Inicio' },
      ...enlaces,
      { href: '/mi-perfil', etiqueta: 'Mi perfil y documentos' },
    ]
    : enlaces

  return (
    <CabeceraPortalCliente>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
        <Link href="/" aria-label="Ruiz Inmobiliaria, ir al inicio" className="shrink-0 transition-opacity hover:opacity-85">
          {/* En celular solo el monograma: con el nombre completo el botón de sesión se salía de la pantalla. */}
          <IsotipoRuiz claro className="sm:hidden" />
          <LogotipoRuiz subtitulo="Patrimonio inmobiliario" claro className="hidden sm:inline-flex" />
        </Link>

        <div className="flex items-center gap-3 lg:min-w-0 lg:flex-1 lg:justify-center">
          <NavPortal enlaces={enlaces} enlacesMovil={enlacesMovil} />
        </div>

        <div className="flex shrink-0 items-center gap-2 text-sm">
          {autenticado ? (
            <>
              <EnlacePerfilPortal nombre={sesion.nombre} iniciales={inicialesDe(sesion.nombre)} />
              <BotonSalir />
            </>
          ) : (
            <Link
              href="/login"
              className="boton-animado inline-flex items-center gap-1.5 rounded-control bg-acento px-4 py-2 text-xs font-semibold tracking-wide text-oscuro hover:bg-sobre-marca"
            >
              <span>Iniciar sesión</span>
              <IconoFlecha className="hidden size-3.5 sm:block" />
            </Link>
          )}
        </div>
      </div>
    </CabeceraPortalCliente>
  )
}
