'use server'

/**
 * @module admin/acciones/ventas
 * Server Actions del ciclo de venta: apartados, creación rápida de lote+apartado,
 * vista previa y formalización de plan de pagos, y cancelación con cooldown.
 */

import type { PlanDeVenta } from '@ruiz/dominio'
import { apartarLote, cancelarVenta, crearYApartarLote, extenderVigenciaVenta, formalizarVenta, infra } from '@ruiz/operaciones'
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

export async function apartarLoteAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => apartarLote(c, campos(form)))
  if (!r.ok) return r
  revalidatePath('/', 'layout')
  redirect(`/ventas/${r.datos.id}`)
}

export async function crearYApartarLoteAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => crearYApartarLote(c, campos(form)))
  if (!r.ok) return r
  revalidatePath('/', 'layout')
  redirect(`/ventas/${r.datos.venta.id}`)
}

export interface EstadoFormalizar extends EstadoForm {
  vistaPrevia?: { plan: PlanDeVenta; engancheVenceFecha: string; hashTerminos: string }
}

export async function formalizarVentaAccion(form: FormData): Promise<EstadoFormalizar> {
  const c = await ctx()
  const { confirmar, ...entrada } = campos(form)
  const soloVistaPrevia = confirmar !== 'si'
  const r = await ejecutar(() =>
    formalizarVenta(c, {
      ...entrada,
      soloVistaPrevia,
      exigirHashVistaPrevia: !soloVistaPrevia,
    }),
  )
  if (!r.ok) return r
  if (soloVistaPrevia) {
    return {
      ok: true,
      mensaje: 'Revisa el plan. Para formalizar, marca la casilla de confirmación y vuelve a enviar.',
      vistaPrevia: {
        plan: r.datos.plan,
        engancheVenceFecha: r.datos.engancheVenceFecha,
        hashTerminos: r.datos.hashTerminos,
      },
    }
  }
  revalidatePath('/', 'layout')
  return { ok: true, mensaje: 'Venta formalizada. El plan de pagos quedó generado.' }
}

export async function cancelarVentaAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => cancelarVenta(c, campos(form), infra().quentli))
  if (!r.ok) return r
  revalidatePath('/', 'layout')
  return { ok: true, mensaje: 'Venta cancelada. El lote volvió a quedar disponible.' }
}

export async function extenderVigenciaVentaAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const r = await ejecutar(() => extenderVigenciaVenta(c, campos(form)))
  if (!r.ok) return r
  revalidatePath('/', 'layout')
  return { ok: true, mensaje: 'Extensión de vigencia aprobada.' }
}
