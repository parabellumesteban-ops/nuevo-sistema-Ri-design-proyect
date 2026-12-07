import type { NextConfig } from 'next'

// Encabezados fijos. La CSP con nonce se arma por petición en src/proxy.ts.
const encabezados = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
]

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // En desarrollo, el indicador de Next.js iba abajo a la izquierda, encima del botón "Salir" del menú lateral.
  devIndicators: { position: 'bottom-right' },
  // Los paquetes internos se consumen como TypeScript, sin paso de build.
  transpilePackages: ['@ruiz/auth', '@ruiz/config', '@ruiz/db', '@ruiz/dominio', '@ruiz/operaciones', '@ruiz/quentli', '@ruiz/ui'],
  serverExternalPackages: ['@react-pdf/renderer', 'nodemailer', 'pino'],
  // Mapas SVG (2 MB), CSV (1 MB) y documentos (10 MB) llegan por Server Actions; el límite por defecto es 1 MB.
  experimental: { serverActions: { bodySizeLimit: '12mb' }, turbopackFileSystemCacheForDev: false },
  async headers() {
    return [{ source: '/:path*', headers: encabezados }]
  },
}

export default config
