/**
 * @module admin/api/cron/vencer-apartados
 * Cron `GET /api/cron/vencer-apartados`: audita y alerta apartados vencidos sin formalizar.
 * Por política operativa, nunca cancela ventas ni libera lotes automáticamente; solo
 * el personal autorizado puede cancelar ventas o un administrador extender su vigencia.
 */

import {
  evaluarYEnviarAlertasOperativas,
  infra,
  resolverDirectorioAlmacenamiento,
  vencerApartados,
} from '@ruiz/operaciones'
import { responderCron } from '@/servidor/cron'

export const dynamic = 'force-dynamic'

/**
 * Tarea programada de solo alerta: detecta apartados vencidos sin formalizar y registra
 * la alerta en `job_runs` y logs sin liberar el lote automáticamente; además evalúa
 * cada 15 min las alertas operativas SMTP deduplicadas (`F-26`).
 */
export async function GET(peticion: Request) {
  return responderCron(peticion, 'vencer_apartados', async (ctx) => {
    const res = await vencerApartados(ctx)
    const i = infra()
    await evaluarYEnviarAlertasOperativas({
      db: i.db,
      correo: i.correo,
      env: i.env,
      dirRespaldos: resolverDirectorioAlmacenamiento(i.env.BACKUP_DIR),
      ahora: ctx.ahora,
      exigirRespaldoReciente: i.env.NODE_ENV === 'production' && i.env.ALLOW_CONSOLE_EMAIL !== 'true',
    }).catch(() => {})
    return res
  })
}
