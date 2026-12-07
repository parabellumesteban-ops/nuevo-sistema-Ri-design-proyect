import { puede } from '@ruiz/auth'
import { listarClientesPaginado, obtenerDatosPrecargaCliente } from '@ruiz/operaciones'
import { Boton, EncabezadoSeccion, Entrada, Insignia, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { crearClienteAccion } from '@/acciones/clientes'
import { CamposCliente } from '@/componentes/campos-cliente'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { oNoEncontrado } from '@/servidor/paginas'

function dividirNombreCompleto(completo: string): { nombre: string; apellidoPaterno: string; apellidoMaterno?: string } {
  const partes = completo.trim().split(/\s+/).filter(Boolean)
  if (partes.length <= 1) return { nombre: partes[0] ?? '', apellidoPaterno: '' }
  if (partes.length === 2) return { nombre: partes[0]!, apellidoPaterno: partes[1]! }
  const apellidoMaterno = partes[partes.length - 1]!
  const apellidoPaterno = partes[partes.length - 2]!
  return { nombre: partes.slice(0, -2).join(' '), apellidoPaterno, apellidoMaterno }
}

export default async function PaginaClientes({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pagina?: string; nuevo?: string; ticketId?: string; prospectoId?: string; loteId?: string }>
}) {
  const { actor } = await requerirStaff()
  const { q, pagina: paginaRaw, nuevo, ticketId, prospectoId, loteId } = await searchParams
  const busqueda = (q ?? '').slice(0, 80)
  const pagina = paginaRaw && /^\d+$/.test(paginaRaw) ? Math.max(1, Number(paginaRaw)) : 1
  const ctx = await contextoDe(actor)
  const abrirNuevo = nuevo === '1'
  const ticketIdValido = ticketId && /^\d+$/.test(ticketId) ? ticketId : ''
  const prospectoIdValido = prospectoId && /^\d+$/.test(prospectoId) ? prospectoId : ''

  const [resultado, precarga] = await Promise.all([
    oNoEncontrado(() => listarClientesPaginado(ctx, { busqueda: busqueda || undefined, pagina, porPagina: 50 })),
    abrirNuevo && (prospectoIdValido || ticketIdValido)
      ? obtenerDatosPrecargaCliente(ctx, {
        prospectoId: prospectoIdValido ? Number(prospectoIdValido) : null,
        ticketId: ticketIdValido ? Number(ticketIdValido) : null,
      })
      : Promise.resolve(null),
  ])
  const { clientes, total, conCorreo, conTelefono, pagina: paginaActual, totalPaginas } = resultado
  const urlPagina = (p: number) => {
    const qs = new URLSearchParams()
    if (busqueda) qs.set('q', busqueda)
    if (p > 1) qs.set('pagina', String(p))
    const str = qs.toString()
    return str ? `/clientes?${str}` : '/clientes'
  }
  const loteIdValido = loteId && /^\d+$/.test(loteId) ? loteId : precarga?.loteId ? String(precarga.loteId) : ''
  const valoresIniciales =
    abrirNuevo && precarga
      ? {
        ...dividirNombreCompleto(precarga.nombre),
        email: precarga.email.slice(0, 254),
        telefono: (precarga.telefono ?? '').slice(0, 20),
      }
      : undefined

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta="Expedientes patrimoniales"
        titulo="Clientes"
        subtitulo="Registro maestro de compradores, datos cifrados LFPDPPP, beneficiarios y accesos al portal."
        acciones={
          puede(actor, 'invitar_cliente_portal') ? (
            <Link
              href="/clientes/invitaciones"
              className="boton-animado rounded-none border border-acento/60 bg-oscuro-suave px-3.5 py-2 text-xs font-semibold tracking-wider text-acento uppercase hover:bg-acento hover:text-oscuro"
            >
              Invitaciones al portal →
            </Link>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Tarjeta interactiva className="animar-entrada escalon-1 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Clientes en vista</p>
          <p className="cifra mt-1.5 text-2xl font-bold">{total}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-2 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Con correo registrado</p>
          <p className="cifra mt-1.5 text-2xl font-bold text-botanico">{conCorreo}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-3 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Con teléfono registrado</p>
          <p className="cifra mt-1.5 text-2xl font-bold">{conTelefono}</p>
        </Tarjeta>
      </div>

      {/* GET: la búsqueda queda en la URL. Solo nombre, correo o teléfono; nunca CURP ni RFC. */}
      <form className="flex gap-2" role="search">
        <Entrada name="q" defaultValue={busqueda} placeholder="Buscar por nombre, correo o teléfono" aria-label="Buscar clientes" maxLength={80} />
        <Boton type="submit" variante="secundario">
          Buscar
        </Boton>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-tenue">
        <p>
          Mostrando <strong className="text-texto">{clientes.length}</strong> de <strong className="text-texto">{total}</strong>{' '}
          {total === 1 ? 'cliente' : 'clientes'}
          {totalPaginas > 1 ? ` · Página ${paginaActual} de ${totalPaginas}` : ''}
        </p>
        {totalPaginas > 1 ? (
          <div className="flex items-center gap-2">
            {paginaActual > 1 ? (
              <Link href={urlPagina(paginaActual - 1)} className="rounded-control border border-borde px-2.5 py-1 font-medium text-texto hover:bg-fondo">
                ← Anterior
              </Link>
            ) : null}
            {paginaActual < totalPaginas ? (
              <Link href={urlPagina(paginaActual + 1)} className="rounded-control border border-borde px-2.5 py-1 font-medium text-texto hover:bg-fondo">
                Siguiente →
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      <Tarjeta className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-borde bg-superficie-tenue/70 text-xs text-tenue uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Nombre</th>
              <th scope="col" className="px-4 py-3 font-medium">Teléfono</th>
              <th scope="col" className="px-4 py-3 font-medium">Correo</th>
              <th scope="col" className="px-4 py-3 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {clientes.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-tenue">
                  {busqueda ? 'Ningún cliente coincide con la búsqueda.' : 'Aún no hay clientes.'}
                </td>
              </tr>
            ) : null}
            {clientes.map((c) => (
              <tr key={c.id} className="border-b border-borde transition-colors hover:bg-fondo/60 last:border-0">
                <td className="px-4 py-2.5">
                  <Link href={`/clientes/${c.id}`} className="font-medium text-marca underline-offset-4 hover:underline">
                    {c.nombreCompleto}
                  </Link>
                </td>
                <td className="px-4 py-2.5">{c.telefono ?? '—'}</td>
                <td className="px-4 py-2.5">{c.email ?? '—'}</td>
                <td className="px-4 py-2.5">
                  <Insignia punto tono={c.estado === 'activo' ? 'exito' : 'neutro'}>{c.estado}</Insignia>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Tarjeta>

      {puede(actor, 'editar_clientes') ? (
        <Tarjeta>
          <details open={abrirNuevo}>
            <summary className="cursor-pointer font-semibold">Nuevo cliente</summary>
            <FormularioAccion accion={crearClienteAccion} textoBoton="Crear cliente" className="mt-4 grid gap-4 sm:grid-cols-3">
              {ticketIdValido ? <input type="hidden" name="ticketId" value={ticketIdValido} /> : null}
              {prospectoIdValido ? <input type="hidden" name="prospectoId" value={prospectoIdValido} /> : null}
              {loteIdValido ? <input type="hidden" name="loteId" value={loteIdValido} /> : null}
              <CamposCliente valoresIniciales={valoresIniciales} />
            </FormularioAccion>
          </details>
        </Tarjeta>
      ) : null}
    </div>
  )
}
