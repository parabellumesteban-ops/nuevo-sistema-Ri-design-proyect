# Documentación técnica y registro de avances (`ruiz-v2`)

Este documento resume la arquitectura actual del monorepo **Ruiz Inmobiliaria (`OTRU ASOCIADOS S.A. DE C.V.`)**, los módulos implementados a través de las fases de desarrollo y cierre, las invariantes críticas documentadas en código y la guía recomendada para evoluciones futuras. Para el catálogo completo de tablas, símbolos exportados, casos de uso, rutas, endpoints y pruebas, consulta el [Manual técnico completo del código](./manual-tecnico-codigo.md).

---

## 1. Arquitectura del monorepo

El repositorio utiliza **pnpm workspaces + Turborepo** con separación estricta entre dominio puro, acceso a datos, operaciones de negocio y aplicaciones web Next.js 16 (App Router):

| Paquete / App | Responsabilidad principal |
|---|---|
| `packages/config` | Validación de variables de entorno al arranque (`leerEnv` en `packages/config/src/env.ts`) con guardas obligatorias de producción. |
| `packages/dominio` | Reglas financieras puras en centavos (`Centavos`), calendario CDMX (`hoyMx`, `ZONA_MX = 'America/Mexico_City'`), cálculo de saldos/recargos y máquinas de estado (`validarTransicionLote`, `validarTransicionVenta`). Sin I/O. |
| `packages/db` | Esquema Drizzle ORM + PostgreSQL (`packages/db/src/esquema/*.ts`), triggers de integridad contable y sesiones RLS/contexto actor en `enTransaccion`. |
| `packages/auth` | Integración Better Auth con cookies aisladas por app (`ruiz-admin`, `ruiz-portal`), rate limiting en PostgreSQL, TOTP obligatorio para staff (`resolverActorStaff`), consentimiento LFPDPPP para clientes (`resolverActorCliente`) y matriz RBAC (`packages/auth/src/capacidades.ts` sincronizada por prueba con `docs/matriz-permisos.md`). |
| `packages/quentli` | Cliente HTTP tipado + validador HMAC/webhook para pasarela Quentli y servidor mock local (`@ruiz/quentli/mock`). |
| `packages/operaciones` | Casos de uso transaccionales, PDF (`@react-pdf/renderer`), almacenamiento local firmado o S3 SigV4 (`infra/almacenamiento.ts`), cifrado AES-256-GCM + índice HMAC (`privacidad/cifrado.ts`), crons idempotentes y bitácora (`audit_log`). |
| `packages/ui` | Componentes de diseño reutilizables y estilos globales (`estilos.css`). |
| `apps/portal` | Portal público de desarrollos + simulador + área privada de clientes (`/home`, `/mis-lotes`, `/mis-pagos`, `/mi-perfil`, `/privacidad`, `/soporte`). |
| `apps/admin` | Panel operativo y financiero para personal autenticado con 2FA TOTP (`/`, `/desarrollos`, `/lotes`, `/cotizador`, `/prospectos`, `/clientes`, `/ventas-externas`, `/ventas`, `/contratos`, `/soporte`, `/pagos`, `/convenios`, `/cuentas-bancarias`, `/cargos-extra`, `/privacidad`, `/integridad`, `/bitacora`, `/usuarios`, `/mi-cuenta`). |

---

## 2. Registro de avances por fase

### Fase 1 — Perfil del cliente, bóveda documental y cabecera responsive
- **Operaciones:** `obtenerMiPerfilPortal` y `actualizarMiContactoPortal` (incluyendo `domicilioCobro`) en `packages/operaciones/src/portal/cliente.ts` con límite de tasa (`perfil_contacto:cliente:${id}`).
- **Portal (`/mi-perfil`, `/home`):** edición de contacto y domicilios, consulta de beneficiarios y datos sensibles cifrados (`tieneCurp`, `tieneRfc`, `tieneClaveElector`), cambio de contraseña con `revokeOtherSessions`, y bóveda documental sin duplicación de contratos firmados (`/api/mis-documentos/[id]`).
- **Layout:** corrección de desbordamiento horizontal en la cabecera autenticada para `390px`, `768px`, `1024px`, `1280px` y `1440px` (`encabezado.tsx`, `nav-portal.tsx` con `EnlacePerfilPortal` reactivo a `pathname`).

### Fase 2 — Estado de cuenta PDF y adelanto multi-cuota en línea
- **PDF al corte:** `generarPdfEstadoCuenta` (`packages/operaciones/src/infra/pdf/estado-cuenta.tsx`) y `generarEstadoCuentaVentaPdf` (`packages/operaciones/src/pagos/estado-cuenta-pdf.ts`) con rate limit por actor, precios, descuentos, pagos, saldos y ajustes en fecha CDMX (`hoyMx`), expuesto en Portal (`/api/estado-cuenta/[ventaId]/pdf`) y Admin (`/api/ventas/[id]/estado-cuenta/pdf`).
- **Pasarela Quentli multi-cuota:** `iniciarPagoMultiplesCuotasEnLinea` (`packages/operaciones/src/pagos/pasarela.ts`) conectado a `<CalculadoraAdelantoCuotas>` en `/mis-pagos`, incluyendo `loteId` en enlaces hacia `/soporte`.

### Fase 3 — Embudo comercial visitante → prospecto → cliente → venta
- **Captura pública contextual:** solicitud directa por `loteId` desde el inspector del mapa SVG (`mapa-desarrollo-portal.tsx`), columna `Cotizar / Apartar →` en `/desarrollos/[id]`, prellenado desde `SimuladorFinanciamiento` y soporte visitante en `/soporte` con campo opcional de teléfono.
- **Atención y conversión en Admin:** bandeja `/soporte` con filtro combinado por `estado` y `Prospectos (visitantes)`, enlace `Registrar como cliente →` hacia `/clientes?nuevo=1&ticketId=...&loteId=...`, vinculación atómica `vincularTicketACliente` con trazabilidad en `logger` y preselección de lote en `/clientes/[id]`.

### Fase 4 — Autogestión de cuenta para personal (`/mi-cuenta`)
- **Admin (`/mi-cuenta`):** vista de correo institucional obtenido en la sesión del servidor (`resolverActorStaff` / `requerirStaff` sin doble consulta), matriz de capacidades del rol en español, cambio de contraseña con revocación de otras sesiones (`cambiarPasswordStaff` propagando la nueva cookie de sesión actual), regeneración de códigos de respaldo 2FA con visibilidad controlada y `<BotonCopiar>`, y flujo servidor para rotar TOTP propio (`rotar2faPropioStaff` con rate limit → `/activar-2fa`). Enlace accesible tanto en el sidebar de escritorio como en el drawer móvil.

### Fase 5 — Pruebas de cierre y endurecimiento de seguridad
- **Hardening en login y redirecciones:** credenciales de demostración inyectadas únicamente desde Server Components cuando `NODE_ENV !== 'production'` (fuera del bundle cliente en producción); redirecciones de descarga `/api/mis-documentos/[id]` y `/api/documentos/archivo/[id]` resueltas contra `PORTAL_URL` / `ADMIN_URL`.
- **Aislamiento y validación en servidor (`A-07`):** descarte/rechazo en `enviarMensajeSoporte` y `crearTicketCliente` para lotes de desarrollos inactivos o no activos, y validación en servidor del parámetro `aceptaAviso` en formularios de contacto que lo envían.
- **Integridad de pasarela (`PQ-01..PQ-20`):** cancelación cruzada bidireccional entre cobros individuales (`inv_*` / `cuotaId`) y sesiones multi-cuota (`ps_*` / `cuotaId = null`), rate limit sin doble descuento cuando `cantidadCuotas = 1`, y reconciliación/caducidad de sesiones `ps_*` en `actualizarCobrosVencidos`.
- **Cobertura permanente:** pruebas de integración en `packages/operaciones/test/fases-cierre.test.ts` y pruebas navegador/E2E en `e2e/fases-cierre.spec.ts` (incluyendo `revokeOtherSessions` real entre dos contextos, verificación de desvinculación de prospecto en `/soporte?tipo=visitantes` y descarga PDF desde Admin).

---

## 3. Invariantes críticas para futuras modificaciones

1. **Nunca exponer datos internos en consultas públicas (`A-07`):** toda consulta sin autenticación o con cliente autenticado sobre lotes que no le pertenecen debe filtrar `desarrollos.estado = 'activo'` y omitir `propietario`, `comentariosInternos`, `motivoBloqueo` y `bloqueadoHasta`. Ver `packages/operaciones/src/catalogo/publico.ts` y `packages/operaciones/src/portal/soporte.ts`.
2. **Zona horaria financiera única (`A-06 / PQ-19`):** cualquier fecha de corte, pago, ajuste o vencimiento mostrada o persistida en formato `YYYY-MM-DD` debe calcularse con `hoyMx(fecha)` en `America/Mexico_City`, nunca con `.toISOString().slice(0, 10)` en UTC.
3. **Un solo flujo pendiente de pasarela por venta:** antes de crear un cobro individual o multi-cuota para una venta (`packages/operaciones/src/pagos/pasarela.ts`), bloquear los cobros `pendiente` de esa venta con `FOR UPDATE`, verificar si alguno ya fue pagado en Quentli (registrándolo de inmediato) y cancelar los cobros cruzados obsoletos para impedir doble pago concurrente.
4. **RBAC como fuente única (`docs/matriz-permisos.md`):** cualquier nueva `Capacidad` en `packages/auth/src/capacidades.ts` debe reflejarse en `docs/matriz-permisos.md` o fallará `packages/auth/test/matriz.test.ts`.
5. **Reconfiguración TOTP de staff:** `better-auth` rechaza `twoFactor.enable` si TOTP ya está verificado y `rotar2faPropioStaff` reinicia `dos_factores` / `twoFactorEnabled = false` con límite de tasa. El bloqueo estricto de `resolverActorStaff` garantiza que todo staff con `falta_2fa` sea redirigido automáticamente a `/activar-2fa` antes de poder operar en `(panel)`.
6. **Solo personal cancela y libera terrenos · Lotes con saldo pendiente · Solo `admin` desbloquea o extiende vigencias:** ningún cron ni lectura automática cancela ventas o libera lotes por vencimiento (`vencerApartados` y `vencerEnganches` solo registran alertas; los bloqueos manuales vencidos siguen en estado `'bloqueado'`). Los lotes con adeudo vencido o bloqueo expirado se marcan como **Saldo pendiente** / **Vigencia vencida** en Admin, y únicamente un usuario con rol `admin` (`desbloquear_lote`, `aprobar_extension_vigencia`) puede quitar bloqueos o aprobar extensiones de vigencia.

---

## 4. Pipeline CRM de Prospectos (`/prospectos`) — Implementado

- **Esquema e inmutabilidad (`packages/db/migraciones/0011_prospectos_y_seguridad_staff.sql`):** tabla `prospectos` (`etapa`: `'nuevo' | 'contactado' | 'recorrido' | 'cotizado' | 'ganado' | 'descartado'`, `origen`: `'mapa_lote' | 'simulador' | 'soporte' | 'contacto_web' | 'manual'`, `loteInteresId`, `asignadoA`, `clienteConvertidoId`, `ticketOrigenId`, `motivoDescarte`, `proximoSeguimientoAt`) con trigger automático `prospectos_auditar` hacia `audit_log`.
- **Operaciones (`packages/operaciones/src/portal/prospectos.ts`):** `crearProspecto`, `listarProspectos`, `actualizarSeguimientoProspecto` (exige `motivoDescarte` al descartar y sincroniza el estado del ticket vinculado) y `vincularProspectoACliente` (marca etapa `ganado` y liga cliente). `enviarMensajeSoporte` crea automáticamente el registro espejo en `prospectos` extrayendo origen y teléfono.
- **Consola Admin (`/prospectos`):** [apps/admin/src/app/(panel)/prospectos/page.tsx](file:///c:/Users/gino_/Desktop/Campo_flores/ruiz-v2/apps/admin/src/app/%28panel%29/prospectos/page.tsx) permite filtrar por etapa, buscar por nombre/correo/teléfono, registrar prospectos manuales, documentar seguimiento y convertir prospectos a cliente en `/clientes?nuevo=1&prospectoId=...`.

---

## 5. Observabilidad (`/api/salud`) y mapa de pruebas

### Contrato de `/api/salud` y alertas operativas (Portal y Admin)
Ambos servicios (`apps/portal/src/app/api/salud/route.ts` y `apps/admin/src/app/api/salud/route.ts`) delegan en `verificarSaludSistema` (`packages/operaciones/src/infra.ts`), respondiendo JSON con `Cache-Control: no-store` (`200` si `ok: true`, `503` si `db === 'error'`):

```json
{
  "ok": true,
  "servicio": "portal | admin",
  "db": "ok | error",
  "latenciaDbMs": 3,
  "almacenamiento": "local | s3",
  "pasarelaConfigurada": true,
  "timestamp": "2026-12-07T09:30:00.000Z"
}
```

- **Sonda *heartbeat* profunda (`GET /api/salud?profundo=1`, `F-26`):** agrega el bloque `profundo` (`respaldo`, `jobs`, `disco`, `eventosAtorados`, `cobrosEnRevision`, `conciliacionConDiferencias`) sin exponer PII ni secretos, protegible opcionalmente con `Authorization: Bearer $HEARTBEAT_SECRET`.
- **Alertas SMTP deduplicadas (`packages/operaciones/src/infra/alertas.ts`):** los crons (`/api/cron/vencer-apartados` cada 15 min, `/api/cron/mantenimiento` diario) y `responderCron` (ante `401` o `500`) envían alertas por correo (`ALERTA_EMAIL` / `EMAIL_SOPORTE` / `admin`) con enfriamiento en `limites_peticiones` y folios `E-XXXXXX` sin datos personales (`F-13`, `F-26`).

### Mapa de suites para debugging por capas
| Capa / Paquete | Archivos de prueba | Qué valida |
|---|---|---|
| `@ruiz/dominio` | `packages/dominio/test/*.test.ts` | Aritmética en centavos, calendario `hoyMx`, recargos, convenios, devoluciones, transiciones puras. |
| `@ruiz/auth` | `packages/auth/test/{matriz,servidor}.test.ts` | Paridad `capacidades.ts ↔ docs/matriz-permisos.md`, sesiones aisladas, 2FA, consentimiento LFPDPPP. |
| `@ruiz/quentli` | `packages/quentli/test/quentli.test.ts` | Cliente HTTP Quentli, firmas HMAC webhook y normalización de errores. |
| `@ruiz/ui` | `packages/ui/test/ui.test.tsx` | Sin `style=` inline (CSP), invariantes `MapaLotes`, controles de formulario, `Boton` y `MedidorPassword`. |
| `@ruiz/migracion` | `packages/migracion/test/migracion.test.ts` | Perfilado, idempotencia, cuadratura contable y cuarentena desde legado. |
| `@ruiz/operaciones` | `test/{arquitectura-y-contratos,personalizacion-y-gobierno,respaldos-seguros-p8,minimo-privilegio-e-infra-p8b1,alertas-salud-y-s3-p8b2,...}.test.ts` | Contratos `leerEnv`, journal de migraciones (`0000`–`0015`), 23 triggers Postgres, `/api/salud?profundo=1`, alertas SMTP, rol mínimo `ruiz_app`, respaldos streaming + S3/MinIO + hardlinks, personalización 360°/CMS, pasarela Quentli y auditoría de 6 frentes. |
| E2E Playwright | `e2e/{acceso-staff,catalogo,ventas,cobranza-posventa,portal-pagos,fases-cierre,personalizacion-y-gobierno}.spec.ts` | 18 flujos completos en navegador contra el build de producción (`next build` + `next start`). |
| Seguridad avanzada y respaldos | `packages/operaciones/test/seguridad-avanzada-y-respaldos.test.ts` | Anti-spoofing de IP, reto telefónico en invitación con quema a 3 intentos, revocación de sesión por cambio de correo, verificación SHA-256 en disco, anti-acaparamiento de lotes y `auditarIntegridadSistema`. |
| Cotizador, cartera y blindaje contable | `packages/operaciones/test/cotizador-cartera-e-integridad.test.ts` | `llaveIdempotencia`, bloqueo de sobrepago total y `pagos_referencia_bancaria_unica`, trigger SQL `aplicaciones_sin_sobrepago_capital_chk`, sellos HMAC-SHA256 en recibos y cotizaciones, aislamiento RBAC por vendedor y auditoría integral de 6 frentes. |
| Producción autónoma, soberanía y anti-filtración | `packages/operaciones/test/{fase1-produccion-seguridad,soberania-y-antifiltracion}.test.ts` | Endurecimiento de `Caddyfile` y `docker-compose.prod.yml` (`scale` PgBouncer + `minio`), respaldos cifrados portátiles `RUIZBK1` (`.ruizbackup.enc`), cifrado en reposo `RUIZDOC1` en `.storage`/MinIO con rotación `v1→v2`, verificación `pnpm prod:check`, freno + `alerta_exfiltracion` y custodia PDF. |

---

## 6. Blindaje Transaccional, Autonomía sin Terceros y Anti-Filtración

### Cotizador patrimonial y cartera por vendedor (`/cotizador`)
- **Migración (`packages/db/migraciones/0012_cotizaciones_y_blindaje_pagos.sql`):** crea la tabla inmutable `cotizaciones` con triggers `cotizaciones_auditar` y `cotizaciones_sin_borrado`, agrega `enganche_propuesto_centavos` y `plazo_meses_propuesto` a `ventas` para prellenar la formalización, añade `llave_idempotencia` + `pagos_referencia_bancaria_unica` en `pagos` y activa el trigger diferido `aplicaciones_sin_sobrepago_capital_chk` (`verificar_no_sobrepago_cuota`).
- **RBAC (`gestionar_cotizaciones`, `aprobar_extension_vigencia`, `desbloquear_lote`, `gestionar_configuracion_sistema`, `gestionar_contenido_portal`, `ver_auditoria_catalogo`):** 39 capacidades en `@ruiz/auth` y `docs/matriz-permisos.md` (`vendedor_externo` con alcance estrictamente `propios` en cotizaciones y `prospectos.ts`; `desbloquear_lote` y `aprobar_extension_vigencia` restringidos exclusivamente a `admin`).
- **Operaciones (`packages/operaciones/src/ventas/cotizaciones.ts`):** `simularCotizacionLote`, `crearCotizacion`, `listarCotizaciones`, `obtenerCarteraVendedor`, `convertirCotizacionEnApartado`, `descartarCotizacion` y `generarCotizacionPdf` (PDF foliado en `infra/pdf/cotizacion-lote.tsx` con sello HMAC-SHA256).

### Blindaje de pagos, sellos digitales HMAC y respaldos (`3-2-1-1-0`)
- **Pagos en caja (`packages/operaciones/src/pagos/caja.ts`):** `registrarPagoCaja` valida idempotencia vía `llaveIdempotencia`, rechaza sobrepago del saldo total restante (`monto_excede_saldo_venta`), bloquea referencias bancarias duplicadas sobre una misma cuenta activa y expone `calcularSelloComprobante` / `verificarSelloComprobante` integrados en recibos PDF, estados de cuenta PDF y cotizaciones PDF.
- **Consola forense (`/integridad`) y auditoría en 6 frentes (`packages/operaciones/src/infra/respaldo.ts`):** `auditarIntegridadSistema` evalúa en vivo (1) **23 triggers** inmutables/candado en `TRIGGERS_INMUTABLES_REQUERIDOS` más triggers `*_auditar` activos (`tgenabled = 'O'`) en `pg_trigger`, (2) cuadratura exacta de pagos vigentes vs `aplicaciones_pago`, (3) cuadratura de precios netos y cuotas de ventas (incluyendo convenios y cargos extra activos), (4) coherencia inventario ↔ ventas vigentes, (5) descifrado AES-256-GCM e índices HMAC en PII de `clientes`, y (6) integridad `SHA-256` / `%PDF-` de documentos, contratos y `medios_publicos`. Además `/integridad` valida en servidor la presencia de `base-datos.dump` y la firma HMAC-SHA256 del último respaldo local.
- **`scripts/respaldo-sistema.mjs` (`pnpm backup:run` / `pnpm backup:verify` / `pnpm backup:restore`):** genera volcados `pg_dump --format=custom` en carpeta temporal con renombrado atómico, copia almacenamiento local `.storage`, verifica hashes `SHA-256` por archivo, firma `manifiesto-integridad.json` con `LLAVE_HMAC`, valida el catálogo estructural (`pg_restore --list`) sobre tablas críticas (`usuarios`, `clientes`, `lotes`, `ventas`, `cuotas`, `pagos`, `aplicaciones_pago`, `cotizaciones`, `audit_log`) y ejecuta restauraciones protegidas (`--confirmar-restauracion --confirmar-bd <bd>`, respaldo previo automático en `.backups/pre-restore/` y restauración vía base temporal con intercambio atómico).
- **`scripts/hardening-roles-db.sql`:** separación entre rol migrador y rol runtime `ruiz_app` con lectura de esquema `drizzle`, sin privilegios de `DROP TRIGGER`, `ALTER TABLE`, `TRUNCATE`, y con `DELETE` restringido únicamente a 6 tablas operativas transitorias (`limites_peticiones`, `sesiones`, `verificaciones`, `beneficiarios`, `cuentas`, `dos_factores`), ejecutado automáticamente desde `migrate` al definir `APP_DB_PASSWORD`.

### Soberanía de datos, escalabilidad 100 % propia y defensa anti-filtración
- **Cifrado en reposo de documentos y contratos (`RUIZDOC1`):** `cifrado.ts` y `almacenamiento.ts` (`envolverAlmacenamientoCifrado`) cifran con **AES-256-GCM** todos los archivos guardados en `.storage` o **MinIO propio** ligando la ruta del objeto al `AAD`, manteniendo retrocompatibilidad con archivos legados y rotación sin interrupción vía `recifrarDocumentosEnReposo`.
- **Respaldos portátiles cifrados en *streaming* y extracción *pull* sin terceros (política D9):** `pnpm backup:export` / `pnpm backup:import` (`RUIZBK1` en `AES-256-GCM + scrypt` vía *streaming* sin límite en memoria de 512 MB), exportación nocturna obligatoria por defecto (`BACKUP_AUTO_EXPORT=true` con *backoff* y tope de 3 intentos/día, RPO ≤ 24 h sin PITR) y extracción *pull* anti-ransomware desde NAS/servidor propio (`deploy/sincronizar-respaldos-externos.sh`, sin `--delete` y con `sha256sum -c`).
- **Anti-filtración interna (`antifiltracion.ts`):** frenos por ráfaga y por hora sobre `limites_peticiones` para `verDatosSensibles`, descargas restringidas (`documentos`/`contratos`) y exportaciones CSV, grabando `alerta_exfiltracion` en `audit_log` en transacción independiente (visible en `/integridad`), más pie de custodia en PDFs dinámicos de staff.
- **Despliegue y escalabilidad propios:** `deploy/endurecer-servidor-linux.sh`, verificador `pnpm prod:check`, perfil `scale` (**PgBouncer** propio) + `minio` en `docker-compose.prod.yml`, y guía maestra [`docs/guia-despliegue-autonomo-y-escalabilidad.md`](./guia-despliegue-autonomo-y-escalabilidad.md) + [`docs/checklist-aprobacion-direccion.md`](./checklist-aprobacion-direccion.md).

---

## 7. Comandos de verificación y entorno

```powershell
pnpm lint            # ESLint (--max-warnings 0) en todo el monorepo
pnpm typecheck       # TypeScript strict + next typegen en los 10 workspaces
pnpm test            # Vitest (unitarias + integración sobre PostgreSQL + mock Quentli)
pnpm build           # Compilación de producción (@ruiz/portal y @ruiz/admin)
pnpm db:seed         # Recrea datos demo locales (solo NODE_ENV !== 'production')
pnpm test:e2e        # Build + Seed + suite Playwright completa (18 pruebas)
pnpm prod:check      # Verificador pre-salida de entorno, infra, rol ruiz_app en vivo y último respaldo (--estricto)
pnpm backup:run      # Respaldo verificado (pg_dump + .storage con hardlinks o S3/MinIO + manifiesto HMAC)
pnpm backup:verify   # Verifica firma HMAC, hashes SHA-256 y pg_restore --list
pnpm backup:export   # Paquete portátil cifrado en streaming AES-256-GCM (.ruizbackup.enc + .sha256)
pnpm backup:import   # Descifra y valida en streaming .ruizbackup.enc en .backups/
pnpm migrate:legacy -- --ayuda   # CLI de migración segura desde PostgreSQL legado
```

### Personalización 360°, CMS del Portal y Plan de Remediación (Nov–Dic 2026)
- **Migración `0015_personalizacion_y_gobierno.sql` (100 % completada):** `/configuracion` (9 pestañas con versionado y *rollback*), ficha 360° de desarrollos (borrador, clonado, *checklist*, simulador, *override* financiero), CMS dinámico (`/noticias`, `bloques_portal`), biblioteca `medios_publicos` sin EXIF (`/api/medios/[id]`), `avisos_privacidad` inmutables y `politica_snapshot` en ventas.
- **Plan de corrección tras revisión independiente (`docs/plan-correccion-hallazgos-2026-11.md`):** paquetes **`P0`**, **`P5`** y **`P8`** cerrados al 100 %, más hallazgos graves corregidos en `P1`, `P2`, `P3`, `P7` y `P10`.

*(Nota: siguen pendientes de aprobación de Dirección/Legal las 21 celdas `⚠` de `docs/matriz-permisos.md` y el plazo `RETENCION_MESES_INACTIVIDAD`; consulta los ADRs en [`docs/decisiones/README.md`](./decisiones/README.md) y el seguimiento en [`docs/plan-correccion-hallazgos-2026-11.md`](./plan-correccion-hallazgos-2026-11.md).)*
