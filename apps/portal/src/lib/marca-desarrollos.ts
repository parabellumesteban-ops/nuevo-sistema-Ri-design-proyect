/**
 * Logotipos oficiales de los desarrollos de Ruiz Inmobiliaria (versión clara, para fotografía o
 * superficies verde institucional). Archivos servidos desde `public/marca/desarrollos/` (mismo
 * origen, compatible con la CSP `img-src 'self'`).
 *
 * Solo identidad gráfica: la disponibilidad, precios y características de cada desarrollo vienen
 * siempre del catálogo (`listarDesarrollosPublicos`), nunca de este archivo.
 */
export interface LogoDesarrollo {
  clave: string
  nombre: string
  src: string
}

export const LOGOS_DESARROLLOS: readonly LogoDesarrollo[] = [
  { clave: 'pueblos-de-la-barranca', nombre: 'Pueblos de la Barranca', src: '/marca/desarrollos/pueblos-de-la-barranca.png' },
  { clave: 'el-mirador', nombre: 'El Mirador', src: '/marca/desarrollos/el-mirador.png' },
  { clave: 'colinas-del-rio', nombre: 'Colinas del Río', src: '/marca/desarrollos/colinas-del-rio.png' },
  { clave: 'colinas-de-puente-viejo', nombre: 'Colinas de Puente Viejo', src: '/marca/desarrollos/colinas-de-puente-viejo.png' },
  { clave: 'senderos-de-piedra', nombre: 'Senderos de Piedra', src: '/marca/desarrollos/senderos-de-piedra.png' },
  { clave: 'senderos-de-san-miguel', nombre: 'Senderos de San Miguel', src: '/marca/desarrollos/senderos-de-san-miguel.png' },
]

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

/** Logotipo del desarrollo si su nombre en catálogo coincide con uno oficial. */
export function logoDeDesarrollo(nombre: string): LogoDesarrollo | undefined {
  const n = normalizar(nombre)
  return LOGOS_DESARROLLOS.find((l) => {
    const clave = normalizar(l.nombre)
    if (n.includes(clave)) return true
    // "Mirador 5B · Colimilla" pertenece a la línea El Mirador.
    return l.clave === 'el-mirador' && n.includes('mirador')
  })
}
