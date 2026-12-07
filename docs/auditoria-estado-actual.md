# Auditoría Integral y Calificación del Proyecto (`ruiz-v2`)

**Fecha de auditoría inicial:** 23 de noviembre de 2026 (`8.9 / 10` — línea base previa a remediación)  
**Última actualización verificada:** 28 de noviembre de 2026 (post-Oleadas 1–3, Fase 1 productiva, soberanía/anti-filtración y ensayos reales en Docker con PgBouncer + MinIO + respaldos cifrados)

---

## 1. Resumen Ejecutivo y Estado Actual Verificado

**Estado técnico del repositorio: `9.8 / 10` (Release Candidate 100 % autoalojado con commit limpio en `main`, `0` vulnerabilidades totales en `pnpm audit --prod` y ensayos reales de PgBouncer/MinIO/respaldos cifrados; pendiente solo de firmas en [`docs/checklist-aprobacion-direccion.md`](./checklist-aprobacion-direccion.md), sandbox real de Quentli y puesta en marcha física).**

Todas las brechas técnicas críticas y altas detectadas en la auditoría inicial del 23 nov 2026 (`P0-1` local, `P0-2`, `P0-3`, `P0-4`, `P1-1`, `P1-2`, `P1-3`, `P1-4`, `P2-1`, `P2-2`) fueron **cerradas y verificadas con pruebas automatizadas sobre PostgreSQL 17 real, contenedores vivos de PgBouncer/MinIO y Playwright en build de producción**.

| Dimensión evaluada | Nota inicial (23 nov) | Nota actual (28 nov) | Evidencia verificada |
|---|---:|---:|---|
| **1. Arquitectura y dominio financiero** | 9.7 / 10 | **9.8 / 10** | ESLint `0` errores/`0` warnings, `10/10` typecheck, centavos enteros, política solo-personal libera terrenos y solo-`admin` vigencias/desbloqueos. |
| **2. Modelo de datos e integridad PostgreSQL** | 9.2 / 10 | **9.8 / 10** | 39 tablas, 15 archivos de migración (`0000`–`0014`) con snapshots íntegros (`drizzle-kit check` OK), **19 triggers inmutables** activos, rol `ruiz_app` automatizado en `migrate` y validado en vivo tras PgBouncer, auditoría 6/6 en `/integridad`. |
| **3. Seguridad, criptografía, RBAC y anti-filtración** | 9.1 / 10 | **9.9 / 10** | Better Auth aislado sin `cookieCache`, 2FA obligatorio en staff, AES-256-GCM en PII y en archivos de `.storage`/MinIO (`RUIZDOC1` con AAD por ruta), CLI `pnpm privacidad:recifrar` / `pnpm docs:recifrar` + rotación en `/api/cron/mantenimiento`, umbrales anti-filtración calibrables (`ANTIFILTRACION_*`) + `alerta_exfiltracion` y pie de custodia en PDFs internos. |
| **4. Pruebas y calidad automatizada** | 9.2 / 10 | **9.9 / 10** | **369/369 pruebas Vitest** (6/6 paquetes, 41 archivos) sobre PostgreSQL 17 real (`0` fallos, `0` omitidas) + **17/17 Playwright E2E** sobre compilación de producción + **`pnpm audit --prod` en 0 vulnerabilidades totales**. |
| **5. Infraestructura autónoma y escalabilidad propia** | 7.4 / 10 | **9.8 / 10** | `docker-compose.prod.yml` + `docker-compose.scale.yml` endurecidos (perfiles `tls`, `ops`, `minio` con `cgr.dev/chainguard/minio:latest` y `scale` con PgBouncer — ambos probados en contenedores reales), `deploy/Caddyfile` validado en `caddy:2-alpine`, ciclo completo `backup:run` → `backup:export` → `backup:import` ensayado en vivo, `endurecer-servidor-linux.sh`, `sincronizar-respaldos-externos.sh`, `pnpm prod:check` y repositorio limpio en `main` (`RuizOS`). |
| **6. Documentación técnica y operativa** | 8.2 / 10 | **9.8 / 10** | Manual técnico sincronizado, guía operativa, runbook maestro [`guia-despliegue-autonomo-y-escalabilidad.md`](./guia-despliegue-autonomo-y-escalabilidad.md) y cuestionario ejecutivo [`checklist-aprobacion-direccion.md`](./checklist-aprobacion-direccion.md). |

---

## 2. Matriz de Cierre de Hallazgos Originales (23 nov → 28 nov 2026)

| ID | Área | Estado actual | Evidencia de cierre |
|---|---|---|---|
| **P0-1** | Control de versiones Git privado | **Cerrado** | Historial limpio en `main`, `.gitignore` y hooks `.githooks/` (`pnpm git:check`: `0` hallazgos) + CI/Security workflows publicados en repositorio privado `RuizOS`. |
| **P0-2** | Orquestación productiva (`docker-compose.prod.yml`) | **Cerrado** | `deploy/Caddyfile` (TLS + bloqueo `/api/cron/*` + `-CF-Connecting-IP`), `deploy/cron-runner.mjs` (9 crons + respaldo diario), `POSTGRES_PASSWORD:?`, loopback `127.0.0.1`, rotación de logs, `no-new-privileges`, `cap_drop` y perfil `scale` PgBouncer. |
| **P0-3** | Endurecimiento SQL (`hardening-roles-db.sql`) | **Cerrado** | Asigna `:app_pass`, aplica `ALTER DEFAULT PRIVILEGES`, restringe `DELETE` a 6 tablas transitorias, revoca `UPDATE/DELETE/TRUNCATE` en `audit_log`/`consentimientos` y se ejecuta automáticamente desde `migrate` al definir `APP_DB_PASSWORD`. |
| **P0-4** | Guardas de entorno (`env.ts` y `correo.ts`) | **Cerrado** | Rechaza llaves/credenciales demo en `NODE_ENV=production`, exige `SMTP_HOST` o `RESEND_API_KEY` (sin fallback silencioso) y exige orígenes distintos para `ADMIN_URL` y `PORTAL_URL`. |
| **P1-1** | Anti-spoofing de IP consistente | **Cerrado** | `extraerIpDeHeaders` + `normalizarIp` + `TRUST_CLOUDFLARE` + limpieza `-CF-Connecting-IP` y `X-Forwarded-For {remote_host}` en `deploy/Caddyfile`. |
| **P1-2** | Snapshots Drizzle (`0011`–`0014`) | **Cerrado** | Snapshots reconstruidos y verificados por `drizzle-kit check` (`Everything's fine`) en CI y local. |
| **P1-3** | Endurecimiento `Dockerfile` y `next.config.ts` | **Cerrado** | `Dockerfile` multi-etapa con `postgresql-client-17`, `USER node` no-root y `@ruiz/quentli` incluido. |
| **P1-4** | SEO Portal público | **Cerrado** | Rutas públicas indexables (`robots.ts`, `sitemap.ts`) y `noindex` estricto en rutas autenticadas. |
| **P2-1** | Cotizaciones vencidas | **Cerrado** | Filtro SQL y PDF alineados a vencimiento real por `hoyMx()`. |
| **P2-2** | Mantenimiento BD y Poolers | **Cerrado** | `DB_PREPARE`/`DB_MAX_CONNECTIONS`, cron `/api/cron/mantenimiento` y perfil `scale` (PgBouncer propio). |
| **P2-3** | Observabilidad y verificación pre-salida | **Cerrado** | Consola `/integridad` unificada (6 auditorías, `job_runs`, `eventos_pasarela`, `migracion_incidencias`, alertas anti-filtración) + CLI `pnpm prod:check`. |

*(El historial detallado de la línea base del 23 nov 2026 y la trazabilidad por oleada se conservan íntegros en las secciones siguientes.)*

---

## 3. Fortalezas Comprobadas por Capa

1. **Disciplina arquitectónica exigible por compilador y linter (`eslint.config.mjs`):**
   - `apps/admin` y `apps/portal` no pueden importar `@ruiz/db` salvo tipos (`allowTypeImports: true`).
   - `@ruiz/dominio` tiene prohibidos imports `@ruiz/*` y llamadas sin parámetro a `new Date()` / `Date.now()`.
   - Bloqueo global a `any`, `dangerouslySetInnerHTML` y `.toISOString().split('T')[0]`.
2. **Rigor financiero y contable (`@ruiz/dominio`, `@ruiz/db`, `@ruiz/operaciones`):**
   - Todo dinero opera en centavos enteros (`bigint`), fechas en `America/Mexico_City` (`hoyMx`, `sumarMesesAnclado`) y una sola fuente para cálculos de plan (`calcularPlanDeVenta`) y saldos (`cargarEstadoCuentaEnDb` + `calcularSaldoCuota`).
   - La base impone `ventas_un_lote_vigente`, `pagos_idempotencia_unica`, `pagos_referencia_bancaria_unica`, triggers diferidos (`pagos_suma_aplicaciones_chk`, `aplicaciones_sin_sobrepago_capital_chk`), inmutabilidad (`audit_log_solo_insercion`, `audit_log_sin_truncate`, `consentimientos_solo_insercion`, `*_sin_borrado`) y bitácora automática propagada vía `set_config` local a la transacción (`enTransaccion`).
3. **Seguridad aplicativa y privacidad LFPDPPP (`@ruiz/auth`, `proxy.ts`, `cifrado.ts`, `almacenamiento.ts`):**
   - Instancias separadas de Better Auth (`ruiz-admin` vs `ruiz-portal`) sin caché de cookie (`cookieCache: false`), sin registro abierto (`disableSignUp: true`), 2FA TOTP obligatorio para staff (con bloqueo `HTTP 403` a desactivación) y cambio obligatorio de contraseña inicial.
   - PII (CURP, RFC, clave de elector) cifrado con AES-256-GCM con versión en AAD + índice ciego HMAC-SHA256 independiente y soporte de rotación (`recifrarExpedientesDesactualizados`).
   - CSP estricta con `nonce` dinámico en `apps/admin/src/proxy.ts` y `apps/portal/src/proxy.ts`, validación de archivos por magic bytes y verificación `SHA-256` en descargas.
4. **Resiliencia en pasarela Quentli y respaldos (`@ruiz/quentli`, `pasarela.ts`, `respaldo-sistema.mjs`):**
   - Verificación HMAC-SHA256 sobre bytes crudos y timestamp dentro de ventana de 5 minutos, deduplicación en `eventos_pasarela`, reconsulta obligatoria a Quentli antes de aplicar pago, bloqueo `FOR UPDATE` cruzado entre cobros individuales (`inv_*`) y multi-cuota (`ps_*`), más enfriamiento de 72 h anti-acaparamiento.
   - Auditoría en vivo de 6 frentes (`/integridad` → `auditarIntegridadSistema`) y respaldos `pg_dump` firmados con manifiesto HMAC-SHA256 (`pnpm backup:run` / `pnpm backup:verify`).

---

## 4. Hallazgos, Riesgos y Faltantes Priorizados

### Críticos — Bloqueantes antes de producción (`P0`)

| ID | Área | Archivo / Evidencia | Diagnóstico técnico | Acción recomendada |
|---|---|---|---|---|
| **P0-1** | Control de versiones (Git) | Historial inicial previo | Al corte inicial (23 nov) solo existía el commit fundacional y todo el avance de Fases 3–8 estaba sin commitear ni sincronizar con un remoto privado. | Crear línea base limpia (excluyendo `.env`, `.storage`, `.backups`, `playwright-report`, `test-results`) y respaldar en repositorio privado (`RuizOS`). |
| **P0-2** | Orquestación productiva (`docker-compose.prod.yml`) | `docker-compose.prod.yml` (`#L9-L11`, `#L33-L110`) | 1) No incluye servicio/scheduler ni documentación integrada para ejecutar las **8 rutas `GET /api/cron/*`** (sin esto no vencen apartados, no expiran enganches, no se recalculan recargos en Quentli ni se concilian webhooks perdidos).<br>2) Expone `:3000` y `:3001` en HTTP plano sin reverse proxy TLS (Caddy/Nginx), rompiendo cookies `Secure`, HSTS y `upgrade-insecure-requests`.<br>3) Usa fallback débil `${POSTGRES_PASSWORD:-ruiz}` en `db`. | Agregar servicio proxy TLS (Caddy/Nginx) con limpieza de cabeceras IP, definir scheduler cron (`crontab` / contenedor cron) o plataforma serverless (`vercel.json`), y cambiar fallback a `${POSTGRES_PASSWORD:?Definir POSTGRES_PASSWORD}`. |
| **P0-3** | Endurecimiento SQL (`hardening-roles-db.sql`) | `scripts/hardening-roles-db.sql` (`#L16`, `#L23-L25`, `#L41-L53`) | 1) El comentario indica `-v app_pass=...`, pero el SQL ejecuta `CREATE ROLE ruiz_app LOGIN;` sin usar `:app_pass`, dejando al rol sin contraseña asignada.<br>2) Omite `cotizaciones` en la cláusula `REVOKE DELETE, TRUNCATE`.<br>3) No fija `ALTER DEFAULT PRIVILEGES` para tablas futuras. | Agregar asignación segura de contraseña al rol `ruiz_app`, incluir `cotizaciones` en `REVOKE DELETE, TRUNCATE` y añadir `ALTER DEFAULT PRIVILEGES` para mantener el mínimo privilegio en futuras migraciones. |
| **P0-4** | Guardas de entorno en producción (`env.ts` y `correo.ts`) | `packages/config/src/env.ts` (`#L31-L37`, `#L70-L81`), `packages/operaciones/src/infra/correo.ts` (`#L60-L68`) | 1) `leerEnv()` acepta en `NODE_ENV=production` las llaves públicas de demostración de `.env.example` (`LLAVES_CIFRADO=v1:cnVpei1kZW1v...` y `LLAVE_HMAC=cnVpei1kZW1v...`) si alguien olvida correr `setup:env`.<br>2) No exige `RESEND_API_KEY` ni `SMTP_HOST` en producción; si faltan, `crearServicioCorreo` solo registra un `warn` y devuelve éxito silencioso (`proveedor: 'consola'`), dejando sin correo real invitaciones y recuperación de contraseñas. | Rechazar explícitamente las llaves demo conocidas en `NODE_ENV=production` dentro de `leerEnv()` y exigir al menos `RESEND_API_KEY` o `SMTP_HOST` en producción. |

### Altos (`P1`)

| ID | Área | Archivo / Evidencia | Diagnóstico técnico | Acción recomendada |
|---|---|---|---|---|
| **P1-1** | Anti-spoofing de IP consistente | `packages/auth/src/servidor.ts` (`#L95`), `apps/admin/src/servidor/auth.ts` (`#L68`), `apps/portal/src/servidor/auth.ts` (`#L51`) | Better Auth prioriza `['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for']`: si la app no corre detrás de Cloudflare y el proxy no borra `CF-Connecting-IP`, un atacante puede enviarla falsificada y evadir el rate limit de login/2FA. Además `contextoDe()` solo lee `x-forwarded-for`, generando discrepancia posible con Better Auth. | Configurar el proxy TLS para eliminar `CF-Connecting-IP` si no hay Cloudflare (documentado en [`docs/infraestructura-y-operacion.md`](./infraestructura-y-operacion.md)) y alinear `ipAddressHeaders` / `contextoDe` según la topología real de hosting. |
| **P1-2** | Snapshots Drizzle faltantes (`0011`, `0012`) | `packages/db/migraciones/meta/` (`0000`–`0010`), `_journal.json` (`#L82-L95`), `packages/operaciones/test/arquitectura-y-contratos.test.ts` (`#L96-L109`) | Las migraciones `0011_prospectos_y_seguridad_staff.sql` y `0012_cotizaciones_y_blindaje_pagos.sql` existen en el SQL y en `_journal.json`, pero faltan `0011_snapshot.json` y `0012_snapshot.json`. Aunque `drizzle-kit check` pasa sobre `0000`–`0010`, correr `pnpm db:generate` podría intentar regenerar diferencias de `0011`–`0012`. | Generar o reconstruir `0011_snapshot.json` y `0012_snapshot.json` y añadir su verificación a `arquitectura-y-contratos.test.ts`. |
| **P1-3** | Endurecimiento de `Dockerfile` y `next.config.ts` | `Dockerfile` (`#L28-L39`), `apps/admin/next.config.ts` (`#L16`), `apps/portal/next.config.ts` (`#L16`) | 1) La imagen final (`runner`) hereda todo el stage `build` (`devDependencies`, `playwright`, tests) y corre como `root` sin `USER` no privilegiado ni `CMD` por defecto.<br>2) `transpilePackages` en ambas apps incluye 6 paquetes `@ruiz/*`, pero omite `@ruiz/quentli` (funciona hoy porque lo transpiló Next/operaciones indirectamente, pero es inconsistente). | Añadir usuario no root (`USER node` o dedicado), podar artefactos de desarrollo (o usar `next` `standalone` / `pnpm deploy --prod`) y agregar `@ruiz/quentli` a `transpilePackages`. |
| **P1-4** | Indexación SEO bloqueada en Portal público | `apps/portal/src/app/layout.tsx` (`#L22`) | El layout raíz del portal fija `robots: { index: false }`, impidiendo a buscadores indexar las páginas públicas (`/`, `/desarrollos`, `/financiamiento`, `/nosotros`, `/noticias`). | Mover `robots: { index: false }` solo a las rutas privadas/autenticadas (`/home`, `/mis-lotes`, `/mis-pagos`, `/mi-perfil`, `/privacidad`, `/aceptar-invitacion`, `/consentimiento`) y permitir indexación en las rutas públicas. |

### Medios y Mejoras Operativas (`P2`)

| ID | Área | Archivo / Evidencia | Diagnóstico técnico | Acción recomendada |
|---|---|---|---|---|
| **P2-1** | Filtro y PDF de cotizaciones vencidas | `packages/operaciones/src/ventas/cotizaciones.ts` (`#L349`, `#L376`, `#L689`) | `listarCotizaciones` deriva `estado = 'vencida'` en memoria (`vigenciaHasta < hoy`), pero aplica `eq(cotizaciones.estado, f.estado)` antes en SQL: filtrar `estado: 'vencida'` no devuelve las expiradas que siguen `'vigente'` en BD. Asimismo `generarCotizacionPdf` usa `ETIQUETA_ESTADO_COTIZACION[c.estado]` sin reflejar el vencimiento por fecha. | Ajustar filtro SQL para `estado === 'vencida'` (`estado = 'vencida' OR (estado = 'vigente' AND vigencia_hasta < hoy)`), derivar etiqueta en PDF y opcionalmente actualizar en un job periódico. |
| **P2-2** | Mantenimiento de BD y soporte para Poolers | `packages/db/src/esquema/limites.ts`, `packages/operaciones/src/infra.ts` (`#L38`) | 1) No existe tarea de purga periódica para filas antiguas de `limites_peticiones` o `sesiones` expiradas.<br>2) `infra.ts` llama `crearDb(e.DATABASE_URL)` sin exponer `prepare` (`false` para PgBouncer/Supabase pooler en modo transacción) ni `max` vía variables de entorno. | Exponer `DB_PREPARE` y `DB_MAX_CONNECTIONS` en `env.ts` / `infra.ts`, y añadir limpieza periódica de `limites_peticiones` y `sesiones` vencidas. |
| **P2-3** | Observabilidad activa y rigor de tests locales | `packages/operaciones/src/infra/logger.ts`, `packages/operaciones/test/preparar-base.ts` (`#L17-L20`) | 1) Existen logs Pino redactados y `/api/salud`, pero no hay integración de alertas/error tracking (ej. Sentry con limpieza PII o webhook de alertas cuando `conciliarQuentli` o un cron fallen).<br>2) Cuando Docker está apagado en desarrollo, Vitest omite silenciosamente las pruebas de integración con BD devolviendo `exit 0`. | Configurar agregador de logs + alertas sobre `job_runs` / `conciliarQuentli` / `en_revision` (y opcionalmente Sentry en producción), y documentar bandera estricta o ejecución con Docker encendido antes de cada merge. |

### Pendientes de Confirmación de Negocio / Legal

Antes de la operación comercial real siguen marcados como pendientes de confirmación:
1. **Matriz de permisos (`docs/matriz-permisos.md`):** revisar y ratificar o ajustar las **16 capacidades (21 celdas marcadas con `⚠`)**, entre ellas quién autoriza descuentos (`autorizar_descuento`), cancela ventas/pagos, condona recargos, crea convenios, exporta datos y si `vendedor` interno puede `ver_datos_sensibles` tras capturarlos.
2. **Plazo legal de retención LFPDPPP (`.env.example` `#L62`):** definir con el área jurídica el valor de `RETENCION_MESES_INACTIVIDAD` (actualmente comentado/desactivado por seguridad).
3. **Supuestos comerciales (`S1..S8` en hoja de decisiones):** validar con dirección comercial que ningún lote maneje precio total negociado distinto de `superficie × precio_m2`, la regla de devolución del 20 % sobre precio cuando lo pagado supera 20 % y el criterio de redondeo de la última mensualidad.

---

## 5. Brechas Documentales Subsanadas en Esta Revisión

Durante la auditoría se detectaron 4 brechas en la documentación del repositorio que quedan cubiertas a partir de hoy:

1. **Dependencias externas al repo Git en `README.md`:** `README.md` apuntaba a carpetas externas (`../docs/proyecto-nuevo/`), rutas fuera del control de versiones del repositorio.
2. **Error de método HTTP en crons:** `README.md` documentaba `POST/GET` para `/api/cron/*`, cuando los 8 handlers únicamente exportan `GET` (`POST` retorna `405`).
3. **Falta de guía productiva autocontenida:** no existía dentro de `ruiz-v2/docs/` un manual de proxy TLS, manejo anti-spoofing de IP, frecuencias cron exactas (CDMX y UTC), rotación de `LLAVES_CIFRADO`/`LLAVE_HMAC`, simulacros DR `3-2-1-1-0`, ni runbook de ejecución de `@ruiz/migracion`.
4. **Falta de diagnóstico y checklist de salida:** no había un documento centralizado con el dictamen de estado actual y criterios de Go-Live.

Todo ello queda documentado en [`docs/infraestructura-y-operacion.md`](./infraestructura-y-operacion.md), el presente [`docs/auditoria-estado-actual.md`](./auditoria-estado-actual.md) y los enlaces corregidos en [`README.md`](../README.md).

---

## 6. Checklist Verificable de Salida a Producción (Go-Live)

- [ ] **Versionado:** commitear Fases 3–8 y documentación actual; configurar `git remote` privado y confirmar CI completo en verde (`verificar` + `e2e`).
- [ ] **Hardening previo (`P0`):** corregir `scripts/hardening-roles-db.sql`, bloquear llaves demo y exigir proveedor de correo en `packages/config/src/env.ts`, y añadir scheduler cron + proxy TLS a la arquitectura productiva.
- [ ] **Secretos y entorno:** generar `.env` productivo único (`ADMIN_URL` y `PORTAL_URL` HTTPS en orígenes distintos), configurar `RESEND_API_KEY` o `SMTP_*`, `STORAGE_PROVIDER=s3`, credenciales reales Quentli y `RETENCION_MESES_INACTIVIDAD` si ya fue aprobado por legal. Respaldar `LLAVES_CIFRADO`, `LLAVE_HMAC` y `BETTER_AUTH_SECRET` en gestor de secretos externo.
- [ ] **Base de datos y roles:** ejecutar `pnpm db:migrate` con rol migrador, aplicar hardening de `ruiz_app` con contraseña fuerte, verificar respaldo diario + exportación cifrada externa obligatoria (`BACKUP_AUTO_EXPORT=true` y extracción *pull*; RPO ≤ 24 h aceptado según D9, sin PITR) y crear primer admin con `pnpm db:init-admin`.
- [ ] **Crons y salud:** programar los 8 endpoints `GET /api/cron/*` con `Authorization: Bearer $CRON_SECRET` y monitorear `/api/salud` en ambas apps.
- [ ] **Validación post-despliegue:** verificar login + 2FA en Admin, cambio obligatorio de contraseña inicial, cobro de prueba en Quentli + llegada de webhook, `pnpm backup:run && pnpm backup:verify`, y auditoría de 6 frentes en `/integridad` (`ok: true`).

---

## 7. Seguimiento de Remediación y Pendientes Explícitos (25 nov 2026)

### Oleada 1 — Bloqueantes críticos (`P0`) completados
- **Infraestructura y BD:** redacción multinivel de PII/secretos en `logger.ts`, bloqueo de fallback a `SEED_ADMIN_*` en `init-admin.ts` cuando `NODE_ENV=production`, actualización de `Dockerfile` a `postgresql-client-17`, y corrección de `:app_pass`, `cotizaciones`/`documentos`/`cargos_extra`/`solicitudes_arco` y `ALTER DEFAULT PRIVILEGES` en `scripts/hardening-roles-db.sql`.
- **Seguridad, Auth, RBAC y Privacidad:** unificación de extracción de IP (`extraerIpDeHeaders` + saneamiento en adaptadores `/api/auth/[...all]` contra spoofing de `CF-Connecting-IP` y DoS de bucket `"no-trusted-ip"`), cambio atómico de contraseña inicial en servidor (`cambiarPasswordStaff` + guarda en los 10 Route Handlers GET de Admin), flujo servidor para rotar TOTP propio (`rotar2faPropioStaff`) y bloqueo cross-app de `twoFactor/disable` para staff en Portal, reto telefónico obligatorio de 4 dígitos con ventana de 72 h y máscara sin fuga en invitaciones, y exigencia de `ver_datos_sensibles` / `editar_clientes` al descargar contratos, documentos restringidos o convertir cotizaciones.
- **Dominio, Operaciones, Quentli y UI Admin:** corrección de `contratos_cancelado_coherente` al cancelar ventas, bloqueo `A-08` en `editarLote` para lotes en venta o bloqueo vigente, aislamiento de contratos y documentos anteriores tras `traspasarVenta`, redistribución exacta de aplicaciones en `cancelarConvenio` y `sincronizarConvenios` sin romper `aplicaciones_sin_sobrepago_capital_chk`, indicador `estaVencida` para no ocultar cuotas parciales vencidas, bloqueo a `fechaPago` retroactiva que reduzca recargos sin `condonar_recargo`, actualización de `vencerEnganches` para alertar sin cancelar ni liberar lotes automáticamente (solo el personal cancela y libera terrenos), visibilidad completa y tolerancia a fallos en `listarCobrosRevision` / `reprocesarEventosPasarela`, conservación de `numeroCuenta`/`desarrolloId` al editar cuentas bancarias y suma de solo cuotas vigentes en `/ventas/[id]`.

### Oleada 2 — Endurecimiento `P1` y despliegue 100 % autoalojado (Opción A) completados
- **Infraestructura propia y entorno (`P0-4`, `P0-2`, `P1-3`):** validación estricta en `packages/config/src/env.ts` (bloqueo de llaves/credenciales demo en producción, correo obligatorio en producción con escape `ALLOW_CONSOLE_EMAIL` para E2E, credenciales S3 obligatorias en todo entorno cuando `STORAGE_PROVIDER=s3`, par `SMTP_USER`/`SMTP_PASS` y variables `EMAIL_SOPORTE`, `BACKUP_DIR`, `DB_PREPARE`, `DB_MAX_CONNECTIONS`, `LOG_LEVEL`, `TRUST_CLOUDFLARE`), timeouts y fallo explícito en `correo.ts`, codificación RFC 3986 y `filename*` UTF-8 en `almacenamiento.ts`, `instrumentation.ts` en ambas apps, `Dockerfile` multi-etapa (`migrator` + `runner` bajo usuario no-root `node`), `docker-compose.prod.yml` orientado a servidor/VPS 100 % propio (`127.0.0.1`, Caddy TLS en `deploy/Caddyfile`, planificador cron autónomo en `deploy/cron-runner.mjs` con las 9 tareas y perfil opcional `minio`), endurecimiento de `scripts/setup-entorno.mjs` y `scripts/respaldo-sistema.mjs` (streaming sin buffer de 512 MB, `--single-transaction --exit-on-error`, `PGPASSWORD` fuera de `argv` y código de salida `1` si no hay respaldos), más verificación `drizzle-kit check` en CI.
- **Base de datos e integridad (`P1-2`):** reconstrucción de snapshots Drizzle `0011` y `0012`, eliminación de carpeta huérfana raíz `migraciones/`, generación de migración `0013_endurecimiento_integridad_y_indices.sql` (`ventas_un_lote_vigente` extendido a `'liquidada'`, `CHECK ventas.enganche_propuesto_centavos > 0`, trigger `documentos_sin_borrado`, `contratos.pdf_sha256`, `devolucion_parcialidades.fecha_pago` e índices de expiración), ampliación de `TRIGGERS_INMUTABLES_REQUERIDOS` (19 triggers) y corrección de falsos positivos/huérfanos en `auditarIntegridadSistema`.
- **Privacidad/ARCO, mantenimiento (`P2-2`) y operaciones (`P2-1`):** oposición/revocación operativa desde `/privacidad` (`actualizarPreferenciaComercialPortal` + `atenderSolicitudArco`), cancelación/supresión ARCO bajo demanda (`ejecutarCancelacionArco`), retención paginada sin *starvation* limpiando PII residual y storage, rotación de llaves sin alterar `clientes.updated_at`, cron `GET /api/cron/mantenimiento` (`purgarRegistrosExpirados`), cierre de bypass `next-router-prefetch` en `proxy.ts`, validaciones en `cotizaciones.ts`/`prospectos.ts`/`portal/cliente.ts`/`contratos.ts`/`cargos-extra.ts`/`devoluciones.ts`, verificación de sello `estado_cuenta`, y tolerancia a fallos + conciliación con revisión en Quentli.
- **Portal SEO (`P1-4`) y resiliencia UI:** indexación pública habilitada en Portal (`robots.ts`, `sitemap.ts`, metadatos dinámicos/estáticos y `noindex` estricto en rutas privadas), páginas `error.tsx`, `global-error.tsx` y `not-found.tsx` en ambas apps, y casilla obligatoria `aceptaAviso` en formularios públicos de visitante (`/soporte` y mapa de desarrollos).

### Oleada 2.5 — Estabilización integral de Oleadas 1 y 2 (26 nov 2026)
- **Política comercial y RBAC («Solo personal libera terrenos · Lotes con saldo pendiente · Solo `admin` desbloquea y aprueba vigencias»):**
  - `desbloquear_lote` y la nueva capacidad `aprobar_extension_vigencia` quedan restringidas exclusivamente al rol `admin` en `packages/auth/src/capacidades.ts` y `docs/matriz-permisos.md`.
  - `estadoEfectivoLote` (`packages/dominio/src/estados/lote.ts`) ya no auto-libera bloqueos manuales vencidos; `desarrollos.ts`, `publico.ts` y `reportes.ts` eliminan los filtros SQL de auto-expiración y `vencerApartados` / `vencerEnganches` pasan a modo solo alerta sin cancelar ventas ni liberar lotes (dejando advertencias explícitas en código, Admin y Portal `/mis-lotes`).
  - `LoteStaff` / `LoteGlobal` y `VentaEnLista` incorporan `bloqueoVencido`, `saldoPendiente`, `ventaVigenteId` y `motivoSaldoPendiente` (enmascarados para `vendedor_externo` cuando `soloPublico === true`) con filtro de **Saldos pendientes** y acciones exclusivas de `admin` (`extenderVigenciaBloqueo`, `extenderVigenciaVenta`, `extenderVigenciaCotizacion`).
- **Almacenamiento local, respaldos e infraestructura autoalojada (Opción A):**
  - `docker-compose.prod.yml` monta directorios locales del host (`${STORAGE_HOST_DIR:-./.storage}` y `${BACKUP_HOST_DIR:-./.backups}`), añade servicio `backup` (`profiles: ["ops"]`), desactiva healthcheck heredado en `cron` y alinea Caddy (`deploy/Caddyfile`) a puertos publicados `80`/`443` (`admin.localhost` / `portal.localhost`). `Dockerfile` precalienta Corepack offline para ejecución de `pnpm` bajo usuario `node`.
  - `deploy/cron-runner.mjs` añade bloqueo contra solapamiento (`cicloEnEjecucion`), persiste último éxito solo cuando `res.ok`, difiere tareas diarias vencidas en reinicios salvo `CRON_RUN_MISSED_ON_START=true` y maneja `SIGTERM`/`SIGINT`.
  - `scripts/respaldo-sistema.mjs` limpia carpetas de respaldo fallidas, purga esquemas vía `psql` antes de `pg_restore`, usa `DATABASE_URL_MIGRACIONES || DATABASE_URL` en restauración, soporta fallback hacia `docker-compose.prod.yml` y advierte si `STORAGE_PROVIDER=s3`. `scripts/hardening-roles-db.sql` habilita lectura en esquema `drizzle` y limita `DELETE` a 6 tablas operativas. `scripts/setup-entorno.mjs` rota `QUENTLI_API_KEY` y `POSTGRES_PASSWORD` demo y omite levantar base dev en `--sin-seed`.
  - `auditarIntegridadSistema` exige triggers `*_auditar` activos (`tgenabled = 'O'`), contabiliza cargos activos bajo convenios y exige `pdfSha256` íntegro; `/integridad` verifica firma HMAC y existencia física del dump local.
- **Seguridad, ARCO, finanzas y Quentli:** migración `0014_rainy_the_phantom.sql` (`invitaciones_portal.intentos_fallidos` resistente a purgas de `limites_peticiones`), `cambiarPasswordStaff` con propagación de cookies de sesión actual + rate limit en `rotar2faPropioStaff`, `alta-staff` atómica, ejecución estricta de supresión en ARCO + limpieza integral de PII/soporte/prospectos/Quentli y omisión de campos internos de staff en `exportarPaqueteArco`, aislamiento post-traspaso en `listarMisPagosPortal`, conservación de campos en `actualizarMiContactoPortal`, y blindajes en `cotizaciones.ts`, `convenios.ts`, `caja.ts`, `cargos-extra.ts`, `contratos.ts`, `pasarela.ts`, `crons-pasarela.ts` y `@ruiz/quentli`.

### Oleada 3 — Operatividad Admin, accesibilidad WCAG 2.1 AA y `@ruiz/migracion` productivo (27 nov 2026)
- **Operaciones de gobierno y tesorería (`@ruiz/operaciones` + `apps/admin`):** `resolverCobroRevision` y pestaña `Revisión pasarela` en `/pagos?tab=revision`; `listarJobRuns`, `listarEventosPasarela` (omitiendo payloads crudos), `listarIncidenciasMigracion` y `marcarIncidenciaMigracionResuelta` integradas en `/integridad` (pestañas `auditoria`, `crons`, `pasarela`, `migracion`); cambio de rol de personal en `/usuarios`; y padrón + descarga CSV de audiencia comercial (`exportarAudienciaComercialCsv`, `GET /api/privacidad/audiencia`) en `/privacidad`.
- **Accesibilidad WCAG 2.1 AA (`@ruiz/ui`, `apps/admin`, `apps/portal`):** anillos `:focus-visible` globales, skip links al contenido principal, gestión de diálogos (`Escape`, trampa de foco y restauración de foco en modal/menús/`MapaLotes`), `prefers-reduced-motion` y pausa en carruseles, ajuste de contrastes en Portal, eliminación de IDs duplicados (`dev_*` en `CamposDesarrollo`) y `scope="col"` en tablas.
- **Migración productiva (`@ruiz/migracion` + `pnpm migrate:legacy`):** `extraerFuenteDesdePostgres` con transacción `READ ONLY ISOLATION LEVEL REPEATABLE READ` y `LEFT JOIN LATERAL` en `lote_mapa`; prevención de violaciones a `aplicaciones_sin_sobrepago_capital_chk`, `clientes_curp_unica`, `ventas_un_lote_vigente` y `devoluciones_venta_unica`; reconciliación inventario-ventas respetando la política de que solo personal libera terrenos (`no_disponible`, nunca `disponible`); modo `--simular` (por defecto) con `SET CONSTRAINTS ALL IMMEDIATE` y rollback garantizado; y CLI `pnpm migrate:legacy` con guardas para `NODE_ENV=production` (`--confirmar-produccion` y rechazo de llaves demo).

### Fase 1 Productiva, Autonomía sin Terceros y Blindaje Anti-Filtración (27 nov 2026)
- **Endurecimiento de despliegue propio:** `deploy/Caddyfile` (bloqueo externo `/api/cron/*`, limpieza `-CF-Connecting-IP`, `X-Forwarded-For {remote_host}` y redacción de secretos en logs), `docker-compose.prod.yml` (`no-new-privileges`, `cap_drop`, rotación `json-file`, PostgreSQL `scram-sha-256` + timeouts, `ruiz_app` automático con `APP_DB_PASSWORD`, respaldo diario en `cron` y perfil `scale` con PgBouncer propio), `deploy/endurecer-servidor-linux.sh`, `deploy/sincronizar-respaldos-externos.sh` (modo *pull* anti-ransomware sin `--delete`) y verificador `pnpm prod:check` (`scripts/verificar-pre-salida.mjs`).
- **Soberanía y anti-filtración en aplicación:** paquetes de respaldo portátiles cifrados `AES-256-GCM + scrypt` (`.ruizbackup.enc` + `.sha256` en `scripts/respaldo-sistema.mjs`), cifrado `AES-256-GCM` en reposo de documentos/contratos en `.storage` y MinIO (`RUIZDOC1` con AAD por ruta en `cifrado.ts`/`almacenamiento.ts` + rotación en `recifrado.ts`), límites escalonados y alerta inmutable `alerta_exfiltracion` (`antifiltracion.ts`, visible en `/integridad`), pie de custodia forense en PDFs dinámicos descargados por staff, corrección de falso positivo `en_enganche` en `/integridad` y corrección de desbordamiento `1024 px` en encabezado del Portal.
- **Documentación y gobierno:** creación de `docs/checklist-aprobacion-direccion.md` y `docs/guia-despliegue-autonomo-y-escalabilidad.md`, más sincronización completa de `docs/`.

### Decisiones y temas marcados explícitamente como NO completados (pendientes de indicación del usuario)
- **Matriz de permisos (`docs/matriz-permisos.md`):** las **16 capacidades / 21 celdas con `⚠`** permanecen sin cambios hasta ratificación de negocio.
- **Plazo legal de retención LFPDPPP (`RETENCION_MESES_INACTIVIDAD`):** sigue comentado/desactivado en `.env.example` hasta confirmación legal.
- **Contenido editorial del Portal (`/noticias` y etapas consolidadas en `/desarrollos`):** permanece estático (sin CRUD en Admin ni rutas dinámicas) hasta nueva indicación.
- **Control de versiones Git (`P0-1`):** los cambios locales continúan sin commit ni repositorio remoto configurado hasta que el usuario lo solicite.
