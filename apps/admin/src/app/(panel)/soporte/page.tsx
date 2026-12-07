import { puede } from '@ruiz/auth'
import { listarTicketsSoporte } from '@ruiz/operaciones'
import { EncabezadoSeccion, Insignia, Seleccion, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cambiarEstadoTicketAccion, responderTicketAdminAccion } from '@/acciones/soporte'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'

const ESTADOS = [
  { id: '', etiqueta: 'Todos' },
  { id: 'abierto', etiqueta: 'Abiertos' },
  { id: 'en_revision', etiqueta: 'En revisión' },
  { id: 'resuelto', etiqueta: 'Resueltos' },
  { id: 'cerrado', etiqueta: 'Cerrados' },
] as const

const TONO = { abierto: 'aviso', en_revision: 'marca', resuelto: 'exito', cerrado: 'neutro' } as const
const fechaHora = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' })

export default async function PaginaSoporteAdmin({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; tipo?: string }>
}) {
  const { actor } = await requerirStaff()
  if (!puede(actor, 'atender_soporte')) notFound()
  const ctx = await contextoDe(actor)
  const sp = await searchParams
  const estado = sp.estado && ['abierto', 'en_revision', 'resuelto', 'cerrado'].includes(sp.estado) ? sp.estado : ''
  const soloVisitantes = sp.tipo === 'visitantes'

  const tickets = await listarTicketsSoporte(ctx, {
    ...(estado ? { estado } : {}),
    ...(soloVisitantes ? { soloVisitantes: true } : {}),
  })

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta="Atención y seguimiento"
        titulo="Bandeja de soporte"
        subtitulo="Atiende tickets de clientes del portal y prospectos públicos recibidos."
      >
        <div className="flex flex-wrap gap-1.5 text-xs">
          {ESTADOS.map((e) => {
            const href =
              e.id || soloVisitantes
                ? `/soporte?${new URLSearchParams({
                  ...(e.id ? { estado: e.id } : {}),
                  ...(soloVisitantes ? { tipo: 'visitantes' } : {}),
                }).toString()}`
                : '/soporte'
            return (
              <Link
                key={e.id || 'all'}
                href={href}
                className={`rounded-none border px-3 py-1 font-medium transition ${estado === e.id
                    ? 'border-acento bg-acento text-oscuro'
                    : 'border-sobre-marca/25 bg-oscuro-suave text-sobre-marca/85 hover:border-acento hover:text-sobre-marca'
                  }`}
              >
                {e.etiqueta}
              </Link>
            )
          })}
          {(() => {
            const paramsToggle = new URLSearchParams({
              ...(estado ? { estado } : {}),
              ...(!soloVisitantes ? { tipo: 'visitantes' } : {}),
            }).toString()
            const hrefToggle = paramsToggle ? `/soporte?${paramsToggle}` : '/soporte'
            return (
              <Link
                href={hrefToggle}
                className={`rounded-none border px-3 py-1 font-medium transition ${soloVisitantes
                    ? 'border-acento bg-superficie text-oscuro'
                    : 'border-acento/50 bg-oscuro-suave text-acento hover:bg-acento hover:text-oscuro'
                  }`}
              >
                Prospectos (visitantes)
              </Link>
            )
          })()}
        </div>
      </EncabezadoSeccion>

      {tickets.length === 0 ? (
        <Tarjeta>
          <p className="text-sm text-tenue">No hay tickets bajo este estatus.</p>
        </Tarjeta>
      ) : (
        <div className="grid gap-4">
          {tickets.map((tk) => (
            <Tarjeta key={tk.id} className="grid gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borde pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-tenue">Ticket #{tk.id}</span>
                    <h2 className="font-semibold text-texto">{tk.asunto}</h2>
                    <Insignia tono={TONO[tk.estado]} punto>
                      {tk.estado}
                    </Insignia>
                  </div>
                  <p className="mt-1 text-xs text-tenue">
                    {tk.clienteId ? (
                      <Link href={`/clientes/${tk.clienteId}`} className="font-medium text-marca hover:underline">
                        {tk.nombre}
                      </Link>
                    ) : (
                      <span>{tk.nombre} (visitante)</span>
                    )}{' '}
                    · {tk.email} · Categoría <span className="capitalize">{tk.categoria}</span>
                    {tk.loteClave ? ` · ${tk.desarrolloNombre ?? ''} · Lote ${tk.loteClave}` : ''}
                    {tk.asignadoNombre ? ` · Atiende: ${tk.asignadoNombre}` : ''} · {fechaHora.format(tk.updatedAt)}
                    {!tk.clienteId && puede(actor, 'editar_clientes') ? (
                      <>
                        {' · '}
                        <Link
                          href={`/clientes?${new URLSearchParams({
                            nuevo: '1',
                            ticketId: String(tk.id),
                            ...(tk.loteId ? { loteId: String(tk.loteId) } : {}),
                          }).toString()}`}
                          className="font-semibold text-editorial underline-offset-4 hover:underline"
                        >
                          Registrar como cliente →
                        </Link>
                      </>
                    ) : null}
                  </p>
                </div>

                <FormularioAccion accion={cambiarEstadoTicketAccion} textoBoton="Guardar estado" variante="secundario" className="flex items-center gap-2">
                  <input type="hidden" name="ticketId" value={tk.id} />
                  <Seleccion name="estado" defaultValue={tk.estado} aria-label={`Cambiar estado del ticket ${tk.id}`} className="h-9 text-xs">
                    <option value="abierto">abierto</option>
                    <option value="en_revision">en_revision</option>
                    <option value="resuelto">resuelto</option>
                    <option value="cerrado">cerrado</option>
                  </Seleccion>
                </FormularioAccion>
              </div>

              <div className="grid gap-2">
                {tk.mensajes.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-control border p-3 text-sm ${m.autorTipo === 'staff' ? 'border-marca/30 bg-marca-suave/50' : 'border-borde bg-superficie-tenue/65'
                      }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-tenue">
                      <strong className="text-texto">
                        {m.autorNombre} <span className="font-normal text-tenue">({m.autorTipo})</span>
                      </strong>
                      <span>{fechaHora.format(m.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-texto">{m.cuerpo}</p>
                  </div>
                ))}
              </div>

              <FormularioAccion accion={responderTicketAdminAccion} textoBoton="Enviar respuesta" className="grid gap-2" limpiarAlTerminar>
                <input type="hidden" name="ticketId" value={tk.id} />
                <textarea
                  name="mensaje"
                  rows={2}
                  minLength={2}
                  maxLength={2000}
                  required
                  aria-label={`Respuesta para el ticket #${tk.id}`}
                  placeholder="Escribe una respuesta para el cliente…"
                  className="w-full rounded-control border border-borde bg-superficie px-3 py-2 text-sm text-texto focus:border-marca focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-marca-fuerte"
                />
              </FormularioAccion>
            </Tarjeta>
          ))}
        </div>
      )}
    </div>
  )
}
