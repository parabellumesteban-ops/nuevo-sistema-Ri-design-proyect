import type { ConfiguracionPublica } from '@ruiz/operaciones'
import { IconoFlecha, IconoSoporte, IconoUbicacion, LogoEnmarcadoRuiz } from '@ruiz/ui'
import Link from 'next/link'

// Afiliaciones mostradas en la página institucional (ruizinmobiliaria.com). Copias locales y
// optimizadas en public/marca/afiliaciones: la CSP solo permite imágenes del mismo origen.
const AFILIACIONES = [
  { src: '/marca/afiliaciones/contraloria-jalisco.png', alt: 'Contraloría del Estado de Jalisco', ancho: 440, alto: 158 },
  { src: '/marca/afiliaciones/camara-comercio-gdl.png', alt: 'Cámara de Comercio de Guadalajara', ancho: 420, alto: 160 },
  { src: '/marca/afiliaciones/pro-integridad.png', alt: 'Pro Integridad Empresas', ancho: 279, alto: 160 },
  { src: '/marca/afiliaciones/ampi.png', alt: 'AMPI México', ancho: 440, alto: 145 },
] as const

/** `tel:` con solo dígitos y prefijo de México cuando el número es local de 10 dígitos. */
function enlaceTelefono(telefono: string): string {
  const digitos = telefono.replace(/\D/g, '')
  return `tel:${digitos.length === 10 ? `+52${digitos}` : digitos}`
}

const EXPLORA = [
  { href: '/desarrollos', etiqueta: 'Desarrollos' },
  { href: '/financiamiento', etiqueta: 'Financiamiento' },
  { href: '/noticias', etiqueta: 'Noticias' },
] as const

const CLIENTES = [
  { href: '/login', etiqueta: 'Portal de clientes' },
  { href: '/mis-pagos', etiqueta: 'Mis pagos' },
  { href: '/mis-lotes', etiqueta: 'Mis lotes y contratos' },
  { href: '/soporte', etiqueta: 'Atención al cliente' },
] as const

export function PiePortal({ config }: { config?: ConfiguracionPublica }) {
  const domicilio = config?.contacto.domicilio ?? 'Calle Paseo Loma Norte #7806, Col. Loma Dorada, Tonalá, Jalisco.'
  const telefono = config?.contacto.telefonoPrincipal ?? '33 3502 1654'
  const nombreComercial = config?.identidad.nombreComercial ?? 'Ruiz Inmobiliaria'
  const razonSocial = config?.identidad.razonSocial ?? 'OTRU ASOCIADOS S.A. DE C.V.'
  const redes = config?.contacto.redesSociales ?? []

  return (
    <>
      <footer className="relative isolate overflow-hidden bg-profundo text-sobre-marca">
        <div aria-hidden="true" className="textura-topografica-clara pointer-events-none absolute inset-0 -z-10" />

        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Cierre de marca */}
          <div className="grid gap-8 border-b border-sobre-marca/12 py-14 md:grid-cols-[1.4fr_1fr] md:items-end lg:py-20">
            <p className="titulo-display max-w-2xl text-3xl text-sobre-marca sm:text-4xl lg:text-5xl">
              El valor de la tierra. <span className="text-acento">La visión del futuro.</span>
            </p>
            <div className="grid gap-4 md:justify-items-end">
              <p className="texto-cuerpo max-w-sm text-sm text-sobre-marca/75 md:text-right">
                Te acompañamos desde la primera visita hasta la entrega de tu lote.
              </p>
              <Link href="/soporte" className="boton-primario h-12 w-fit px-6 text-sm">
                <span>Agenda una asesoría</span>
                <IconoFlecha className="flecha-cta size-4" />
              </Link>
            </div>
          </div>

          {/* Directorio */}
          <div className="grid gap-12 py-14 sm:grid-cols-2 lg:grid-cols-[1.3fr_0.8fr_0.9fr_1fr] lg:gap-10">
            <div className="grid content-start gap-6">
              <Link href="/" aria-label={`${nombreComercial}, ir al inicio`} className="boton-animado w-fit rounded-control">
                <LogoEnmarcadoRuiz claro className="h-28" />
              </Link>
              <address className="grid gap-3 text-sm not-italic">
                <span className="flex items-start gap-2.5 text-sobre-marca/80">
                  <IconoUbicacion className="mt-0.5 size-4 shrink-0 text-acento" />
                  <span className="texto-cuerpo max-w-xs">{domicilio}</span>
                </span>
                <a href={enlaceTelefono(telefono)} className="cifra w-fit text-xl font-semibold text-sobre-marca hover:text-acento">
                  {telefono}
                </a>
              </address>
            </div>

            <nav aria-label="Explora" className="grid content-start gap-3 text-sm">
              <p className="font-semibold text-sobre-marca">Explora</p>
              {EXPLORA.map((e) => (
                <Link key={e.href} href={e.href} className="w-fit text-sobre-marca/75 hover:text-sobre-marca">
                  {e.etiqueta}
                </Link>
              ))}
              <Link href="/nosotros" className="w-fit text-sobre-marca/75 hover:text-sobre-marca">
                Conoce {nombreComercial}
              </Link>
            </nav>

            <nav aria-label="Clientes" className="grid content-start gap-3 text-sm">
              <p className="font-semibold text-sobre-marca">Clientes</p>
              {CLIENTES.map((e) => (
                <Link key={e.href} href={e.href} className="w-fit text-sobre-marca/75 hover:text-sobre-marca">
                  {e.etiqueta}
                </Link>
              ))}
            </nav>

            <div className="grid content-start gap-3 text-sm">
              <p className="font-semibold text-sobre-marca">Privacidad</p>
              <Link href="/aviso-de-privacidad" className="w-fit text-sobre-marca/75 hover:text-sobre-marca">
                Aviso de privacidad
              </Link>
              <a href="/aviso-de-privacidad/pdf" className="w-fit text-sobre-marca/75 hover:text-sobre-marca">
                Aviso en PDF
              </a>
              <Link href="/privacidad" className="w-fit text-sobre-marca/75 hover:text-sobre-marca">
                Derechos ARCO
              </Link>
              {redes.length > 0 ? (
                <>
                  <p className="mt-4 font-semibold text-sobre-marca">Síguenos</p>
                  <nav aria-label="Redes sociales" className="flex flex-wrap gap-x-4 gap-y-2">
                    {redes.map((r) => (
                      <a
                        key={r.url}
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sobre-marca/75 hover:text-sobre-marca"
                      >
                        {r.nombre}
                      </a>
                    ))}
                  </nav>
                </>
              ) : null}
            </div>
          </div>

          {/* Afiliaciones */}
          <ul aria-label="Afiliaciones" className="grid grid-cols-2 gap-3 border-t border-sobre-marca/12 py-10 sm:grid-cols-4">
            {AFILIACIONES.map((a) => (
              <li key={a.src} className="flex h-16 items-center justify-center rounded-control bg-sobre-marca/95 px-4 py-2">
                <img src={a.src} alt={a.alt} width={a.ancho} height={a.alto} loading="lazy" className="max-h-full w-auto object-contain" />
              </li>
            ))}
          </ul>

          <div className="grid gap-2 border-t border-sobre-marca/12 pt-6 pb-24 text-xs md:pb-8 md:pr-20 text-sobre-marca/65 md:grid-cols-2">
            <p>
              © {new Date().getFullYear()} {nombreComercial}. {razonSocial}. Todos los derechos reservados.
            </p>
            <p className="md:text-right">
              Aplican restricciones y sujeto a disponibilidad. Las imágenes son ilustrativas; la información vigente de cada lote está en
              su plano.
            </p>
          </div>
        </div>
      </footer>

      <Link
        href="/soporte"
        aria-label="Atención personalizada"
        title="Atención personalizada"
        className="boton-flotante fixed right-5 bottom-5 z-30 flex size-13 items-center justify-center"
      >
        <IconoSoporte className="size-6" />
      </Link>
    </>
  )
}
