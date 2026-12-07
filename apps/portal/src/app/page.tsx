import type { Metadata } from 'next'
import {
  infra,
  listarBloquesPublicos,
  listarDesarrollosPublicos,
  listarNoticiasPublicas,
  obtenerConfiguracionPublica,
} from '@ruiz/operaciones'

export const metadata: Metadata = {
  title: 'Terrenos y desarrollos patrimoniales en Jalisco',
  description: 'Explora desarrollos residenciales en Jalisco, planos interactivos por lote, simulador de financiamiento directo sin intereses y portal de clientes.',
}
import {
  FondoCrossfade,
  IconoCalculadora,
  IconoEscudo,
  IconoFlecha,
  IconoMapa,
  IconoSoporte,
  IconoUbicacion,
  type ImagenGaleria,
  IsotipoRuiz,
  RevelarScroll,
} from '@ruiz/ui'
import Link from 'next/link'
import { CarruselPromocionesTya } from '@/componentes/carrusel-promociones-tya'
import { CarruselTipologiasTya } from '@/componentes/carrusel-tipologias-tya'
import { CatalogoDesarrollos } from '@/componentes/catalogo-desarrollos'
import { FormularioContactoTya } from '@/componentes/formulario-contacto-tya'
import { HeroBuscadorTya } from '@/componentes/hero-buscador-tya'
import { SimuladorFinanciamiento } from '@/componentes/simulador-financiamiento'
import {
  BANNERS_PROMOCIONALES,
  type BannerPromocional,
  NOTICIAS_RUIZ,
  TIPOLOGIAS_TYA,
  editorialDeDesarrollo,
} from '@/lib/editorial-desarrollos'

/** Panorámicas cinematográficas de Jalisco para el Hero full-bleed. */
const FONDOS_SITIO: ImagenGaleria[] = [
  {
    src: '/imagenes/barranca-panoramica.jpg',
    alt: 'Desarrollo residencial frente a la barranca al atardecer en Jalisco',
  },
  {
    src: '/imagenes/banner-inversion-patrimonio.jpg',
    alt: 'Pórtico residencial iluminado en travertino con espejo de agua',
  },
  {
    src: '/imagenes/valle-sur-masterplan.jpg',
    alt: 'Avenida residencial amplia frente a parque lineal en Jalisco',
  },
  {
    src: '/imagenes/mirador-colimilla.jpg',
    alt: 'Mirador residencial al crepúsculo en Camino a Colimilla',
  },
]

const PREGUNTAS_FRECUENTES = [
  {
    pregunta: '¿Cómo funciona el apartado en línea y cuánto tiempo dura?',
    respuesta:
      'Una vez que inicias sesión con tu invitación personal, seleccionas cualquier lote disponible en el plano o tabla y realizas el pago de apartado mediante Quentli. El lote queda reservado inmediatamente para ti con vigencia visible desde Mis lotes.',
  },
  {
    pregunta: '¿Los planes mensuales tienen intereses ocultos o comisiones extra?',
    respuesta:
      'No. El precio de venta se calcula directamente por superficie exacta y se fija al formalizar tu contrato a plazo sin intereses, con saldo y mensualidades transparentes al centavo.',
  },
  {
    pregunta: '¿Qué comprobantes y documentos oficiales recibo en mi portal?',
    respuesta:
      'Cada abono validado emite un recibo PDF con folio rastreable. Al formalizar tu compra también puedes consultar y descargar la versión vigente de tu contrato desde Mis lotes.',
  },
  {
    pregunta: '¿Cómo protegen mis datos personales y expedientes?',
    respuesta:
      'Los datos sensibles se cifran con AES-256-GCM y cumplimos íntegramente con la LFPDPPP. Desde el apartado Privacidad y ARCO puedes descargar tu expediente completo en JSON o registrar solicitudes en cualquier momento.',
  },
] as const

export default async function Inicio() {
  const { db } = infra()
  const [desarrollos, cfg, noticiasDb, bloquesBanners, bloquesFaqs] = await Promise.all([
    listarDesarrollosPublicos(db, new Date()),
    obtenerConfiguracionPublica(db),
    listarNoticiasPublicas(db),
    listarBloquesPublicos(db, 'banner'),
    listarBloquesPublicos(db, 'faq'),
  ])
  const totalDisponibles = desarrollos.reduce((acc, d) => acc + d.lotesDisponibles, 0)
  const galerias = desarrollos.map((d) => editorialDeDesarrollo(d).galeria)
  const ubicaciones = [...new Set(desarrollos.map((d) => d.ubicacion).filter((u): u is string => Boolean(u)))]
  const tipos = [...new Set(desarrollos.map((d) => d.tipo ?? 'Desarrollo residencial'))]

  const noticiasDestacadas =
    noticiasDb.length > 0
      ? noticiasDb.slice(0, 3).map((n) => ({
          id: n.slug,
          medio: n.medio,
          fecha: n.fechaPublicacion,
          titulo: n.titulo,
          resumen: n.resumen,
          imagen: n.imagenUrl ?? '/imagenes/noticia-urbanismo-jalisco.jpg',
        }))
      : NOTICIAS_RUIZ.slice(0, 3)

  const bannersActivos: BannerPromocional[] =
    bloquesBanners.length > 0
      ? bloquesBanners.map((b) => ({
          id: b.clave,
          eyebrow: String(b.datos.etiqueta ?? 'PROMOCIÓN'),
          titulo: String(b.datos.titulo ?? ''),
          subtitulo: String(b.datos.detalle ?? ''),
          ctaTexto: String(b.datos.ctaTexto ?? 'Explorar'),
          ctaHref: String(b.datos.ctaHref ?? '/desarrollos'),
          imagen: b.imagenUrl ?? '/imagenes/banner-inversion-patrimonio.jpg',
        }))
      : BANNERS_PROMOCIONALES

  const faqsActivas =
    bloquesFaqs.length > 0
      ? bloquesFaqs.map((b) => ({
          pregunta: String(b.datos.pregunta ?? ''),
          respuesta: String(b.datos.respuesta ?? ''),
        }))
      : PREGUNTAS_FRECUENTES

  return (
    <main id="inicio">
      {/* 1. Hero 90vh Full-Bleed estilo tya.com.mx */}
      <section className="relative flex min-h-[90vh] flex-col justify-between overflow-hidden bg-oscuro pt-28 pb-10 text-sobre-marca">
        <FondoCrossfade imagenes={FONDOS_SITIO} intervaloMs={6000} />
        <div className="pointer-events-none absolute inset-0 z-10 bg-linear-to-r from-oscuro/88 via-oscuro/62 to-oscuro/42" />

        <div className="relative z-20 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-12 px-4 sm:px-6">
          <div className="animar-entrada ml-auto max-w-2xl pt-4 text-right">
            <p className="sombra-texto-hero text-2xl font-bold tracking-tight text-sobre-marca uppercase sm:text-3xl lg:text-[2.75rem] lg:leading-[1.08]">
              Transformamos la experiencia de invertir en patrimonio con certeza.
            </p>
          </div>

          <div className="grid gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:items-end">
            <div className="animar-entrada escalon-1">
              <HeroBuscadorTya ubicaciones={ubicaciones} tipos={tipos} />
            </div>

            <div className="animar-entrada escalon-2 lg:text-right">
              <h1 className="sombra-texto-hero text-3xl font-bold tracking-tight text-sobre-marca uppercase sm:text-4xl lg:text-[3rem] lg:leading-[1.08]">
                {cfg.portada.tituloHero}
              </h1>
            </div>
          </div>

          <div className="flex justify-center pt-2">
            <a
              href="#desarrollos"
              className="inline-flex items-center gap-2 border-b border-sobre-marca/35 pb-1 text-xs font-medium tracking-[0.2em] text-sobre-marca/85 uppercase transition-colors hover:border-acento hover:text-acento"
            >
              <span>Explora los desarrollos ↓</span>
            </a>
          </div>
        </div>
      </section>

      {/* 1B. Banda arquitectónica — Centro de funciones y rutas principales */}
      <section aria-labelledby="titulo-herramientas-portal" className="border-b border-borde bg-superficie py-12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <RevelarScroll direccion="abajo">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-borde pb-5">
              <div>
                <p className="text-xs font-bold tracking-widest text-botanico uppercase">Arquitectura clara y sin fricción</p>
                <h2 id="titulo-herramientas-portal" className="mt-1 text-xl font-bold tracking-tight text-texto uppercase sm:text-2xl">
                  Explora nuestras herramientas y servicios
                </h2>
              </div>
              <p className="max-w-md text-xs leading-relaxed text-tenue">
                Cada etapa desde tu primera cotización hasta la escritura pública en un menú estructurado y verificable.
              </p>
            </div>
          </RevelarScroll>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="tarjeta-funcion flex flex-col justify-between gap-4 border border-borde bg-fondo p-5 sombra-tarjeta">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="bg-oscuro px-2 py-0.5 text-[10px] font-bold tracking-wider text-acento uppercase">
                    01 · Catálogo
                  </span>
                  <span className="inline-flex size-9 items-center justify-center bg-marca-suave text-marca-fuerte">
                    <IconoMapa className="size-4.5" />
                  </span>
                </div>
                <div>
                  <h3 className="font-semibold text-texto">Planos y disponibilidad</h3>
                  <p className="mt-1 text-xs leading-relaxed text-tenue">
                    Recorre lotificaciones interactivas, medidas por lote y precios vigentes en tiempo real.
                  </p>
                </div>
              </div>
              <Link
                href="/desarrollos"
                className="inline-flex items-center justify-between border-t border-borde pt-3 text-xs font-semibold text-editorial hover:text-marca-fuerte"
              >
                <span>Explorar fraccionamientos</span>
                <IconoFlecha className="tarjeta-funcion-indicador size-3.5" />
              </Link>
            </div>

            <div className="tarjeta-funcion flex flex-col justify-between gap-4 border border-borde bg-fondo p-5 sombra-tarjeta">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="bg-oscuro px-2 py-0.5 text-[10px] font-bold tracking-wider text-acento uppercase">
                    02 · Simulador
                  </span>
                  <span className="inline-flex size-9 items-center justify-center bg-marca-suave text-marca-fuerte">
                    <IconoCalculadora className="size-4.5" />
                  </span>
                </div>
                <div>
                  <h3 className="font-semibold text-texto">Planes de financiamiento</h3>
                  <p className="mt-1 text-xs leading-relaxed text-tenue">
                    Calcula enganches, corridas fijas y mensualidades directas con claridad al centavo.
                  </p>
                </div>
              </div>
              <Link
                href="/financiamiento"
                className="inline-flex items-center justify-between border-t border-borde pt-3 text-xs font-semibold text-editorial hover:text-marca-fuerte"
              >
                <span>Simular plan de pago</span>
                <IconoFlecha className="tarjeta-funcion-indicador size-3.5" />
              </Link>
            </div>

            <div className="tarjeta-funcion flex flex-col justify-between gap-4 border border-borde bg-fondo p-5 sombra-tarjeta">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="bg-oscuro px-2 py-0.5 text-[10px] font-bold tracking-wider text-acento uppercase">
                    03 · Portal KYC
                  </span>
                  <span className="inline-flex size-9 items-center justify-center bg-marca-suave text-marca-fuerte">
                    <IconoEscudo className="size-4.5" />
                  </span>
                </div>
                <div>
                  <h3 className="font-semibold text-texto">Bóveda patrimonial</h3>
                  <p className="mt-1 text-xs leading-relaxed text-tenue">
                    Consulta tus contratos digitales, fechas exigibles de pago y recibos Quentli foliados.
                  </p>
                </div>
              </div>
              <Link
                href="/login"
                className="inline-flex items-center justify-between border-t border-borde pt-3 text-xs font-semibold text-editorial hover:text-marca-fuerte"
              >
                <span>Ingresar a mi portal</span>
                <IconoFlecha className="tarjeta-funcion-indicador size-3.5" />
              </Link>
            </div>

            <div className="tarjeta-funcion flex flex-col justify-between gap-4 border border-borde bg-fondo p-5 sombra-tarjeta">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="bg-oscuro px-2 py-0.5 text-[10px] font-bold tracking-wider text-acento uppercase">
                    04 · Asistencia
                  </span>
                  <span className="inline-flex size-9 items-center justify-center bg-marca-suave text-marca-fuerte">
                    <IconoSoporte className="size-4.5" />
                  </span>
                </div>
                <div>
                  <h3 className="font-semibold text-texto">Asesoría y soporte</h3>
                  <p className="mt-1 text-xs leading-relaxed text-tenue">
                    Acompañamiento legal LFPDPPP, recorridos presenciales y seguimiento personalizado.
                  </p>
                </div>
              </div>
              <Link
                href="/soporte"
                className="inline-flex items-center justify-between border-t border-borde pt-3 text-xs font-semibold text-editorial hover:text-marca-fuerte"
              >
                <span>Solicitar asesoría</span>
                <IconoFlecha className="tarjeta-funcion-indicador size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Banda gris claro #EEEEEE — Impacto y cifras institucionales */}
      <section id="empresa" className="scroll-mt-20 border-b border-borde bg-superficie-tenue py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <RevelarScroll direccion="abajo">
            <h2 className="mx-auto max-w-4xl text-center text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">
              Nuestros desarrollos impactan positivamente el futuro de cada familia
            </h2>
          </RevelarScroll>

          <dl className="mt-12 grid grid-cols-2 gap-8 border-y border-borde-fuerte/50 py-10 text-center lg:grid-cols-4">
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">{desarrollos.length}</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Desarrollos en portafolio</dt>
            </div>
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">{totalDisponibles}</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Lotes disponibles hoy</dt>
            </div>
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">0%</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Interés en planes directos</dt>
            </div>
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">100%</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Trazabilidad auditable</dt>
            </div>
          </dl>

          <RevelarScroll direccion="abajo" retardo={100}>
            <div className="mt-14 grid items-center gap-10 lg:grid-cols-[1.35fr_0.65fr]">
              <div className="space-y-4">
                <p className="text-xs font-bold tracking-widest text-botanico uppercase">OTRU ASOCIADOS S.A. DE C.V.</p>
                <h3 className="text-xl font-bold tracking-tight text-texto uppercase sm:text-2xl">
                  En Ruiz Inmobiliaria le damos nueva certeza a tu patrimonio residencial
                </h3>
                <p className="text-sm leading-relaxed text-texto">
                  Ofrecemos tierra urbanizada de alto valor en Jalisco mediante fraccionamientos armónicos con vialidades duraderas, áreas verdes vivas y una plataforma financiera transparente al centavo desde el apartado hasta la escrituración.
                </p>
                <p className="text-sm leading-relaxed text-tenue">
                  Cada proyecto integra planimetría CAD interactiva, cobro cifrado por pasarela, contratos auditables y cumplimiento estricto de la LFPDPPP.
                </p>
                <div className="pt-2">
                  <Link
                    href="/nosotros"
                    className="inline-flex items-center gap-2 text-sm font-bold text-editorial underline underline-offset-4 transition-colors hover:text-marca-fuerte"
                  >
                    <span>Conoce Ruiz Inmobiliaria &gt;&gt;</span>
                  </Link>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-4 border border-borde bg-superficie p-8 text-center">
                <IsotipoRuiz className="h-28" />
                <div>
                  <p className="text-sm font-bold tracking-[0.16em] text-texto uppercase">Ruiz Inmobiliaria</p>
                  <p className="mt-1 text-xs font-medium tracking-wider text-tenue uppercase">Certeza en tierra y operación</p>
                </div>
              </div>
            </div>
          </RevelarScroll>
        </div>
      </section>

      {/* 3. Banda blanca #FFFFFF — 8 Tipologías funcionales estilo .espacios-funcionales */}
      <section className="bg-fondo py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <RevelarScroll direccion="abajo">
            <div className="mx-auto max-w-3xl text-center">
              <h2 className="text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">
                Espacios funcionales que evolucionan la experiencia de tu vida
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-tenue">
                Recorre nuestras tipologías residenciales, panorámicas, ecológicas y amenidades en Jalisco.
              </p>
            </div>
          </RevelarScroll>

          <div className="mt-10">
            <CarruselTipologiasTya tipologias={TIPOLOGIAS_TYA} />
          </div>

          <div className="mx-auto mt-12 max-w-3xl text-center">
            <h3 className="text-lg font-bold tracking-tight text-texto uppercase sm:text-xl">
              Convertimos espacios con gran ubicación en lugares referentes para tu patrimonio
            </h3>
            <p className="mt-2 text-xs font-medium tracking-widest text-tenue uppercase">
              Espacios sustentables · Urbanización real · Disponibilidad en vivo
            </p>
          </div>
        </div>
      </section>

      {/* 4. Banda oscura #292C36 — Catálogo interactivo de desarrollos */}
      <section id="desarrollos" className="scroll-mt-20 border-y border-oscuro-suave bg-oscuro py-16 text-sobre-marca">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <RevelarScroll direccion="abajo">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl space-y-2">
                <p className="text-sm font-medium text-sobre-marca/80">¿Dónde quieres invertir?</p>
                <p className="text-sm leading-relaxed text-sobre-marca/85">
                  Creamos comunidades que realmente unen vidas, modernidad y naturaleza.
                </p>
                <h2 className="pt-1 text-2xl font-bold tracking-tight text-acento uppercase sm:text-3xl">
                  Te ayudamos a encontrar tu espacio ideal
                </h2>
              </div>
              <Link
                href="/soporte"
                className="boton-animado inline-flex items-center gap-2 border border-acento/60 px-5 py-2.5 text-xs font-bold tracking-wider text-acento uppercase hover:bg-acento hover:text-oscuro"
              >
                <span>Asesoría personalizada</span>
                <IconoFlecha className="size-3.5" />
              </Link>
            </div>
          </RevelarScroll>

          <CatalogoDesarrollos desarrollos={desarrollos} galerias={galerias} />
        </div>
      </section>

      {/* 5. Banda blanca #FFFFFF — ¿Quieres saber más? (2 columnas exactas estilo .contact-form) */}
      <section id="contacto" className="scroll-mt-20 bg-fondo py-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <RevelarScroll direccion="abajo">
            <FormularioContactoTya
              variante="tya"
              desarrollos={desarrollos.map((d) => d.nombre)}
              titulo="¿Quieres saber más?"
              subtitulo="Déjanos tus datos para enviarte precios actualizados, disponibilidad por manzana o agendar un recorrido guiado."
            />
          </RevelarScroll>

          <RevelarScroll direccion="abajo" retardo={100}>
            <aside className="overflow-hidden border border-borde bg-oscuro text-sobre-marca">
              <div className="aspect-[16/10] overflow-hidden">
                <img
                  src="/imagenes/lifestyle-familia-contacto.jpg"
                  alt="Recorrido con asesor inmobiliario de Ruiz Inmobiliaria"
                  className="size-full object-cover"
                />
              </div>
              <div className="grid gap-3 p-6">
                <p className="text-xs font-bold tracking-widest text-acento uppercase">Atención directa en Jalisco</p>
                <p className="flex items-start gap-2 text-xs leading-relaxed text-sobre-marca/90">
                  <IconoUbicacion className="mt-0.5 size-4 shrink-0 text-acento" />
                  <span>{cfg.contacto.domicilio}</span>
                </p>
                <p className="flex items-center gap-2 text-xs text-sobre-marca/90">
                  <IconoSoporte className="size-4 shrink-0 text-acento" />
                  <span className="cifra">Teléfono directo: {cfg.contacto.telefonoPrincipal}</span>
                </p>
              </div>
            </aside>
          </RevelarScroll>
        </div>
      </section>

      {/* 6. Banda gris claro #EEEEEE — Noticias y avances */}
      {cfg.portada.mostrarNoticias ? (
      <section className="border-t border-borde bg-superficie-tenue py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-widest text-tenue uppercase">Actualidad y avances</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">Noticias</h2>
            </div>
            <Link
              href="/noticias"
              className="text-xs font-bold tracking-wider text-editorial uppercase underline underline-offset-4 hover:text-marca-fuerte"
            >
              Ver todas las noticias →
            </Link>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {noticiasDestacadas.map((n) => (
              <article key={n.id} className="flex flex-col overflow-hidden border border-borde bg-superficie">
                <div className="aspect-[16/10] overflow-hidden bg-oscuro">
                  <img src={n.imagen} alt={n.titulo} className="size-full object-cover transition-transform duration-500 hover:scale-105" />
                </div>
                <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold tracking-wider text-tenue uppercase">
                      {n.medio} · {n.fecha}
                    </p>
                    <h3 className="text-sm font-bold leading-snug text-texto uppercase">{n.titulo}</h3>
                    <p className="text-sm leading-relaxed text-tenue">{n.resumen}</p>
                  </div>
                  <Link
                    href="/noticias"
                    className="self-start text-xs font-bold text-editorial underline underline-offset-4 hover:text-marca-fuerte"
                  >
                    Leer más
                  </Link>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-borde-fuerte/50 pt-8">
            <p className="text-sm font-bold tracking-wider text-texto uppercase">Sé parte de nuestra comunidad</p>
            <div className="flex flex-wrap gap-3 text-xs">
              <Link href="/noticias" className="btn-tya-outline px-5 py-2 uppercase">
                Sala de noticias
              </Link>
              <Link href="/soporte" className="btn-tya px-5 py-2 uppercase">
                Atención a clientes
              </Link>
            </div>
          </div>
        </div>
      </section>
      ) : null}

      {/* 7. Carrusel de Banners Promocionales Full-Width estilo .slider-promociones.green-nav */}
      {cfg.portada.mostrarBanners ? <CarruselPromocionesTya banners={bannersActivos} /> : null}

      {/* 8. Banda blanca #FFFFFF — Simulador financiero + Preguntas frecuentes */}
      <section id="calculadora" className="scroll-mt-20 bg-fondo py-16">
        <div className="mx-auto grid max-w-6xl gap-14 px-4 sm:px-6">
          <RevelarScroll direccion="abajo">
            <SimuladorFinanciamiento desarrollos={desarrollos} />
          </RevelarScroll>

          <div id="preguntas" className="scroll-mt-24 grid gap-8 border-t border-borde pt-12 lg:grid-cols-[1.2fr_0.8fr] lg:items-start">
            <div>
              <p className="text-xs font-bold tracking-widest text-botanico uppercase">Transparencia y respaldo</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">Preguntas frecuentes</h2>
              <p className="mt-1.5 text-sm text-tenue">
                Todo lo que necesitas saber antes de apartar tu terreno o consultar tu expediente en línea.
              </p>

              <div className="mt-6 border-t border-texto">
                {faqsActivas.map((item) => (
                  <details key={item.pregunta} className="group border-b border-texto py-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-texto">
                      <span>{item.pregunta}</span>
                      <span className="inline-flex size-6 shrink-0 items-center justify-center border border-texto text-xs font-bold text-texto transition-transform group-open:rotate-45">
                        +
                      </span>
                    </summary>
                    <p className="mt-3 text-sm leading-relaxed text-tenue">{item.respuesta}</p>
                  </details>
                ))}
              </div>
            </div>

            <div className="border border-borde bg-superficie-tenue p-6 sm:p-8">
              <p className="text-xs font-bold tracking-widest text-botanico uppercase">Recorridos y cotizaciones</p>
              <h3 className="mt-1.5 text-lg font-bold text-texto uppercase">¿Listo para conocer tu próximo lote?</h3>
              <p className="mt-2 text-sm leading-relaxed text-tenue">
                Agenda una visita presencial, explora nuestra herramienta de financiamiento o entra directo al catálogo completo.
              </p>
              <div className="mt-6 flex flex-wrap gap-3 text-xs tracking-wider uppercase">
                <Link href="/soporte" className="btn-tya px-6 py-3">
                  <span>Agendar visita o escribir</span>
                  <IconoFlecha className="size-3.5" />
                </Link>
                <Link href="/financiamiento" className="btn-tya-outline px-5 py-3">
                  Ver modalidades
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
