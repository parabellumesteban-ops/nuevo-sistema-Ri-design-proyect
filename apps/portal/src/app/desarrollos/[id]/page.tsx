import type { Metadata } from 'next'
import { formatearMxn } from '@ruiz/dominio'
import { infra, obtenerCatalogoPublico } from '@ruiz/operaciones'
import {
  BarraProgreso,
  GaleriaInmueble,
  IconoDesarrollos,
  IconoEscudo,
  IconoFlecha,
  IconoMapa,
  IconoPagos,
  IconoUbicacion,
  Insignia,
  RevelarScroll,
  SelloSeguridad,
  Tarjeta,
} from '@ruiz/ui'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { apartarLoteOnlineAccion } from '@/acciones/portal'
import { BotonPagoOnline } from '@/componentes/boton-pago-online'
import { FormularioContactoTya } from '@/componentes/formulario-contacto-tya'
import { MapaDesarrolloPortal } from '@/componentes/mapa-desarrollo-portal'
import { SimuladorFinanciamiento } from '@/componentes/simulador-financiamiento'
import { editorialDeDesarrollo } from '@/lib/editorial-desarrollos'
import { actorCliente } from '@/servidor/auth'

const ETIQUETA = { disponible: 'Disponible', apartado: 'Apartado', vendido: 'Vendido', no_disponible: 'No disponible' } as const

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  try {
    const catalogo = await obtenerCatalogoPublico(infra().db, id, new Date())
    if (!catalogo) return { title: 'Desarrollo no encontrado' }
    const { desarrollo, lotes } = catalogo
    const disp = lotes.filter((l) => l.estado === 'disponible').length
    return {
      title: desarrollo.nombre,
      description:
        desarrollo.descripcion ??
        `Consulta el Master Plan interactivo de ${desarrollo.nombre}${desarrollo.ubicacion ? ` en ${desarrollo.ubicacion}` : ''}: ${disp} lotes disponibles con apartado desde ${formatearMxn(desarrollo.montoApartadoCentavos)}.`,
    }
  } catch {
    return { title: 'Desarrollo residencial' }
  }
}

export default async function PaginaDesarrollo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [catalogo, sesion] = await Promise.all([obtenerCatalogoPublico(infra().db, id, new Date()), actorCliente()])
  if (!catalogo) notFound()
  const { desarrollo, mapa, lotes } = catalogo
  const disponibles = lotes.filter((l) => l.estado === 'disponible')
  const puedeApartarOnline = sesion.estado === 'ok'
  const manzanasUnicas = [...new Set(lotes.map((l) => l.manzana).filter(Boolean))]
  const superficiesDisp = disponibles.map((l) => Number(l.superficieM2)).filter((n) => Number.isFinite(n) && n > 0)
  const supMin = superficiesDisp.length > 0 ? Math.min(...superficiesDisp) : null
  const supMax = superficiesDisp.length > 0 ? Math.max(...superficiesDisp) : null
  const supPromedio =
    superficiesDisp.length > 0 ? superficiesDisp.reduce((acc, s) => acc + s, 0) / superficiesDisp.length : null
  const preciosM2 = disponibles.map((l) => l.precioM2Centavos).filter((n) => Number.isFinite(n) && n > 0)
  const precioM2Min = preciosM2.length > 0 ? Math.min(...preciosM2) : null
  const precioM2Max = preciosM2.length > 0 ? Math.max(...preciosM2) : null
  const pctDisponibles = lotes.length > 0 ? (disponibles.length * 100) / lotes.length : 0
  const dispPorManzana = manzanasUnicas
    .map((m) => ({
      manzana: m,
      disponibles: disponibles.filter((l) => l.manzana === m).length,
      total: lotes.filter((l) => l.manzana === m).length,
    }))
    .slice(0, 8)

  const editorial = editorialDeDesarrollo(desarrollo)

  return (
    <main>
      {/* 1. Hero 85vh Full-Screen estilo Plenares con fotografía ÚNICA por desarrollo */}
      <section className="relative flex min-h-[85vh] flex-col justify-between overflow-hidden border-b border-oscuro-suave bg-oscuro pt-28 pb-12 text-sobre-marca">
        <img
          src={editorial.imagenHero}
          alt={`Vista principal de ${desarrollo.nombre}`}
          className="pointer-events-none absolute inset-0 size-full object-cover opacity-58"
        />
        <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-oscuro/72 via-oscuro/55 to-oscuro/90" />

        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-10 px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/desarrollos"
              className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wider text-sobre-marca/85 uppercase transition-colors hover:text-acento"
            >
              ← Todos los desarrollos
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              <Insignia tono={disponibles.length > 0 ? 'exito' : 'neutro'} punto>
                {disponibles.length > 0 ? 'Disponibilidad abierta' : 'Sin lotes disponibles'}
              </Insignia>
              <SelloSeguridad texto="Disponibilidad en tiempo real" className="border-sobre-marca/25 bg-oscuro-suave text-sobre-marca" />
            </div>
          </div>

          <div className="mx-auto max-w-4xl space-y-4 text-center">
            <p className="text-xs font-medium tracking-[0.25em] text-lujo uppercase sm:text-sm">
              {editorial.eyebrow}
            </p>
            <h1 className="sombra-texto-hero font-serif text-4xl font-medium tracking-[0.1em] text-sobre-marca uppercase sm:text-5xl lg:text-6xl">
              {desarrollo.nombre}
            </h1>
            <p className="flex items-center justify-center gap-2 text-sm font-light tracking-wider text-sobre-marca/90 uppercase">
              <IconoUbicacion className="size-4 text-lujo" />
              <span>{[desarrollo.tipo, desarrollo.ubicacion].filter(Boolean).join(' · ') || 'Desarrollo residencial'}</span>
            </p>
            {desarrollo.descripcion ? (
              <p className="mx-auto max-w-2xl text-sm leading-relaxed text-sobre-marca/85">{desarrollo.descripcion}</p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="border border-sobre-marca/20 bg-oscuro/80 px-4 py-3.5 backdrop-blur-sm">
              <p className="text-[11px] tracking-wider text-lujo uppercase">Disponibles</p>
              <p className="cifra mt-1 text-xl font-bold text-acento">{disponibles.length} lotes</p>
            </div>
            <div className="border border-sobre-marca/20 bg-oscuro/80 px-4 py-3.5 backdrop-blur-sm">
              <p className="text-[11px] tracking-wider text-lujo uppercase">Superficie desde</p>
              <p className="cifra mt-1 text-xl font-bold text-sobre-marca">{supMin !== null ? `${supMin} m²` : 'Variable'}</p>
            </div>
            <div className="border border-sobre-marca/20 bg-oscuro/80 px-4 py-3.5 backdrop-blur-sm">
              <p className="text-[11px] tracking-wider text-lujo uppercase">Apartas con</p>
              <p className="cifra mt-1 text-xl font-bold text-sobre-marca">{formatearMxn(desarrollo.montoApartadoCentavos)}</p>
            </div>
            <div className="flex flex-col justify-between border border-sobre-marca/20 bg-oscuro/80 px-4 py-3.5 backdrop-blur-sm">
              {desarrollo.mapsUrl ? (
                <a
                  href={desarrollo.mapsUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                  className="text-xs font-medium tracking-wider text-lujo uppercase hover:text-acento"
                >
                  Ubicación · Cómo llegar ↗
                  <span className="sr-only"> (se abre en nueva pestaña)</span>
                </a>
              ) : (
                <span className="text-xs font-medium tracking-wider text-lujo uppercase">Planimetría CAD</span>
              )}
              <a
                href={mapa ? '#plano' : '#tabla-lotes'}
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold tracking-wide text-sobre-marca uppercase hover:text-acento"
              >
                <span>Ver Master Plan</span>
                <IconoFlecha className="size-3.5" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Subbarra de anclas estilo micrositio */}
      <div className="border-b border-oscuro-suave bg-oscuro text-sobre-marca">
        <nav aria-label="Secciones del desarrollo" className="mx-auto flex max-w-6xl flex-wrap items-center gap-5 px-4 py-3.5 text-xs tracking-wider uppercase sm:px-6">
          <span className="font-bold text-lujo">{desarrollo.nombre}</span>
          <a href="#concepto" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
            Concepto
          </a>
          <a href="#amenidades" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
            Amenidades
          </a>
          {mapa ? (
            <a href="#plano" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
              Master Plan
            </a>
          ) : null}
          <a href="#ficha" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
            Ficha técnica
          </a>
          <a href="#financiamiento" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
            Financiamiento
          </a>
          <a href="#tabla-lotes" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
            Lotes ({disponibles.length})
          </a>
          <a href="#contacto" className="font-medium text-sobre-marca/85 transition-colors hover:text-acento">
            Contacto
          </a>
        </nav>
      </div>

      {/* 3. Concepto arquitectónico y Galería (#FFFFFF) */}
      <section id="concepto" className="scroll-mt-24 bg-fondo py-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <RevelarScroll direccion="abajo">
            <div className="space-y-5">
              <p className="text-xs font-bold tracking-[0.22em] text-botanico uppercase">Arquitectura y comunidad</p>
              <h2 className="font-serif text-3xl font-medium leading-tight tracking-[0.04em] text-texto uppercase sm:text-4xl">
                {editorial.conceptoTitulo}
              </h2>
              <div className="space-y-3 text-sm leading-relaxed text-tenue">
                {editorial.conceptoParrafos.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              <div className="pt-2">
                <a href={mapa ? '#plano' : '#tabla-lotes'} className="btn-tya-outline px-7 py-2.5 text-xs tracking-wider uppercase">
                  Explorar Master Plan
                </a>
              </div>
            </div>
          </RevelarScroll>

          <div className="border border-borde bg-superficie p-2 sombra-elevada">
            <GaleriaInmueble imagenes={editorial.galeria} animacion="vertical" aspecto="aspect-[16/10]" miniaturas autoPlayMs={5000} />
          </div>
        </div>
      </section>

      {/* 4. Banda oscura Amenidades estilo plenares.mx (#292C36 + #C5B88E) */}
      <section id="amenidades" className="scroll-mt-24 border-y border-oscuro-suave bg-oscuro py-16 text-sobre-marca">
        <div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-medium tracking-[0.25em] text-lujo uppercase">Equipamiento y estilo de vida</p>
            <h2 className="mt-2 font-serif text-3xl font-medium tracking-[0.08em] text-sobre-marca uppercase sm:text-4xl">
              Tu espacio para una vida plena
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {editorial.amenidades.map((amenidad, idx) => (
              <div key={amenidad} className="border border-lujo/25 bg-[#3f3e41] px-4 py-3.5 text-center">
                <span className="cifra block text-[10px] font-bold tracking-widest text-lujo/75 uppercase">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <p className="mt-1 text-xs font-medium tracking-wide text-lujo uppercase">{amenidad}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {editorial.galeriaAmenidades.map((img) => (
              <div key={img.src + img.alt} className="group relative aspect-[16/10] overflow-hidden border border-sobre-marca/15 bg-[#3f3e41]">
                <img src={img.src} alt={img.alt} className="size-full object-cover transition-transform duration-700 group-hover:scale-105" />
                <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-oscuro/90 via-oscuro/20 to-transparent" />
                {img.titulo ? (
                  <p className="absolute bottom-3 left-3 text-xs font-bold tracking-wider text-lujo uppercase">
                    {img.titulo}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Master Plan Interactivo (#FFFFFF) — conserva todos los selectores SVG/E2E */}
      {mapa ? (
        <section id="plano" className="scroll-mt-24 bg-fondo py-14">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <RevelarScroll direccion="abajo">
              <Tarjeta className="grid gap-5 border-borde bg-superficie">
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-borde pb-4">
                  <div>
                    <p className="text-xs font-bold tracking-[0.2em] text-botanico uppercase">Master Plan interactivo</p>
                    <h2 className="mt-1 font-serif text-2xl font-medium tracking-[0.06em] text-texto uppercase sm:text-3xl">
                      Plano de lotificación en vivo
                    </h2>
                    <p className="mt-1 text-xs text-tenue">Arrastra, acerca con la rueda o busca cualquier lote para revisar medidas y precios.</p>
                  </div>
                </div>
                <MapaDesarrolloPortal
                  mapa={mapa}
                  titulo={`Mapa de ${desarrollo.nombre}`}
                  montoApartadoCentavos={desarrollo.montoApartadoCentavos}
                  puedeApartarOnline={puedeApartarOnline}
                  lotes={lotes
                    .filter((l) => l.mapaPathId)
                    .map((l) => ({
                      loteId: l.id,
                      figura: l.mapaPathId!,
                      estado: l.estado,
                      etiqueta: `Lote ${l.clave} · ${ETIQUETA[l.estado]}${l.estado === 'disponible' ? ` · ${l.superficieM2} m² · ${formatearMxn(l.precioCentavos)}` : ''}`,
                      href: l.estado === 'disponible' ? `#lote-${l.id}` : undefined,
                      clave: l.clave,
                      manzana: l.manzana,
                      tipo: l.tipo ?? undefined,
                      superficieM2: l.superficieM2,
                      precioCentavos: l.precioCentavos,
                      precioM2Centavos: l.precioM2Centavos,
                      apartadoCentavos: desarrollo.montoApartadoCentavos ?? undefined,
                    }))}
                />
              </Tarjeta>
            </RevelarScroll>
          </div>
        </section>
      ) : null}

      {/* 6. Banda gris #EEEEEE — Ficha técnica y pilares */}
      <section id="ficha" aria-label="Ficha técnica y certeza patrimonial" className="scroll-mt-24 border-y border-borde bg-superficie-tenue py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="grid gap-5 border border-borde bg-superficie p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borde pb-4">
                <div>
                  <p className="text-xs font-bold tracking-[0.2em] text-botanico uppercase">Ficha técnica del proyecto</p>
                  <h2 className="mt-1 font-serif text-2xl font-medium tracking-[0.06em] text-texto uppercase">
                    Urbanización y certeza patrimonial
                  </h2>
                </div>
                <Insignia tono="marca">Escrituración programada</Insignia>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="border border-borde bg-superficie-tenue p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-tenue uppercase">
                    <IconoPagos className="size-3.5 text-botanico" />
                    <span>Valor por m²</span>
                  </p>
                  <p className="cifra mt-1.5 text-sm font-bold text-texto">
                    {precioM2Min !== null && precioM2Max !== null
                      ? precioM2Min === precioM2Max
                        ? formatearMxn(precioM2Min)
                        : `${formatearMxn(precioM2Min)} – ${formatearMxn(precioM2Max)}`
                      : 'Consultar en tabla'}
                  </p>
                </div>

                <div className="border border-borde bg-superficie-tenue p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-tenue uppercase">
                    <IconoMapa className="size-3.5 text-botanico" />
                    <span>Superficie promedio</span>
                  </p>
                  <p className="cifra mt-1.5 text-sm font-bold text-texto">
                    {supPromedio !== null ? `${supPromedio.toFixed(1)} m²` : 'Variable según trazo'}
                  </p>
                </div>

                <div className="border border-borde bg-superficie-tenue p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-tenue uppercase">
                    <IconoDesarrollos className="size-3.5 text-botanico" />
                    <span>Plan comercial</span>
                  </p>
                  <p className="cifra mt-1.5 text-sm font-bold text-botanico">Directo · 0% interés</p>
                </div>
              </div>

              <BarraProgreso
                porcentaje={pctDisponibles}
                etiqueta="Inventario disponible del desarrollo"
                detalle={`${disponibles.length} de ${lotes.length} lotes libres`}
              />

              {dispPorManzana.length > 0 ? (
                <div className="grid gap-2.5 border-t border-borde pt-4">
                  <p className="text-xs font-bold tracking-wider text-tenue uppercase">Disponibilidad por sector / manzana</p>
                  <div className="flex flex-wrap gap-2">
                    {dispPorManzana.map((item) => (
                      <span
                        key={item.manzana}
                        className="inline-flex items-center gap-1.5 border border-borde bg-superficie-tenue px-3 py-1 text-xs text-texto"
                      >
                        <span className={`size-1.5 rounded-full ${item.disponibles > 0 ? 'bg-botanico' : 'bg-tenue'}`} aria-hidden="true" />
                        <span className="font-medium">Mz. {item.manzana}</span>
                        <span className="cifra text-tenue">
                          {item.disponibles}/{item.total}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="grid gap-4 border border-oscuro-suave bg-oscuro p-6 text-sobre-marca sm:p-8">
              <div className="flex items-center gap-3 border-b border-sobre-marca/12 pb-4">
                <span className="inline-flex size-10 shrink-0 items-center justify-center border border-lujo/35 bg-oscuro-suave text-lujo">
                  <IconoEscudo className="size-5" />
                </span>
                <div>
                  <p className="text-[11px] font-medium tracking-[0.2em] text-lujo uppercase">Pilares de {desarrollo.nombre}</p>
                  <h3 className="font-serif text-xl font-medium tracking-[0.05em] text-sobre-marca uppercase">
                    Seguridad en cada etapa
                  </h3>
                </div>
              </div>
              <ul className="grid gap-3 text-xs leading-relaxed text-sobre-marca/85">
                {editorial.pilares.map((pilar) => (
                  <li key={pilar.codigo} className="border-l-2 border-lujo bg-[#3f3e41] px-4 py-3">
                    <strong className="text-lujo">
                      {pilar.codigo}. {pilar.titulo}:
                    </strong>{' '}
                    {pilar.detalle}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Simulador de financiamiento (#FFFFFF) */}
      <section id="financiamiento" className="scroll-mt-24 bg-fondo py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SimuladorFinanciamiento
            lotesDisponibles={disponibles}
            montoApartadoCentavos={desarrollo.montoApartadoCentavos}
            desarrolloNombreActual={desarrollo.nombre}
            simuladorConfig={desarrollo.simuladorConfig}
          />
        </div>
      </section>

      {/* 8. Tabla de lotes disponibles (#EEEEEE) — preserva todas las filas e IDs para E2E */}
      <section id="tabla-lotes" className="scroll-mt-24 border-y border-borde bg-superficie-tenue py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Tarjeta className="overflow-x-auto border-borde bg-superficie p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borde px-5 py-4">
              <div>
                <h2 className="font-serif text-xl font-medium tracking-wide text-texto uppercase">
                  Lotes disponibles ({disponibles.length})
                </h2>
                <p className="text-xs text-tenue">Precios de lista transparentes calculados por superficie exacta.</p>
              </div>
              {manzanasUnicas.length > 0 || supMin !== null ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {manzanasUnicas.length > 0 ? (
                    <Insignia tono="neutro">{manzanasUnicas.length} {manzanasUnicas.length === 1 ? 'manzana' : 'manzanas'}</Insignia>
                  ) : null}
                  {supMin !== null && supMax !== null ? (
                    <Insignia tono="marca">
                      {supMin === supMax ? `${supMin} m²` : `${supMin} – ${supMax} m²`}
                    </Insignia>
                  ) : null}
                </div>
              ) : null}
            </div>
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Catálogo de lotes en {desarrollo.nombre}</caption>
              <thead className="border-b border-oscuro-suave bg-oscuro text-xs text-sobre-marca uppercase">
                <tr>
                  <th scope="col" className="px-5 py-3.5 font-semibold tracking-wider">Lote</th>
                  <th scope="col" className="px-5 py-3.5 font-semibold tracking-wider">Manzana</th>
                  <th scope="col" className="px-5 py-3.5 font-semibold tracking-wider">Tipo</th>
                  <th scope="col" className="px-5 py-3.5 text-right font-semibold tracking-wider">Superficie</th>
                  <th scope="col" className="px-5 py-3.5 text-right font-semibold tracking-wider">Precio</th>
                  <th scope="col" className="px-5 py-3.5 font-semibold tracking-wider">Estado</th>
                  <th scope="col" className="px-5 py-3.5 text-right font-semibold tracking-wider">{puedeApartarOnline ? 'Apartar' : 'Acción'}</th>
                </tr>
              </thead>
              <tbody>
                {disponibles.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-tenue">
                      Por ahora no hay lotes disponibles en este desarrollo.
                    </td>
                  </tr>
                ) : null}
                {disponibles.map((l) => (
                  <tr key={l.id} id={`lote-${l.id}`} className="scroll-mt-20 border-b border-borde transition-colors hover:bg-superficie-tenue/55 last:border-0 target:bg-aviso-fondo">
                    <td className="px-5 py-3 font-semibold text-texto">{l.clave}</td>
                    <td className="px-5 py-3">{l.manzana}</td>
                    <td className="px-5 py-3">{l.tipo}</td>
                    <td className="cifra px-5 py-3 text-right">{l.superficieM2} m²</td>
                    <td className="cifra px-5 py-3 text-right font-semibold">{formatearMxn(l.precioCentavos)}</td>
                    <td className="px-5 py-3">
                      <Insignia tono="exito" punto>
                        {ETIQUETA[l.estado]}
                      </Insignia>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {puedeApartarOnline ? (
                        <BotonPagoOnline
                          etiqueta={`Apartar (${formatearMxn(desarrollo.montoApartadoCentavos)})`}
                          campos={{ loteId: l.id }}
                          accion={apartarLoteOnlineAccion}
                        />
                      ) : (
                        <Link
                          href={`/soporte?asunto=${encodeURIComponent(
                            `Solicitud de apartado · ${desarrollo.nombre} · Lote ${l.clave}`,
                          )}&plan=${encodeURIComponent(
                            `Solicito apartado / cotización para ${desarrollo.nombre}, Lote ${l.clave} (${l.superficieM2} m², precio ${formatearMxn(l.precioCentavos)}, apartado ${formatearMxn(desarrollo.montoApartadoCentavos)}).`,
                          )}&loteId=${l.id}`}
                          className="text-xs font-semibold text-editorial underline-offset-4 hover:underline"
                        >
                          Cotizar / Apartar →
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Tarjeta>
        </div>
      </section>

      {/* 9. Solicita más información estilo Plenares + Acceso al Portal (#FFFFFF) */}
      <section id="contacto" className="scroll-mt-24 bg-fondo py-16">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6">
          <div className="border border-borde bg-superficie p-6 sm:p-10 sombra-tarjeta">
            <FormularioContactoTya
              variante="plenares"
              desarrolloFijo={desarrollo.nombre}
              titulo="Solicita más información"
              subtitulo={`Recibe disponibilidad por manzana, fichas de medidas o agenda un recorrido presencial en ${desarrollo.nombre}.`}
            />
          </div>

          {!puedeApartarOnline ? (
            <div className="border border-borde bg-superficie-tenue p-7 text-texto">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold tracking-widest text-botanico uppercase">Apartado inmediato en línea</p>
                  <p className="font-serif text-2xl font-medium text-texto uppercase">¿Ya cuentas con invitación de cliente?</p>
                  <p className="text-xs text-tenue">
                    Inicia sesión con tu cuenta de cliente para apartar directamente sobre el plano o consultar tus abonos.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 text-xs tracking-wider uppercase">
                  <Link href="/login" className="btn-tya px-6 py-3">
                    <span>Inicia sesión para apartar en línea</span>
                    <IconoFlecha className="size-3.5" />
                  </Link>
                  <Link href="/soporte" className="btn-tya-outline px-6 py-3">
                    Soporte
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </main>
  )
}
