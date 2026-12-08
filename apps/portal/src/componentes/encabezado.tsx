import { IsotipoRuiz } from '@ruiz/ui'
import Link from 'next/link'
import { actorCliente } from '@/servidor/auth'
import { BotonAccesoPortal, CabeceraPortalCliente, type EnlaceNavPortal, EnlacePerfilPortal, NavPortal } from './nav-portal'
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
      { href: '/mis-pagos', etiqueta: 'Mis pagos' },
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
      { href: '/desarrollos', etiqueta: 'Desarrollos' },
      { href: '/home', etiqueta: 'Resumen' },
      { href: '/mis-lotes', etiqueta: 'Mis lotes' },
      { href: '/mis-lotes#mis-contratos', etiqueta: 'Mis contratos' },
      { href: '/mis-pagos', etiqueta: 'Mis pagos' },
      { href: '/privacidad', etiqueta: 'Privacidad' },
      { href: '/soporte', etiqueta: 'Soporte' },
      { href: '/mi-perfil', etiqueta: 'Mi perfil y documentos' },
    ]
    : enlaces

  return (
    <CabeceraPortalCliente>
      <div className="mx-auto flex h-[4.5rem] max-w-7xl items-center gap-3 px-4 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-8 lg:px-8">
        <Link href="/" aria-label="Ruiz Inmobiliaria, ir al inicio" className="boton-animado shrink-0 justify-self-start rounded-control">
          {/* Solo el monograma, 10% más grande que el isotipo base (h-11 → 48.4px). */}
          <IsotipoRuiz claro className="h-[3.025rem]" />
        </Link>

        <div className="order-last flex items-center lg:order-none lg:justify-self-center">
          <NavPortal enlaces={enlaces} enlacesMovil={enlacesMovil} />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2 text-sm lg:ml-0 lg:justify-self-end">
          {autenticado ? (
            <>
              <EnlacePerfilPortal nombre={sesion.nombre} iniciales={inicialesDe(sesion.nombre)} />
              <BotonSalir />
            </>
          ) : (
            <BotonAccesoPortal />
          )}
        </div>
      </div>
    </CabeceraPortalCliente>
  )
}
