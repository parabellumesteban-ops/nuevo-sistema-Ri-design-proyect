import type { Metadata } from 'next'
import { infra, listarDesarrollosPublicos, obtenerConfiguracionPublica } from '@ruiz/operaciones'

export const metadata: Metadata = {
  title: 'Nosotros',
  description: 'Conoce a OTRU ASOCIADOS S.A. DE C.V. (Ruiz Inmobiliaria), nuestra trayectoria, misión y certeza jurídica.',
}
import {
  IconoClientes,
  IconoContrato,
  IconoDesarrollos,
  IconoEscudo,
  IconoFlecha,
  IconoPagos,
  IconoReloj,
  IsotipoRuiz,
} from '@ruiz/ui'
import Link from 'next/link'

const OBJETIVOS_EMPRESA = [
  {
    codigo: '01',
    titulo: 'Certeza jurídica integral',
    detalle: 'Operar cada venta y cesión con trazabilidad documental desde el apartado hasta la escritura.',
  },
  {
    codigo: '02',
    titulo: 'Claridad financiera al centavo',
    detalle: 'Publicar planes de enganche, plazos y amortización auditables sin cargos ocultos.',
  },
  {
    codigo: '03',
    titulo: 'Urbanización con plusvalía',
    detalle: 'Diseñar fraccionamientos con vialidades duraderas, áreas verdes vivas y equipamiento real.',
  },
  {
    codigo: '04',
    titulo: 'Autogestión y cercanía 24/7',
    detalle: 'Brindar portal patrimonial en línea junto con atención humana directa en oficina.',
  },
] as const

const VALORES_EMPRESA = [
  {
    titulo: 'Transparencia',
    descripcion: 'Precios por metro cuadrado exactos, folios verificables y estados de cuenta siempre visibles.',
    Icono: IconoPagos,
  },
  {
    titulo: 'Certeza jurídica',
    descripcion: 'Contratos claros, bitácora inmutable de movimientos y cumplimiento normativo estricto.',
    Icono: IconoContrato,
  },
  {
    titulo: 'Plusvalía sustentable',
    descripcion: 'Planes maestros respetuosos del entorno arbolado con amenidades que perduran en el tiempo.',
    Icono: IconoDesarrollos,
  },
  {
    titulo: 'Cercanía humana',
    descripcion: 'Asesoría personalizada antes, durante y después de formalizar tu patrimonio inmobiliario.',
    Icono: IconoClientes,
  },
  {
    titulo: 'Seguridad y privacidad',
    descripcion: 'Datos sensibles cifrados y respeto pleno a los derechos ARCO conforme a la LFPDPPP.',
    Icono: IconoEscudo,
  },
  {
    titulo: 'Puntualidad operativa',
    descripcion: 'Procesos ágiles para apartar en línea, descargar recibos PDF y dar seguimiento puntual a tus cuotas.',
    Icono: IconoReloj,
  },
] as const

export default async function PaginaNosotros() {
  const { db } = infra()
  const [desarrollos, cfg] = await Promise.all([listarDesarrollosPublicos(db, new Date()), obtenerConfiguracionPublica(db)])
  const totalDisponibles = desarrollos.reduce((acc, d) => acc + d.lotesDisponibles, 0)

  return (
    <main>
      {/* Hero Institucional */}
      <section className="relative overflow-hidden border-b border-oscuro-suave bg-oscuro pt-28 pb-16 text-sobre-marca">
        <img
          src="/imagenes/banner-inversion-patrimonio.jpg"
          alt={`Atrio y pórtico institucional ${cfg.identidad.nombreComercial}`}
          className="pointer-events-none absolute inset-0 size-full object-cover opacity-48"
        />
        <div className="pointer-events-none absolute inset-0 bg-linear-to-r from-oscuro/92 via-oscuro/72 to-oscuro/42" />

        <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-bold tracking-[0.22em] text-acento uppercase">{cfg.identidad.razonSocial}</p>
          <h1 className="sombra-texto-hero mt-2 max-w-3xl text-3xl font-bold tracking-tight uppercase sm:text-5xl">
            {cfg.nosotros.titulo}
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-sobre-marca/85 sm:text-base">{cfg.nosotros.intro}</p>
        </div>
      </section>

      {/* Cifras reales + Historia */}
      <section className="border-b border-borde bg-superficie-tenue py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <dl className="grid grid-cols-2 gap-8 border-b border-borde-fuerte/50 pb-12 text-center lg:grid-cols-4">
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">{desarrollos.length}</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Desarrollos en catálogo</dt>
            </div>
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">{totalDisponibles}</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Lotes disponibles en vivo</dt>
            </div>
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">AES-256</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Protección de expedientes</dt>
            </div>
            <div>
              <dd className="cifra text-4xl font-bold text-texto sm:text-5xl">0%</dd>
              <dt className="mt-2 text-xs font-bold tracking-wider text-tenue uppercase">Interés en planes directos</dt>
            </div>
          </dl>

          <div className="mt-12 grid items-center gap-10 lg:grid-cols-[1.25fr_0.75fr]">
            <div className="space-y-4">
              <h2 className="text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">
                Respaldo técnico y humano detrás de cada terreno
              </h2>
              <p className="text-sm leading-relaxed text-texto/90">
                Desde nuestra sede en Loma Dorada, Tonalá, impulsamos fraccionamientos residenciales y mixtos en zonas clave de Jalisco como Tonalá, Tlajomulco e Ixtlahuacán del Río.
              </p>
              <p className="text-sm leading-relaxed text-tenue">
                Integrar arquitectura urbanística con un portal financiero en tiempo real permite que cada cliente consulte su saldo, calendarios, contratos y recibos oficiales con total tranquilidad.
              </p>
            </div>
            <div className="flex flex-col items-center justify-center gap-4 border border-borde bg-superficie p-8 text-center">
              <IsotipoRuiz className="h-28" />
              <div>
                <p className="text-sm font-bold tracking-[0.16em] text-texto uppercase">Ruiz Inmobiliaria</p>
                <p className="mt-1 text-xs font-medium tracking-wider text-tenue uppercase">Patrimonio en tierra</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Misión y Visión */}
      <section className="bg-fondo py-16">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 md:grid-cols-2">
          <article className="border-t-2 border-oscuro border-r border-b border-l border-borde bg-superficie p-8">
            <p className="text-xs font-bold tracking-widest text-botanico uppercase">Propósito</p>
            <h2 className="mt-1 font-serif text-3xl font-medium text-texto uppercase">Nuestra Misión</h2>
            <p className="mt-4 text-sm leading-relaxed text-tenue">
              Brindar acceso seguro y transparente al patrimonio inmobiliario mediante fraccionamientos bien urbanizados, acompañamiento humano honesto y herramientas digitales que reflejan cada peso con exactitud desde el apartado hasta la escrituración.
            </p>
          </article>

          <article className="border-t-2 border-botanico border-r border-b border-l border-borde bg-superficie p-8">
            <p className="text-xs font-bold tracking-widest text-botanico uppercase">Horizonte</p>
            <h2 className="mt-1 font-serif text-3xl font-medium text-texto uppercase">Nuestra Visión</h2>
            <p className="mt-4 text-sm leading-relaxed text-tenue">
              Consolidarnos como la firma inmobiliaria de referencia en el occidente de México por unir proyectos residenciales con alta calidad urbana, plusvalía real y una plataforma financiera moderna que elimina la incertidumbre del comprador.
            </p>
          </article>
        </div>
      </section>

      {/* Objetivos y Valores */}
      <section className="border-t border-borde bg-superficie-tenue py-16">
        <div className="mx-auto max-w-6xl space-y-14 px-4 sm:px-6">
          <div>
            <p className="text-xs font-bold tracking-widest text-botanico uppercase">Rumbo claro</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">Objetivos estratégicos</h2>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {OBJETIVOS_EMPRESA.map((o) => (
                <div key={o.codigo} className="border-t-2 border-oscuro bg-superficie p-6 sombra-tarjeta">
                  <span className="cifra text-xl font-bold text-botanico">{o.codigo}</span>
                  <h3 className="mt-3 text-sm font-bold text-texto uppercase">{o.titulo}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-tenue">{o.detalle}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-bold tracking-widest text-botanico uppercase">Principios que nos guían</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-texto uppercase sm:text-3xl">Valores corporativos</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {VALORES_EMPRESA.map(({ titulo, descripcion, Icono }) => (
                <div key={titulo} className="flex items-start gap-3.5 border border-borde bg-superficie p-5">
                  <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center border border-borde bg-superficie-tenue text-botanico">
                    <Icono className="size-4.5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-texto uppercase">{titulo}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-tenue">{descripcion}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Banda oscura estándares legales y técnicos */}
      <section className="border-t border-oscuro-suave bg-oscuro py-16 text-sobre-marca">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-8 px-4 sm:px-6">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-bold tracking-[0.2em] text-lujo uppercase">Estándares de operación</p>
            <h2 className="font-serif text-3xl font-medium tracking-[0.06em] uppercase">
              Planimetría CAD, cifrado bancario y cumplimiento LFPDPPP
            </h2>
            <p className="text-sm leading-relaxed text-sobre-marca/80">
              Cada expediente se resguarda con cifrado AES-256-GCM, derechos ARCO accesibles desde el Portal de Clientes y validación digital de cobros en línea mediante Quentli.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs tracking-wider uppercase">
            <Link
              href="/desarrollos"
              className="boton-animado inline-flex items-center gap-2 border border-acento bg-acento px-6 py-3 font-bold text-oscuro hover:bg-sobre-marca hover:border-sobre-marca"
            >
              <span>Explorar desarrollos</span>
              <IconoFlecha className="size-3.5" />
            </Link>
            <Link
              href="/soporte"
              className="boton-animado inline-flex items-center border border-sobre-marca/40 px-6 py-3 font-semibold text-sobre-marca hover:border-acento hover:text-acento"
            >
              Agendar cita
            </Link>
          </div>
        </div>
      </section>
    </main>
  )
}
