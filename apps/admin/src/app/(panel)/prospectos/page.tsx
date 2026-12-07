import { puede } from '@ruiz/auth'
import { type EtapaProspecto, listarProspectos } from '@ruiz/operaciones'
import { Boton, Campo, EncabezadoSeccion, Entrada, Insignia, Seleccion, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { actualizarProspectoAccion, crearProspectoAccion } from '@/acciones/prospectos'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'

const ETAPAS: readonly { id: '' | EtapaProspecto; etiqueta: string; tono: 'neutro' | 'aviso' | 'marca' | 'exito' | 'peligro' }[] = [
  { id: '', etiqueta: 'Todos', tono: 'neutro' },
  { id: 'nuevo', etiqueta: 'Nuevos', tono: 'aviso' },
  { id: 'contactado', etiqueta: 'Contactados', tono: 'marca' },
  { id: 'recorrido', etiqueta: 'Recorrido', tono: 'marca' },
  { id: 'cotizado', etiqueta: 'Cotizados', tono: 'aviso' },
  { id: 'ganado', etiqueta: 'Ganados', tono: 'exito' },
  { id: 'descartado', etiqueta: 'Descartados', tono: 'peligro' },
]

const TONO_ETAPA = Object.fromEntries(ETAPAS.filter((e) => e.id).map((e) => [e.id, e.tono])) as Record<EtapaProspecto, 'neutro' | 'aviso' | 'marca' | 'exito' | 'peligro'>
const fechaHora = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' })

export default async function PaginaProspectosAdmin({
  searchParams,
}: {
  searchParams: Promise<{ etapa?: string; q?: string }>
}) {
  const { actor } = await requerirStaff()
  if (!puede(actor, 'atender_soporte') && !puede(actor, 'gestionar_cotizaciones')) notFound()
  const ctx = await contextoDe(actor)
  const sp = await searchParams
  const etapaValida =
    sp.etapa && ['nuevo', 'contactado', 'recorrido', 'cotizado', 'ganado', 'descartado'].includes(sp.etapa)
      ? (sp.etapa as EtapaProspecto)
      : ''
  const busqueda = (sp.q ?? '').slice(0, 80)

  const [todos, filtrados] = await Promise.all([
    listarProspectos(ctx),
    listarProspectos(ctx, {
      ...(etapaValida ? { etapa: etapaValida } : {}),
      ...(busqueda ? { busqueda } : {}),
    }),
  ])

  const conteos = new Map<EtapaProspecto, number>()
  for (const p of todos) {
    conteos.set(p.etapa, (conteos.get(p.etapa) ?? 0) + 1)
  }

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta="Embudo comercial"
        titulo="Pipeline CRM de Prospectos"
        subtitulo="Seguimiento comercial desde mapa interactivo, simulador, soporte web y altas manuales hasta su conversión en cliente."
      >
        <div className="flex flex-wrap gap-1.5 text-xs">
          {ETAPAS.map((e) => {
            const href =
              e.id || busqueda
                ? `/prospectos?${new URLSearchParams({
                  ...(e.id ? { etapa: e.id } : {}),
                  ...(busqueda ? { q: busqueda } : {}),
                }).toString()}`
                : '/prospectos'
            const total = e.id ? (conteos.get(e.id) ?? 0) : todos.length
            return (
              <Link
                key={e.id || 'all'}
                href={href}
                className={`rounded-none border px-3 py-1 font-medium transition ${etapaValida === e.id
                    ? 'border-acento bg-acento text-oscuro'
                    : 'border-sobre-marca/25 bg-oscuro-suave text-sobre-marca/85 hover:border-acento hover:text-sobre-marca'
                  }`}
              >
                {e.etiqueta} ({total})
              </Link>
            )
          })}
        </div>
      </EncabezadoSeccion>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Tarjeta className="grid content-start gap-4">
          <h2 className="font-semibold">Registrar prospecto manual</h2>
          <FormularioAccion accion={crearProspectoAccion} textoBoton="Agregar prospecto" limpiarAlTerminar className="grid gap-3">
            <Campo etiqueta="Nombre completo" htmlFor="p_nombre">
              <Entrada id="p_nombre" name="nombre" required maxLength={120} placeholder="Nombre del interesado" />
            </Campo>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Correo" htmlFor="p_email">
                <Entrada id="p_email" name="email" type="email" required maxLength={254} placeholder="correo@ejemplo.com" />
              </Campo>
              <Campo etiqueta="Teléfono" htmlFor="p_tel">
                <Entrada id="p_tel" name="telefono" inputMode="tel" maxLength={20} placeholder="33 0000 0000" />
              </Campo>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Origen" htmlFor="p_origen">
                <Seleccion id="p_origen" name="origen" defaultValue="manual">
                  <option value="manual">Atención presencial / llamada</option>
                  <option value="mapa_lote">Mapa interactivo</option>
                  <option value="simulador">Simulador</option>
                  <option value="contacto_web">Contacto web</option>
                  <option value="soporte">Soporte</option>
                </Seleccion>
              </Campo>
              <Campo etiqueta="ID lote de interés (opcional)" htmlFor="p_lote">
                <Entrada id="p_lote" name="loteInteresId" inputMode="numeric" placeholder="Ej. 12" />
              </Campo>
            </div>
            <Campo etiqueta="Notas iniciales" htmlFor="p_notas">
              <Entrada id="p_notas" name="notas" maxLength={400} placeholder="Interés en enganche o plazo" />
            </Campo>
          </FormularioAccion>
        </Tarjeta>

        <Tarjeta className="grid content-start gap-4">
          <h2 className="font-semibold">Buscar en pipeline</h2>
          <form className="flex flex-wrap gap-2" role="search">
            {etapaValida ? <input type="hidden" name="etapa" value={etapaValida} /> : null}
            <Entrada name="q" defaultValue={busqueda} placeholder="Buscar por nombre, correo o teléfono" maxLength={80} className="min-w-56 flex-1" />
            <Boton type="submit" variante="secundario">
              Filtrar
            </Boton>
          </form>
          <p className="text-xs text-tenue">
            Los formularios públicos del Portal crean automáticamente un registro aquí además del ticket en <Link href="/soporte" className="text-editorial underline">Soporte</Link>.
          </p>
        </Tarjeta>
      </div>

      {filtrados.length === 0 ? (
        <Tarjeta>
          <p className="text-sm text-tenue">No hay prospectos registrados con estos filtros.</p>
        </Tarjeta>
      ) : (
        <div className="grid gap-4">
          {filtrados.map((p) => (
            <Tarjeta key={p.id} className="grid gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borde pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-tenue">Prospecto #{p.id}</span>
                    <h3 className="font-semibold text-texto">{p.nombre}</h3>
                    <Insignia tono={TONO_ETAPA[p.etapa]} punto>
                      {p.etapa}
                    </Insignia>
                    <Insignia tono="neutro">{p.origen.replaceAll('_', ' ')}</Insignia>
                  </div>
                  <p className="mt-1 text-xs text-tenue">
                    {p.email}
                    {p.telefono ? ` · Tel: ${p.telefono}` : ''}
                    {p.loteClave ? ` · ${p.desarrolloNombre ?? ''} · Lote ${p.loteClave}` : ''}
                    {p.asignadoNombre ? ` · Asesor: ${p.asignadoNombre}` : ''} · {fechaHora.format(p.updatedAt)}
                  </p>
                </div>

                {p.clienteConvertidoId ? (
                  <Link href={`/clientes/${p.clienteConvertidoId}`} className="text-xs font-semibold text-exito underline-offset-4 hover:underline">
                    Ver expediente de cliente #{p.clienteConvertidoId} →
                  </Link>
                ) : puede(actor, 'editar_clientes') ? (
                  <Link
                    href={`/clientes?${new URLSearchParams({
                      nuevo: '1',
                      prospectoId: String(p.id),
                      ...(p.ticketOrigenId ? { ticketId: String(p.ticketOrigenId) } : {}),
                      ...(p.loteInteresId ? { loteId: String(p.loteInteresId) } : {}),
                    }).toString()}`}
                    className="rounded-control border border-marca px-3 py-1.5 text-xs font-semibold text-marca hover:bg-marca-suave/40"
                  >
                    Convertir en cliente →
                  </Link>
                ) : null}
              </div>

              <FormularioAccion accion={actualizarProspectoAccion} textoBoton="Guardar seguimiento" variante="secundario" className="grid gap-3 sm:grid-cols-[180px_1fr_1fr]">
                <input type="hidden" name="prospectoId" value={p.id} />
                <Campo etiqueta="Etapa" htmlFor={`et_${p.id}`}>
                  <Seleccion id={`et_${p.id}`} name="etapa" defaultValue={p.etapa}>
                    <option value="nuevo">nuevo</option>
                    <option value="contactado">contactado</option>
                    <option value="recorrido">recorrido</option>
                    <option value="cotizado">cotizado</option>
                    <option value="ganado">ganado</option>
                    <option value="descartado">descartado</option>
                  </Seleccion>
                </Campo>
                <Campo etiqueta="Notas de seguimiento" htmlFor={`nt_${p.id}`}>
                  <Entrada id={`nt_${p.id}`} name="notas" defaultValue={p.notas ?? ''} maxLength={500} placeholder="Resumen de llamada o visita" />
                </Campo>
                <Campo etiqueta="Motivo (si se descarta)" htmlFor={`md_${p.id}`}>
                  <Entrada id={`md_${p.id}`} name="motivoDescarte" defaultValue={p.motivoDescarte ?? ''} maxLength={300} placeholder="Obligatorio solo si etapa = descartado" />
                </Campo>
              </FormularioAccion>
            </Tarjeta>
          ))}
        </div>
      )}
    </div>
  )
}
