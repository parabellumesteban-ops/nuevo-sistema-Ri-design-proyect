'use server'

/**
 * @module admin/acciones/integridad
 * Server Actions para la consola de integridad de información y verificación criptográfica
 * de sellos digitales HMAC en recibos de pago y cotizaciones PDF.
 */

import {
  type ReporteIntegridadSistema,
  type ResultadoVerificacionSello,
  ejecutarYGuardarAuditoriaIntegridad,
  infra,
  marcarIncidenciaMigracionResuelta,
  verificarSelloComprobante,
} from '@ruiz/operaciones'
import { revalidatePath } from 'next/cache'
import type { EstadoForm } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { ejecutar } from '@/servidor/ejecutar'

async function ctx() {
  const { actor } = await requerirStaff()
  return contextoDe(actor)
}

export interface EstadoVerificacionComprobante extends EstadoForm {
  resultado?: ResultadoVerificacionSello
}

export async function verificarComprobanteAccion(form: FormData): Promise<EstadoVerificacionComprobante> {
  const c = await ctx()
  const fechaCalculo = String(form.get('fechaCalculo') ?? '').trim() || undefined
  const r = await ejecutar(() =>
    verificarSelloComprobante(c, {
      tipo: String(form.get('tipo') ?? 'recibo'),
      folioId: form.get('folioId'),
      sello: String(form.get('sello') ?? ''),
      ...(fechaCalculo ? { fechaCalculo } : {}),
    }),
  )
  if (!r.ok) return r
  return {
    ok: r.datos.valido,
    mensaje: r.datos.valido ? 'Comprobante auténtico verificado contra PostgreSQL.' : (r.datos.resumen ?? 'El sello no coincide o el folio no existe.'),
    resultado: r.datos,
  }
}

export interface EstadoAuditoriaIntegridad extends EstadoForm {
  reporte?: ReporteIntegridadSistema
}

export async function ejecutarAuditoriaIntegridadAccion(_form: FormData): Promise<EstadoAuditoriaIntegridad> {
  const c = await ctx()
  const r = await ejecutar(async () => {
    const { reporte } = await ejecutarYGuardarAuditoriaIntegridad(c, infra().almacenamiento, { registrarEnBitacora: true })
    return reporte
  })
  if (!r.ok) return r
  revalidatePath('/integridad')
  return {
    ok: r.datos.ok,
    mensaje: r.datos.ok ? 'Las 6 auditorías del sistema completaron con 0 anomalías.' : 'Se detectaron anomalías en la auditoría de integridad.',
    reporte: r.datos,
  }
}

export async function marcarIncidenciaMigracionAccion(form: FormData): Promise<EstadoForm> {
  const c = await ctx()
  const nota = String(form.get('nota') ?? '').trim() || undefined
  const resuelta = form.get('resuelta') === 'true'
  const r = await ejecutar(() =>
    marcarIncidenciaMigracionResuelta(c, {
      incidenciaId: form.get('incidenciaId'),
      resuelta,
      ...(nota ? { nota } : {}),
    }),
  )
  if (!r.ok) return r
  revalidatePath('/integridad')
  return {
    ok: true,
    mensaje: `Incidencia #${r.datos.id} marcada como ${r.datos.resuelta ? 'resuelta' : 'pendiente'}.`,
  }
}
