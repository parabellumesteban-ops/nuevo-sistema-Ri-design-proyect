/**
 * @module @ruiz/operaciones
 * Capa de casos de uso y servicios operativos del monorepo Ruiz Inmobiliaria.
 * Orquesta transacciones ACID, contexto de auditoría, catálogo, clientes,
 * ventas, cobranza, posventa, privacidad LFPDPPP, pasarela Quentli y soporte.
 */

export * from './contexto'
export * from './transaccion'
export * from './jobs'
export * from './staff/gestionar-staff'
export * from './staff/alta-staff'
export * from './catalogo/desarrollos'
export * from './catalogo/lotes'
export * from './catalogo/importar-lotes'
export * from './catalogo/publico'
export * from './catalogo/medios'
export * from './catalogo/auditoria'
export * from './configuracion/sistema'
export * from './configuracion/cms'
export { celdaCsv, decodificarCsv } from './catalogo/csv'
export { LIMITE_BYTES_SVG } from './catalogo/mapa-svg'
export * from './clientes/clientes'
export * from './ventas/ventas'
export * from './ventas/cotizaciones'
export * from './pagos/cuentas-bancarias'
export * from './pagos/cargos-extra'
export * from './pagos/estado-cuenta'
export * from './pagos/estado-cuenta-pdf'
export * from './pagos/caja'
export * from './pagos/pasarela'
export * from './pagos/crons-pasarela'
export * from './posventa/convenios'
export * from './posventa/devoluciones'
export * from './posventa/traspasos'
export * from './reportes/reportes'
export * from './documentos/documentos'
export * from './contratos/contratos'
export * from './portal/cliente'
export * from './portal/prospectos'
export * from './portal/soporte'
export { ErrorDePasarela, MAX_BYTES_WEBHOOK } from '@ruiz/quentli'
export * from './privacidad/aviso'
export * from './privacidad/invitaciones'
export * from './privacidad/arco'
export * from './privacidad/recifrado'
export * from './privacidad/antifiltracion'
export { type Cifrador, crearCifrador } from './privacidad/cifrado'
export {
  LIMITE_BYTES_DOCUMENTO,
  type MimePermitido,
  type ServicioAlmacenamiento,
  calcularSha256Hex,
  codificarRfc3986,
  crearAlmacenamientoLocal,
  crearAlmacenamientoS3,
  crearServicioAlmacenamiento,
  envolverAlmacenamientoCifrado,
  resolverDirectorioAlmacenamiento,
  validarArchivoSubido,
  verificarIntegridadBytes,
} from './infra/almacenamiento'
export {
  type AnomaliaVenta,
  type ClientePiiCorrupto,
  type ContratoFaltante,
  type DocumentoCorrupto,
  type LoteConAnomalia,
  type PagoDescuadrado,
  type ReporteIntegridadSistema,
  JOB_AUDITORIA_INTEGRIDAD,
  TRIGGERS_INMUTABLES_REQUERIDOS,
  auditarIntegridadSistema,
  ejecutarYGuardarAuditoriaIntegridad,
  obtenerUltimoReporteIntegridad,
} from './infra/respaldo'
export { type MensajeCorreo, type ServicioCorreo, crearCorreoEnMemoria, crearServicioCorreo } from './infra/correo'
export { exigirDentroDeLimite, verificarLimitePeticiones } from './infra/limites'
export { CAMPOS_REDACTADOS_LOG, crearOpcionesLogger, logger, registrarErrorInesperado } from './infra/logger'
export {
  type ErrorSeguro,
  MENSAJE_FALLO_RED_ACCION,
  capturarRechazoRedAccion,
  crearFolioError,
  describirErrorSeguro,
  esErrorNavegacionNext,
  extraerErroresZodPorCampo,
  limpiarTextoError,
  protegerConsolaDeErrores,
  textoErrorSeguro,
} from './infra/errores'
export * from './infra/alertas'
export * from './infra/operacion'
export * from './infra'
