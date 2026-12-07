# Manual Técnico del Código (`ruiz-v2`)

Referencia técnica exhaustiva del monorepo **Ruiz Inmobiliaria (`OTRU ASOCIADOS S.A. DE C.V.`)**, generada a partir de la estructura verificada de paquetes, esquemas Drizzle/PostgreSQL, casos de uso, rutas Next.js App Router, políticas de seguridad y pruebas.

---

## 1. Arquitectura por capas y reglas ESLint de fronteras

El sistema está organizado como un monorepo **pnpm workspaces + Turborepo** en cuatro capas con dependencias unidireccionales:

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Apps Next.js 16 App Router (Server Components, Server Actions, API)  │
│ apps/admin (Staff + 2FA + Crons) · apps/portal (Público + Clientes)  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ llama casos de uso · UI vía @ruiz/ui
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Capa de Orquestación Transaccional y Servicios Externos              │
│ packages/operaciones  (+ PDF, correo, storage HMAC/S3, rate-limits)  │
└──────┬────────────────────┬───────────────────┬──────────────────────┘
       │                    │                   │
       ▼                    ▼                   ▼
┌──────────────┐   ┌────────────────┐   ┌──────────────────────────────┐
│ @ruiz/dominio│   │ @ruiz/db       │   │ @ruiz/auth · @ruiz/quentli   │
│ Dominio puro │   │ Drizzle + PG   │   │ Better Auth, RBAC y Quentli  │
│ (sin I/O)    │   │ + Triggers SQL │   │ + @ruiz/migracion            │
└──────────────┘   └────────────────┘   └──────────────────────────────┘
```

### Fronteras forzadas automáticamente por ESLint (`eslint.config.mjs`)

El comando `pnpm lint` ejecuta `eslint . --max-warnings 0` e impide desviaciones estructurales en tiempo de desarrollo y CI:

| Alcance | Regla / Selector | Propósito técnico |
|---|---|---|
| Global (`**/*`) | `@typescript-eslint/no-explicit-any: error` | Elimina escapes sin tipado en toda la base de código. |
| Global (`**/*`) | Prohibido `.toISOString().split('T')[0]` | Obliga a usar `hoyMx(ahora)` en zona `America/Mexico_City` (`A-06`). |
| Global (`**/*`) | Prohibido `dangerouslySetInnerHTML` | Previene XSS y garantiza cumplimiento CSP estricta (`C-08`). |
| `@ruiz/dominio` | Sin imports `@ruiz/*`, ni `new Date()` / `Date.now()` | Dominio 100 % puro y determinista: recibe fechas e invariantes como parámetros. |
| `apps/**` | Prohibido importar `@ruiz/db` o `@ruiz/db/*` (salvo `import type`) | Ninguna página, acción o endpoint accede directo a SQL; todo pasa por `@ruiz/operaciones`. |

### Ciclo estándar de una operación (`@ruiz/operaciones`)

1. **Validación estricta de entrada:** esquemas Zod (`z.strictObject(...)`) que descartan propiedades no declaradas y normalizan montos (`pesosACentavos`) y superficies (`superficieACentesimas`).
2. **Autorización *fail-closed*:** `autorizar(ctx.actor, capacidad, recurso)` o `alcanceDe(ctx.actor, capacidad)` para filtrar `todos | propios | ninguno` directamente en la consulta SQL.
3. **Transacción ACID + contexto de bitácora:** `enTransaccion(ctx, fn)` ejecuta `SELECT set_config('app.actor_id', ...), set_config('app.actor_tipo', ...), set_config('app.ip', ..., true)` local a la transacción para que los triggers de PostgreSQL escriban la bitácora sin intervención manual.
4. **Bloqueo pesimista:** las mutaciones financieras, de lotes, ventas, contratos, convenios, devoluciones, traspasos y webhooks adquieren bloqueos `.for('update')` antes de validar transiciones de estado.

---

## 2. Referencia de esquema PostgreSQL y triggers (`@ruiz/db`)

Las definiciones viven en `packages/db/src/esquema/*.ts` y evolucionan mediante migraciones versionadas en `packages/db/migraciones/0000_fundaciones.sql` a `0015_personalizacion_y_gobierno.sql`.

### 2.1 Catálogo de tablas por módulo (44 tablas)

| Módulo (`packages/db/src/esquema/`) | Tablas (`pgTable`) | Propósito |
|---|---|---|
| `auth.ts` | `usuarios`, `sesiones`, `cuentas`, `verificaciones`, `dos_factores` | Identidad Better Auth, sesiones con IP normalizada y secretos TOTP + códigos de respaldo. |
| `staff.ts` | `perfiles_staff` | Rol interno (`rol_staff`), bandera `activo` y `requiere_cambio_password`. |
| `limites.ts` | `limites_peticiones` | Rate limiting distribuido persistido en PostgreSQL (para Better Auth y endpoints públicos). |
| `control.ts` | `audit_log`, `job_runs` | Bitácora forense inmutable de cambios e historial de ejecuciones de tareas cron. |
| `catalogo.ts` | `desarrollos`, `propietarios`, `lotes` | Fraccionamientos (configuración comercial y mapa SVG saneado), dueños de tierra e inventario de lotes. |
| `personas.ts` | `clientes`, `beneficiarios` | Expedientes de compradores (CURP/RFC/INE cifrados + índices HMAC) y porcentajes de beneficiarios. |
| `ventas.ts` | `ventas`, `convenios`, `cuotas` | Contratos de venta/apartado, reestructuras por convenio y corrida de cobros vigentes/reemplazados. |
| `finanzas.ts` | `cuentas_bancarias`, `cargos_extra`, `cobros`, `eventos_pasarela`, `pagos`, `aplicaciones_pago`, `ajustes` | Contabilidad en centavos, ligas/facturas Quentli, deduplicación de webhooks, recibos y condonaciones. |
| `posventa.ts` | `devoluciones`, `devolucion_parcialidades`, `traspasos` | Reembolsos programados por cancelación y cesiones de derechos entre titulares. |
| `documentos.ts` | `documentos`, `plantillas_contrato`, `contratos` | Bóveda privada con SHA-256, plantillas versionadas e historial de contratos emitidos/firmados. |
| `privacidad.ts` | `invitaciones_portal`, `consentimientos`, `solicitudes_arco` | Activación por token con hash SHA-256, historial de aceptación de avisos LFPDPPP y solicitudes ARCO. |
| `soporte.ts` | `tickets_soporte`, `mensajes_soporte`, `prospectos`, `cotizaciones` | Mesa de ayuda del portal, pipeline CRM comercial y cotizaciones congeladas con trazabilidad a ventas. |
| `migracion.ts` | `migracion_ids`, `migracion_incidencias` | Mapa de idempotencia del sistema anterior y registro de cuarentena durante migración. |
| `configuracion.ts` | `medios_publicos`, `configuracion_sistema`, `noticias_portal`, `bloques_portal`, `avisos_privacidad` | Personalización gobernable y auditada del portal/empresa, biblioteca pública de imágenes (EXIF eliminado, aislada de `documentos`), CMS tipado y versiones inmutables de avisos LFPDPPP (migración `0015_personalizacion_y_gobierno.sql`). |

### 2.2 Restricciones de integridad, índices únicos parciales y triggers SQL

- **Unicidad comercial y contable:**
  - `ventas_un_lote_vigente`: índice único parcial sobre `ventas(lote_id)` donde `estado IN ('apartada', 'en_enganche', 'activa', 'liquidada')` — impide doble venta simultánea o sobre lotes ya liquidados a nivel motor de BD.
  - `clientes_email_unico`: único parcial por `lower(email)` en clientes activos.
  - `clientes_curp_unica`: único parcial por `curp_indice` (HMAC) en clientes no anonimizados.
  - `clientes_restringidos_cifrados` y `clientes_curp_coherente` / `clientes_rfc_coherente`: `CHECK` que exige formato versionado `v<N>.<iv>.<tag>.<cuerpo>` en columnas sensibles (rechaza texto plano).
  - `cuotas_numero_unico` y `cuotas_convenio_numero_unico`: índices únicos parciales para cuotas `vigente`.
  - `cobros_objeto_unico` (`pasarela, pasarela_objeto_id`), `eventos_unicos` (`pasarela, evento_id`) y `pagos_un_cobro` (`cobro_id` no nulo): impiden cobros duplicados por webhook o carrera de red.
  - `pagos_idempotencia_unica` (`llave_idempotencia` no nula) y `pagos_referencia_bancaria_unica` (`cuenta_bancaria_id, lower(trim(referencia_externa))` en `pagos` vigentes): evitan doble registro de caja y doble uso de referencia bancaria.
  - `cuentas_bancarias_clabe_valida` / `cuentas_bancarias_clabe_unica`: exige exactamente 18 dígitos numéricos.
  - `ventas_precio_coherente`, `ventas_descuento_autorizado`, `ventas_sin_interes`, `ventas_terminos_completos`, `ventas_propuesta_valida`, `lotes_bloqueo_coherente`, `traspasos_clientes_distintos`, `contratos_firmado_coherente`, `cotizaciones_montos_coherentes`.
- **Triggers de auditoría e inmutabilidad verificados por `auditarIntegridadSistema` (`TRIGGERS_INMUTABLES_REQUERIDOS`, 23 triggers):**
  1. `audit_log_solo_insercion`, `audit_log_sin_truncate`, `consentimientos_solo_insercion`, `avisos_privacidad_texto_inmutable`.
  2. `*_sin_borrado` en `pagos`, `aplicaciones_pago`, `ventas`, `contratos`, `cotizaciones`, `cuotas`, `ajustes`, `cobros`, `convenios`, `devoluciones`, `devolucion_parcialidades`, `traspasos`, `documentos`, `avisos_privacidad`, `medios_publicos` y `configuracion_sistema`.
  3. Candados diferidos (`DEFERRABLE INITIALLY DEFERRED`): `aplicaciones_sin_sobrepago_capital_chk`, `pagos_suma_aplicaciones_chk` y `aplicaciones_pago_suma_chk`.
  - Adicionalmente valida que los triggers críticos `*_auditar` permanezcan habilitados (`tgenabled = 'O'`) y que cada archivo activo en `documentos`, `contratos` y `medios_publicos` coincida exactamente con su tamaño y huella `SHA-256`.
  - Los triggers `*_auditar` (`AFTER INSERT OR UPDATE OR DELETE`) cubren catálogo, personas (`clientes` excluye `curp_cifrado`, `rfc_cifrado`, `clave_elector_cifrada` dejando intactos los índices HMAC), ventas, finanzas, posventa, documentos (`contratos` excluye JSON `datos`), privacidad (`invitaciones_portal` excluye `token_hash`), `perfiles_staff`, soporte, `prospectos` y `cotizaciones`.
- **Integridad contable diferida (`0008_fases_3_a_8_bitacora.sql`):** `pagos_suma_aplicaciones_chk` y `aplicaciones_pago_suma_chk` verifican al confirmar la transacción que la suma de `aplicaciones_pago.monto_centavos` coincida exactamente con `pagos.monto_centavos`.
- **Mínimo privilegio en PostgreSQL (`scripts/hardening-roles-db.sql`):** define separación entre el rol migrador (`DATABASE_URL_MIGRACIONES`) y el rol runtime `ruiz_app`, revocando `CREATE` en `public`, habilitando lectura de `drizzle`, restringiendo `DELETE` únicamente a las 6 tablas operativas transitorias (`limites_peticiones`, `sesiones`, `verificaciones`, `beneficiarios`, `cuentas`, `dos_factores`) y prohibiendo `UPDATE/DELETE/TRUNCATE` sobre `audit_log` y `consentimientos`.

---

## 3. Motor financiero y dominio puro (`@ruiz/dominio`)

Todo cálculo monetario, geométrico o temporal reside en `packages/dominio/src/` sin efectos secundarios ni dependencias externas.

| Módulo | Símbolos principales | Reglas e invariantes |
|---|---|---|
| `dinero.ts` | `Centavos`, `esCentavos`, `centavos`, `sumar`, `repartir`, `formatearMxn` | Todo monto es entero en centavos (`M-17`). `repartir` distribuye residuos en la última parcialidad para suma exacta. |
| `fechas.ts` | `ZONA_MX`, `FechaISO`, `esFechaISO`, `fechaISO`, `hoyMx`, `diasEntre`, `sumarDias`, `sumarMesesAnclado` | Calendario en `'America/Mexico_City'` (`A-06`). `sumarMesesAnclado` preserva el día de ancla del mes inicial sin deriva por meses cortos. |
| `errores.ts` | `ErrorDeNegocio` | Excepción controlada cuyo `codigo` y `mensaje` pueden mostrarse en respuestas seguras al usuario (`A-13`). |
| `catalogo/precio-lote.ts` | `pesosACentavos`, `centavosAPesos`, `superficieACentesimas`, `centesimasASuperficie`, `calcularPrecioLote` | Fórmula única: `precioTotal = round((superficieCentesimas * precioM2) / 100)` sin punto flotante acumulado. |
| `estados/lote.ts` | `ESTADOS_LOTE`, `puedeTransitarLote`, `validarTransicionLote`, `estadoEfectivoLote`, `bloqueoVencido`, `estadoPublicoLote` | Los bloqueos manuales vencidos (`bloqueadoHasta <= ahora`) **no liberan el lote automáticamente**: siguen como `'bloqueado'` (`bloqueoVencido(lote, ahora)` los señala como **Vigencia vencida** / **Saldo pendiente** hasta intervención de `admin`). `estadoPublicoLote` oculta `'bloqueado'` como `'no_disponible'` (`A-07`, `A-08`). |
| `estados/venta.ts` | `ESTADOS_VENTA`, `ESTADOS_VENTA_VIGENTES`, `puedeTransitarVenta`, `validarTransicionVenta` | Transiciones válidas: `apartada → en_enganche → activa → liquidada \| cancelada`. Los estados terminales no retroceden (`C-06`, `N-03`). |
| `finanzas/politicas.ts` | `POLITICA_FINANCIERA_VIGENTE` (`v2-2026-11`) | Recargos recalculados sobre saldo pendiente en abonos parciales; prelación `recargo → cargos_extra → capital`; excedente aplicado a cuotas siguientes; devolución > 20 % pagado = 20 % del precio; tope 3 convenios en 12 meses móviles (sin cancelados). |
| `finanzas/recargos.ts` | `POLITICA_RECARGO_ACTUAL`, `calcularRecargo` | Regla vigente: `$150.00 MXN` (`15_000` centavos) por cada periodo de `7` días (fracción redondeada hacia arriba) tras `diasTolerancia`. |
| `finanzas/terminos-venta.ts` & `plan-pagos.ts` | `PLAZO_MAXIMO_MESES` (`360`), `calcularPlanDeVenta`, `generarMensualidades`, `saldoAFinanciar` | Calcula enganche mínimo, apartado acreditado, tasa `0`, descuento neto y corrida mensual anclada. |
| `finanzas/aplicacion-pagos.ts` | `calcularSaldoCuota`, `derivarEstadoCuota`, `ordenarCuotasParaCobro`, `repartirPagoEnCuotas`, `cargosAplicablesACuota`, `conceptoPrincipalDeCuota` | Derivación en vivo del adeudo por cuota y algoritmo en cascada (`recargo → cargo_extra → capital`) con soporte de pago objetivo o distribución automática. |
| `finanzas/convenios.ts` | `calcularConvenio`, `validarLimiteConvenios`, `evaluarEstadoConvenio` | Valida ventana móvil, congela deuda de cuotas vencidas + recargo acordado y genera mensualidades de convenio. |
| `finanzas/devoluciones.ts` | `calcularDevolucion` | Evalúa si lo pagado supera el 20 % del precio de venta formalizada y prorratea en N parcialidades. |
| `personas/identificaciones.ts` & `texto/numero-a-letras.ts` | `normalizarCurp`, `normalizarRfc`, `normalizarClaveElector`, `enmascarar`, `centavosALetrasMxn` | Validación sintáctica de identificaciones oficiales mexicanas y conversión legal a texto MXN para contratos PDF. |

---

## 4. Catálogo de casos de uso (`@ruiz/operaciones`)

Todas las operaciones exportadas desde `packages/operaciones/src/index.ts` validan entradas con Zod y delegan en `enTransaccion` cuando escriben en PostgreSQL.

| Dominio / Archivo (`packages/operaciones/src/`) | Funciones exportadas | Capacidad RBAC / Actor | Tablas y reglas críticas |
|---|---|---|---|
| **Infra & Contexto** (`contexto.ts`, `transaccion.ts`, `jobs.ts`, `infra.ts`, `infra/*`) | `normalizarIp`, `enTransaccion`, `registrarBitacora`, `ejecutarJob`, `recorrerPorPaginas`, `continuarDesdeId`, `infra`, `exigirQuentli`, `verificarSaludSistema`, `diagnosticarSaludProfunda`, `evaluarYEnviarAlertasOperativas`, `registrarRechazoAuthCronYAlertar`, `notificarFalloInmediatoCron`, `medirEstadoDiscoRespaldos`, `auditarIntegridadSistema`, `describirErrorSeguro`, `crearFolioError`, `registrarErrorInesperado`, `listarJobRuns`, `listarEventosPasarela`, `listarIncidenciasMigracion`, `marcarIncidenciaMigracionResuelta`, `exigirDentroDeLimite`, `verificarLimitePeticiones`, `crearServicioAlmacenamiento`, `envolverAlmacenamientoCifrado`, `crearServicioCorreo`, `logger` | `sistema` / `ver_bitacora` / `administrar_usuarios` según operación | `audit_log`, `job_runs`, `eventos_pasarela`, `migracion_incidencias`, `limites_peticiones`, `pg_trigger`. Candado `pg_advisory_xact_lock`, estado `parcial`, redacción de PII con folios `E-XXXXXX`, alertas SMTP deduplicadas, sonda `?profundo=1` y cifrado `RUIZDOC1`. |
| **Personalización, Medios y CMS** (`configuracion/sistema.ts`, `configuracion/cms.ts`, `catalogo/medios.ts`, `catalogo/auditoria.ts`) | `obtenerConfiguracionSistema`, `guardarConfiguracionSistema`, `revertirConfiguracionSistema`, `resolverPoliticaFinancieraVigente`, `listarNoticiasPortal`, `guardarNoticiaPortal`, `listarBloquesPortal`, `guardarBloquePortal`, `subirMedioPublico`, `leerMedioPublico`, `listarAuditoriaCatalogo` | `gestionar_configuracion_sistema`, `gestionar_contenido_portal`, `ver_auditoria_catalogo`; lectura pública de medios/CMS publicados | `configuracion_sistema`, `noticias_portal`, `bloques_portal`, `medios_publicos`, `avisos_privacidad`, `audit_log`. Eliminación pura en TS de EXIF/XMP/tEXt, versionado con *rollback*, diffs campo a campo y aislamiento respecto a `documentos`. |
| **Personal Staff** (`staff/alta-staff.ts`, `staff/gestionar-staff.ts`) | `darDeAltaStaff`, `listarStaff`, `asignarRolStaff`, `desactivarStaff`, `restablecer2faStaff`, `cambiarPasswordStaff`, `rotar2faPropioStaff` | `administrar_usuarios` (y staff propio autenticado en cambio de contraseña / rotación TOTP con rate limit) | `usuarios`, `cuentas`, `perfiles_staff`, `dos_factores`, `sesiones`. Alta atómica en transacción; `cambiarPasswordStaff` propaga las nuevas cookies al revocar sesiones; `desactivarStaff` cierra sesiones activas. |
| **Catálogo** (`catalogo/desarrollos.ts`, `lotes.ts`, `importar-lotes.ts`, `mapa-svg.ts`, `csv.ts`, `publico.ts`) | `crearDesarrollo`, `editarDesarrollo`, `listarDesarrollos`, `obtenerDesarrollo`, `guardarMapaDesarrollo`, `crearLote`, `editarLote`, `bloquearLote`, `extenderVigenciaBloqueo`, `desbloquearLote`, `listarLotes`, `obtenerLote`, `listarLotesGlobal`, `plantillaCsvLotes`, `importarLotes`, `mapaDesdeSvg`, `decodificarCsv`, `celdaCsv`, `listarDesarrollosPublicos`, `obtenerCatalogoPublico`, `obtenerLotePublicoDisponible` | `ver_desarrollos`, `editar_desarrollos`, `ver_lotes`, `ver_datos_internos_lote`, `editar_lotes`, `bloquear_lote`, `desbloquear_lote` (solo `admin`), `aprobar_extension_vigencia` (solo `admin`), `importar_lotes`; consultas públicas sin actor | `desarrollos`, `lotes`, `propietarios`. Filtra columnas internas y `saldoPendiente` vía SQL cuando falta `ver_datos_internos_lote`; saneado XSS de SVG; CSV anti-formula injection (`+`, `-`, `=`, `@`). |
| **Clientes** (`clientes/clientes.ts`) | `crearCliente`, `cargarClienteAutorizado`, `editarCliente`, `obtenerCliente`, `listarClientes`, `verDatosSensibles`, `guardarBeneficiarios` | `ver_clientes` (`T`/`P`), `editar_clientes` (`T`/`P`), `ver_datos_sensibles` (`T`/`P`) | `clientes`, `beneficiarios`, `invitaciones_portal`, `sesiones`, `usuarios`. Cifrado AES-GCM; cambiar email revoca sesiones/invitaciones del portal y escribe `cambio_email_revocacion_sesion`; cada `verDatosSensibles` registra `lectura_sensible`. |
| **Ventas y Cotizador** (`ventas/ventas.ts`, `ventas/cotizaciones.ts`) | `apartarLote`, `crearYApartarLote`, `formalizarVenta`, `cancelarVenta`, `extenderVigenciaVenta`, `vencerApartados`, `listarVentas`, `obtenerVenta`, `simularCotizacionLote`, `crearCotizacion`, `listarCotizaciones`, `obtenerCarteraVendedor`, `convertirCotizacionEnApartado`, `extenderVigenciaCotizacion`, `descartarCotizacion`, `generarCotizacionPdf` | `apartar_lote` (`T`/`P`), `formalizar_venta`, `autorizar_descuento`, `cancelar_apartado`, `cancelar_venta`, `aprobar_extension_vigencia` (solo `admin`), `ver_ventas` (`T`/`P`), `gestionar_cotizaciones` (`T`/`P`); cron en `vencerApartados` (solo alerta) | `ventas`, `cotizaciones`, `cuotas`, `lotes`, `clientes`, `prospectos`, `devoluciones`, `cobros`, `contratos`. Bloqueo `FOR UPDATE`, `vencerApartados` nunca cancela ni libera lotes automáticamente, aislamiento por vendedor en cotizaciones/cartera y términos propuestos pre-cotizados. |
| **Pagos, Caja & Estado de cuenta** (`pagos/caja.ts`, `estado-cuenta.ts`, `estado-cuenta-pdf.ts`, `cargos-extra.ts`, `cuentas-bancarias.ts`) | `registrarPagoCaja`, `cancelarPago`, `condonarRecargo`, `listarPagos`, `generarReciboPagoPdf`, `calcularSelloComprobante`, `verificarSelloComprobante`, `actualizarEstadoVentaPorPagos`, `cargarEstadoCuentaEnDb`, `cargarEstadosCuentaEnLote`, `obtenerEstadoCuentaVenta`, `generarEstadoCuentaVentaPdf`, `listarCargosExtra`, `crearCargoExtra`, `cancelarCargoExtra`, `listarCuentasBancarias`, `crearCuentaBancaria`, `editarCuentaBancaria` | `registrar_pago`, `cancelar_pago`, `condonar_recargo`, `ver_pagos`, `ver_estado_cuenta`, `gestionar_cargos_extra`, `gestionar_cuentas_bancarias`; clientes leen solo sus ventas/recibos | `pagos`, `aplicaciones_pago`, `ajustes`, `cargos_extra`, `cuentas_bancarias`, `cobros`, `ventas`. Idempotencia (`llaveIdempotencia`), bloqueo de referencias duplicadas/sobrepago total y sellos HMAC-SHA256 en PDFs. |
| **Pasarela Quentli & Crons** (`pagos/pasarela.ts`, `crons-pasarela.ts`) | `apartarLoteEnLinea`, `iniciarPagoCuotaEnLinea`, `iniciarPagoMultiplesCuotasEnLinea`, `verificarCobroCliente`, `procesarWebhookQuentli`, `registrarPagoDePasarela`, `listarCobrosRevision`, `resolverCobroRevision`, `vencerEnganches`, `prepararCobrosProximos`, `actualizarCobrosVencidos`, `conciliarQuentli`, `reprocesarEventosPasarela` | Cliente propietario en portal; `sistema:webhook` en webhook; `sistema:cron` en crons; `ver_pagos` en revisiones; `cancelar_pago` en resolución | `cobros`, `eventos_pasarela`, `pagos`, `aplicaciones_pago`, `cuotas`, `ventas`, `lotes`. Enfriamiento anti-acaparamiento de **72 h** tras expirar apartado; máximo 1 apartado online vigente por cliente; cancelación cruzada individual vs multi-cuota bajo `FOR UPDATE`. |
| **Posventa** (`posventa/convenios.ts`, `devoluciones.ts`, `traspasos.ts`) | `crearConvenio`, `cancelarConvenio`, `listarConvenios`, `sincronizarConvenios`, `crearDevolucionPorCancelacionEnTx`, `obtenerDevolucionDeVenta`, `listarDevoluciones`, `pagarParcialidadDevolucion`, `traspasarVenta`, `listarTraspasos` | `crear_convenio`, `cancelar_venta`, `traspasar_venta`, `ver_pagos`, `ver_ventas` (`T`/`P`); cron en `sincronizarConvenios` | `convenios`, `cuotas`, `ajustes`, `cobros`, `devoluciones`, `devolucion_parcialidades`, `traspasos`, `ventas`. Reubica cuotas y cancela cobros online del titular anterior al traspasar. |
| **Contratos & Documentos** (`contratos/contratos.ts`, `documentos/documentos.ts`) | `crearPlantillaContrato`, `listarPlantillasContrato`, `alternarPlantillaContrato`, `generarVistaPreviaPlantillaPdf`, `generarContratoVenta`, `subirContratoFirmado`, `listarContratosVenta`, `descargarContratoPdf`, `resumenContratoTexto`, `subirDocumento`, `listarDocumentos`, `obtenerUrlDescargaDocumento` | `generar_contrato`, `ver_ventas`, `ver_clientes`/`editar_clientes`; clientes ven contratos y expedientes propios | `plantillas_contrato`, `contratos`, `documentos`. Validación de magic bytes reales (`PDF/PNG/JPEG/WEBP`, máx. 10 MB), cálculo y verificación `SHA-256` en cada descarga. |
| **Privacidad LFPDPPP y Anti-Filtración** (`privacidad/cifrado.ts`, `aviso.ts`, `invitaciones.ts`, `arco.ts`, `recifrado.ts`, `antifiltracion.ts`) | `crearCifrador`, `AVISO_PRIVACIDAD_ACTUAL`, `obtenerPdfAvisoPrivacidad`, `crearInvitacionPortal`, `invitarClientesEnLote`, `validarTokenInvitacion`, `aceptarInvitacionPortal`, `registrarConsentimientoActualizacion`, `listarClientesParaComunicacionComercial`, `exportarAudienciaComercialCsv`, `listarEstadoPortalClientes`, `crearSolicitudArco`, `listarSolicitudesArco`, `atenderSolicitudArco`, `exportarPaqueteArco`, `anonimizarClientesPorRetencion`, `recifrarExpedientesDesactualizados`, `recifrarDocumentosEnReposo`, `inspeccionarRecifradoPendiente`, `resolverUmbralesAntifiltracion`, `controlarAccesoSensibleStaff`, `contarAlertasExfiltracionRecientes`, `construirMarcaCustodiaPdf` | `invitar_cliente_portal`, `gestionar_arco`, `exportar_datos`, `administrar_usuarios`, `ver_bitacora`; cliente autenticado en sus ARCO/consentimiento; cron retención/mantenimiento | `invitaciones_portal`, `consentimientos`, `solicitudes_arco`, `clientes`, `usuarios`, `sesiones`, `beneficiarios`, `documentos`, `audit_log`, `limites_peticiones`. Token SHA-256 de un solo uso; freno calibrable (`ANTIFILTRACION_*`) + alerta inmutable `alerta_exfiltracion` ante extracción masiva por staff; pie de custodia en PDFs internos. |
| **Portal, CRM & Soporte** (`portal/cliente.ts`, `prospectos.ts`, `soporte.ts`) | `listarMisLotesPortal`, `obtenerMiVentaPortal`, `listarMisPagosPortal`, `listarMisContratosPortal`, `obtenerResumenPortal`, `asegurarClientePropioVenta`, `obtenerMiPerfilPortal`, `actualizarMiContactoPortal`, `crearProspecto`, `listarProspectos`, `actualizarSeguimientoProspecto`, `vincularProspectoACliente`, `extraerTelefonoDeTexto`, `enviarMensajeSoporte`, `crearTicketCliente`, `listarMisTicketsSoporte`, `listarTicketsSoporte`, `responderTicketSoporte`, `actualizarEstadoTicketSoporte`, `vincularTicketACliente` | Cliente titular autenticado en portal; `atender_soporte` en CRM/soporte; visitantes con rate limit IP | `tickets_soporte`, `mensajes_soporte`, `prospectos`, `ventas`, `clientes`, `documentos`. Crea prospecto automático desde formularios públicos cuando aplica y verifica que el lote pertenezca a un desarrollo `'activo'`. |
| **Reportes y Bitácora** (`reportes/reportes.ts`) | `obtenerResumenDashboard`, `listarBitacora`, `exportarReportePagosCsv`, `listarPagosReporte`, `obtenerAnaliticaCobranza`, `listarCuotasPendientesYVencidas`, `exportarCuotasPendientesCsv` | `ver_bitacora`, `exportar_datos`, `ver_pagos`, `ver_ventas` | `lotes`, `ventas`, `pagos`, `cobros`, `solicitudes_arco`, `audit_log`. CSV exportado sin datos PII restringidos y protegido contra inyección de fórmulas (`celdaCsv`). |

---

## 5. Seguridad, criptografía, RBAC y cumplimiento LFPDPPP

### 5.1 Configuración validada al arranque (`packages/config/src/env.ts`)
- `leerEnv()` valida con Zod al inicializar el proceso:
  - Secretos obligatorios de alta entropía: `BETTER_AUTH_SECRET` (>= 32 caracteres), `CRON_SECRET` (>= 32 caracteres), `LLAVES_CIFRADO` (versión + clave AES de 32 bytes base64), `LLAVE_HMAC` (clave de 32 bytes base64 distinta de `LLAVES_CIFRADO`).
  - Guardas estrictas cuando `NODE_ENV === 'production'`: `ADMIN_URL` y `PORTAL_URL` deben tener **orígenes distintos**; `QUENTLI_API_URL`, `QUENTLI_API_KEY`, `QUENTLI_WEBHOOK_SECRET` (>= 16 chars) y, si `STORAGE_PROVIDER === 's3'`, las 5 variables S3/R2 pasan a ser obligatorias.

### 5.2 Cifrado de identificaciones y rotación de llaves (`privacidad/cifrado.ts` y `recifrado.ts`)
- Algoritmo: **AES-256-GCM** con IV aleatorio de 12 bytes por valor, tag de autenticación de 16 bytes y versión de llave inyectada como **AAD** (`v1.<iv>.<tag>.<cuerpo>`). Esto impide alterar la etiqueta de versión de un criptograma almacenado.
- Índice ciego determinista: `HMAC-SHA256` utilizando `LLAVE_HMAC` independiente (validada por `crearCifrador` para no coincidir byte a byte con ninguna clave de cifrado), permitiendo búsquedas y restricciones `UNIQUE` sobre CURP/RFC sin descifrar registros.
- Rotación sin interrupción: agregar una segunda entrada en `LLAVES_CIFRADO` convierte la última versión en primaria vigente para nuevas escrituras y `recifrarExpedientesDesactualizados` migra registros antiguos bajo `FOR UPDATE`.

### 5.3 Autenticación, aislamiento de sesiones, 2FA y RBAC (`@ruiz/auth`)
- **Dos instancias Better Auth aisladas:** cookies con prefijos independientes (`ruiz-admin` y `ruiz-portal`), `httpOnly`, `sameSite: 'lax'`, `secure` automático bajo HTTPS, `cookieCache: { enabled: false }` (cambios de rol o desactivación surten efecto inmediato) y `disableSignUp: true` (C-04).
- **Rate limits integrados en PostgreSQL (`limites_peticiones`):** topes diferenciados por endpoint (`/sign-in/email`, `/request-password-reset`, `/reset-password`, `/change-password`, `/two-factor/*`), complementados con `exigirDentroDeLimite` en operaciones sensibles (`verDatosSensibles`, descargas PDF, ARCO, soporte público, webhooks Quentli).
- **Protección de cuentas Staff (`apps/admin`):** TOTP 2FA **obligatorio** (`POST /api/auth/two-factor/disable` bloqueado con HTTP 403 en el adaptador de Admin) y flujo forzoso de cambio de contraseña inicial (`perfiles_staff.requiere_cambio_password`) al detectar primera sesión tras `darDeAltaStaff`.
- **Anti-spoofing de IP (`normalizarIp` + `ipAddressHeaders`):** resuelve `cf-connecting-ip`, `x-real-ip` y `x-forwarded-for` analizando de derecha a izquierda los saltos no privados/no loopback para evitar evasión de rate limits o falsificación en `audit_log`.
- **RBAC verificable (`capacidades.ts` ↔ `docs/matriz-permisos.md`):** 7 roles (`admin`, `finanzas`, `vendedor`, `vendedor_externo`, `contratos`, `cobranza_caja`, `desarrollo_ri`) sobre **39 capacidades** evaluadas por alcance `todos (T) | propios (P) | ninguno (—)` (`desbloquear_lote`, `aprobar_extension_vigencia`, `gestionar_configuracion_sistema` y `gestionar_contenido_portal` restringidas según matriz). Cualquier desajuste rompe la prueba `packages/auth/test/matriz.test.ts`.

### 5.4 Protección HTTP, almacenamiento documental y LFPDPPP
- **CSP estricta con nonce dinámico:** tanto [apps/admin/src/proxy.ts](file:///c:/Users/gino_/Desktop/Campo_flores/ruiz-v2/apps/admin/src/proxy.ts) como [apps/portal/src/proxy.ts](file:///c:/Users/gino_/Desktop/Campo_flores/ruiz-v2/apps/portal/src/proxy.ts) emiten nonce por petición, `object-src 'none'`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin` y `Permissions-Policy` restrictivo. En `apps/portal/next.config.ts` además se limita `bodySizeLimit` a `512kb`.
- **Bóveda de archivos con cifrado en reposo (`infra/almacenamiento.ts` + `privacidad/cifrado.ts`):** almacenamiento local fuera del webroot o MinIO/S3 propio envuelto con cifrado autenticado **AES-256-GCM (`RUIZDOC1`)** usando `LLAVES_CIFRADO` y `AAD` ligado a la ruta del objeto (impide intercambio de archivos en disco); lectura retrocompatible de archivos previos en claro y migración/rotación mediante `recifrarDocumentosEnReposo`; validación de MIME real por magic bytes al subir y verificación `SHA-256` en cada descarga (`HTTP 409` ante corrupción).
- **Anti-filtración interna (`privacidad/antifiltracion.ts`):** topes escalonados por ráfaga y por hora sobre `limites_peticiones` para lecturas sensibles de staff (`verDatosSensibles`, identificaciones/contratos) y exportaciones CSV; ante exceso persiste `alerta_exfiltracion` en `audit_log` en transacción independiente (visible en `/integridad`) y adjunta pie de custodia interno en PDFs dinámicos descargados por staff.
- **Derechos ARCO y retención (`privacidad/arco.ts`, `privacidad/aviso.ts`, `privacidad/invitaciones.ts`):** aviso `JU-FO-001 REV 1`, consentimientos inmutables (`consentimientos`), plazo de atención ARCO de 28 días, exportación JSON estructurada (`/api/arco`), exclusión automática de clientes opuestos a finalidades secundarias y anonimización programada (`anonimizarClientesPorRetencion`).

---

## 6. Pasarela Quentli (`@ruiz/quentli`), migración (`@ruiz/migracion`) y cron jobs (`/api/cron/*`)

### 6.1 Gateway Quentli (`@ruiz/quentli` + `pagos/pasarela.ts`)
- **Cliente HTTP (`crearClienteQuentli`):** timeout de `15 s` por petición, validación estricta de formato de ID (`RE_ID_QUENTLI` para `inv_*`, `ps_*`, `cus_*`, `sub_*`), y sanitización de enlaces devueltos rechazando protocolos distintos de `http:` / `https:`.
- **Verificación de webhooks (`verificarFirmaWebhookQuentli`):** valida bytes crudos del body (`MAX_BYTES_WEBHOOK = 256 KB`) con `timingSafeEqual`. Soporta firma HMAC-SHA256 directa o canónica `${timestamp}.${cuerpoCrudo}` rechazando marcas de tiempo fuera de una ventana de **5 minutos** (`MAX_ANTIGUEDAD_MS`).
- **Idempotencia contable (`procesarWebhookQuentli` + `registrarPagoDePasarela`):**
  1. Deduplica eventos mediante `INSERT ... ON CONFLICT DO NOTHING` sobre `(pasarela, evento_id)` en `eventos_pasarela`.
  2. Nunca confía ciegamente en el JSON entrante: reconsulta el objeto (`inv_*` o `ps_*`) directamente en Quentli (`PQ-10`/`PQ-11`), valida coincidencia exacta de `metadata.cobro_id` y `montoCentavos`.
  3. Discrepancias marcan el cobro como `'en_revision'`; pagos tardíos sobre cobros/ventas ya canceladas o liquidadas marcan `revisar_reembolso = true` sin reactivar lotes ni ventas cerradas (`PQ-14`/`C-06`).
  4. Al retornar al portal (`/mis-lotes?cobro=<id>`), `verificarCobroDesdeQuery` ejecuta verificación síncrona inmediata sin esperar la llegada asíncrona del webhook.

### 6.2 Endpoints programados `/api/cron/*` (`apps/admin`)

Todos requieren método `GET` con encabezado `Authorization: Bearer <CRON_SECRET>` validado en tiempo constante (`timingSafeEqual` en [apps/admin/src/servidor/cron.ts](file:///c:/Users/gino_/Desktop/Campo_flores/ruiz-v2/apps/admin/src/servidor/cron.ts)); los rechazos `401` dejan registro acotado (`auth_cron_rechazada`) y alerta SMTP, las corridas concurrentes se serializan con `pg_advisory_xact_lock` (HTTP `409`), los barridos usan cursor (`recorrerPorPaginas`) con estado `parcial` si quedan pendientes/errores, y los errores `500` disparan alerta SMTP con folio `E-XXXXXX`:

| Ruta Cron (`apps/admin/src/app/api/cron/`) | Operación ejecutada (`@ruiz/operaciones`) | Función operativa |
|---|---|---|
| `/api/cron/vencer-apartados` | `vencerApartados` + `evaluarYEnviarAlertasOperativas` | Registra alerta de apartados vencidos **sin cancelar ventas ni liberar lotes** y evalúa alertas operativas SMTP cada 15 min (`F-26`). |
| `/api/cron/expirar-enganches` | `vencerEnganches` | Registra alerta de ventas `en_enganche` vencidas **sin cancelar ventas ni liberar lotes**. |
| `/api/cron/preparar-cobros` | `prepararCobrosProximos` | Pre-genera facturas Quentli paginando por cursor con `NOT EXISTS` para mensualidades vigentes próximas. |
| `/api/cron/actualizar-cobros-vencidos` | `actualizarCobrosVencidos` | Recalcula montos con recargo moratorio tras tolerancia paginando por cursor, actualiza `inv_*` y concilia sesiones `ps_*`. |
| `/api/cron/conciliar-quentli` | `conciliarQuentli` | Revisa cobros pendientes directamente contra Quentli por si algún webhook se perdió. |
| `/api/cron/reprocesar-eventos` | `reprocesarEventosPasarela` | Reintenta eventos en `eventos_pasarela` que fallaron transitoriamente al recibirse. |
| `/api/cron/sincronizar-convenios` | `sincronizarConvenios` | Actualiza convenios vigentes a `cumplido` o `incumplido` paginando por cursor con aislamiento de errores por convenio (`M-35`). |
| `/api/cron/retencion-datos` | `anonimizarClientesPorRetencion` | Anonimiza expedientes inactivos elegibles según `RETENCION_MESES_INACTIVIDAD`. |
| `/api/cron/mantenimiento` | `purgarRegistrosExpirados` + recifrado + alertas SMTP | Depura `limites_peticiones`, `sesiones` y `verificaciones` expiradas, rota cifrado pendiente y evalúa alertas operativas. |

### 6.3 Migración desde sistema legado (`@ruiz/migracion`)
- `extraerFuenteDesdePostgres`: lectura en transacción `READ ONLY ISOLATION LEVEL REPEATABLE READ` desde PostgreSQL legado (y `LEFT JOIN LATERAL` en `lote_mapa`).
- `perfilarFuenteVieja`: detecta anomalías de cuadratura, CURP/referencias duplicadas (case-insensitive), sobrepagos de capital, lotes en doble venta, estados inválidos o HTML embebido (`contieneHtmlSospechoso`, `referenciaSospechosaPasarela`).
- `ejecutarMigracion`: carga idempotente con bitácora en `migracion_ids`, cuarentena preventiva en `migracion_incidencias` (`aplicaciones_sin_sobrepago_capital_chk`, `clientes_curp_unica`, `ventas_un_lote_vigente`, `devoluciones_venta_unica`), reconciliación sin auto-liberar terrenos (`no_disponible`), soporte `simular: true` (dry-run con rollback) y `validarMigracion`.
- `ejecutarCliMigracion` (`packages/migracion/src/cli.ts`, script `pnpm migrate:legacy`): banderas `--ayuda`, `--perfilar-solo`, `--simular` (por defecto), `--ejecutar --confirmar-produccion`, `--origen` / `LEGACY_DATABASE_URL`, `--corrida-id`, `--responsable-id` y `--json`.

---

## 7. Mapa completo de aplicaciones (`apps/admin`, `apps/portal`) y UI (`@ruiz/ui`)

### 7.1 Panel Administrativo (`apps/admin`)

- **Páginas de autenticación (`(auth)`):** `/login`, `/login/2fa`, `/activar-2fa`, `/recuperar-password`, `/restablecer-password`.
- **Páginas operativas (`(panel)`):** `/` (Dashboard KPIs), `/desarrollos`, `/desarrollos/[id]` (ficha 360° con pestañas), `/lotes`, `/lotes/[id]`, `/lotes/importar`, `/lotes/importar/plantilla` (CSV), `/cotizador`, `/prospectos`, `/clientes`, `/clientes/[id]`, `/clientes/invitaciones`, `/ventas`, `/ventas/[id]`, `/ventas-externas`, `/contratos`, `/pagos`, `/convenios`, `/cuentas-bancarias`, `/cargos-extra`, `/soporte`, `/privacidad`, `/configuracion` (9 pestañas de gobierno y CMS), `/integridad`, `/bitacora`, `/usuarios`, `/mi-cuenta`.
- **Route Handlers API (`apps/admin/src/app/api/`):**
  - `/api/auth/[...all]` (GET/POST Better Auth, bloquea desactivación de 2FA en staff)
  - `/api/salud` (GET healthcheck ligero; `?profundo=1` con `HEARTBEAT_SECRET` opcional para monitoreo de respaldos, jobs y disco)
  - `/api/medios/[id]` (GET biblioteca de imágenes públicas sin EXIF)
  - `/api/arco/[clienteId]` (GET JSON portabilidad ARCO)
  - `/api/cotizaciones/[id]/pdf` (GET PDF de cotización con aislamiento por vendedor)
  - `/api/contratos/[id]/pdf` & `/api/contratos/plantillas/[id]/pdf` (GET PDF contratos y vista previa)
  - `/api/documentos/archivo/[id]` & `/api/documentos/[token]` (GET redirección canónica con `ADMIN_URL` y descarga verificada SHA-256)
  - `/api/pagos/[id]/recibo` (GET recibo PDF), `/api/ventas/[id]/estado-cuenta/pdf` (GET estado de cuenta PDF)
  - `/api/reportes/pagos` (GET CSV `pagos` o `cartera`) y `/api/privacidad/audiencia` (GET CSV audiencia comercial autorizada)
  - Más los 9 endpoints `/api/cron/*`.
- **Server Actions (`apps/admin/src/acciones/`):** `catalogo.ts`, `clientes.ts`, `contratos.ts`, `cotizaciones.ts`, `integridad.ts`, `pagos.ts`, `privacidad.ts`, `prospectos.ts`, `soporte.ts`, `staff.ts`, `ventas.ts`, envueltas con `ejecutar` (`servidor/ejecutar.ts`) y páginas detalle protegidas con `oNoEncontrado` (`servidor/paginas.ts`).

### 7.2 Portal Público y de Clientes (`apps/portal`)

- **Páginas (`apps/portal/src/app/`):**
  - Públicas: `/`, `/desarrollos`, `/desarrollos/[id]`, `/financiamiento`, `/nosotros`, `/noticias`, `/aviso-de-privacidad`, `/aviso-de-privacidad/pdf`, `/login`, `/recuperar-password`, `/restablecer-password`, `/aceptar-invitacion`, `/consentimiento`, `/soporte`.
  - Privadas de cliente autenticado: `/home`, `/mis-lotes` (conciliación `?cobro=...`), `/mis-pagos`, `/mi-perfil`, `/privacidad`, `/soporte`.
- **Route Handlers API (`apps/portal/src/app/api/`):**
  - `/api/auth/[...all]` (GET/POST Better Auth Portal), `/api/salud` (GET healthcheck; `?profundo=1`), `/api/medios/[id]` (GET imágenes públicas saneadas)
  - `/api/arco` (GET JSON portabilidad ARCO propia), `/api/contratos/[id]/pdf`, `/api/estado-cuenta/[ventaId]/pdf`, `/api/recibos/[id]`
  - `/api/mis-documentos/[id]` & `/api/documentos/[token]` (GET redirección canónica `PORTAL_URL` + verificación HMAC/SHA-256)
  - `/api/pasarela/quentli/webhook` (POST webhook Quentli con rate limit por IP, límite 256 KB y verificación HMAC/timestamp).
- **Server Actions (`apps/portal/src/acciones/portal.ts`):** `aceptarInvitacionAccion`, `registrarConsentimientoAccion`, `apartarLoteOnlineAccion`, `iniciarPagoCuotaAccion`, `iniciarPagoMultiplesCuotasAccion`, `crearSolicitudArcoPortalAccion`, `enviarSoporteAccion`, `crearTicketPortalAccion`, `responderTicketPortalAccion`, `actualizarMiContactoPortalAccion`.

### 7.3 Librería de componentes UI (`packages/ui/src/`)
Construida sobre Tailwind v4 sin atributos `style=` inline (100 % compatible con CSP estricta):
- `boton.tsx`, `campo.tsx`, `cn.ts`, `tarjeta.tsx`, `logo.tsx`, `iconos.tsx`, `galeria.tsx` (`FondoCrossfade`), `interaccion.tsx` (`BotonCopiar`), `scroll.tsx`, `visualizacion.tsx` (`BarraProgreso`), `mapa-lotes.tsx` (`MapaLotes` interactivo para CAD/SVG).

---

## 8. Pruebas, observabilidad, respaldos y mantenimiento

### 8.1 Comandos operativos (`package.json`)

```powershell
pnpm setup          # Inicializa .env único, .storage/.backups, Postgres local, migraciones y seed
pnpm setup:env      # Genera .env con llaves criptográficas únicas sin tocar BD
pnpm setup:server   # Prepara .env y carpetas en servidor limpio (sin seed ficticio)
pnpm dev            # Levanta apps y desarrollo en paralelo vía Turborepo
pnpm lint           # ESLint --max-warnings 0 + reglas de frontera arquitectónica
pnpm typecheck      # tsc / next typegen en los 10 workspaces
pnpm test           # Vitest secuencial sobre PostgreSQL real + mock Quentli
pnpm build          # Compilación de producción de ambos sitios Next.js y paquetes
pnpm db:up          # Inicia contenedor Docker PostgreSQL local (puerto 5433)
pnpm db:migrate     # Aplica migraciones Drizzle
pnpm db:init-admin  # Crea primer administrador en servidor limpio de forma idempotente
pnpm db:seed        # Pobla entorno demo/E2E (bloqueado en producción)
pnpm test:e2e       # Build + Seed + suite Playwright completa (18 pruebas en 7 proyectos)
pnpm backup:run     # Volcado lógico pg_dump + copia deduplicada .storage o descarga S3/MinIO + manifiesto HMAC
pnpm backup:verify  # Comprueba firma HMAC del manifiesto, SHA-256 y pg_restore --list
pnpm backup:export  # Empaqueta y cifra en streaming el respaldo en .ruizbackup.enc (AES-256-GCM + scrypt) + .sha256
pnpm backup:import  # Verifica .sha256, descifra en streaming y valida .ruizbackup.enc en .backups/
pnpm backup:restore # Restaura BD (con --confirmar-restauracion --confirmar-bd <bd>, respaldo previo y BD temporal) y .storage/S3
pnpm migrate:legacy     # CLI de migración desde PostgreSQL legado (--perfilar-solo / --simular / --ejecutar)
pnpm prod:check         # Verificador pre-salida de entorno, infra, .gitignore y último respaldo (--estricto)
pnpm privacidad:recifrar # Rota/cifra PII y documentos en reposo pendientes (--dry-run / --solo-pii / --solo-docs)
pnpm docs:recifrar      # Atajo de `privacidad:recifrar --solo-docs` para cifrar archivos legados a RUIZDOC1
```

### 8.2 Inventario de suites de pruebas
- **`@ruiz/dominio` (`packages/dominio/test/`):** 11 archivos (`aplicacion-pagos`, `convenios`, `devoluciones`, `estados`, `fechas`, `lote`, `numero-a-letras`, `orden-cobro`, `plan-pagos`, `recargos`, `venta`).
- **`@ruiz/auth` (`packages/auth/test/`):** `matriz.test.ts`, `servidor.test.ts`.
- **`@ruiz/quentli` (`packages/quentli/test/`):** `quentli.test.ts` (+ simulador CLI `packages/quentli/src/mock.ts`).
- **`@ruiz/ui` (`packages/ui/test/`):** `ui.test.tsx`.
- **`@ruiz/migracion` (`packages/migracion/test/`):** `migracion.test.ts`.
- **`@ruiz/operaciones` (`packages/operaciones/test/`):** 40 archivos (incluyendo `personalizacion-y-gobierno`, `reflejo-pagos-y-conciliacion`, `orden-cobro-convenio`, `cargos-extra-fecha`, `cancelar-pago-convenio`, `caja-ventanilla`, `seguridad-cuenta-portal`, `crons-sin-encimarse`, `crons-paginados`, `errores-con-folio`, `cotizacion-congela-precio`, `respaldos-seguros-p8`, `minimo-privilegio-e-infra-p8b1` y `alertas-salud-y-s3-p8b2`).
- **E2E (`e2e/`):** `acceso-staff`, `catalogo`, `ventas`, `cobranza-posventa`, `portal-pagos`, `fases-cierre`, `personalizacion-y-gobierno` (18 pruebas).

### 8.3 Respaldo, verificación e integridad (`scripts/respaldo-sistema.mjs` & `auditarIntegridadSistema`)
- `pnpm backup:run` ejecuta `pg_dump --format=custom --no-owner --no-privileges` (con fallback automático vía `docker compose exec -T db pg_dump`), respalda `.storage` deduplicando archivos inmutables por *hardlink* (`M-50`) o descarga los objetos desde `STORAGE_PROVIDER=s3` (MinIO/R2/S3 vía SigV4, `M-49`), verifica tamaño y `SHA-256`, firma `manifiesto-integridad.json` con `HMAC-SHA256`, renombra atómicamente desde `.respaldo-tmp-*` y reporta `discoUsadoPct`.
- `pnpm backup:verify` recomputa la firma HMAC del manifiesto, valida tamaño y `SHA-256` de `base-datos.dump` y de cada archivo respaldado e inspecciona el catálogo (`pg_restore --list`) para asegurar los bloques `TABLE DATA` de tablas críticas (`usuarios`, `clientes`, `lotes`, `ventas`, `cuotas`, `pagos`, `aplicaciones_pago`, `cotizaciones`, `audit_log`), cumpliendo el principio `0` errores del esquema `3-2-1-1-0`.
- `auditarIntegridadSistema(ctx, almacenamiento)` ejecuta en tiempo de ejecución los 6 frentes de control (23 triggers `pg_trigger`, cuadratura de pagos vigentes, cuadratura de ventas/cuotas sin sobrepago de capital, coherencia inventario ↔ ventas, integridad AES-GCM/HMAC de PII y almacenamiento físico SHA-256/`%PDF-` en documentos, contratos y `medios_publicos`).
