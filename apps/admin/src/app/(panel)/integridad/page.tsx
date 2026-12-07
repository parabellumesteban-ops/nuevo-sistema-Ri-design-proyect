/**
 * @module admin/app/(panel)/integridad/page
 * Consola forense de integridad del sistema y verificador criptográfico (`ver_bitacora`):
 * presenta en vivo las 6 auditorías (`triggers`, `cuadraturaPagos`, `cuadraturaVentas`,
 * `coherenciaInventario`, `criptografiaPii`, `documentosYContratos`) y el último respaldo firmado.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { puede } from '@ruiz/auth'
import {
  UMBRAL_DISCO_ALERTA_PCT,
  UMBRAL_RESPALDO_ATRASADO_HORAS,
  contarAlertasExfiltracionRecientes,
  infra,
  inspeccionarEstadoRespaldosLocal,
  listarEventosPasarela,
  listarIncidenciasMigracion,
  listarJobRuns,
  medirEstadoDiscoRespaldos,
  obtenerUltimoReporteIntegridad,
  resolverDirectorioAlmacenamiento,
} from '@ruiz/operaciones'
import { Alerta, Boton, Campo, EncabezadoSeccion, Entrada, Insignia, Seleccion, Tarjeta } from '@ruiz/ui'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { marcarIncidenciaMigracionAccion } from '@/acciones/integridad'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { VerificadorIntegridad } from './verificador-integridad'

interface UltimoRespaldoMeta {
  carpeta: string
  generadoAt: string
  baseDatosBytes: number
  baseDatosSha256: string
  totalArchivos: number
  hmacPrefijo: string
  firmaValida: boolean
  dumpPresente: boolean
}

function resolverDirRespaldos(): string {
  return resolverDirectorioAlmacenamiento(infra().env.BACKUP_DIR)
}

function verificarFirmaRespaldoLocal(cuerpo: unknown, hmacHex: string): boolean {
  try {
    if (!/^[0-9a-f]{64}$/i.test(hmacHex)) return false
    const llave = Buffer.from(infra().env.LLAVE_HMAC, 'base64')
    if (llave.length !== 32) return false
    const esperada = Buffer.from(createHmac('sha256', llave).update(JSON.stringify(cuerpo), 'utf8').digest('hex'), 'hex')
    const recibida = Buffer.from(hmacHex.toLowerCase(), 'hex')
    return esperada.length === recibida.length && timingSafeEqual(esperada, recibida)
  } catch {
    return false
  }
}

async function leerUltimoRespaldo(): Promise<UltimoRespaldoMeta | null> {
  const base = resolverDirRespaldos()
  if (!existsSync(/*turbopackIgnore: true*/ base)) return null
  const dirs = (await readdir(/*turbopackIgnore: true*/ base, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && d.name.startsWith('respaldo-'))
    .map((d) => d.name)
    .sort()
  const ultimo = dirs.at(-1)
  if (!ultimo) return null

  try {
    const raw = await readFile(path.join(base, ultimo, 'manifiesto-integridad.json'), 'utf8')
    const json = JSON.parse(raw) as {
      cuerpo?: {
        generadoAt?: string
        baseDatos?: { archivo?: string; bytes?: number; sha256?: string }
        almacenamiento?: { totalArchivos?: number }
      }
      hmacSha256?: string
    }
    if (!json.cuerpo?.generadoAt || !json.cuerpo.baseDatos?.sha256 || !json.hmacSha256) return null
    const archivoDump = json.cuerpo.baseDatos.archivo ?? 'base-datos.dump'
    const dumpPresente = existsSync(path.join(/*turbopackIgnore: true*/ base, ultimo, archivoDump))
    const firmaValida = verificarFirmaRespaldoLocal(json.cuerpo, json.hmacSha256)
    return {
      carpeta: ultimo,
      generadoAt: json.cuerpo.generadoAt,
      baseDatosBytes: Number(json.cuerpo.baseDatos.bytes ?? 0),
      baseDatosSha256: json.cuerpo.baseDatos.sha256,
      totalArchivos: Number(json.cuerpo.almacenamiento?.totalArchivos ?? 0),
      hmacPrefijo: json.hmacSha256.slice(0, 16),
      firmaValida,
      dumpPresente,
    }
  } catch {
    return null
  }
}

const fechaHora = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Mexico_City' })

export default async function PaginaIntegridad({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; estado?: string; soloPendientes?: string; severidad?: string }>
}) {
  const { actor } = await requerirStaff()
  if (!puede(actor, 'ver_bitacora')) notFound()

  const sp = await searchParams
  const tab = sp.tab === 'crons' || sp.tab === 'pasarela' || sp.tab === 'migracion' ? sp.tab : 'auditoria'
  const estadoJob = sp.estado === 'ok' || sp.estado === 'parcial' || sp.estado === 'error' || sp.estado === 'corriendo' ? sp.estado : undefined
  const soloPendientes = sp.soloPendientes === '1'
  const severidad = sp.severidad === 'advertencia' || sp.severidad === 'cuarentena' ? sp.severidad : undefined
  const puedeResolverMigracion = puede(actor, 'administrar_usuarios')

  const ctx = await contextoDe(actor)
  const dirRespaldos = resolverDirRespaldos()
  const [estadoIntegridad, respaldo, estadoRespaldos, disco, jobs, eventos, incidencias, alertasSeguridad] = await Promise.all([
    obtenerUltimoReporteIntegridad(ctx, infra().almacenamiento),
    leerUltimoRespaldo(),
    inspeccionarEstadoRespaldosLocal(dirRespaldos),
    medirEstadoDiscoRespaldos(dirRespaldos),
    listarJobRuns(ctx, tab === 'crons' ? { estado: estadoJob, limite: 80 } : { limite: 20 }),
    listarEventosPasarela(ctx, tab === 'pasarela' ? { soloPendientes, limite: 80 } : { limite: 20 }),
    listarIncidenciasMigracion(ctx, tab === 'migracion' ? { severidad, soloPendientes, limite: 120 } : { limite: 20 }),
    contarAlertasExfiltracionRecientes(ctx),
  ])
  const { reporte } = estadoIntegridad

  const tarjetasAuditoria = [
    {
      titulo: '1. Triggers inmutables SQL',
      ok: reporte.triggersFaltantes.length === 0,
      metrica: `${reporte.triggersActivos.length} / ${reporte.triggersRequeridos.length} activos`,
      detalle:
        reporte.triggersFaltantes.length === 0
          ? 'audit_log, pagos, ventas, contratos, cotizaciones y candado anti-sobrepago activos.'
          : `Faltantes: ${reporte.triggersFaltantes.join(', ')}`,
    },
    {
      titulo: '2. Cuadratura de pagos',
      ok: reporte.cuadraturaPagos.pagosDescuadrados.length === 0,
      metrica: `${reporte.cuadraturaPagos.pagosVerificados} pagos vigentes`,
      detalle:
        reporte.cuadraturaPagos.pagosDescuadrados.length === 0
          ? 'Σ(aplicaciones_pago) coincide exactamente al centavo con cada pago vigente.'
          : `${reporte.cuadraturaPagos.pagosDescuadrados.length} pagos descuadrados detectados.`,
    },
    {
      titulo: '3. Cuadratura de ventas y cuotas',
      ok: reporte.cuadraturaVentas.anomalias.length === 0,
      metrica: `${reporte.cuadraturaVentas.ventasVerificadas} ventas revisadas`,
      detalle:
        reporte.cuadraturaVentas.anomalias.length === 0
          ? 'Precios netos exactos y cero cuotas con capital aplicado excedido.'
          : `${reporte.cuadraturaVentas.anomalias.length} anomalías contables detectadas.`,
    },
    {
      titulo: '4. Coherencia inventario ↔ ventas',
      ok: reporte.coherenciaInventario.lotesConAnomalia.length === 0,
      metrica: `${reporte.coherenciaInventario.lotesVerificados} lotes`,
      detalle:
        reporte.coherenciaInventario.lotesConAnomalia.length === 0
          ? 'Ningún lote disponible tiene venta activa ni venta vigente en lote no reservado.'
          : `${reporte.coherenciaInventario.lotesConAnomalia.length} inconsistencias inventario-venta.`,
    },
    {
      titulo: '5. Criptografía PII (AES-GCM / HMAC)',
      ok: reporte.criptografiaPii.clientesCorruptos.length === 0,
      metrica: `${reporte.criptografiaPii.clientesVerificados} expedientes`,
      detalle:
        reporte.criptografiaPii.clientesCorruptos.length === 0
          ? 'Todos los CURP/RFC cifrados descifran con tag AES-GCM e índice HMAC íntegros.'
          : `${reporte.criptografiaPii.clientesCorruptos.length} registros cifrados corruptos.`,
    },
    {
      titulo: '6. Documentos SHA-256 y contratos',
      ok: reporte.documentosCorruptos.length === 0 && reporte.contratosFaltantes.length === 0,
      metrica: `${reporte.documentosVerificados} docs · ${reporte.contratosVerificados} contratos`,
      detalle:
        reporte.documentosCorruptos.length === 0 && reporte.contratosFaltantes.length === 0
          ? 'Todos los archivos verificados con su huella SHA-256 y cabecera %PDF-.'
          : `Documentos corruptos: ${reporte.documentosCorruptos.length}, contratos inválidos: ${reporte.contratosFaltantes.length}.`,
    },
  ]

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta="Auditoría criptográfica y contable"
        titulo="Integridad del sistema y respaldos"
        subtitulo={`Último reporte guardado: ${fechaHora.format(new Date(estadoIntegridad.ejecutadoAt))} (${estadoIntegridad.desdeCache ? 'caché de job_runs' : 'ejecución inicial'}). Usa "Ejecutar auditoría y registrar en bitácora" para refrescar bajo demanda.`}
        acciones={
          <Insignia tono={reporte.ok ? 'exito' : 'peligro'} punto>
            {reporte.ok ? 'Sistema íntegro (6/6 auditorías)' : 'Anomalías detectadas'}
          </Insignia>
        }
      />

      <nav aria-label="Secciones de integridad y operación" className="flex flex-wrap gap-2 border-b border-borde pb-2">
        {(
          [
            { id: 'auditoria', etiqueta: 'Auditoría 6 frentes y respaldos' },
            { id: 'crons', etiqueta: `Crons (job_runs · ${jobs.length})` },
            { id: 'pasarela', etiqueta: `Webhooks Quentli (${eventos.length})` },
            { id: 'migracion', etiqueta: `Incidencias migración (${incidencias.length})` },
          ] as const
        ).map((item) => (
          <Link
            key={item.id}
            href={`/integridad?tab=${item.id}`}
            aria-current={tab === item.id ? 'page' : undefined}
            className={`rounded-control px-3.5 py-1.5 text-sm font-medium transition ${tab === item.id ? 'bg-oscuro text-sobre-marca' : 'border border-borde bg-superficie text-texto hover:bg-superficie-tenue'
              }`}
          >
            {item.etiqueta}
          </Link>
        ))}
      </nav>

      {tab === 'auditoria' ? (
        <>
          {alertasSeguridad.ultimos7Dias > 0 ? (
            <Alerta tono="error">
              <strong>Alerta anti-filtración:</strong> se registraron {alertasSeguridad.ultimas24h} bloqueo(s) en las últimas 24 h ({alertasSeguridad.ultimos7Dias} en 7 días) por exceso de consultas o exportaciones sensibles.{' '}
              <Link href="/bitacora?accion=alerta_exfiltracion" className="font-semibold underline underline-offset-4">
                Revisar en bitácora →
              </Link>
            </Alerta>
          ) : null}

          {!reporte.ok ? (
            <Alerta>
              Se detectaron anomalías en la revisión en vivo. Revisa los detalles por bloque antes de generar nuevos cortes o respaldos.
            </Alerta>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tarjetasAuditoria.map((item) => (
              <Tarjeta key={item.titulo} className={item.ok ? '' : 'border-peligro/40 bg-peligro-fondo/20'}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-tenue uppercase">{item.titulo}</p>
                  <Insignia tono={item.ok ? 'exito' : 'peligro'}>{item.ok ? 'Íntegro' : 'Falla'}</Insignia>
                </div>
                <p className="cifra mt-2 text-xl font-bold">{item.metrica}</p>
                <p className="mt-1 text-xs text-tenue">{item.detalle}</p>
              </Tarjeta>
            ))}
          </div>

          <VerificadorIntegridad />

          <Tarjeta>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Último respaldo criptográfico en almacenamiento local</h2>
                <p className="text-xs text-tenue">
                  Ejecución CLI recomendada: <code className="font-mono">pnpm backup:run</code> y verificación estructural con <code className="font-mono">pnpm backup:verify</code>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {disco.usadoPct !== null ? (
                  <Insignia tono={disco.alerta ? 'peligro' : 'neutro'}>
                    Disco: {disco.usadoPct} %{disco.alerta ? ` (≥ ${UMBRAL_DISCO_ALERTA_PCT} %)` : ''}
                  </Insignia>
                ) : null}
                <Insignia
                  tono={
                    !respaldo
                      ? 'aviso'
                      : !respaldo.firmaValida || !respaldo.dumpPresente
                        ? 'peligro'
                        : !estadoRespaldos.alDia
                          ? 'aviso'
                          : 'exito'
                  }
                >
                  {!respaldo
                    ? 'Sin respaldos locales'
                    : !respaldo.firmaValida || !respaldo.dumpPresente
                      ? 'Manifiesto inválido o incompleto'
                      : !estadoRespaldos.alDia
                        ? `Respaldo atrasado (${estadoRespaldos.antiguedadHoras ?? '?'} h > ${UMBRAL_RESPALDO_ATRASADO_HORAS} h)`
                        : 'Manifiesto verificado y al día'}
                </Insignia>
              </div>
            </div>

            {estadoRespaldos.ultimoErrorRunner ? (
              <Alerta tono="error" className="mt-4">
                <strong>Error reciente en el planificador de respaldos ({estadoRespaldos.ultimoErrorRunner.etapa}):</strong>{' '}
                {estadoRespaldos.ultimoErrorRunner.mensaje} ({estadoRespaldos.ultimoErrorRunner.ocurridoAt})
              </Alerta>
            ) : null}

            {disco.alerta ? (
              <Alerta tono="error" className="mt-4">
                <strong>Alerta de espacio en disco:</strong> el volumen de respaldos supera el {UMBRAL_DISCO_ALERTA_PCT} % ({disco.usadoPct} % ocupado).
              </Alerta>
            ) : null}

            {respaldo ? (
              <dl className="mt-4 grid gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-control border border-borde bg-superficie-tenue/50 p-3">
                  <dt className="text-tenue">Carpeta</dt>
                  <dd className="mt-1 font-mono font-semibold break-all">{respaldo.carpeta}</dd>
                </div>
                <div className="rounded-control border border-borde bg-superficie-tenue/50 p-3">
                  <dt className="text-tenue">Generado (UTC)</dt>
                  <dd className="cifra mt-1 font-semibold">{respaldo.generadoAt}</dd>
                </div>
                <div className="rounded-control border border-borde bg-superficie-tenue/50 p-3">
                  <dt className="text-tenue">Volcado PostgreSQL + Storage</dt>
                  <dd className="cifra mt-1 font-semibold">
                    {(respaldo.baseDatosBytes / 1024).toFixed(1)} KB · {respaldo.totalArchivos} archivos
                  </dd>
                </div>
                <div className="rounded-control border border-borde bg-superficie-tenue/50 p-3">
                  <dt className="text-tenue">HMAC / SHA-256</dt>
                  <dd className="mt-1 font-mono font-semibold">{respaldo.hmacPrefijo}…</dd>
                </div>
              </dl>
            ) : (
              <Alerta tono="aviso" className="mt-4">
                Aún no hay respaldos registrados en `.backups`. Corre `pnpm backup:run` para generar el primer volcado custom firmado con HMAC-SHA256.
              </Alerta>
            )}
          </Tarjeta>
        </>
      ) : tab === 'crons' ? (
        <div className="grid gap-4">
          <Tarjeta>
            <form method="get" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="crons" />
              <Campo etiqueta="Estado de corrida" htmlFor="job_estado">
                <Seleccion id="job_estado" name="estado" defaultValue={estadoJob ?? ''}>
                  <option value="">Todos</option>
                  <option value="ok">Exitosas (ok)</option>
                  <option value="parcial">Parciales (con errores o pendientes)</option>
                  <option value="error">Con error</option>
                  <option value="corriendo">En ejecución</option>
                </Seleccion>
              </Campo>
              <Boton type="submit" variante="secundario">
                Filtrar
              </Boton>
            </form>
          </Tarjeta>
          <Tarjeta className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <caption className="px-4 pt-4 text-left text-sm font-semibold">Ejecuciones recientes de tareas programadas (job_runs)</caption>
              <thead className="border-b border-borde bg-superficie-tenue/60 text-tenue uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Folio</th>
                  <th scope="col" className="px-4 py-3 font-medium">Tarea</th>
                  <th scope="col" className="px-4 py-3 font-medium">Inicio</th>
                  <th scope="col" className="px-4 py-3 font-medium">Término</th>
                  <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                  <th scope="col" className="px-4 py-3 font-medium">Resumen / error</th>
                </tr>
              </thead>
              <tbody>
                {jobs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-tenue">
                      No hay ejecuciones registradas bajo este filtro.
                    </td>
                  </tr>
                ) : null}
                {jobs.map((j) => (
                  <tr key={j.id} className="border-b border-borde last:border-0">
                    <td className="px-4 py-2 font-mono">#{j.id}</td>
                    <td className="px-4 py-2 font-mono font-medium">{j.job}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{fechaHora.format(j.iniciadoAt)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{j.terminadoAt ? fechaHora.format(j.terminadoAt) : '—'}</td>
                    <td className="px-4 py-2">
                      <Insignia tono={j.estado === 'ok' ? 'exito' : j.estado === 'error' ? 'peligro' : 'aviso'}>{j.estado}</Insignia>
                    </td>
                    <td className="px-4 py-2 font-mono break-all text-tenue">{j.error ?? (j.resumen ? JSON.stringify(j.resumen) : '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Tarjeta>
        </div>
      ) : tab === 'pasarela' ? (
        <div className="grid gap-4">
          <Tarjeta>
            <form method="get" className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="tab" value="pasarela" />
              <label className="flex h-10 items-center gap-2 rounded-control border border-borde bg-superficie px-3 text-xs font-medium text-texto">
                <input type="checkbox" name="soloPendientes" value="1" defaultChecked={soloPendientes} className="size-4 accent-marca" />
                Solo pendientes de reproceso (`procesado_at IS NULL`)
              </label>
              <Boton type="submit" variante="secundario">
                Aplicar
              </Boton>
            </form>
          </Tarjeta>
          <Tarjeta className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <caption className="px-4 pt-4 text-left text-sm font-semibold">Eventos de webhook recibidos de Quentli (eventos_pasarela)</caption>
              <thead className="border-b border-borde bg-superficie-tenue/60 text-tenue uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Evento</th>
                  <th scope="col" className="px-4 py-3 font-medium">Tipo / objeto</th>
                  <th scope="col" className="px-4 py-3 font-medium">Recibido</th>
                  <th scope="col" className="px-4 py-3 font-medium">Firma / intentos</th>
                  <th scope="col" className="px-4 py-3 font-medium">Resultado / error</th>
                </tr>
              </thead>
              <tbody>
                {eventos.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-tenue">
                      No hay eventos de pasarela registrados bajo este filtro.
                    </td>
                  </tr>
                ) : null}
                {eventos.map((ev) => (
                  <tr key={ev.id} className="border-b border-borde last:border-0">
                    <td className="px-4 py-2 font-mono">{ev.eventoId}</td>
                    <td className="px-4 py-2 font-mono">
                      {ev.tipo}
                      {ev.objetoId ? ` · ${ev.objetoId}` : ''}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">{fechaHora.format(ev.recibidoAt)}</td>
                    <td className="px-4 py-2">
                      <Insignia tono={ev.firmaValida ? 'exito' : 'peligro'}>{ev.firmaValida ? 'HMAC válida' : 'Firma inválida'}</Insignia>{' '}
                      <span className="text-tenue">({ev.intentos} int.)</span>
                    </td>
                    <td className="px-4 py-2 text-tenue">
                      {ev.resultado ?? (ev.procesadoAt ? 'procesado' : 'pendiente')}
                      {ev.error ? <span className="block text-peligro">{ev.error}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Tarjeta>
        </div>
      ) : (
        <div className="grid gap-4">
          <Tarjeta>
            <form method="get" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="migracion" />
              <Campo etiqueta="Severidad" htmlFor="mig_sev">
                <Seleccion id="mig_sev" name="severidad" defaultValue={severidad ?? ''}>
                  <option value="">Todas</option>
                  <option value="cuarentena">Cuarentena</option>
                  <option value="advertencia">Advertencia</option>
                </Seleccion>
              </Campo>
              <label className="flex h-10 items-center gap-2 rounded-control border border-borde bg-superficie px-3 text-xs font-medium text-texto">
                <input type="checkbox" name="soloPendientes" value="1" defaultChecked={soloPendientes} className="size-4 accent-marca" />
                Solo no resueltas
              </label>
              <Boton type="submit" variante="secundario">
                Filtrar
              </Boton>
            </form>
          </Tarjeta>
          <Tarjeta className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <caption className="px-4 pt-4 text-left text-sm font-semibold">Cuarentena y advertencias de migración (migracion_incidencias)</caption>
              <thead className="border-b border-borde bg-superficie-tenue/60 text-tenue uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Folio / Corrida</th>
                  <th scope="col" className="px-4 py-3 font-medium">Tabla · ID origen</th>
                  <th scope="col" className="px-4 py-3 font-medium">Severidad</th>
                  <th scope="col" className="px-4 py-3 font-medium">Motivo</th>
                  <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Acción</th>
                </tr>
              </thead>
              <tbody>
                {incidencias.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-tenue">
                      No hay incidencias de migración registradas bajo este filtro.
                    </td>
                  </tr>
                ) : null}
                {incidencias.map((inc) => (
                  <tr key={inc.id} className="border-b border-borde last:border-0">
                    <td className="px-4 py-2 font-mono">
                      #{inc.id} · {inc.corridaId}
                    </td>
                    <td className="px-4 py-2 font-mono">
                      {inc.tabla} · {inc.idViejo}
                    </td>
                    <td className="px-4 py-2">
                      <Insignia tono={inc.severidad === 'cuarentena' ? 'peligro' : 'aviso'}>{inc.severidad}</Insignia>
                    </td>
                    <td className="px-4 py-2">{inc.motivo}</td>
                    <td className="px-4 py-2">
                      <Insignia tono={inc.resuelta ? 'exito' : 'neutro'}>{inc.resuelta ? 'Resuelta' : 'Pendiente'}</Insignia>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {puedeResolverMigracion ? (
                        <FormularioAccion
                          accion={marcarIncidenciaMigracionAccion}
                          textoBoton={inc.resuelta ? 'Reabrir' : 'Marcar resuelta'}
                          variante="secundario"
                          className="inline-flex items-center gap-2"
                        >
                          <input type="hidden" name="incidenciaId" value={inc.id} />
                          <input type="hidden" name="resuelta" value={inc.resuelta ? 'false' : 'true'} />
                          <Entrada
                            name="nota"
                            aria-label={`Nota sobre incidencia #${inc.id}`}
                            placeholder="Nota (opcional)"
                            maxLength={300}
                            className="h-8 w-36 text-xs"
                          />
                        </FormularioAccion>
                      ) : (
                        <span className="text-tenue">Solo admin</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Tarjeta>
        </div>
      )}
    </div>
  )
}
