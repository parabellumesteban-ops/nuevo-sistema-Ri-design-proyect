import type { Metadata } from 'next'
import {
  infra,
  listarBloquesPublicos,
  listarDesarrollosPublicos,
  listarNoticiasPublicas,
  obtenerConfiguracionPublica,
} from '@ruiz/operaciones'
import {
  FondoCrossfade,
  IconoCalculadora,
  IconoContrato,
  IconoEscudo,
  IconoFlecha,
  IconoMapa,
  IconoPagos,
  IconoSoporte,
  IconoUbicacion,
  type ImagenGaleria,
  RevelarScroll,
} from '@ruiz/ui'
import Link from 'next/link'
import { CarruselPromocionesTya } from '@/componentes/carrusel-promociones-tya'
import { CatalogoDesarrollos } from '@/componentes/catalogo-desarrollos'
import { FormularioContactoTya } from '@/componentes/formulario-contacto-tya'
import { HeroBuscadorTya } from '@/componentes/hero-buscador-tya'
import { SimuladorFinanciamiento } from '@/componentes/simulador-financiamiento'
import { BANNERS_PROMOCIONALES, type BannerPromocional, NOTICIAS_RUIZ, editorialDeDesarrollo } from '@/lib/editorial-desarrollos'
import { LOGOS_DESARROLLOS } from '@/lib/marca-desarrollos'

export const metadata: Metadata = {
  title: 'Terrenos y desarrollos patrimoniales en Jalisco',
  description:
    'Explora desarrollos en Jalisco con planos interactivos por lote, simula tu plan directo sin intereses y da seguimiento a tus pagos desde el portal de clientes.',
}

/** Territorio y ubicación: vistas aéreas para la portada (imágenes ilustrativas). */
const FONDOS_SITIO: ImagenGaleria[] = [
  { src: '/imagenes/barranca-panoramica.jpg', alt: 'Vista aérea de lotes urbanizados frente a la barranca al atardecer' },
  { src: '/imagenes/producto-lotes.jpg', alt: 'Glorieta adoquinada y lotes con áreas verdes' },
  { src: '/imagenes/valle-sur-masterplan.jpg', alt: 'Avenida residencial frente a parque lineal' },
]

const PREGUNTAS_FRECUENTES = [
  {
    pregunta: '¿Cómo aparto un lote y cuánto tiempo queda reservado?',
    respuesta:
      'Con tu invitación personal entras al portal, eliges un lote disponible en el plano y pagas el apartado en línea. El lote queda a tu nombre y la vigencia del apartado aparece en Mis lotes.',
  },
  {
    pregunta: '¿El plan directo tiene intereses o comisiones ocultas?',
    respuesta:
      'No. El plan directo es sin intereses: el precio se fija al formalizar tu contrato y tu saldo y mensualidades se muestran completos desde el primer día.',
  },
  {
    pregunta: '¿Qué documentos recibo en mi portal?',
    respuesta:
      'Cada pago validado genera un recibo en PDF con folio. Cuando formalizas tu compra, también puedes descargar la versión vigente de tu contrato desde Mis lotes.',
  },
  {
    pregunta: '¿Cómo cuidan mis datos personales?',
    respuesta:
      'Tus datos sensibles se guardan cifrados y tratamos tu información conforme a la Ley Federal de Protección de Datos Personales. Desde Privacidad puedes consultar tu expediente o ejercer tus derechos ARCO.',
  },
] as const

function formatoMxn(centavos: number): string {
  return (centavos / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })
}

/** Ruta de compra: cada paso apunta a la función real del portal que lo resuelve. */
const RECORRIDO = [
  {
    icono: IconoMapa,
    titulo: 'Explora el plano',
    detalle: 'Recorre cada desarrollo lote por lote: medidas, ubicación y disponibilidad al momento.',
    href: '/desarrollos',
    accion: 'Ver desarrollos',
  },
  {
    icono: IconoCalculadora,
    titulo: 'Simula tu plan',
    detalle: 'Elige enganche y plazo. Ves tu mensualidad exacta, sin intereses, antes de decidir.',
    href: '#calculadora',
    accion: 'Abrir simulador',
  },
  {
    icono: IconoEscudo,
    titulo: 'Aparta en línea',
    detalle: 'Con tu invitación personal reservas el lote desde el portal con pago seguro.',
    href: '/login',
    accion: 'Entrar al portal',
  },
  {
    icono: IconoContrato,
    titulo: 'Construye tu patrimonio',
    detalle: 'Consulta tu saldo, paga tus cuotas y descarga recibos y contrato cuando lo necesites.',
    href: '/mis-pagos',
    accion: 'Ver mis pagos',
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
  const apartados = desarrollos.map((d) => d.montoApartadoCentavos).filter((m) => m > 0)
  const apartadoDesde = apartados.length > 0 ? Math.min(...apartados) : null
  const galerias = desarrollos.map((d) => editorialDeDesarrollo(d).galeria)
  const ubicaciones = [...new Set(desarrollos.map((d) => d.ubicacion).filter((u): u is string => Boolean(u)))]
  const tipos = [...new Set(desarrollos.map((d) => d.tipo ?? 'Desarrollo residencial'))]
  const { portada, contacto } = cfg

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
  const [noticiaPrincipal, ...noticiasSecundarias] = noticiasDestacadas

  const bannersActivos: BannerPromocional[] =
    bloquesBanners.length > 0
      ? bloquesBanners.map((b) => ({
          id: b.clave,
          eyebrow: String(b.datos.etiqueta ?? 'Promoción'),
          titulo: String(b.datos.titulo ?? ''),
          subtitulo: String(b.datos.detalle ?? ''),
          ctaTexto: String(b.datos.ctaTexto ?? 'Explorar'),
          ctaHref: String(b.datos.ctaHref ?? '/desarrollos'),
          imagen: b.imagenUrl ?? '/imagenes/banner-inversion-patrimonio.jpg',
        }))
      : BANNERS_PROMOCIONALES

  const faqsActivas =
    bloquesFaqs.length > 0
      ? bloquesFaqs.map((b) => ({ pregunta: String(b.datos.pregunta ?? ''), respuesta: String(b.datos.respuesta ?? '') }))
      : PREGUNTAS_FRECUENTES

  return (
    <main id="inicio">
      {/* Portada: territorio a sangre, mensaje editable desde el panel y buscador conectado al catálogo. */}
      <section className="relative isolate flex min-h-[100dvh] flex-col overflow-hidden bg-profundo text-sobre-marca">
        <FondoCrossfade imagenes={FONDOS_SITIO} intervaloMs={7000} className="-z-20" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-profundo/90 via-profundo/55 to-profundo/10" />
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 h-2/5 bg-linear-to-t from-profundo/85 to-transparent" />

        <div className="mx-auto grid w-full max-w-7xl flex-1 content-end gap-10 px-4 pt-28 pb-10 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-end lg:gap-14 lg:px-8 lg:pb-16">
          <div className="grid max-w-2xl gap-6">
            <h1 className="animar-entrada titulo-display sombra-texto-hero text-4xl text-sobre-marca sm:text-5xl lg:text-6xl">
              {portada.tituloHero}
            </h1>
            <p className="animar-entrada escalon-1 texto-cuerpo max-w-xl text-base text-sobre-marca/85 sm:text-lg">
              {portada.subtituloHero}
            </p>
            <div className="animar-entrada escalon-2 flex flex-wrap gap-3">
              <Link href={portada.ctaPrincipalUrl} className="boton-primario h-12 px-6 text-sm">
                <span>{portada.ctaPrincipalTexto}</span>
                <IconoFlecha className="flecha-cta size-4" />
              </Link>
              <Link href={portada.ctaSecundarioUrl} className="boton-claro h-12 px-6 text-sm">
                {portada.ctaSecundarioTexto}
              </Link>
            </div>
          </div>

          <div className="animar-entrada escalon-3 w-full lg:max-w-md lg:justify-self-end">
            <HeroBuscadorTya ubicaciones={ubicaciones} tipos={tipos} />
          </div>
        </div>
      </section>

      {/* Cifras verificables del catálogo vivo (no proyecciones). */}
      <section aria-label="El catálogo hoy" className="border-b border-borde bg-superficie">
        <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-px bg-borde lg:grid-cols-4">
          {[
            { valor: String(desarrollos.length), etiqueta: desarrollos.length === 1 ? 'Desarrollo en venta' : 'Desarrollos en venta' },
            { valor: String(totalDisponibles), etiqueta: 'Lotes disponibles hoy' },
            { valor: apartadoDesde !== null ? formatoMxn(apartadoDesde) : 'Por definir', etiqueta: 'Apartado desde' },
            { valor: '0%', etiqueta: 'Interés en plan directo' },
          ].map((c) => (
            <div key={c.etiqueta} className="flex flex-col-reverse gap-1 bg-superficie px-4 py-7 sm:px-8 lg:py-9">
              <dt className="text-sm text-tenue">{c.etiqueta}</dt>
              <dd className="cifra titulo-seccion text-3xl text-texto sm:text-4xl">{c.valor}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Recorrido de compra: del plano a tu portal. Cada paso enlaza la función que lo resuelve. */}
      <section aria-labelledby="titulo-recorrido" className="bg-fondo py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid max-w-2xl gap-3">
            <p className="text-sm font-semibold text-botanico">Así compras con Ruiz Inmobiliaria</p>
            <h2 id="titulo-recorrido" className="titulo-seccion text-3xl text-texto sm:text-4xl">
              De ver el plano a tener tu patrimonio, todo en un mismo lugar.
            </h2>
          </div>

          <RevelarScroll como="ol" className="relative mt-14 grid gap-10 md:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            <span
              aria-hidden="true"
              className="trazo-recorrido absolute top-6 right-[12%] left-6 hidden h-px bg-linear-to-r from-acento via-naturaleza to-cielo lg:block"
            />
            {RECORRIDO.map((paso) => {
              const Icono = paso.icono
              return (
                <li key={paso.titulo} className="paso-recorrido relative grid content-start gap-4">
                  <span className="relative inline-flex size-12 items-center justify-center rounded-full border border-borde bg-superficie text-oscuro sombra-tarjeta">
                    <Icono className="size-5" />
                  </span>
                  <h3 className="text-lg font-semibold text-texto">{paso.titulo}</h3>
                  <p className="texto-cuerpo max-w-xs text-sm text-tenue">{paso.detalle}</p>
                  <Link href={paso.href} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-oscuro hover:text-texto">
                    <span className="border-b border-acento pb-0.5">{paso.accion}</span>
                    <IconoFlecha className="flecha-cta size-3.5" />
                  </Link>
                </li>
              )
            })}
          </RevelarScroll>
        </div>
      </section>

      {/* Catálogo vivo sobre verde institucional, con los logotipos oficiales de cada desarrollo. */}
      <section id="desarrollos" className="relative isolate scroll-mt-20 overflow-hidden bg-oscuro py-20 text-sobre-marca lg:py-28">
        <div aria-hidden="true" className="textura-topografica-clara pointer-events-none absolute inset-0 -z-10" />
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <RevelarScroll className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-end">
            <div className="grid gap-4">
              <h2 className="titulo-seccion text-3xl text-sobre-marca sm:text-4xl">Encuentra el terreno para tu siguiente etapa.</h2>
              <p className="texto-cuerpo max-w-lg text-sobre-marca/80">
                Compara desarrollos por ubicación, apartado y lotes disponibles. Cada cifra viene del plano vigente.
              </p>
            </div>
            <ul aria-label="Nuestros desarrollos" className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-3">
              {LOGOS_DESARROLLOS.map((l) => (
                <li key={l.clave} className="flex aspect-[4/3] items-center justify-center rounded-control bg-sobre-marca/[0.06] p-1">
                  <img src={l.src} alt={l.nombre} width={1080} height={1080} loading="lazy" className="size-full object-contain" />
                </li>
              ))}
            </ul>
          </RevelarScroll>

          <CatalogoDesarrollos desarrollos={desarrollos} galerias={galerias} />
        </div>
      </section>

      {/* Simulador: la decisión financiera, transparente al centavo. */}
      <section id="calculadora" className="scroll-mt-20 bg-fondo py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:px-8">
          <div className="grid max-w-2xl gap-3">
            <h2 className="titulo-seccion text-3xl text-texto sm:text-4xl">Calcula tu mensualidad antes de decidir.</h2>
            <p className="texto-cuerpo text-tenue">
              El simulador usa las mismas reglas con las que se formaliza tu contrato: plan directo y sin intereses.
            </p>
          </div>
          <RevelarScroll>
            <SimuladorFinanciamiento desarrollos={desarrollos} />
          </RevelarScroll>
        </div>
      </section>

      {/* Después de comprar: lo que resuelve el portal de clientes. */}
      <section aria-labelledby="titulo-portal" className="superficie-calma py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid max-w-2xl gap-3">
            <p className="text-sm font-semibold text-botanico">Portal de clientes</p>
            <h2 id="titulo-portal" className="titulo-seccion text-3xl text-texto sm:text-4xl">
              Tu patrimonio, claro en todo momento.
            </h2>
          </div>

          <RevelarScroll className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-12 lg:grid-rows-2">
            <article className="group relative isolate col-span-full min-h-96 overflow-hidden rounded-tarjeta bg-profundo text-sobre-marca lg:col-span-6 lg:row-span-2">
              <img
                src="/imagenes/lifestyle-familia-contacto.jpg"
                alt="Asesora de Ruiz Inmobiliaria revisando un plano con una pareja"
                loading="lazy"
                className="foto-zoom absolute inset-0 -z-10 size-full object-cover"
              />
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-profundo via-profundo/40 to-transparent" />
              <div className="flex h-full flex-col justify-end gap-3 p-6 sm:p-8">
                <h3 className="titulo-seccion text-2xl">Te acompañamos en cada paso.</h3>
                <p className="texto-cuerpo max-w-md text-sm text-sobre-marca/85">
                  Un asesor da seguimiento a tu compra y responde tus dudas desde el portal.
                </p>
                <Link href="/soporte" className="boton-primario mt-2 h-11 w-fit px-5 text-sm">
                  <span>Agenda una asesoría</span>
                  <IconoFlecha className="flecha-cta size-4" />
                </Link>
              </div>
            </article>

            <article className="tarjeta-funcion grid content-between gap-6 rounded-tarjeta border border-borde bg-superficie p-6 sm:col-span-full lg:col-span-6">
              <span className="inline-flex size-11 items-center justify-center rounded-full bg-marca-suave text-oscuro">
                <IconoPagos className="size-5" />
              </span>
              <div className="grid gap-2">
                <h3 className="text-lg font-semibold text-texto">Saldo y pagos en línea</h3>
                <p className="texto-cuerpo text-sm text-tenue">
                  Ve tu próxima cuota, paga en línea y descarga cada recibo con folio.
                </p>
              </div>
            </article>

            <article className="tarjeta-funcion grid content-between gap-6 rounded-tarjeta bg-naturaleza-suave p-6 lg:col-span-3">
              <span className="inline-flex size-11 items-center justify-center rounded-full bg-superficie text-botanico">
                <IconoContrato className="size-5" />
              </span>
              <div className="grid gap-2">
                <h3 className="text-lg font-semibold text-texto">Contrato y lotes</h3>
                <p className="texto-cuerpo text-sm text-tenue">Tu contrato vigente y el avance de cada lote.</p>
              </div>
            </article>

            <article className="tarjeta-funcion grid content-between gap-6 rounded-tarjeta bg-cielo-suave p-6 lg:col-span-3">
              <span className="inline-flex size-11 items-center justify-center rounded-full bg-superficie text-cielo-texto">
                <IconoEscudo className="size-5" />
              </span>
              <div className="grid gap-2">
                <h3 className="text-lg font-semibold text-texto">Privacidad</h3>
                <p className="texto-cuerpo text-sm text-tenue">Tus datos, cifrados y bajo tu control.</p>
              </div>
            </article>
          </RevelarScroll>
        </div>
      </section>

      {/* Noticias: una destacada y dos secundarias. */}
      {portada.mostrarNoticias && noticiaPrincipal ? (
        <section aria-labelledby="titulo-noticias" className="bg-fondo py-20 lg:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="titulo-noticias" className="titulo-seccion text-3xl text-texto sm:text-4xl">
                Avances y noticias
              </h2>
              <Link href="/noticias" className="inline-flex items-center gap-1.5 text-sm font-semibold text-oscuro">
                <span className="border-b border-acento pb-0.5">Ver todas</span>
                <IconoFlecha className="flecha-cta size-3.5" />
              </Link>
            </div>

            <RevelarScroll className="mt-10 grid gap-8 lg:grid-cols-[1.35fr_1fr]">
              <article className="group grid gap-5">
                <div className="aspect-[16/10] overflow-hidden rounded-tarjeta bg-superficie-tenue">
                  <img src={noticiaPrincipal.imagen} alt="" loading="lazy" className="foto-zoom size-full object-cover" />
                </div>
                <div className="grid gap-2">
                  <p className="text-xs text-tenue">
                    {noticiaPrincipal.medio}, {noticiaPrincipal.fecha}
                  </p>
                  <h3 className="titulo-seccion text-2xl text-texto">
                    <Link href="/noticias" className="hover:underline hover:decoration-acento hover:underline-offset-4">
                      {noticiaPrincipal.titulo}
                    </Link>
                  </h3>
                  <p className="texto-cuerpo max-w-2xl text-sm text-tenue">{noticiaPrincipal.resumen}</p>
                </div>
              </article>

              <div className="grid content-start gap-8">
                {noticiasSecundarias.map((n) => (
                  <article key={n.id} className="group grid grid-cols-[8rem_1fr] gap-5 sm:grid-cols-[11rem_1fr]">
                    <div className="aspect-square overflow-hidden rounded-control bg-superficie-tenue">
                      <img src={n.imagen} alt="" loading="lazy" className="foto-zoom size-full object-cover" />
                    </div>
                    <div className="grid content-start gap-2">
                      <p className="text-xs text-tenue">
                        {n.medio}, {n.fecha}
                      </p>
                      <h3 className="font-semibold leading-snug text-texto">
                        <Link href="/noticias" className="hover:underline hover:decoration-acento hover:underline-offset-4">
                          {n.titulo}
                        </Link>
                      </h3>
                      <p className="line-clamp-2 text-sm text-tenue">{n.resumen}</p>
                    </div>
                  </article>
                ))}
              </div>
            </RevelarScroll>
          </div>
        </section>
      ) : null}

      {portada.mostrarBanners ? <CarruselPromocionesTya banners={bannersActivos} /> : null}

      {/* Dudas y contacto: resolver lo que falta para decidir. */}
      <section id="contacto" className="scroll-mt-20 border-t border-borde bg-superficie py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl gap-14 px-4 sm:px-6 lg:grid-cols-[1fr_1fr] lg:gap-20 lg:px-8">
          <div id="preguntas" className="scroll-mt-24">
            <h2 className="titulo-seccion text-3xl text-texto sm:text-4xl">Preguntas frecuentes</h2>
            <div className="mt-8 divide-y divide-borde border-y border-borde">
              {faqsActivas.map((item) => (
                <details key={item.pregunta} className="group py-1">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-control py-4 text-left font-semibold text-texto [&::-webkit-details-marker]:hidden">
                    <span>{item.pregunta}</span>
                    <span
                      aria-hidden="true"
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-borde-fuerte text-lg leading-none text-oscuro transition-transform duration-200 ease-[var(--ease-salida)] group-open:rotate-45 motion-reduce:transition-none"
                    >
                      +
                    </span>
                  </summary>
                  <p className="texto-cuerpo pb-5 text-sm text-tenue">{item.respuesta}</p>
                </details>
              ))}
            </div>

            <div className="mt-10 grid gap-3 text-sm">
              <p className="flex items-start gap-2.5 text-tenue">
                <IconoUbicacion className="mt-0.5 size-4 shrink-0 text-oscuro" />
                <span>{contacto.domicilio}</span>
              </p>
              <p className="flex items-center gap-2.5 text-tenue">
                <IconoSoporte className="size-4 shrink-0 text-oscuro" />
                <span className="cifra">{contacto.telefonoPrincipal}</span>
              </p>
            </div>
          </div>

          <RevelarScroll>
            <FormularioContactoTya
              variante="tya"
              desarrollos={desarrollos.map((d) => d.nombre)}
              titulo="¿Quieres saber más?"
              subtitulo="Déjanos tus datos y te enviamos precios vigentes, disponibilidad o una cita para recorrer el desarrollo."
            />
          </RevelarScroll>
        </div>
      </section>
    </main>
  )
}
