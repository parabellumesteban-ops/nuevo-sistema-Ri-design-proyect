import type { ConfiguracionPublica } from '@ruiz/operaciones'
import { IconoSoporte, LogoEnmarcadoRuiz } from '@ruiz/ui'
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

export function PiePortal({ config }: { config?: ConfiguracionPublica }) {
  const domicilio = config?.contacto.domicilio ?? 'Calle Paseo Loma Norte #7806, Col. Loma Dorada, Tonalá, Jalisco.'
  const telefono = config?.contacto.telefonoPrincipal ?? '33 3502 1654'
  const nombreComercial = config?.identidad.nombreComercial ?? 'Ruiz Inmobiliaria'
  const razonSocial = config?.identidad.razonSocial ?? 'OTRU ASOCIADOS S.A. DE C.V.'
  const redes = config?.contacto.redesSociales ?? []

  return (
    <>
      <footer className="bg-oscuro text-sobre-marca">
        <div className="mx-auto grid max-w-7xl gap-12 px-6 py-14 md:grid-cols-3 md:gap-8 md:px-10 lg:py-20">
          {/* Columna 1: domicilio, teléfono y nota legal, como en la página institucional */}
          <div className="grid content-start gap-5">
            <address className="text-xl leading-snug font-normal not-italic lg:text-2xl">{domicilio}</address>
            <a
              href={enlaceTelefono(telefono)}
              className="cifra w-fit text-2xl font-normal transition-opacity hover:opacity-80 lg:text-3xl"
            >
              {telefono}
            </a>
            <p className="max-w-sm text-sm leading-relaxed text-sobre-marca/85">
              Aplican restricciones. Sujeto a disponibilidad. La información puede cambiar sin previo aviso. Las imágenes
              mostradas son ilustrativas.
            </p>
          </div>

          {/* Columna 2: logotipo enmarcado, redes y exploración */}
          <div className="grid content-start justify-items-center gap-6 text-center">
            <Link href="/" aria-label={`${nombreComercial}, ir al inicio`} className="transition-opacity hover:opacity-85">
              <LogoEnmarcadoRuiz claro className="h-32 lg:h-40" />
            </Link>
            {redes.length > 0 ? (
              <nav aria-label="Redes sociales" className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
                {redes.map((r) => (
                  <a
                    key={r.url}
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline-offset-4 transition-colors hover:text-acento hover:underline"
                  >
                    {r.nombre}
                  </a>
                ))}
              </nav>
            ) : null}
            <nav aria-label="Navegación pie de página" className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-sobre-marca/90">
              <Link href="/desarrollos" className="transition-colors hover:text-acento">
                Desarrollos
              </Link>
              <Link href="/nosotros" className="transition-colors hover:text-acento">
                Conoce {nombreComercial}
              </Link>
              <Link href="/financiamiento" className="transition-colors hover:text-acento">
                Financiamiento
              </Link>
              <Link href="/noticias" className="transition-colors hover:text-acento">
                Noticias
              </Link>
              <Link href="/login" className="transition-colors hover:text-acento">
                Portal de clientes
              </Link>
            </nav>
          </div>

          {/* Columna 3: afiliaciones y vínculos legales */}
          <div className="grid content-start gap-6 md:justify-items-end">
            <ul aria-label="Afiliaciones" className="grid w-full max-w-xs grid-cols-2 gap-3">
              {AFILIACIONES.map((a) => (
                <li key={a.src} className="flex h-16 items-center justify-center rounded-control bg-sobre-marca px-3 py-2">
                  <img src={a.src} alt={a.alt} width={a.ancho} height={a.alto} loading="lazy" className="max-h-full w-auto object-contain" />
                </li>
              ))}
            </ul>
            <div className="grid w-full max-w-xs gap-3 text-sm leading-relaxed">
              <Link href="/soporte" className="w-fit font-medium transition-colors hover:text-acento">
                Atención al cliente RI.
              </Link>
              <p className="text-sobre-marca/85">
                © {new Date().getFullYear()} {nombreComercial} · {razonSocial}. Todos los derechos reservados.
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <Link href="/aviso-de-privacidad" className="underline underline-offset-2 transition-colors hover:text-acento">
                  Aviso de privacidad
                </Link>
                <Link href="/privacidad" className="underline underline-offset-2 transition-colors hover:text-acento">
                  Derechos ARCO
                </Link>
                <a href="/aviso-de-privacidad/pdf" className="underline underline-offset-2 transition-colors hover:text-acento">
                  Aviso en PDF
                </a>
              </div>
            </div>
          </div>
        </div>
      </footer>

      <Link
        href="/soporte"
        aria-label="Atención personalizada y citas"
        title="Atención personalizada y citas"
        className="btn-whatsapp-tya fixed right-6 bottom-6 z-30 flex size-13 items-center justify-center shadow-lg"
      >
        <IconoSoporte className="size-6" />
      </Link>
    </>
  )
}
