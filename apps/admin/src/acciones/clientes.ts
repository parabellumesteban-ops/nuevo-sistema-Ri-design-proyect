'use server'

/**
 * @module admin/acciones/clientes
 * Server Actions de expediente de clientes, beneficiarios, documentos,
 * descifrado auditado de datos sensibles, invitaciones y vinculación desde soporte/CRM.
 */

import { puede } from '@ruiz/auth'
import {
  type DatosSensibles,
  crearCliente,
  crearInvitacionPortal,
  editarCliente,
  guardarBeneficiarios,
  infra,
  invitarClientesEnLote,
  listarClientes,
  logger,
  subirDocumento,
  verDatosSensibles,
  vincularProspectoACliente,
  vincularTicketACliente,
} from '@ruiz/operaciones'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { EstadoForm } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { ejecutar } from '@/servidor/ejecutar'

async function ctx() {
  const { actor } = await requerirStaff()
  return contextoDe(actor)
}

const CAMPOS_DOMICILIO = ['calle', 'numeroExterior', 'numeroInterior', 'colonia', 'municipio', 'estado', 'codigoPostal'] as const

/** `domicilio_calle`, `domicilioCobro_colonia`… → objetos anidados. */
function entradaDeCliente(form: FormData): Record<string, unknown> {
  const c = Object.fromEntries([...form].filter((par): par is [string, string] => typeof par[1] === 'string'))
  const entrada: Record<string, unknown> = {}
  for (const grupo of ['domicilio', 'domicilioCobro'] as const) {
    entrada[grupo] = Object.fromEntries(CAMPOS_DOMICILIO.map((campo) => [campo, c[`${grupo}_${campo}`] ?? '']))
    for (const campo of CAMPOS_DOMICILIO) delete c[`${grupo}_${campo}`]
  }
  return { ...c, ...entrada }
}

export async function crearClienteAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const entrada = entradaDeCliente(form)
  const ticketId = typeof entrada.ticketId === 'string' && /^\d+$/.test(entrada.ticketId) ? entrada.ticketId : ''
  const prospectoId = typeof entrada.prospectoId === 'string' && /^\d+$/.test(entrada.prospectoId) ? entrada.prospectoId : ''
  const loteId = typeof entrada.loteId === 'string' && /^\d+$/.test(entrada.loteId) ? entrada.loteId : ''
  delete entrada.ticketId
  delete entrada.prospectoId
  delete entrada.loteId

  const r = await ejecutar(() => crearCliente(c, entrada))
  if (!r.ok) return r
  if (prospectoId && puede(c.actor, 'atender_soporte')) {
    await vincularProspectoACliente(c, { prospectoId, clienteId: r.datos.id }).catch((e) =>
      logger.warn(
        { prospectoId, clienteId: r.datos.id, error: e instanceof Error ? e.message : 'error' },
        'No se pudo vincular prospecto al nuevo cliente',
      ),
    )
  } else if (ticketId) {
    if (puede(c.actor, 'atender_soporte')) {
      await vincularTicketACliente(c, { ticketId, clienteId: r.datos.id }).catch((e) =>
        logger.warn(
          { ticketId, clienteId: r.datos.id, error: e instanceof Error ? e.message : 'error' },
          'No se pudo vincular ticket de soporte al nuevo cliente',
        ),
      )
    } else {
      logger.warn(
        { ticketId, clienteId: r.datos.id, rol: c.actor.tipo === 'staff' ? c.actor.rol : c.actor.tipo },
        'Cliente creado desde ticket de soporte sin capacidad atender_soporte para vincularlo',
      )
    }
  }
  redirect(`/clientes/${r.datos.id}${loteId ? `?loteId=${encodeURIComponent(loteId)}` : ''}`)
}

export async function editarClienteAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => editarCliente(c, entradaDeCliente(form)))
  if (!r.ok) return r
  revalidatePath('/clientes', 'layout')
  return { ok: true, mensaje: 'Expediente actualizado.' }
}

export async function guardarBeneficiariosAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const nombres = form.getAll('nombre').map(String)
  const parentescos = form.getAll('parentesco').map(String)
  const porcentajes = form.getAll('porcentaje').map(String)
  const beneficiarios = nombres.map((nombre, i) => ({ nombre, parentesco: parentescos[i] ?? '', porcentaje: porcentajes[i] ?? '' })).filter((b) => b.nombre.trim() !== '' || b.porcentaje.trim() !== '')
  const r = await ejecutar(() => guardarBeneficiarios(c, { clienteId: form.get('clienteId'), beneficiarios }))
  if (!r.ok) return r
  revalidatePath('/clientes', 'layout')
  return { ok: true, mensaje: 'Beneficiarios guardados.' }
}

export interface EstadoSensibles extends EstadoForm {
  datos?: DatosSensibles
}

/** Cada llamada queda en la bitácora: por eso es una acción explícita y no parte de la página. */
export async function verDatosSensiblesAccion(form: FormData): Promise<EstadoSensibles> {
  const c = await ctx()
  const r = await ejecutar(() => verDatosSensibles(c, { clienteId: form.get('clienteId') }))
  if (!r.ok) return r
  return { ok: true, datos: r.datos }
}

export async function invitarClientePortalAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const { correo, env } = infra()
  const r = await ejecutar(() => crearInvitacionPortal(c, correo, env.PORTAL_URL, { clienteId: form.get('clienteId') }))
  if (!r.ok) return r
  revalidatePath('/clientes', 'layout')
  return { ok: true, mensaje: 'Invitación enviada por correo al cliente.' }
}

export async function invitarClientesLoteAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const { correo, env } = infra()
  const clienteIds = form.getAll('clienteIds').map((v) => String(v)).filter(Boolean)
  if (clienteIds.length === 0) return { ok: false, mensaje: 'Selecciona al menos un cliente para invitar.' }
  const r = await ejecutar(() => invitarClientesEnLote(c, correo, env.PORTAL_URL, { clienteIds }))
  if (!r.ok) return r
  revalidatePath('/clientes', 'layout')
  return {
    ok: r.datos.enviadas > 0,
    mensaje: `Invitaciones enviadas: ${r.datos.enviadas} · Omitidas: ${r.datos.omitidas}${r.datos.errores[0] ? ` (${r.datos.errores[0]})` : ''}`,
  }
}

export async function subirDocumentoAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const archivo = form.get('archivo')
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { ok: false, mensaje: 'Selecciona un archivo válido.' }
  }
  const bytes = new Uint8Array(await archivo.arrayBuffer())
  const entidad = String(form.get('entidad') ?? '')
  const entidadId = form.get('entidadId')
  const tipo = String(form.get('tipo') ?? '')
  const r = await ejecutar(() =>
    subirDocumento(c, infra().almacenamiento, { entidad, entidadId, tipo, nombreOriginal: archivo.name }, bytes),
  )
  if (!r.ok) return r
  revalidatePath('/', 'layout')
  return { ok: true, mensaje: 'Documento subido y verificado correctamente.' }
}

export interface ClienteSelector {
  id: number
  nombreCompleto: string
  telefono: string | null
  email: string | null
}

/** Busca clientes activos en PostgreSQL para selectores con búsqueda remota (`F-18`). */
export async function buscarClientesSelectorAccion(busqueda: string): Promise<ClienteSelector[]> {
  const c = await ctx()
  const q = busqueda.trim().slice(0, 80)
  const r = await ejecutar(() => listarClientes(c, { busqueda: q || null, soloActivos: true, limite: 50 }))
  if (!r.ok) return []
  return r.datos.map((cli) => ({
    id: cli.id,
    nombreCompleto: cli.nombreCompleto,
    telefono: cli.telefono,
    email: cli.email,
  }))
}
