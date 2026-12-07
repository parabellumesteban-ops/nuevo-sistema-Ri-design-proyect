/**
 * @module @ruiz/operaciones/infra/respaldo
 * Auditoría de integridad operativa y forense de 6 frentes (`auditarIntegridadSistema`):
 * 1) triggers inmutables activos en PostgreSQL (`pg_trigger`),
 * 2) cuadratura exacta de pagos vigentes vs suma de `aplicaciones_pago`,
 * 3) cuadratura de ventas y cuotas (sin sobrepago de capital ni precios descuadrados),
 * 4) coherencia inventario ↔ ventas vigentes en lotes,
 * 5) integridad criptográfica AES-256-GCM e índices HMAC-SHA256 en PII de clientes,
 * 6) existencia, tamaño, SHA-256 y cabecera `%PDF-` de documentos y contratos en almacenamiento.
 */

import { autorizar } from '@ruiz/auth'
import { esquema } from '@ruiz/db'
import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import type { Contexto } from '../contexto'
import { enTransaccion, registrarBitacora } from '../transaccion'
import { type ServicioAlmacenamiento, verificarIntegridadBytes } from './almacenamiento'
import { logger } from './logger'

const { clientes, contratos, documentos, jobRuns, lotes, mediosPublicos } = esquema

export const JOB_AUDITORIA_INTEGRIDAD = 'auditoria_integridad'

/** Triggers de PostgreSQL que garantizan inmutabilidad contable, forense y candados de integridad. */
export const TRIGGERS_INMUTABLES_REQUERIDOS = [
  'audit_log_solo_insercion',
  'audit_log_sin_truncate',
  'consentimientos_solo_insercion',
  'pagos_sin_borrado',
  'aplicaciones_pago_sin_borrado',
  'ventas_sin_borrado',
  'cuotas_sin_borrado',
  'ajustes_sin_borrado',
  'cobros_sin_borrado',
  'convenios_sin_borrado',
  'devoluciones_sin_borrado',
  'devolucion_parcialidades_sin_borrado',
  'traspasos_sin_borrado',
  'contratos_sin_borrado',
  'cotizaciones_sin_borrado',
  'documentos_sin_borrado',
  'pagos_suma_aplicaciones_chk',
  'aplicaciones_pago_suma_chk',
  'aplicaciones_sin_sobrepago_capital_chk',
  'avisos_privacidad_texto_inmutable',
  'avisos_privacidad_sin_borrado',
  'medios_publicos_sin_borrado',
  'configuracion_sistema_sin_borrado',
] as const

export interface DocumentoCorrupto {
  id: number
  storageKey: string
  motivo: 'no_encontrado' | 'tamano_distinto' | 'hash_invalido'
}

export interface ContratoFaltante {
  id: number
  pdfStorageKey: string
  motivo: 'no_encontrado' | 'pdf_invalido' | 'hash_invalido'
}

export interface PagoDescuadrado {
  pagoId: number
  montoCentavos: number
  sumAplicacionesCentavos: number
}

export interface AnomaliaVenta {
  ventaId: number
  motivo: string
}

export interface LoteConAnomalia {
  loteId: number
  clave: string
  motivo: string
}

export interface ClientePiiCorrupto {
  clienteId: number
  campo: 'curp' | 'rfc' | 'clave_elector'
  motivo: 'descifrado_fallido' | 'indice_inconsistente'
}

export interface ReporteIntegridadSistema {
  ok: boolean
  triggersRequeridos: readonly string[]
  triggersActivos: string[]
  triggersFaltantes: string[]
  cuadraturaPagos: {
    pagosVerificados: number
    pagosDescuadrados: PagoDescuadrado[]
  }
  cuadraturaVentas: {
    ventasVerificadas: number
    anomalias: AnomaliaVenta[]
  }
  coherenciaInventario: {
    lotesVerificados: number
    lotesConAnomalia: LoteConAnomalia[]
  }
  criptografiaPii: {
    clientesVerificados: number
    clientesCorruptos: ClientePiiCorrupto[]
  }
  documentosVerificados: number
  documentosCorruptos: DocumentoCorrupto[]
  mediosPublicosVerificados: number
  mediosPublicosCorruptos: DocumentoCorrupto[]
  contratosVerificados: number
  contratosFaltantes: ContratoFaltante[]
  verificadoAt: string
}

function esPdfValido(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d
}

function filasDe<T extends Record<string, unknown>>(crudo: unknown): T[] {
  return (Array.isArray(crudo) ? crudo : ((crudo as { rows?: unknown[] }).rows ?? [])) as T[]
}

/**
 * Auditoría integral previa/posterior a respaldo:
 * verifica triggers inmutables, cuadratura contable de pagos/ventas/cuotas, coherencia
 * inventario ↔ ventas, integridad AES-256-GCM/HMAC de PII y almacenamiento de documentos/contratos.
 */
export async function auditarIntegridadSistema(
  ctx: Contexto,
  almacenamiento: ServicioAlmacenamiento,
): Promise<ReporteIntegridadSistema> {
  if (ctx.actor.tipo !== 'sistema') {
    autorizar(ctx.actor, 'ver_bitacora')
  }

  // 1. Triggers inmutables, de candado contable y de bitácora activos en pg_trigger
  const triggersAuditoriaRequeridos = [
    'pagos_auditar',
    'aplicaciones_pago_auditar',
    'ajustes_auditar',
    'cobros_auditar',
    'cargos_extra_auditar',
    'ventas_auditar',
    'cuotas_auditar',
    'convenios_auditar',
    'devoluciones_auditar',
    'traspasos_auditar',
    'clientes_auditar',
    'lotes_auditar',
    'contratos_auditar',
    'cotizaciones_auditar',
    'documentos_auditar',
    'medios_publicos_auditar',
    'configuracion_sistema_auditar',
    'noticias_portal_auditar',
    'bloques_portal_auditar',
    'avisos_privacidad_auditar',
  ]
  const todosTriggers = [...TRIGGERS_INMUTABLES_REQUERIDOS, ...triggersAuditoriaRequeridos]
  const crudoTriggers = await ctx.db.execute(sql`
    SELECT tgname AS nombre
    FROM pg_trigger
    WHERE NOT tgisinternal
      AND tgenabled = 'O'
      AND tgname IN (${sql.join(todosTriggers.map((t) => sql`${t}`), sql`, `)})
  `)
  const filasTriggers = filasDe<{ nombre?: unknown }>(crudoTriggers)
  const activosSet = new Set(filasTriggers.map((f) => (typeof f.nombre === 'string' ? f.nombre : '')).filter(Boolean))
  const triggersActivos = TRIGGERS_INMUTABLES_REQUERIDOS.filter((t) => activosSet.has(t))
  const triggersFaltantes = todosTriggers.filter((t) => !activosSet.has(t))

  // 2. Cuadratura de pagos vigentes vs suma exacta de aplicaciones_pago
  const crudoPagos = await ctx.db.execute(sql`
    SELECT p.id::bigint AS pago_id,
           p.monto_centavos::bigint AS monto_centavos,
           COALESCE(SUM(ap.monto_centavos), 0)::bigint AS sum_aplicaciones
    FROM pagos p
    LEFT JOIN aplicaciones_pago ap ON ap.pago_id = p.id
    WHERE p.estado = 'vigente'
    GROUP BY p.id, p.monto_centavos
    ORDER BY p.id
  `)
  const filasPagos = filasDe<{ pago_id: unknown; monto_centavos: unknown; sum_aplicaciones: unknown }>(crudoPagos)
  const pagosDescuadrados: PagoDescuadrado[] = []
  for (const fila of filasPagos) {
    const montoCentavos = Number(fila.monto_centavos)
    const sumAplicacionesCentavos = Number(fila.sum_aplicaciones)
    if (montoCentavos !== sumAplicacionesCentavos) {
      pagosDescuadrados.push({ pagoId: Number(fila.pago_id), montoCentavos, sumAplicacionesCentavos })
    }
  }

  // 3. Cuadratura de ventas (precios netos y capital aplicado sin sobrepago)
  const crudoVentas = await ctx.db.execute(sql`
    SELECT v.id::bigint AS venta_id,
           v.estado::text AS estado,
           v.precio_lista_centavos::bigint AS precio_lista,
           v.descuento_centavos::bigint AS descuento,
           v.precio_centavos::bigint AS precio,
           COALESCE((
             SELECT SUM(ap.monto_centavos)::bigint
             FROM aplicaciones_pago ap
             INNER JOIN pagos p ON p.id = ap.pago_id
             WHERE p.venta_id = v.id
               AND p.estado = 'vigente'
               AND ap.concepto IN ('apartado', 'enganche', 'capital')
           ), 0)::bigint AS capital_pagado,
           COALESCE((
             SELECT SUM(cv.recargo_acordado_centavos)::bigint
             FROM convenios cv
             WHERE cv.venta_id = v.id
               AND cv.estado IN ('vigente', 'cumplido')
           ), 0)::bigint AS recargo_convenios,
           CASE
             WHEN EXISTS (
               SELECT 1
               FROM convenios cv
               WHERE cv.venta_id = v.id
                 AND cv.estado IN ('vigente', 'cumplido')
             ) THEN COALESCE((
               SELECT SUM(ce.monto_centavos)::bigint
               FROM cargos_extra ce
               WHERE ce.estado = 'activo'
                 AND (ce.venta_id = v.id OR (ce.venta_id IS NULL AND ce.lote_id = v.lote_id))
             ), 0)::bigint
             ELSE 0::bigint
           END AS cargos_convenios
    FROM ventas v
    ORDER BY v.id
  `)
  const filasVentas = filasDe<{
    venta_id: unknown
    estado: unknown
    precio_lista: unknown
    descuento: unknown
    precio: unknown
    capital_pagado: unknown
    recargo_convenios: unknown
    cargos_convenios: unknown
  }>(crudoVentas)
  const anomaliasVentas: AnomaliaVenta[] = []
  for (const v of filasVentas) {
    const ventaId = Number(v.venta_id)
    const esperado = Number(v.precio_lista) - Number(v.descuento)
    const precio = Number(v.precio)
    const capitalPagado = Number(v.capital_pagado)
    const recargoConvenios = Number(v.recargo_convenios)
    const cargosConvenios = Number(v.cargos_convenios)
    if (precio !== esperado) {
      anomaliasVentas.push({
        ventaId,
        motivo: `precio_neto_descuadrado (lista - descuento = ${esperado}, guardado = ${precio})`,
      })
    }
    const limiteCapital = precio + recargoConvenios + cargosConvenios
    if (capitalPagado > limiteCapital && v.estado !== 'cancelada') {
      anomaliasVentas.push({
        ventaId,
        motivo: `capital_pagado_excede_precio (${capitalPagado} > ${limiteCapital})`,
      })
    }
  }

  const crudoSobrepagosCuota = await ctx.db.execute(sql`
    SELECT c.venta_id::bigint AS venta_id,
           c.id::bigint AS cuota_id,
           c.monto_centavos::bigint AS monto_cuota,
           COALESCE(SUM(ap.monto_centavos), 0)::bigint AS capital_aplicado
    FROM cuotas c
    INNER JOIN aplicaciones_pago ap ON ap.cuota_id = c.id
    INNER JOIN pagos p ON p.id = ap.pago_id
    WHERE p.estado = 'vigente'
      AND ap.concepto IN ('apartado', 'enganche', 'capital')
    GROUP BY c.venta_id, c.id, c.monto_centavos
    HAVING COALESCE(SUM(ap.monto_centavos), 0) > c.monto_centavos
  `)
  for (const s of filasDe<{ venta_id: unknown; cuota_id: unknown; monto_cuota: unknown; capital_aplicado: unknown }>(
    crudoSobrepagosCuota,
  )) {
    anomaliasVentas.push({
      ventaId: Number(s.venta_id),
      motivo: `cuota_${Number(s.cuota_id)}_sobrepagada (${Number(s.capital_aplicado)} > ${Number(s.monto_cuota)})`,
    })
  }

  // 4. Coherencia inventario ↔ ventas vigentes
  const totalLotesRows = await ctx.db.select({ id: lotes.id }).from(lotes)
  const crudoAnomaliasLotes = await ctx.db.execute(sql`
    SELECT l.id::bigint AS lote_id, l.clave AS clave,
           'lote_disponible_con_venta_vigente' AS motivo
    FROM lotes l
    INNER JOIN ventas v ON v.lote_id = l.id
    WHERE l.estado = 'disponible'
      AND v.estado IN ('apartada', 'en_enganche', 'activa', 'liquidada')
    UNION ALL
    SELECT l.id::bigint AS lote_id, l.clave AS clave,
           'venta_vigente_en_lote_no_apartado_ni_vendido' AS motivo
    FROM ventas v
    INNER JOIN lotes l ON l.id = v.lote_id
    WHERE v.estado IN ('apartada', 'en_enganche', 'activa', 'liquidada')
      AND l.estado NOT IN ('disponible', 'apartado', 'vendido')
    UNION ALL
    SELECT l.id::bigint AS lote_id, l.clave AS clave,
           'lote_reservado_sin_venta_vigente' AS motivo
    FROM lotes l
    WHERE l.estado IN ('apartado', 'vendido')
      AND NOT EXISTS (
        SELECT 1 FROM ventas v
        WHERE v.lote_id = l.id
          AND v.estado IN ('apartada', 'en_enganche', 'activa', 'liquidada')
      )
    UNION ALL
    SELECT l.id::bigint AS lote_id, l.clave AS clave,
           'lote_apartado_con_venta_formalizada' AS motivo
    FROM lotes l
    INNER JOIN ventas v ON v.lote_id = l.id
    WHERE l.estado = 'apartado'
      AND (
        v.estado IN ('activa', 'liquidada')
        OR (v.estado IN ('apartada', 'en_enganche') AND v.formalizada_at IS NOT NULL)
      )
    UNION ALL
    SELECT l.id::bigint AS lote_id, l.clave AS clave,
           'lote_vendido_sin_venta_formalizada' AS motivo
    FROM lotes l
    WHERE l.estado = 'vendido'
      AND NOT EXISTS (
        SELECT 1 FROM ventas v
        WHERE v.lote_id = l.id
          AND (
            v.estado IN ('activa', 'liquidada')
            OR (v.estado IN ('apartada', 'en_enganche') AND v.formalizada_at IS NOT NULL)
          )
      )
  `)
  const lotesConAnomalia: LoteConAnomalia[] = filasDe<{ lote_id: unknown; clave: unknown; motivo: unknown }>(
    crudoAnomaliasLotes,
  ).map((f) => ({
    loteId: Number(f.lote_id),
    clave: String(f.clave),
    motivo: String(f.motivo),
  }))

  // 5. Integridad criptográfica AES-256-GCM y blind-index HMAC de PII en clientes
  const clisCifrados = await ctx.db
    .select({
      id: clientes.id,
      curpCifrado: clientes.curpCifrado,
      curpIndice: clientes.curpIndice,
      rfcCifrado: clientes.rfcCifrado,
      rfcIndice: clientes.rfcIndice,
      claveElectorCifrada: clientes.claveElectorCifrada,
    })
    .from(clientes)
    .where(or(isNotNull(clientes.curpCifrado), isNotNull(clientes.rfcCifrado), isNotNull(clientes.claveElectorCifrada)))
    .orderBy(asc(clientes.id))

  const clientesCorruptos: ClientePiiCorrupto[] = []
  for (const c of clisCifrados) {
    if (c.curpCifrado) {
      try {
        const plain = ctx.cifrado.descifrar(c.curpCifrado)
        if (ctx.cifrado.indice(plain) !== c.curpIndice) {
          clientesCorruptos.push({ clienteId: c.id, campo: 'curp', motivo: 'indice_inconsistente' })
        }
      } catch {
        clientesCorruptos.push({ clienteId: c.id, campo: 'curp', motivo: 'descifrado_fallido' })
      }
    }
    if (c.rfcCifrado) {
      try {
        const plain = ctx.cifrado.descifrar(c.rfcCifrado)
        if (ctx.cifrado.indice(plain) !== c.rfcIndice) {
          clientesCorruptos.push({ clienteId: c.id, campo: 'rfc', motivo: 'indice_inconsistente' })
        }
      } catch {
        clientesCorruptos.push({ clienteId: c.id, campo: 'rfc', motivo: 'descifrado_fallido' })
      }
    }
    if (c.claveElectorCifrada) {
      try {
        ctx.cifrado.descifrar(c.claveElectorCifrada)
      } catch {
        clientesCorruptos.push({ clienteId: c.id, campo: 'clave_elector', motivo: 'descifrado_fallido' })
      }
    }
  }

  // 6. Integridad física SHA-256 y cabeceras PDF de documentos y contratos
  const docs = await ctx.db
    .select({
      id: documentos.id,
      storageKey: documentos.storageKey,
      tamanoBytes: documentos.tamanoBytes,
      sha256: documentos.sha256,
    })
    .from(documentos)
    .where(eq(documentos.estado, 'activo'))
    .orderBy(asc(documentos.id))

  const documentosCorruptos: DocumentoCorrupto[] = []
  for (const doc of docs) {
    let bytes: Uint8Array
    try {
      bytes = await almacenamiento.leer(doc.storageKey)
    } catch {
      documentosCorruptos.push({ id: doc.id, storageKey: doc.storageKey, motivo: 'no_encontrado' })
      continue
    }
    if (bytes.byteLength !== doc.tamanoBytes) {
      documentosCorruptos.push({ id: doc.id, storageKey: doc.storageKey, motivo: 'tamano_distinto' })
      continue
    }
    if (!verificarIntegridadBytes(bytes, doc.sha256)) {
      documentosCorruptos.push({ id: doc.id, storageKey: doc.storageKey, motivo: 'hash_invalido' })
    }
  }

  const mediosActivos = await ctx.db
    .select({
      id: mediosPublicos.id,
      storageKey: mediosPublicos.storageKey,
      tamanoBytes: mediosPublicos.tamanoBytes,
      sha256: mediosPublicos.sha256,
    })
    .from(mediosPublicos)
    .where(eq(mediosPublicos.estado, 'activo'))
    .orderBy(asc(mediosPublicos.id))

  const mediosPublicosCorruptos: DocumentoCorrupto[] = []
  for (const m of mediosActivos) {
    let bytes: Uint8Array
    try {
      bytes = await almacenamiento.leer(m.storageKey)
    } catch {
      mediosPublicosCorruptos.push({ id: m.id, storageKey: m.storageKey, motivo: 'no_encontrado' })
      continue
    }
    if (bytes.byteLength !== m.tamanoBytes) {
      mediosPublicosCorruptos.push({ id: m.id, storageKey: m.storageKey, motivo: 'tamano_distinto' })
      continue
    }
    if (!verificarIntegridadBytes(bytes, m.sha256)) {
      mediosPublicosCorruptos.push({ id: m.id, storageKey: m.storageKey, motivo: 'hash_invalido' })
    }
  }

  const cts = await ctx.db
    .select({
      id: contratos.id,
      pdfStorageKey: contratos.pdfStorageKey,
      pdfSha256: contratos.pdfSha256,
    })
    .from(contratos)
    .where(and(inArray(contratos.estado, ['generado', 'firmado']), isNotNull(contratos.pdfStorageKey)))
    .orderBy(asc(contratos.id))

  const contratosFaltantes: ContratoFaltante[] = []
  for (const c of cts) {
    if (!c.pdfStorageKey) continue
    let bytes: Uint8Array
    try {
      bytes = await almacenamiento.leer(c.pdfStorageKey)
    } catch {
      contratosFaltantes.push({ id: c.id, pdfStorageKey: c.pdfStorageKey, motivo: 'no_encontrado' })
      continue
    }
    if (!esPdfValido(bytes)) {
      contratosFaltantes.push({ id: c.id, pdfStorageKey: c.pdfStorageKey, motivo: 'pdf_invalido' })
      continue
    }
    if (!c.pdfSha256 || !verificarIntegridadBytes(bytes, c.pdfSha256)) {
      contratosFaltantes.push({ id: c.id, pdfStorageKey: c.pdfStorageKey, motivo: 'hash_invalido' })
    }
  }

  const ok =
    triggersFaltantes.length === 0 &&
    pagosDescuadrados.length === 0 &&
    anomaliasVentas.length === 0 &&
    lotesConAnomalia.length === 0 &&
    clientesCorruptos.length === 0 &&
    documentosCorruptos.length === 0 &&
    mediosPublicosCorruptos.length === 0 &&
    contratosFaltantes.length === 0

  if (!ok) {
    logger.error(
      {
        triggersFaltantes,
        pagosDescuadradosCount: pagosDescuadrados.length,
        anomaliasVentasCount: anomaliasVentas.length,
        lotesConAnomaliaCount: lotesConAnomalia.length,
        clientesCorruptosCount: clientesCorruptos.length,
        documentosCorruptosCount: documentosCorruptos.length,
        mediosPublicosCorruptosCount: mediosPublicosCorruptos.length,
        contratosFaltantesCount: contratosFaltantes.length,
      },
      'Auditoría de integridad del sistema detectó anomalías',
    )
  }

  return {
    ok,
    triggersRequeridos: TRIGGERS_INMUTABLES_REQUERIDOS,
    triggersActivos,
    triggersFaltantes,
    cuadraturaPagos: {
      pagosVerificados: filasPagos.length,
      pagosDescuadrados,
    },
    cuadraturaVentas: {
      ventasVerificadas: filasVentas.length,
      anomalias: anomaliasVentas,
    },
    coherenciaInventario: {
      lotesVerificados: totalLotesRows.length,
      lotesConAnomalia,
    },
    criptografiaPii: {
      clientesVerificados: clisCifrados.length,
      clientesCorruptos,
    },
    documentosVerificados: docs.length,
    documentosCorruptos,
    mediosPublicosVerificados: mediosActivos.length,
    mediosPublicosCorruptos,
    contratosVerificados: cts.length,
    contratosFaltantes,
    verificadoAt: ctx.ahora.toISOString(),
  }
}

function extraerReporteDeResumen(resumen: unknown): ReporteIntegridadSistema | null {
  if (!resumen || typeof resumen !== 'object') return null
  const r = (resumen as { reporte?: unknown }).reporte
  if (!r || typeof r !== 'object') return null
  const rep = r as Partial<ReporteIntegridadSistema>
  if (
    typeof rep.ok !== 'boolean' ||
    !Array.isArray(rep.triggersActivos) ||
    !Array.isArray(rep.triggersRequeridos) ||
    !Array.isArray(rep.triggersFaltantes) ||
    typeof rep.verificadoAt !== 'string'
  ) {
    return null
  }
  return rep as ReporteIntegridadSistema
}

/**
 * Ejecuta `auditarIntegridadSistema`, persiste el resultado sin PII en `job_runs` (`M-36`)
 * y opcionalmente deja constancia en `audit_log`.
 */
export async function ejecutarYGuardarAuditoriaIntegridad(
  ctx: Contexto,
  almacenamiento: ServicioAlmacenamiento,
  opciones?: { registrarEnBitacora?: boolean },
): Promise<{ reporte: ReporteIntegridadSistema; ejecutadoAt: string }> {
  const reporte = await auditarIntegridadSistema(ctx, almacenamiento)
  const ejecutadoAt = reporte.verificadoAt

  await ctx.db.insert(jobRuns).values({
    job: JOB_AUDITORIA_INTEGRIDAD,
    iniciadoAt: ctx.ahora,
    terminadoAt: new Date(),
    estado: reporte.ok ? 'ok' : 'parcial',
    resumen: {
      ok: reporte.ok,
      ejecutadoAt,
      reporte,
    },
  })

  if (opciones?.registrarEnBitacora) {
    await enTransaccion(ctx, (tx) =>
      registrarBitacora(tx, ctx, {
        accion: 'auditoria_integridad',
        tabla: 'sistema',
        detalle: {
          ok: reporte.ok,
          triggersFaltantes: reporte.triggersFaltantes.length,
          pagosDescuadrados: reporte.cuadraturaPagos.pagosDescuadrados.length,
          anomaliasVentas: reporte.cuadraturaVentas.anomalias.length,
          lotesConAnomalia: reporte.coherenciaInventario.lotesConAnomalia.length,
          piiCorruptos: reporte.criptografiaPii.clientesCorruptos.length,
          documentosCorruptos: reporte.documentosCorruptos.length,
          contratosFaltantes: reporte.contratosFaltantes.length,
        },
      }),
    )
  }

  return { reporte, ejecutadoAt }
}

/**
 * Devuelve el último reporte guardado en `job_runs` sin volver a descifrar PII ni leer el almacenamiento
 * en cada visita a `/integridad` (`M-36`). Si todavía no existe reporte guardado y `ejecutarSiNoExiste`
 * está activo (por defecto), ejecuta y guarda la primera auditoría.
 */
export async function obtenerUltimoReporteIntegridad(
  ctx: Contexto,
  almacenamiento: ServicioAlmacenamiento,
  opciones?: { ejecutarSiNoExiste?: boolean },
): Promise<{ reporte: ReporteIntegridadSistema; ejecutadoAt: string; desdeCache: boolean }> {
  if (ctx.actor.tipo !== 'sistema') {
    autorizar(ctx.actor, 'ver_bitacora')
  }

  const [ultima] = await ctx.db
    .select({ resumen: jobRuns.resumen })
    .from(jobRuns)
    .where(eq(jobRuns.job, JOB_AUDITORIA_INTEGRIDAD))
    .orderBy(desc(jobRuns.id))
    .limit(1)

  const guardado = extraerReporteDeResumen(ultima?.resumen)
  if (guardado) {
    return { reporte: guardado, ejecutadoAt: guardado.verificadoAt, desdeCache: true }
  }

  if (opciones?.ejecutarSiNoExiste === false) {
    throw new Error('No existe un reporte de integridad guardado.')
  }

  const nuevo = await ejecutarYGuardarAuditoriaIntegridad(ctx, almacenamiento)
  return { ...nuevo, desdeCache: false }
}
