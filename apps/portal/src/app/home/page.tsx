import type { Metadata } from 'next'
import { formatearMxn } from '@ruiz/dominio'
import { obtenerResumenPortal } from '@ruiz/operaciones'
import {
  Alerta,
  BarraProgreso,
  IconoContrato,
  IconoEscudo,
  IconoFlecha,
  IconoPagos,
  IconoSoporte,
  Insignia,
  SelloSeguridad,
} from '@ruiz/ui'
import Link from 'next/link'
import { contextoDe, requerirCliente } from '@/servidor/auth'
import { autoConciliarCobrosPendientesPortal } from '@/servidor/verificacion-cobro'

export const metadata: Metadata = {
  title: 'Resumen patrimonial',
  robots: { index: false, follow: false },
}

const ETIQUETA_VENTA = {
  apartada: 'Apartada',
  en_enganche: 'En enganche',
  activa: 'Activa',
  liquidada: 'Liquidada',
  cancelada: 'Cancelada',
} as const

const ACCESOS = [
  { href: '/mis-lotes', icono: IconoContrato, titulo: 'Mis lotes y contratos', detalle: 'Avance por lote y contrato vigente en PDF' },
  { href: '/mis-pagos', icono: IconoPagos, titulo: 'Mis pagos', detalle: 'Calendario, pago en línea y recibos con folio' },
  { href: '/mi-perfil', icono: IconoEscudo, titulo: 'Mi perfil', detalle: 'Contacto, beneficiarios, documentos y contraseña' },
  { href: '/soporte', icono: IconoSoporte, titulo: 'Soporte', detalle: 'Aclaraciones y seguimiento con tu asesor' },
] as const

function primerNombre(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] ?? nombre
}

export default async function PaginaHomePortal() {
  const { actor, nombre } = await requerirCliente()
  const ctx = await contextoDe(actor)
  const aviso = await autoConciliarCobrosPendientesPortal(ctx)
  const resumen = await obtenerResumenPortal(ctx)
  const alCorriente = resumen.cuotasVencidas === 0
  const hayExigible = resumen.exigibleHoyCentavos > 0

  return (
    <main className="superficie-calma min-h-[calc(100dvh-4.5rem)]">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:py-14">
        <header className="animar-entrada flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-1.5">
            <p className="text-sm text-tenue">Consulta del {resumen.fechaMexico}</p>
            <h1 className="titulo-display text-3xl text-texto sm:text-4xl">Hola, {primerNombre(nombre)}</h1>
          </div>
          <SelloSeguridad texto="Sesión cifrada" />
        </header>

        {aviso ? <Alerta tono={aviso.tono}>{aviso.mensaje}</Alerta> : null}

        {/* La acción principal: lo que corresponde pagar hoy. */}
        <section aria-label="Tu situación de pagos" className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="animar-entrada escalon-1 relative isolate grid content-between gap-8 overflow-hidden rounded-tarjeta bg-oscuro p-7 text-sobre-marca sombra-elevada sm:p-9">
            <div aria-hidden="true" className="textura-topografica-clara pointer-events-none absolute inset-0 -z-10" />
            <img src="/marca/corona.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-8 -bottom-10 -z-10 h-48 w-auto opacity-[0.08]" />
            <div className="grid gap-2">
              <p className="text-sm text-sobre-marca/75">Exigible al día de hoy</p>
              <p className="cifra titulo-display text-4xl sm:text-5xl">{formatearMxn(resumen.exigibleHoyCentavos)}</p>
              <p className="text-sm text-sobre-marca/75">
                {hayExigible ? 'Puedes cubrirlo en línea ahora mismo.' : 'No tienes pagos pendientes por hoy.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/mis-pagos" className={hayExigible ? 'boton-primario h-12 px-6 text-sm' : 'boton-claro h-12 px-6 text-sm'}>
                <span>{hayExigible ? 'Pagar ahora' : 'Ver calendario'}</span>
                <IconoFlecha className="flecha-cta size-4" />
              </Link>
            </div>
          </div>

          <dl className="animar-entrada escalon-2 grid gap-px overflow-hidden rounded-tarjeta border border-borde bg-borde">
            <div className="grid gap-1 bg-superficie p-6">
              <dt className="text-sm text-tenue">Saldo total restante</dt>
              <dd className="cifra titulo-seccion text-2xl text-texto">{formatearMxn(resumen.saldoTotalCentavos)}</dd>
            </div>
            <div className="grid grid-cols-2 gap-px bg-borde">
              <div className="grid gap-1 bg-superficie p-6">
                <dt className="text-sm text-tenue">Lotes vigentes</dt>
                <dd className="cifra titulo-seccion text-2xl text-texto">{resumen.lotesVigentes}</dd>
              </div>
              <div className="grid gap-1.5 bg-superficie p-6">
                <dt className="text-sm text-tenue">Cuotas vencidas</dt>
                <dd>
                  <Insignia tono={alCorriente ? 'exito' : 'peligro'}>
                    <span className="cifra font-semibold">{resumen.cuotasVencidas}</span>
                    <span>{alCorriente ? 'Al corriente' : 'Requiere atención'}</span>
                  </Insignia>
                </dd>
              </div>
            </div>
          </dl>
        </section>

        {resumen.lotes.length > 0 ? (
          <section aria-labelledby="titulo-lotes" className="grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 id="titulo-lotes" className="titulo-seccion text-xl text-texto">
                Tus lotes
              </h2>
              <Link href="/mis-lotes" className="inline-flex items-center gap-1.5 text-sm font-semibold text-oscuro">
                <span className="border-b border-acento pb-0.5">Ver detalle</span>
                <IconoFlecha className="flecha-cta size-3.5" />
              </Link>
            </div>
            <ul className="grid gap-4 md:grid-cols-2">
              {resumen.lotes.map((l, i) => {
                const porcentajePagado = l.precioCentavos > 0 ? (l.resumen.capitalCubiertoPrecioCentavos * 100) / l.precioCentavos : 0
                const contratoLote = resumen.contratos.find((c) => c.ventaId === l.ventaId)
                return (
                  <li
                    key={l.ventaId}
                    className={`animar-entrada ${i % 2 === 1 ? 'escalon-1' : ''} grid gap-5 rounded-tarjeta border border-borde bg-superficie p-6 sombra-tarjeta`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="grid gap-1">
                        <p className="font-semibold text-texto">
                          {l.desarrolloNombre}, lote {l.loteClave}
                        </p>
                        <p className="text-sm text-tenue">
                          Manzana {l.manzana}, lote {l.numero}, <span className="cifra">{l.superficieM2} m²</span>
                          {l.tipoLote ? `, ${l.tipoLote}` : ''}
                        </p>
                      </div>
                      <Insignia tono={l.estadoVenta === 'liquidada' || l.estadoVenta === 'activa' ? 'exito' : 'neutro'}>
                        {ETIQUETA_VENTA[l.estadoVenta]}
                      </Insignia>
                    </div>
                    <BarraProgreso
                      porcentaje={porcentajePagado}
                      etiqueta="Capital cubierto"
                      detalle={`${formatearMxn(l.resumen.capitalCubiertoPrecioCentavos)} de ${formatearMxn(l.precioCentavos)}`}
                    />
                    <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-borde pt-4 text-sm">
                      <Link href="/mis-pagos" className="font-semibold text-oscuro underline decoration-acento underline-offset-4">
                        Cuotas y pagos
                      </Link>
                      <a href={`/api/estado-cuenta/${l.ventaId}/pdf`} className="text-tenue underline-offset-4 hover:text-texto hover:underline">
                        Estado de cuenta (PDF)
                      </a>
                      {contratoLote ? (
                        <a
                          href={`/api/contratos/${contratoLote.contratoId}/pdf`}
                          className="text-tenue underline-offset-4 hover:text-texto hover:underline"
                        >
                          Contrato (PDF)
                        </a>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : (
          <section className="grid justify-items-start gap-3 rounded-tarjeta border border-dashed border-borde-fuerte bg-superficie p-8">
            <h2 className="titulo-seccion text-xl text-texto">Aún no tienes lotes a tu nombre</h2>
            <p className="texto-cuerpo max-w-lg text-sm text-tenue">
              Cuando apartes un lote aparecerá aquí con su avance de pago, contrato y estado de cuenta.
            </p>
            <Link href="/desarrollos" className="boton-primario mt-2 h-11 px-5 text-sm">
              <span>Explorar desarrollos</span>
              <IconoFlecha className="flecha-cta size-4" />
            </Link>
          </section>
        )}

        <nav aria-labelledby="titulo-accesos" className="grid gap-4">
          <h2 id="titulo-accesos" className="titulo-seccion text-xl text-texto">
            Accesos
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ACCESOS.map(({ href, icono: Icono, titulo, detalle }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="tarjeta-funcion group grid h-full gap-4 rounded-tarjeta border border-borde bg-superficie p-5"
                >
                  <span className="flex items-center justify-between">
                    <span className="inline-flex size-10 items-center justify-center rounded-full bg-marca-suave text-oscuro">
                      <Icono className="size-5" />
                    </span>
                    <IconoFlecha className="tarjeta-funcion-indicador size-4 text-tenue" />
                  </span>
                  <span className="grid gap-1">
                    <span className="font-semibold text-texto">{titulo}</span>
                    <span className="text-sm text-tenue">{detalle}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  )
}
