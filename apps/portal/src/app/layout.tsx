import { infra, obtenerConfiguracionPublica } from '@ruiz/operaciones'
import type { Metadata } from 'next'
import { Montserrat } from 'next/font/google'
import type { ReactNode } from 'react'
import { EncabezadoPortal } from '@/componentes/encabezado'
import { PiePortal } from '@/componentes/pie'
import './globals.css'

// Tipografía única de la página institucional. next/font la descarga al compilar y la sirve
// desde el mismo origen (la CSP no permite fuentes de Google en tiempo de ejecución).
const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-sans-ruiz',
  display: 'swap',
})

function urlBasePortal(): URL | undefined {
  try {
    return process.env.PORTAL_URL ? new URL(process.env.PORTAL_URL) : undefined
  } catch {
    return undefined
  }
}

export const metadata: Metadata = {
  metadataBase: urlBasePortal(),
  title: {
    default: 'Ruiz Inmobiliaria',
    template: '%s · Ruiz Inmobiliaria',
  },
  description: 'Desarrollos residenciales y terrenos patrimoniales en Jalisco con planes directos sin intereses y portal de clientes.',
  openGraph: {
    type: 'website',
    locale: 'es_MX',
    siteName: 'Ruiz Inmobiliaria',
    title: 'Ruiz Inmobiliaria',
    description: 'Desarrollos residenciales y terrenos patrimoniales en Jalisco con certeza jurídica.',
  },
}

// La CSP con nonce exige render por petición.
export const dynamic = 'force-dynamic'

export default async function Raiz({ children }: { children: ReactNode }) {
  const config = await obtenerConfiguracionPublica(infra().db).catch(() => undefined)
  return (
    <html lang="es-MX" className={montserrat.variable}>
      <body className="relative flex min-h-dvh flex-col bg-fondo text-texto antialiased">
        <a
          href="#contenido-principal"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:border focus:border-acento focus:bg-oscuro focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-sobre-marca"
        >
          Saltar al contenido principal
        </a>
        <EncabezadoPortal />
        <div id="contenido-principal" tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </div>
        <PiePortal config={config} />
      </body>
    </html>
  )
}
