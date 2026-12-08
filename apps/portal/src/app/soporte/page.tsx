import type { Metadata } from 'next'
import { formatearMxn } from '@ruiz/dominio'

export const metadata: Metadata = {
  title: 'Soporte y asesoría',
  description: 'Contacto comercial, agenda de recorridos presenciales y seguimiento de tickets para clientes.',
}
import {
  infra,
  listarDesarrollosPublicos,
  listarMisLotesPortal,
  listarMisTicketsSoporte,
  obtenerConfiguracionPublica,
  obtenerLotePublicoDisponible,
} from '@ruiz/operaciones'
import { IconoFlecha, IconoSoporte, IconoUbicacion, Insignia, Seleccion, SelloSeguridad, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { crearTicketPortalAccion, enviarSoporteAccion, responderTicketPortalAccion } from '@/acciones/portal'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { actorCliente, contextoDe } from '@/servidor/auth'

const TONO_ESTADO = { abierto: 'aviso', en_revision: 'marca', resuelto: 'exito', cerrado: 'neutro' } as const
const ETIQUETA_ESTADO = { abierto: 'Abierto', en_revision: 'En revisión', resuelto: 'Resuelto', cerrado: 'Cerrado' } as const
const fechaHora = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' })

export default async function PaginaSoporte({
  searchParams,
}: {
  searchParams: Promise<{ asunto?: string; plan?: string; loteId?: string }>
}) {
  const { db } = infra()
  const [desarrollos, cfg, sesion, sp] = await Promise.all([
    listarDesarrollosPublicos(db, new Date()).catch(() => []),
    obtenerConfiguracionPublica(db),
    actorCliente(),
    searchParams,
  ])
  const asuntoInicial = (sp.asunto ?? '').slice(0, 160)
  const planInicial = (sp.plan ?? '').slice(0, 1800)
  const loteIdInicial = /^\d+$/.test(sp.loteId ?? '') ? sp.loteId! : ''
  const primerDesarrollo = desarrollos[0]
  const clienteAutenticado = sesion.estado === 'ok'

  let misTickets: Awaited<ReturnType<typeof listarMisTicketsSoporte>> = []
  let misLotes: Awaited<ReturnType<typeof listarMisLotesPortal>> = []
  let loteExtraDisponible: { loteId: number; clave: string; desarrolloNombre: string } | null = null

  if (clienteAutenticado) {
    const ctx = await contextoDe(sesion.actor)
    ;[misTickets, misLotes] = await Promise.all([listarMisTicketsSoporte(ctx), listarMisLotesPortal(ctx)])
    if (loteIdInicial && !misLotes.some((l) => String(l.loteId) === loteIdInicial)) {
      loteExtraDisponible = await obtenerLotePublicoDisponible(infra().db, loteIdInicial, new Date())
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-8 border border-oscuro-suave bg-oscuro p-6 text-sobre-marca shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <SelloSeguridad texto={`${cfg.identidad.razonSocial} · Atención patrimonial`} className="border-sobre-marca/25 bg-oscuro-suave text-sobre-marca" />
            <h1 className="text-2xl font-bold tracking-tight uppercase sm:text-3xl">Soporte, citas y asesoría empresarial</h1>
            <p className="max-w-2xl text-sm leading-relaxed text-sobre-marca/85">
              {clienteAutenticado
                ? 'Abre tickets vinculados a tus lotes, revisa respuestas de nuestro equipo y da seguimiento en tiempo real.'
                : 'Escríbenos si necesitas recorridos presenciales, cotizaciones a medida, seguimiento contractual o asistencia sobre tu estado de cuenta.'}
            </p>
          </div>
          <Link
            href="/#empresa"
            className="boton-animado border border-acento/60 px-4 py-2 text-xs font-semibold tracking-wider text-acento uppercase hover:bg-acento hover:text-oscuro"
          >
            Conoce nuestra misión y valores →
          </Link>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
        <div className="animar-entrada space-y-5">
          <div className="sombra-tarjeta overflow-hidden rounded-none border border-borde bg-superficie">
            <img src="/imagenes/oficina-fachada.webp" alt="Fachada de la oficina de Ruiz Inmobiliaria con el logotipo en dorado" className="aspect-[16/9] w-full object-cover object-[50%_45%]" />
            <div className="grid gap-3 p-5 text-sm">
              <div className="flex items-start gap-2.5 text-texto">
                <IconoUbicacion className="mt-0.5 size-4 shrink-0 text-botanico" />
                <span>{cfg.contacto.domicilio}</span>
              </div>
              <div className="flex items-center gap-2.5 text-texto">
                <IconoSoporte className="size-4 shrink-0 text-botanico" />
                <span>Teléfono directo: {cfg.contacto.telefonoPrincipal}</span>
              </div>
              {primerDesarrollo ? (
                <div className="border-t border-borde pt-3 text-xs text-tenue">
                  Desde {primerDesarrollo.nombre}: apartados en línea desde <strong className="cifra text-texto">{formatearMxn(primerDesarrollo.montoApartadoCentavos)}</strong>.{' '}
                  <Link href="/" className="inline-flex items-center gap-1 font-medium text-editorial underline-offset-4 hover:text-marca-fuerte hover:underline">
                    Ver catálogo <IconoFlecha className="size-3" />
                  </Link>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <Tarjeta className="p-6 sm:p-8">
          {clienteAutenticado ? (
            <>
              <h2 className="mb-1 text-lg font-semibold">Abrir ticket de seguimiento</h2>
              <p className="mb-5 text-xs text-tenue">Tu solicitud quedará ligada a tu expediente y podrás consultar respuestas debajo.</p>
              <FormularioAccion accion={crearTicketPortalAccion} textoBoton="Crear ticket" textoEnviando="Enviando…" limpiarAlTerminar>
                <div className="grid gap-1.5">
                  <label htmlFor="tk_lote" className="text-sm font-medium">
                    Lote relacionado (opcional)
                  </label>
                  <Seleccion id="tk_lote" name="loteId" defaultValue={loteIdInicial}>
                    <option value="">Consulta general</option>
                    {misLotes.map((l) => (
                      <option key={l.ventaId} value={String(l.loteId)}>
                        {l.desarrolloNombre} · {l.loteClave}
                      </option>
                    ))}
                    {loteExtraDisponible ? (
                      <option value={String(loteExtraDisponible.loteId)}>
                        {loteExtraDisponible.desarrolloNombre} · {loteExtraDisponible.clave} (disponible para cotizar/apartar)
                      </option>
                    ) : null}
                  </Seleccion>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="tk_categoria" className="text-sm font-medium">
                    Categoría
                  </label>
                  <Seleccion id="tk_categoria" name="categoria" defaultValue={loteIdInicial ? 'lote' : 'pagos'}>
                    <option value="pagos">Pagos y estado de cuenta</option>
                    <option value="escrituracion">Contrato y escrituración</option>
                    <option value="lote">Información de lote / plano</option>
                    <option value="portal">Acceso al portal</option>
                    <option value="otro">Otro asunto</option>
                  </Seleccion>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="tk_asunto" className="text-sm font-medium">
                    Asunto
                  </label>
                  <input
                    id="tk_asunto"
                    name="asunto"
                    minLength={3}
                    maxLength={160}
                    defaultValue={asuntoInicial}
                    required
                    className="h-10 w-full rounded-control border border-borde bg-superficie px-3 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                  />
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="tk_mensaje" className="text-sm font-medium">
                    Detalle de tu solicitud
                  </label>
                  <textarea
                    id="tk_mensaje"
                    name="mensaje"
                    rows={4}
                    minLength={10}
                    maxLength={2000}
                    defaultValue={planInicial}
                    required
                    className="w-full rounded-control border border-borde bg-superficie px-3 py-2 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                  />
                </div>
              </FormularioAccion>
            </>
          ) : (
            <>
              <h2 className="mb-1 text-lg font-semibold">Envíanos un mensaje</h2>
              <p className="mb-5 text-xs text-tenue">Tu mensaje queda registrado para seguimiento directo de nuestro equipo.</p>
              <FormularioAccion accion={enviarSoporteAccion} textoBoton="Enviar mensaje" textoEnviando="Enviando…" limpiarAlTerminar>
                {loteIdInicial ? (
                  <>
                    <input type="hidden" name="loteId" value={loteIdInicial} />
                    <p className="rounded-control border border-marca/25 bg-marca-suave/50 px-3 py-2 text-xs text-texto">
                      Tu solicitud quedará vinculada al lote <strong>#{loteIdInicial}</strong> para atención directa de un asesor.
                    </p>
                  </>
                ) : null}
                <div className="grid gap-1.5">
                  <label htmlFor="sop_nombre" className="text-sm font-medium">
                    Nombre completo
                  </label>
                  <input
                    id="sop_nombre"
                    name="nombre"
                    minLength={2}
                    maxLength={120}
                    required
                    className="h-10 w-full rounded-control border border-borde bg-superficie px-3 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <label htmlFor="sop_email" className="text-sm font-medium">
                      Correo electrónico
                    </label>
                    <input
                      id="sop_email"
                      name="email"
                      type="email"
                      maxLength={254}
                      required
                      className="h-10 w-full rounded-control border border-borde bg-superficie px-3 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <label htmlFor="sop_telefono" className="text-sm font-medium">
                      Teléfono o WhatsApp (opcional)
                    </label>
                    <input
                      id="sop_telefono"
                      name="telefono"
                      type="tel"
                      maxLength={30}
                      placeholder="33 0000 0000"
                      className="h-10 w-full rounded-control border border-borde bg-superficie px-3 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="sop_asunto" className="text-sm font-medium">
                    Asunto
                  </label>
                  <input
                    id="sop_asunto"
                    name="asunto"
                    minLength={3}
                    maxLength={160}
                    defaultValue={asuntoInicial}
                    required
                    className="h-10 w-full rounded-control border border-borde bg-superficie px-3 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                  />
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="sop_mensaje" className="text-sm font-medium">
                    Mensaje
                  </label>
                  <textarea
                    id="sop_mensaje"
                    name="mensaje"
                    rows={4}
                    minLength={10}
                    maxLength={2000}
                    defaultValue={planInicial}
                    required
                    className="w-full rounded-control border border-borde bg-superficie px-3 py-2 text-sm text-texto transition-colors focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                  />
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-snug text-tenue">
                  <input type="checkbox" name="aceptaAviso" value="si" required className="mt-0.5 size-4 shrink-0 accent-marca" />
                  <span>
                    He leído y acepto el{' '}
                    <Link href="/aviso-de-privacidad" className="font-semibold text-editorial underline underline-offset-2 hover:text-marca-fuerte">
                      Aviso de Privacidad Integral
                    </Link>
                    .
                  </span>
                </label>
              </FormularioAccion>
            </>
          )}
        </Tarjeta>
      </div>

      {clienteAutenticado ? (
        <section className="mt-10 grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">Mis tickets de seguimiento ({misTickets.length})</h2>
            <p className="text-xs text-tenue">Historial sincronizado con atención a clientes</p>
          </div>
          {misTickets.length === 0 ? (
            <Tarjeta>
              <p className="text-sm text-tenue">Aún no tienes tickets registrados. Usa el formulario superior para abrir uno.</p>
            </Tarjeta>
          ) : (
            <div className="grid gap-4">
              {misTickets.map((tk) => (
                <Tarjeta key={tk.id} className="grid gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-borde pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-tenue">Ticket #{tk.id}</span>
                        <h3 className="font-semibold text-texto">{tk.asunto}</h3>
                      </div>
                      <p className="mt-0.5 text-xs text-tenue">
                        Categoría: <span className="capitalize">{tk.categoria}</span>
                        {tk.loteClave ? ` · ${tk.desarrolloNombre ?? ''} · Lote ${tk.loteClave}` : ''} · Actualizado {fechaHora.format(tk.updatedAt)}
                      </p>
                    </div>
                    <Insignia tono={TONO_ESTADO[tk.estado]} punto>
                      {ETIQUETA_ESTADO[tk.estado]}
                    </Insignia>
                  </div>

                  <div className="grid gap-2.5">
                    {tk.mensajes.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-control border p-3 text-sm ${
                          m.autorTipo === 'staff' ? 'border-marca/30 bg-marca-suave/50' : 'border-borde bg-superficie-tenue/65'
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs text-tenue">
                          <strong className="text-texto">{m.autorNombre}</strong>
                          <span>{fechaHora.format(m.createdAt)}</span>
                        </div>
                        <p className="whitespace-pre-wrap text-texto">{m.cuerpo}</p>
                      </div>
                    ))}
                  </div>

                  {tk.estado !== 'cerrado' ? (
                    <FormularioAccion accion={responderTicketPortalAccion} textoBoton="Responder" variante="secundario" className="grid gap-2" limpiarAlTerminar>
                      <input type="hidden" name="ticketId" value={tk.id} />
                      <textarea
                        name="mensaje"
                        rows={2}
                        minLength={2}
                        maxLength={2000}
                        required
                        aria-label={`Seguimiento o respuesta para el ticket #${tk.id}`}
                        placeholder="Escribe un seguimiento o respuesta…"
                        className="w-full rounded-control border border-borde bg-superficie px-3 py-2 text-sm text-texto focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                      />
                    </FormularioAccion>
                  ) : null}
                </Tarjeta>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </main>
  )
}
