'use server'

/**
 * @module admin/acciones/cotizaciones
 * Server Actions del cotizador comercial y cartera de vendedores: creación de cotizaciones
 * congeladas al centavo, conversión directa a apartado y descarte controlado.
 */

import {
  type LoteCotizadorResumen,
  convertirCotizacionEnApartado,
  crearCotizacion,
  descartarCotizacion,
  extenderVigenciaCotizacion,
  listarLotesDisponiblesCotizador,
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

const campos = (form: FormData) => Object.fromEntries([...form].filter((par): par is [string, string] => typeof par[1] === 'string'))

export interface EstadoCrearCotizacion extends EstadoForm {
  cotizacionId?: number
}

export async function crearCotizacionAccion(form: FormData): Promise<EstadoCrearCotizacion> {
  const c = await ctx()
  const datos = campos(form)
  const payload = {
    loteId: datos.loteId,
    ...(datos.modoEnganche === 'monto' ? { enganche: datos.enganche } : { porcentajeEnganche: datos.porcentajeEnganche }),
    plazoMeses: datos.plazoMeses,
    fechaPrimeraCuota: datos.fechaPrimeraCuota || null,
    descuento: datos.descuento || null,
    nombreCliente: datos.nombreCliente,
    apellidoPaternoCliente: datos.apellidoPaternoCliente,
    apellidoMaternoCliente: datos.apellidoMaternoCliente || null,
    telefonoCliente: datos.telefonoCliente,
    emailCliente: datos.emailCliente || null,
    clienteId: datos.clienteId || null,
    prospectoId: datos.prospectoId || null,
    notas: datos.notas || null,
    diasVigencia: datos.diasVigencia || '7',
  }
  const r = await ejecutar(() => crearCotizacion(c, payload))
  if (!r.ok) return r
  revalidatePath('/cotizador')
  revalidatePath('/prospectos')
  return { ok: true, mensaje: `Cotización #${r.datos.id} guardada en tu cartera.`, cotizacionId: r.datos.id }
}

export async function convertirCotizacionEnApartadoAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => convertirCotizacionEnApartado(c, { cotizacionId: form.get('cotizacionId') }))
  if (!r.ok) return r
  revalidatePath('/', 'layout')
  redirect(`/ventas/${r.datos.venta.id}`)
}

export async function descartarCotizacionAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() =>
    descartarCotizacion(c, {
      cotizacionId: form.get('cotizacionId'),
      motivo: String(form.get('motivo') ?? '').trim() || null,
    }),
  )
  if (!r.ok) return r
  revalidatePath('/cotizador')
  return { ok: true, mensaje: `Cotización #${r.datos.id} descartada.` }
}

export async function extenderVigenciaCotizacionAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => extenderVigenciaCotizacion(c, campos(form)))
  if (!r.ok) return r
  revalidatePath('/cotizador')
  return { ok: true, mensaje: `Vigencia de cotización #${r.datos.id} extendida.` }
}

/** Carga en servidor todos los lotes disponibles del desarrollo elegido para el cotizador (`F-18`). */
export async function cargarLotesDisponiblesDesarrolloAccion(desarrolloId: number): Promise<LoteCotizadorResumen[]> {
  const c = await ctx()
  const r = await ejecutar(() => listarLotesDisponiblesCotizador(c, { desarrolloId }))
  if (!r.ok) return []
  return r.datos
}
