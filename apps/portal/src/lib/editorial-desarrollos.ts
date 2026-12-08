import type { DesarrolloPublico } from '@ruiz/operaciones'
import type { ImagenGaleria } from '@ruiz/ui'

export interface PilarProyecto {
  codigo: string
  titulo: string
  detalle: string
}

export interface EditorialDesarrollo {
  imagenHero: string
  eyebrow: string
  conceptoTitulo: string
  conceptoParrafos: string[]
  galeria: ImagenGaleria[]
  amenidades: string[]
  galeriaAmenidades: ImagenGaleria[]
  pilares: PilarProyecto[]
}

export interface TipologiaTya {
  id: string
  titulo: string
  subtitulo: string
  imagenes: ImagenGaleria[]
}

export type CategoriaNoticia = 'Avance de obra' | 'Urbanismo' | 'Certeza jurídica' | 'Plusvalía'

export interface NoticiaRuiz {
  id: string
  categoria: CategoriaNoticia
  medio: string
  fecha: string
  titulo: string
  resumen: string
  contenido: string[]
  imagen: string
}

export interface BannerPromocional {
  id: string
  eyebrow: string
  titulo: string
  subtitulo: string
  ctaTexto: string
  ctaHref: string
  imagen: string
}

export interface EtapaConsolidada {
  id: string
  nombre: string
  ubicacion: string
  tipo: string
  unidades: string
  estatus: string
  imagen: string
}

const EDITORIAL_POR_CLAVE: Record<string, EditorialDesarrollo> = {
  DEMO: {
    imagenHero: '/imagenes/producto-alberca.jpg',
    eyebrow: 'COMUNIDAD RESIDENCIAL PLANEADA',
    conceptoTitulo: 'Arquitectura residencial y certeza financiera desde el primer trazo',
    conceptoParrafos: [
      'Jardines de Demostración integra vialidades adoquinadas con instalaciones ocultas, áreas verdes vivas y una zona social centrada en el disfrute familiar. Cada lote cuenta con medidas exactas verificables en plano interactivo CAD y cálculo de inversión transparente al centavo.',
      'Su modelo comercial ofrece apartado en línea por pasarela Quentli con vigencia auditable y planes directos sin intereses ocultos ni penalizaciones opacas.',
    ],
    galeria: [
      {
        src: '/imagenes/desarrollo-residencial.jpg',
        alt: 'Vista aérea general de Jardines de Demostración',
        titulo: 'Master plan urbanizado',
        subtitulo: 'Cuatro manzanas residenciales trazadas con vialidades de baja velocidad',
      },
      {
        src: '/imagenes/producto-lotes.jpg',
        alt: 'Lotes urbanizados en glorieta adoquinada',
        titulo: 'Terrenos listos para proyectar',
        subtitulo: 'Superficies exactas desde 120 m² frente a calle adoquinada',
      },
      {
        src: '/imagenes/amenidad-padel-gym.jpg',
        alt: 'Cancha de pádel y pabellón wellness del desarrollo',
        titulo: 'Deporte y bienestar',
        subtitulo: 'Cancha de pádel al aire libre y pabellón fitness acristalado',
      },
      {
        src: '/imagenes/amenidad-rooftop-terraza.jpg',
        alt: 'Terraza rooftop al atardecer en casa club',
        titulo: 'Rooftop panorámico',
        subtitulo: 'Espacios sociales con pérgola y firepit lounge',
      },
      {
        src: '/imagenes/casa-club.jpg',
        alt: 'Casa club contemporánea con terraza y jardín',
        titulo: 'Casa club central',
        subtitulo: 'Arquitectura mexicana contemporánea en piedra y madera',
      },
    ],
    amenidades: [
      'Acceso Controlado 24/7',
      'Vigilancia y Circuito Cerrado',
      'Alberca Recreativa',
      'Casa Club y Terraza Social',
      'Cancha de Pádel al Aire Libre',
      'Pabellón Wellness y Gimnasio',
      'Rooftop con Firepit Lounge',
      'Parque Lineal y Áreas Verdes',
      'Vialidades Adoquinadas',
      'Escrituración Programada',
    ],
    galeriaAmenidades: [
      { src: '/imagenes/producto-alberca.jpg', alt: 'Alberca y camastros', titulo: 'Alberca & Solárium' },
      { src: '/imagenes/amenidad-padel-gym.jpg', alt: 'Pádel y wellness', titulo: 'Pádel & Wellness' },
      { src: '/imagenes/amenidad-rooftop-terraza.jpg', alt: 'Rooftop terraza', titulo: 'Terraza Rooftop' },
      { src: '/imagenes/amenidades-parque.jpg', alt: 'Parque lineal', titulo: 'Parque Interior' },
    ],
    pilares: [
      {
        codigo: '01',
        titulo: 'Disponibilidad auditable',
        detalle: 'Cada lote refleja en vivo su estatus real (disponible, apartado o vendido) directo del inventario operativo.',
      },
      {
        codigo: '02',
        titulo: 'Financiamiento transparente',
        detalle: 'Planes directos sin intereses con calendario exacto de amortización y recibos PDF foliados.',
      },
      {
        codigo: '03',
        titulo: 'Infraestructura lista',
        detalle: 'Pavimentación en adoquín, alumbrado cálido y equipamiento recreativo planeado para valorización continua.',
      },
    ],
  },
  PBAR: {
    imagenHero: '/imagenes/barranca-panoramica.jpg',
    eyebrow: 'ARMONÍA ECOLÓGICA FRENTE A LA BARRANCA',
    conceptoTitulo: 'Urbanismo orgánico diseñado alrededor de los relieves naturales de la barranca',
    conceptoParrafos: [
      'Pueblos de la Barranca nace en Ixtlahuacán del Río con una traza orgánica respetuosa de la topografía, integrando 36 sectores preferentes y cinco zonas verdes de conservación junto al cañón natural.',
      'Cada avenida ha sido proyectada para maximizar las vistas al paisaje jalisciense y brindar lotes amplios con certeza jurídica completa, pagos digitales y seguimiento de expediente en línea.',
    ],
    galeria: [
      {
        src: '/imagenes/barranca-panoramica.jpg',
        alt: 'Vista aérea al atardecer de Pueblos de la Barranca',
        titulo: 'Topografía privilegiada',
        subtitulo: 'Traza orgánica con lotes al borde de áreas verdes protegidas',
      },
      {
        src: '/imagenes/amenidades-parque.jpg',
        alt: 'Senderos y andadores ecológicos arbolados',
        titulo: 'Cinco reservas ecológicas',
        subtitulo: 'Caminamientos naturales entre vegetación endémica y jacarandas',
      },
      {
        src: '/imagenes/menu-bosque.jpg',
        alt: 'Entorno boscoso y microclima natural',
        titulo: 'Aire limpio y tranquilidad',
        subtitulo: 'Microclima natural a minutos de la Zona Metropolitana',
      },
      {
        src: '/imagenes/fondo-valle.jpg',
        alt: 'Terraza contemplativa frente al valle verde',
        titulo: 'Miradores contemplativos',
        subtitulo: 'Terrazas en piedra natural integradas al relieve',
      },
      {
        src: '/imagenes/amenidad-rooftop-terraza.jpg',
        alt: 'Pabellón social al atardecer en la barranca',
        titulo: 'Terraza panorámica',
        subtitulo: 'Espacio de encuentro vecinal con pérgola y firepit',
      },
    ],
    amenidades: [
      'Mirador hacia la Barranca',
      'Cinco Zonas Verdes Protegidas',
      'Acceso Controlado en Piedra',
      'Senderos Ecológicos y Ciclopista',
      'Terrazas Contemplativas',
      'Parque de Lectura y Picnic',
      'Alumbrado Solar Cálido',
      'Vialidades Estabilizadas',
      'Áreas de Donación Equipadas',
      'Planimetría CAD Verificada',
    ],
    galeriaAmenidades: [
      { src: '/imagenes/barranca-panoramica.jpg', alt: 'Vista aérea barranca', titulo: 'Reserva Natural' },
      { src: '/imagenes/amenidades-parque.jpg', alt: 'Andadores verdes', titulo: 'Parques Interiores' },
      { src: '/imagenes/menu-bosque.jpg', alt: 'Arboleda y bosque', titulo: 'Microclima Vivo' },
      { src: '/imagenes/fondo-valle.jpg', alt: 'Terraza al valle', titulo: 'Mirador Sur' },
    ],
    pilares: [
      {
        codigo: '01',
        titulo: '36 sectores trazados',
        detalle: 'Lotificación escalonada en plano maestro con colindancias documentadas por sector.',
      },
      {
        codigo: '02',
        titulo: 'Sustentabilidad real',
        detalle: 'Preservación de escurrimientos naturales, flora endémica y cinco núcleos de áreas verdes.',
      },
      {
        codigo: '03',
        titulo: 'Patrimonio accesible',
        detalle: 'Enganches claros desde $30,000 MXN y plazos directos sin intermediarios financieros.',
      },
    ],
  },
  M5B: {
    imagenHero: '/imagenes/mirador-colimilla.jpg',
    eyebrow: 'VISTAS PANORÁMICAS EN CAMINO A COLIMILLA',
    conceptoTitulo: 'Privacidad elevada sobre Tonalá con conectividad inmediata y trazo limpio',
    conceptoParrafos: [
      'Mirador 5B · Colimilla combina la calma de un desarrollo elevado sobre Camino a Colimilla con infraestructura urbana completa: circuito vial continuo, descarga pluvial proyectada y un parque central articulador.',
      'Su pórtico arquitectónico en cantera y travertino jerarquiza el ingreso con iluminación nocturna cálida y control de acceso permanente.',
    ],
    galeria: [
      {
        src: '/imagenes/mirador-colimilla.jpg',
        alt: 'Pórtico y mirador al atardecer en Mirador 5B Colimilla',
        titulo: 'Ingreso arquitectónico',
        subtitulo: 'Pórtico en cantera natural e iluminación escénica nocturna',
      },
      {
        src: '/imagenes/producto-acceso-noche.jpg',
        alt: 'Iluminación nocturna y espejo de agua en acceso',
        titulo: 'Presencia 24 horas',
        subtitulo: 'Iluminación de baja contaminación y caseta de vigilancia',
      },
      {
        src: '/imagenes/menu-avenida.jpg',
        alt: 'Vialidades arboladas y circuito interior',
        titulo: 'Circuito vial continuo',
        subtitulo: 'Pendientes suaves y descarga pluvial resuelta en proyecto',
      },
      {
        src: '/imagenes/menu-nocturno.jpg',
        alt: 'Andadores residenciales iluminados al caer la tarde',
        titulo: 'Entorno seguro',
        subtitulo: 'Andadores peatonales con iluminación LED cálida',
      },
      {
        src: '/imagenes/amenidad-padel-gym.jpg',
        alt: 'Cancha y pabellón recreativo',
        titulo: 'Área deportiva',
        subtitulo: 'Equipamiento activo junto al parque central',
      },
    ],
    amenidades: [
      'Pórtico Monumental en Cantera',
      'Mirador Panorámico al Valle',
      'Parque Central Articulador',
      'Circuito Vial Continuo',
      'Descarga Pluvial Proyectada',
      'Vigilancia 24/7 y CCTV',
      'Iluminación Arquitectónica LED',
      'Zona Recreativa Familiar',
      'Conectividad con Tonalá Centro',
    ],
    galeriaAmenidades: [
      { src: '/imagenes/mirador-colimilla.jpg', alt: 'Mirador Colimilla', titulo: 'Mirador al Valle' },
      { src: '/imagenes/producto-acceso-noche.jpg', alt: 'Pórtico nocturno', titulo: 'Acceso Controlado' },
      { src: '/imagenes/menu-avenida.jpg', alt: 'Avenida pavimentada', titulo: 'Vialidad Principal' },
      { src: '/imagenes/menu-nocturno.jpg', alt: 'Paseo nocturno', titulo: 'Iluminación Cálida' },
    ],
    pilares: [
      {
        codigo: '01',
        titulo: 'Conectividad Tonalá',
        detalle: 'Ubicación estratégica sobre Camino a Colimilla con acceso ágil a servicios urbanos.',
      },
      {
        codigo: '02',
        titulo: 'Ingeniería urbana',
        detalle: 'Proyecto de descarga pluvial, nivelación de manzanas y vialidades funcionales.',
      },
      {
        codigo: '03',
        titulo: 'Respaldo documental',
        detalle: 'Contrato PDF verificable desde el primer abono y seguimiento en Portal de Clientes.',
      },
    ],
  },
  VSUR: {
    imagenHero: '/imagenes/valle-sur-masterplan.jpg',
    eyebrow: 'CONECTIVIDAD Y PLUSVALÍA EN EL SUR',
    conceptoTitulo: 'Corredor habitacional y comercial frente a parque lineal en Tlajomulco',
    conceptoParrafos: [
      'Valle Sur Residencial articula lotes habitacionales con esquinas de vocación comercial sobre circuitos amplios pavimentados, creando una comunidad autosuficiente de alto potencial patrimonial al sur del Área Metropolitana de Guadalajara.',
      'Su casa club en concreto aparente y travertino, junto con áreas deportivas y un extenso parque lineal, elevan la plusvalía por metro cuadrado desde etapas tempranas.',
    ],
    galeria: [
      {
        src: '/imagenes/valle-sur-masterplan.jpg',
        alt: 'Avenida principal y parque lineal en Valle Sur Residencial',
        titulo: 'Bulevar principal',
        subtitulo: 'Circuitos amplios frente a parque lineal y plaza de acceso',
      },
      {
        src: '/imagenes/casa-club.jpg',
        alt: 'Casa club de concreto aparente y travertino',
        titulo: 'Casa club de autor',
        subtitulo: 'Salón de eventos, terraza y espejo de agua central',
      },
      {
        src: '/imagenes/hero-desarrollo.jpg',
        alt: 'Pórtico en piedra caliza rodeado de jacarandas',
        titulo: 'Esquinas comerciales y acceso',
        subtitulo: 'Control vehicular inteligente y áreas mixtas estratégicas',
      },
      {
        src: '/imagenes/amenidad-padel-gym.jpg',
        alt: 'Zona de pádel y gimnasio residencial',
        titulo: 'Club deportivo privado',
        subtitulo: 'Cancha de pádel y pabellón fitness con vista al jardín',
      },
      {
        src: '/imagenes/fondo-arquitectura.jpg',
        alt: 'Columnata en travertino y espejo de agua',
        titulo: 'Detalles arquitectónicos',
        subtitulo: 'Materiales pétreos de bajo mantenimiento y alta durabilidad',
      },
    ],
    amenidades: [
      'Casa Club en Travertino',
      'Lotes Habitacionales y Comerciales',
      'Cancha de Pádel Profesional',
      'Gimnasio Equipado y Wellness',
      'Parque Lineal y Trotapista',
      'Alberca Semi-Olímpica Recreativa',
      'Terraza Rooftop para Eventos',
      'Esquinas con Uso Mixto',
      'Acceso Automatizado 24/7',
      'Instalaciones Subterráneas',
    ],
    galeriaAmenidades: [
      { src: '/imagenes/valle-sur-masterplan.jpg', alt: 'Avenida Valle Sur', titulo: 'Parque Lineal' },
      { src: '/imagenes/casa-club.jpg', alt: 'Casa club', titulo: 'Casa Club' },
      { src: '/imagenes/amenidad-padel-gym.jpg', alt: 'Pádel y gym', titulo: 'Club Deportivo' },
      { src: '/imagenes/fondo-arquitectura.jpg', alt: 'Columnata arquitectónica', titulo: 'Pabellón Central' },
    ],
    pilares: [
      {
        codigo: '01',
        titulo: 'Vocación mixta',
        detalle: 'Combina lotes habitacionales privados con esquinas comerciales de alta exposición.',
      },
      {
        codigo: '02',
        titulo: 'Zona sur en expansión',
        detalle: 'Emplazado en el corredor de mayor crecimiento residencial de Tlajomulco de Zúñiga.',
      },
      {
        codigo: '03',
        titulo: 'Equipamiento integral',
        detalle: 'Casa club, club deportivo, trotavías y seguridad perimetral en un solo plan maestro.',
      },
    ],
  },
}

const PORTADAS_FALLBACK = [
  '/imagenes/hero-desarrollo.jpg',
  '/imagenes/valle-sur-masterplan.jpg',
  '/imagenes/mirador-colimilla.jpg',
  '/imagenes/barranca-panoramica.jpg',
]

function resolverClaveEditorial(desarrollo: { clave?: string | null; nombre: string }): string | null {
  if (desarrollo.clave && EDITORIAL_POR_CLAVE[desarrollo.clave]) return desarrollo.clave
  const nom = desarrollo.nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (nom.includes('barranca')) return 'PBAR'
  if (nom.includes('mirador 5b') || nom.includes('colimilla')) return 'M5B'
  if (nom.includes('valle sur')) return 'VSUR'
  if (nom.includes('jardines de demostracion')) return 'DEMO'
  return null
}

export function editorialDeDesarrollo(desarrollo: {
  id?: number
  clave?: string | null
  nombre: string
  tipo?: string | null
  ubicacion?: string | null
  editorial?: DesarrolloPublico['editorial']
  medios?: DesarrolloPublico['medios']
}): EditorialDesarrollo {
  const clave = resolverClaveEditorial(desarrollo)
  const base =
    clave && EDITORIAL_POR_CLAVE[clave]
      ? EDITORIAL_POR_CLAVE[clave]!
      : (() => {
          const semilla = desarrollo.clave ?? String(desarrollo.id ?? desarrollo.nombre)
          const indice = [...semilla].reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PORTADAS_FALLBACK.length
          const imagenHero = PORTADAS_FALLBACK[indice]!
          const ubicacion = desarrollo.ubicacion ?? 'Jalisco'
          return {
            imagenHero,
            eyebrow: `${desarrollo.tipo ?? 'Desarrollo residencial'} · ${ubicacion}`.toUpperCase(),
            conceptoTitulo: `Comunidad residencial planeada en ${ubicacion}`,
            conceptoParrafos: [
              `${desarrollo.nombre} forma parte del portafolio residencial con lotificación trazada, disponibilidad en vivo y planos interactivos verificables al centavo.`,
              'Consulta la disponibilidad actualizada en el Master Plan interactivo, compara superficies y simula tu plan mensual directo sin intereses.',
            ],
            galeria: [
              { src: imagenHero, alt: `Vista principal de ${desarrollo.nombre}`, titulo: desarrollo.nombre, subtitulo: ubicacion },
              { src: '/imagenes/desarrollo-residencial.jpg', alt: `Lotificación de ${desarrollo.nombre}`, titulo: 'Planimetría trazada' },
              { src: '/imagenes/producto-lotes.jpg', alt: `Vialidades de ${desarrollo.nombre}`, titulo: 'Terrenos urbanizados' },
              { src: '/imagenes/casa-club.jpg', alt: `Amenidades de ${desarrollo.nombre}`, titulo: 'Casa club y convivencia' },
            ],
            amenidades: [
              'Acceso Controlado 24/7',
              'Vialidades Pavimentadas',
              'Áreas Verdes y Parque Interior',
              'Escrituración Programada',
              'Portal Patrimonial 24/7',
            ],
            galeriaAmenidades: [
              { src: '/imagenes/amenidades-parque.jpg', alt: 'Áreas verdes', titulo: 'Áreas Verdes' },
              { src: '/imagenes/casa-club.jpg', alt: 'Casa club', titulo: 'Casa Club' },
              { src: '/imagenes/producto-lotes.jpg', alt: 'Vialidades', titulo: 'Urbanización' },
            ],
            pilares: [
              { codigo: '01', titulo: 'Disponibilidad en vivo', detalle: 'Inventario actualizado directamente en base de datos.' },
              { codigo: '02', titulo: 'Financiamiento directo', detalle: 'Planes transparentes sin intereses ocultos.' },
              { codigo: '03', titulo: 'Certeza documental', detalle: 'Contratos, recibos y estado de cuenta verificables en tu portal.' },
            ],
          } satisfies EditorialDesarrollo
        })()

  const ed = desarrollo.editorial
  const medios = desarrollo.medios ?? []
  const medioHero = medios.find((m) => m.rol === 'hero')
  const mediosGaleria = medios.filter((m) => m.rol === 'galeria')
  const mediosAmenidades = medios.filter((m) => m.rol === 'amenidad')

  const imagenHero = medioHero?.url ?? ed?.imagenHeroFallback ?? base.imagenHero
  const conceptoParrafos = [ed?.resumen, ed?.resumenCierre].filter((p): p is string => Boolean(p && p.trim()))
  const galeria: ImagenGaleria[] =
    mediosGaleria.length > 0
      ? mediosGaleria.map((m) => ({
          src: m.url,
          alt: m.altText,
          titulo: m.titulo ?? desarrollo.nombre,
          subtitulo: m.subtitulo ?? undefined,
        }))
      : medioHero
        ? [{ src: medioHero.url, alt: medioHero.altText, titulo: medioHero.titulo ?? desarrollo.nombre, subtitulo: medioHero.subtitulo ?? undefined }, ...base.galeria.slice(1)]
        : base.galeria

  const amenidades =
    ed?.destacados && ed.destacados.length > 0
      ? ed.destacados
      : ed?.amenidades && ed.amenidades.length > 0
        ? ed.amenidades.map((a) => a.titulo)
        : base.amenidades

  const galeriaAmenidades: ImagenGaleria[] =
    mediosAmenidades.length > 0
      ? mediosAmenidades.map((m) => ({ src: m.url, alt: m.altText, titulo: m.titulo ?? 'Amenidad', subtitulo: m.subtitulo ?? undefined }))
      : ed?.amenidades && ed.amenidades.some((a) => a.imagen)
        ? ed.amenidades
            .filter((a) => a.imagen)
            .map((a) => ({ src: a.imagen!, alt: a.titulo, titulo: a.titulo, subtitulo: a.detalle }))
        : base.galeriaAmenidades

  const pilares: PilarProyecto[] =
    ed?.pilares && ed.pilares.length > 0
      ? ed.pilares.map((p, idx) => ({ codigo: String(idx + 1).padStart(2, '0'), titulo: p.titulo, detalle: p.detalle }))
      : base.pilares

  return {
    imagenHero,
    eyebrow: (ed?.etiqueta ?? base.eyebrow).toUpperCase(),
    conceptoTitulo: ed?.eslogan ?? base.conceptoTitulo,
    conceptoParrafos: conceptoParrafos.length > 0 ? conceptoParrafos : base.conceptoParrafos,
    galeria,
    amenidades,
    galeriaAmenidades,
    pilares,
  }
}

export const TIPOLOGIAS_TYA: TipologiaTya[] = [
  {
    id: 'residenciales',
    titulo: 'TERRENOS RESIDENCIALES',
    subtitulo: 'Lotes urbanizados listos para proyectar y escriturar',
    imagenes: [
      { src: '/imagenes/producto-lotes.jpg', alt: 'Terrenos residenciales en calle adoquinada' },
      { src: '/imagenes/desarrollo-residencial.jpg', alt: 'Vista aérea de lotificación residencial' },
      { src: '/imagenes/valle-sur-masterplan.jpg', alt: 'Avenida residencial con lotes urbanizados' },
    ],
  },
  {
    id: 'barranca',
    titulo: 'LOTES EN BARRANCA',
    subtitulo: 'Traza ecológica frente a reservas naturales en Jalisco',
    imagenes: [
      { src: '/imagenes/barranca-panoramica.jpg', alt: 'Desarrollo residencial al borde de la barranca' },
      { src: '/imagenes/fondo-valle.jpg', alt: 'Terraza frente al cañón arbolado' },
      { src: '/imagenes/menu-bosque.jpg', alt: 'Arboleda nativa y senderos ecológicos' },
    ],
  },
  {
    id: 'vistas',
    titulo: 'VISTAS PANORÁMICAS',
    subtitulo: 'Terrenos en elevación con miradores al atardecer',
    imagenes: [
      { src: '/imagenes/mirador-colimilla.jpg', alt: 'Mirador residencial al anochecer en Colimilla' },
      { src: '/imagenes/amenidad-rooftop-terraza.jpg', alt: 'Terraza elevada con vista al horizonte' },
      { src: '/imagenes/menu-nocturno.jpg', alt: 'Andador residencial panorámico al crepúsculo' },
    ],
  },
  {
    id: 'comerciales',
    titulo: 'LOTES COMERCIALES',
    subtitulo: 'Esquinas estratégicas sobre bulevares y plazas mixtas',
    imagenes: [
      { src: '/imagenes/valle-sur-masterplan.jpg', alt: 'Bulevar con lotes de vocación mixta' },
      { src: '/imagenes/hero-desarrollo.jpg', alt: 'Avenida principal de acceso comercial' },
      { src: '/imagenes/noticia-urbanismo-jalisco.jpg', alt: 'Glorieta urbana y zonas de servicio' },
    ],
  },
  {
    id: 'casaclub',
    titulo: 'CASA CLUB Y TERRAZA',
    subtitulo: 'Pabellones sociales en travertino, concreto y madera',
    imagenes: [
      { src: '/imagenes/casa-club.jpg', alt: 'Casa club residencial contemporánea' },
      { src: '/imagenes/amenidad-rooftop-terraza.jpg', alt: 'Terraza rooftop con pérgola y firepit' },
      { src: '/imagenes/fondo-arquitectura.jpg', alt: 'Columnata en piedra y espejo de agua' },
    ],
  },
  {
    id: 'alberca',
    titulo: 'ALBERCA Y WELLNESS',
    subtitulo: 'Pabellones recreativos, pádel y gimnasio familiar',
    imagenes: [
      { src: '/imagenes/producto-alberca.jpg', alt: 'Alberca residencial con camastros' },
      { src: '/imagenes/amenidad-padel-gym.jpg', alt: 'Cancha de pádel y gimnasio acristalado' },
      { src: '/imagenes/casa-club.jpg', alt: 'Terraza recreativa junto a jardines' },
    ],
  },
  {
    id: 'parque',
    titulo: 'PARQUE LINEAL Y BOSQUE',
    subtitulo: 'Andadores arborizados, jacarandas y áreas vivas',
    imagenes: [
      { src: '/imagenes/amenidades-parque.jpg', alt: 'Parque lineal rodeado de jacarandas' },
      { src: '/imagenes/menu-bosque.jpg', alt: 'Reserva forestal interior' },
      { src: '/imagenes/barranca-panoramica.jpg', alt: 'Áreas verdes integradas al desarrollo' },
    ],
  },
  {
    id: 'acceso',
    titulo: 'ACCESO CONTROLADO 24/7',
    subtitulo: 'Pórticos en cantera con vigilancia e iluminación nocturna',
    imagenes: [
      { src: '/imagenes/producto-acceso-noche.jpg', alt: 'Pórtico nocturno con espejo de agua' },
      { src: '/imagenes/banner-inversion-patrimonio.jpg', alt: 'Pórtico monumental en travertino iluminado' },
      { src: '/imagenes/menu-atrio.jpg', alt: 'Caseta e ingreso arquitectónico corporativo' },
    ],
  },
]

export const NOTICIAS_RUIZ: NoticiaRuiz[] = [
  {
    id: 'urbanismo-jalisco-2026',
    categoria: 'Urbanismo',
    medio: 'COMUNICADO INSTITUCIONAL',
    fecha: 'Noviembre 2026',
    titulo: 'Infraestructura duradera y áreas verdes: el eje de los nuevos fraccionamientos en Jalisco',
    resumen:
      'Ruiz Inmobiliaria consolida estándares de vialidades en adoquín, iluminación LED de bajo consumo y preservación arbórea en sus desarrollos activos.',
    contenido: [
      'La calidad urbana de un fraccionamiento se mide años después de su lanzamiento. Por ello, cada proyecto operado por OTRU ASOCIADOS S.A. DE C.V. prioriza pavimentación duradera, drenaje pluvial calculado e instalaciones subterráneas desde la fase de urbanización.',
      'El resultado directo para el comprador es un entorno ordenado y una curva constante de plusvalía por metro cuadrado respaldada por equipamiento verificable en sitio.',
    ],
    imagen: '/imagenes/noticia-urbanismo-jalisco.jpg',
  },
  {
    id: 'avance-pueblos-barranca',
    categoria: 'Avance de obra',
    medio: 'BITÁCORA DE DESARROLLO',
    fecha: 'Octubre 2026',
    titulo: 'Pueblos de la Barranca suma 36 sectores trazados en plano CAD con disponibilidad en vivo',
    resumen:
      'El proyecto en Ixtlahuacán del Río conecta su lotificación orgánica de 343 predios directamente con el plano interactivo del Portal de Clientes.',
    contenido: [
      'Mediante la integración directa de planimetría vectorial georreferenciada, los interesados pueden acercarse a cada manzana en el navegador, conocer la superficie exacta de cada lote y verificar disponibilidad en tiempo real sin hojas desactualizadas.',
      'Esta transparencia operativa elimina reservas duplicadas y acelera la formalización ante asesores y notarías.',
    ],
    imagen: '/imagenes/barranca-panoramica.jpg',
  },
  {
    id: 'digitalizacion-pagos-quentli',
    categoria: 'Certeza jurídica',
    medio: 'INNOVACIÓN PATRIMONIAL',
    fecha: 'Octubre 2026',
    titulo: 'Apartados y abonos digitales auditables al centavo desde el Portal de Clientes',
    resumen:
      'Con cobros cifrados y emisión instantánea de recibos PDF foliados, cada movimiento financiero queda asentado en bitácora inmutable.',
    contenido: [
      'A diferencia de procesos manuales en efectivo o comprobantes dispersos, los titulares cuentan con un expediente digital bajo cifrado AES-256-GCM y cumplimiento estricto de la LFPDPPP.',
      'Cada abono validado actualiza automáticamente el saldo exigible, el calendario de amortización y el comprobante descargable en PDF.',
    ],
    imagen: '/imagenes/arquitectura-fintech.jpg',
  },
  {
    id: 'corredor-sur-tlajomulco',
    categoria: 'Plusvalía',
    medio: 'ANÁLISIS DEL MERCADO',
    fecha: 'Septiembre 2026',
    titulo: 'Valle Sur Residencial impulsa la demanda de lotes mixtos al sur del AMG',
    resumen:
      'La combinación de esquinas comerciales y circuitos habitacionales con casa club atrae inversión patrimonial temprana en Tlajomulco de Zúñiga.',
    contenido: [
      'El crecimiento sostenido en el corredor sur ha impulsado proyectos integrales donde la vivienda convive ordenadamente con comercio de barrio, áreas deportivas y parques lineales.',
      'La claridad en las medidas y la opción de financiar a plazo directo sin intereses facilitan la planeación financiera familiar.',
    ],
    imagen: '/imagenes/valle-sur-masterplan.jpg',
  },
  {
    id: 'conectividad-colimilla-tonala',
    categoria: 'Avance de obra',
    medio: 'REPORTE TÉCNICO',
    fecha: 'Septiembre 2026',
    titulo: 'Mirador 5B · Colimilla destaca por su traza de 92 predios y control de escurrimientos',
    resumen:
      'El desarrollo ubicado sobre Camino a Colimilla consolida su parque central, circuito vial continuo y pórtico de acceso en cantera.',
    contenido: [
      'Con lotes residenciales orientados hacia panorámicas abiertas de Tonalá, el desarrollo ofrece acceso directo al plano maestro interactivo para explorar cada sector desde casa.',
      'Las citas para recorridos guiados presenciales pueden coordinarse directamente desde la sección de soporte o en oficina de Loma Dorada.',
    ],
    imagen: '/imagenes/mirador-colimilla.jpg',
  },
  {
    id: 'bienestar-amenidades-contemporaneas',
    categoria: 'Urbanismo',
    medio: 'ARQUITECTURA Y VIDA',
    fecha: 'Agosto 2026',
    titulo: 'Espacios deportivos, rooftop y convivencia vecinal como estándar patrimonial',
    resumen:
      'El diseño de áreas comunes activas —pádel, wellness y terrazas panorámicas— fortalece el tejido comunitario de cada fraccionamiento.',
    contenido: [
      'Las familias que invierten en tierra buscan entornos completos donde los trayectos diarios se sustituyan por vida al aire libre, deporte y convivencia segura dentro del mismo residencial.',
      'Cada amenidad proyectada responde a criterios de bajo mantenimiento y durabilidad material.',
    ],
    imagen: '/imagenes/amenidad-padel-gym.jpg',
  },
]

export const BANNERS_PROMOCIONALES: BannerPromocional[] = [
  {
    id: 'banner-portafolio',
    eyebrow: 'Portafolio activo en Jalisco',
    titulo: 'Inversión en tierra con disponibilidad en vivo',
    subtitulo: 'Explora los cuatro desarrollos en catálogo, recorre sus mapas CAD y compara superficies al instante.',
    ctaTexto: 'Ver catálogo completo',
    ctaHref: '/desarrollos',
    imagen: '/imagenes/banner-inversion-patrimonio.jpg',
  },
  {
    id: 'banner-financiamiento',
    eyebrow: 'Planes directos 0% interés',
    titulo: 'Calcula tu mensualidad sin letras chiquitas',
    subtitulo: 'Simula enganche, plazo de 12 a 72 meses y proyección de amortización exacta antes de apartar.',
    ctaTexto: 'Abrir simulador',
    ctaHref: '/financiamiento',
    imagen: '/imagenes/valle-sur-masterplan.jpg',
  },
  {
    id: 'banner-barranca',
    eyebrow: 'Naturaleza y plusvalía',
    titulo: 'Fraccionamientos diseñados para perdurar',
    subtitulo: 'Áreas verdes vivas, casa club, terrazas rooftop y urbanización con certeza jurídica integral.',
    ctaTexto: 'Conoce Ruiz Inmobiliaria',
    ctaHref: '/nosotros',
    imagen: '/imagenes/barranca-panoramica.jpg',
  },
  {
    id: 'banner-asesoria',
    eyebrow: 'Atención presencial en Loma Dorada',
    titulo: 'Agenda un recorrido guiado en sitio',
    subtitulo: 'Nuestro equipo te acompaña en Tonalá, Tlajomulco e Ixtlahuacán del Río para conocer cada terreno.',
    ctaTexto: 'Agendar cita ahora',
    ctaHref: '/soporte',
    imagen: '/imagenes/amenidad-rooftop-terraza.jpg',
  },
]

export const ETAPAS_CONSOLIDADAS: EtapaConsolidada[] = [
  {
    id: 'consolidado-loma-norte',
    nombre: 'ETAPA I · LOMA NORTE',
    ubicacion: 'Tonalá, Jalisco',
    tipo: 'Terrenos habitacionales',
    unidades: 'Vialidades y pórtico concluidos',
    estatus: 'URBANIZACIÓN CONSOLIDADA',
    imagen: '/imagenes/hero-desarrollo.jpg',
  },
  {
    id: 'consolidado-parque-central',
    nombre: 'ETAPA II · PARQUE CENTRAL',
    ubicacion: 'Tonalá, Jalisco',
    tipo: 'Lotes frente a área verde',
    unidades: 'Infraestructura entregada',
    estatus: 'COMUNIDAD HABITADA',
    imagen: '/imagenes/amenidades-parque.jpg',
  },
  {
    id: 'consolidado-privada-roble',
    nombre: 'PRIVADA DEL ROBLE',
    ubicacion: 'Corredor Sur, Jalisco',
    tipo: 'Lotes residenciales',
    unidades: 'Escrituración y contratos activos',
    estatus: '100% TRAZADO',
    imagen: '/imagenes/producto-lotes.jpg',
  },
  {
    id: 'consolidado-paseo-sur',
    nombre: 'PASEO SUR RESIDENCIAL',
    ubicacion: 'Tlajomulco de Zúñiga, Jalisco',
    tipo: 'Lotes mixtos y vivienda',
    unidades: 'Circuito pavimentado e ingreso',
    estatus: 'OBRA CONSOLIDADA',
    imagen: '/imagenes/casa-club.jpg',
  },
]
