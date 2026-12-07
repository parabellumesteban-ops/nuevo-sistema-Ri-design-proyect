/**
 * @module admin/api/salud
 * Endpoint `GET /api/salud`: healthcheck operativo de `apps/admin` sobre conectividad
 * PostgreSQL, proveedor de almacenamiento y configuración Quentli.
 */

import { timingSafeEqual } from 'node:crypto'
import { diagnosticarSaludProfunda, infra, resolverDirectorioAlmacenamiento, verificarSaludSistema } from '@ruiz/operaciones'

export const dynamic = 'force-dynamic'

function heartbeatAutorizado(peticion: Request, secreto: string): boolean {
  const recibido = peticion.headers.get('authorization') ?? ''
  const a = Buffer.from(recibido)
  const b = Buffer.from(`Bearer ${secreto}`)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(peticion: Request) {
  const i = infra()
  const reporte = await verificarSaludSistema({
    db: i.db,
    almacenamientoTipo: i.env.STORAGE_PROVIDER,
    pasarelaConfigurada: i.quentli !== null,
    servicio: 'admin',
  })

  const url = new URL(peticion.url)
  const valorProfundo = url.searchParams.get('profundo')
  const pedirProfundo = url.searchParams.has('profundo') && valorProfundo !== '0' && valorProfundo !== 'false'
  if (!pedirProfundo) {
    return Response.json(reporte, {
      status: reporte.ok ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  if (i.env.HEARTBEAT_SECRET && !heartbeatAutorizado(peticion, i.env.HEARTBEAT_SECRET)) {
    return new Response('No autorizado', { status: 401, headers: { 'Cache-Control': 'no-store' } })
  }

  const diag = await diagnosticarSaludProfunda({
    db: i.db,
    dirRespaldos: resolverDirectorioAlmacenamiento(i.env.BACKUP_DIR),
    exigirRespaldoReciente: i.env.NODE_ENV === 'production' && i.env.ALLOW_CONSOLE_EMAIL !== 'true',
  })
  const ok = reporte.ok && diag.okSaludProfunda
  return Response.json(
    {
      ...reporte,
      ok,
      profundo: {
        respaldo: {
          presente: diag.respaldo.presente,
          antiguedadHoras: diag.respaldo.antiguedadHoras,
          alDia: diag.respaldo.alDia,
        },
        jobs: diag.jobs,
        disco: {
          usadoPct: diag.disco.usadoPct,
          alerta: diag.disco.alerta,
        },
        eventosAtorados: diag.eventosAtorados,
        cobrosEnRevision: diag.cobrosEnRevision,
        conciliacionConDiferencias: diag.conciliacionConDiferencias,
      },
    },
    {
      status: ok ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
