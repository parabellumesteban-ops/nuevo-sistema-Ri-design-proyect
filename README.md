# RuizOS — Plataforma Inmobiliaria Ruiz (v2)

[![CI](https://github.com/Pandepoder/RuizOS/actions/workflows/ci.yml/badge.svg)](https://github.com/Pandepoder/RuizOS/actions/workflows/ci.yml)
[![Security Audit](https://github.com/Pandepoder/RuizOS/actions/workflows/security.yml/badge.svg)](https://github.com/Pandepoder/RuizOS/actions/workflows/security.yml)
[![Release](https://github.com/Pandepoder/RuizOS/actions/workflows/release.yml/badge.svg)](https://github.com/Pandepoder/RuizOS/actions/workflows/release.yml)
![Node 24](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![pnpm 11](https://img.shields.io/badge/pnpm-11.9-F69220?logo=pnpm&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)

Sistema integral de gestión inmobiliaria, venta de lotes a plazos, cobranza en caja/en línea, portal de clientes y cumplimiento LFPDPPP, diseñado para operar **100 % autoalojado y escalar horizontalmente** sin dependencia de servicios externos cerrados.

### Estructura del monorepo

| Workspace | Propósito |
|---|---|
| `apps/admin` | Panel interno de operación, tesorería, contratos, CRM, privacidad y consola forense `/integridad` |
| `apps/portal` | Sitio público con planos CAD/SVG interactivos y portal privado de clientes (pagos, bóveda, ARCO) |
| `packages/dominio` | Reglas financieras puras en centavos enteros (`bigint`) y fechas `America/Mexico_City` |
| `packages/db` | Esquema Drizzle ORM (44 tablas, 16 migraciones, 23 triggers inmutables de integridad) |
| `packages/operaciones` | Casos de uso ACID, RBAC, cifrado AES-256-GCM (`RUIZDOC1`), anti-filtración, alertas SMTP, PDFs y crons |
| `packages/auth` | Better Auth aislado por app (`cookieCache: false`), 2FA TOTP obligatorio en staff y matriz RBAC (39 capacidades) |
| `packages/config` | Validación *fail-fast* de entorno con Zod (`env.ts`) y configuración base TypeScript |
| `packages/quentli` | Integración tipada con pasarela de pagos Quentli (HMAC-SHA256 + simulador HTTP local) |
| `packages/migracion` | Migrador `READ ONLY` idempotente desde base legada con cuarentena preventiva |
| `packages/ui` | Sistema de diseño Tailwind v4 compatible con CSP estricta y accesibilidad WCAG 2.1 AA |

### Documentación y gobernanza

- Documentación técnica y avances por fase: [`docs/arquitectura-y-avances.md`](./docs/arquitectura-y-avances.md)
- Manual técnico detallado del código: [`docs/manual-tecnico-codigo.md`](./docs/manual-tecnico-codigo.md)
- Guía de infraestructura, TLS, crons, respaldos DR y migración: [`docs/infraestructura-y-operacion.md`](./docs/infraestructura-y-operacion.md)
- Guía maestra de despliegue 100 % autónomo y escalabilidad propia: [`docs/guia-despliegue-autonomo-y-escalabilidad.md`](./docs/guia-despliegue-autonomo-y-escalabilidad.md)
- Auditoría del estado actual y calificación: [`docs/auditoria-estado-actual.md`](./docs/auditoria-estado-actual.md)
- Contrato de permisos RBAC: [`docs/matriz-permisos.md`](./docs/matriz-permisos.md)
- Cuestionario ejecutivo de aprobación para dirección/legal: [`docs/checklist-aprobacion-direccion.md`](./docs/checklist-aprobacion-direccion.md)
- Registro de decisiones de arquitectura y negocio (ADRs): [`docs/decisiones/README.md`](./docs/decisiones/README.md)
- Revisión independiente y plan maestro de correcciones: [`docs/hallazgos-revision-independiente-2026-11.md`](./docs/hallazgos-revision-independiente-2026-11.md) · [`docs/plan-correccion-hallazgos-2026-11.md`](./docs/plan-correccion-hallazgos-2026-11.md)
- Gobernanza del repositorio: [`SECURITY.md`](./SECURITY.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CHANGELOG.md`](./CHANGELOG.md) · [`LICENSE`](./LICENSE)

## Requisitos

Node 24, pnpm 11, Docker (con Docker Compose). No requiere `openssl` ni herramientas externas para generar llaves: `pnpm setup` usa `node:crypto`. En Windows, `iniciar.cmd` instala lo que falte.

## Inicio rápido en Windows

Doble clic en **`iniciar.cmd`** (raíz del proyecto), o desde una terminal en esta carpeta:

```powershell
.\iniciar.cmd
```

En orden:

1. Revisa Node.js 24, pnpm 11 y Docker Desktop, e instala con `winget` lo que falte. Si Docker Desktop está instalado pero apagado, lo abre y espera a que arranque.
2. Instala las dependencias. Si están rotas (pasa al copiar el proyecto con `node_modules`), las reinstala desde cero.
3. Crea `.env` con llaves únicas si no existe. Un `.env` que ya existe no se modifica.
4. Levanta PostgreSQL en Docker (puerto 5433) y aplica las migraciones.
5. Pregunta cómo empezar si la base no tiene administrador:
   - **Mi propio administrador:** base vacía. Escribes nombre, correo y contraseña (mínimo 12 caracteres); solo se guardan en la base local.
   - **Datos de demostración:** desarrollos, lotes, clientes y ventas ficticios. Se entra con los botones "Autocompletar admin demo" (admin) y "Autocompletar cuenta demo" (portal).

   Si la base ya tiene datos, puedes seguir con ellos, volver a cargar la demostración o borrarla y empezar de cero (pide confirmación).
6. Arranca el admin (http://localhost:3000), el portal (http://localhost:3001) y el simulador de Quentli (puerto 8787), y abre el navegador.

En el primer inicio de sesión, el admin pide activar la verificación en dos pasos (escanea el código QR con Google Authenticator, Microsoft Authenticator o similar y guarda los códigos de respaldo) y cambiar la contraseña inicial.

- **Detener:** `Ctrl+C` en la ventana. **Volver a arrancar:** abre otra vez `iniciar.cmd`; lo que ya está listo se salta.
- **Opciones:** `-Modo continuar|propio|demo|reiniciar` (evita la pregunta), `-SoloPreparar` (no arranca las apps), `-Reparar` (reinstala `node_modules` desde cero), `-SinNavegador`.
- Usa siempre `localhost`, no `127.0.0.1`: el inicio de sesión rechaza ese origen.
- Guarda una copia de `.env` fuera de la computadora: sin `LLAVES_CIFRADO` no se pueden leer los datos cifrados.
- Docker Desktop no arranca solo con Windows. Recién instalado, ábrelo una vez, acepta sus términos y reinicia si lo pide; después vuelve a abrir `iniciar.cmd`.

Es para uso local (pruebas, demostración o una sola computadora). Para un servidor, sigue [Replicar en un servidor nuevo limpio](#replicar-en-un-servidor-nuevo-limpio-producción--staging).

## Arrancar en computadora nueva paso a paso (macOS, Linux o Windows)

Con un solo flujo reproducible desde cero (genera `.env` con llaves criptográficas únicas, crea `.storage`/`.backups`, levanta Postgres 17, corre migraciones y siembra datos ficticios):

```bash
pnpm install
pnpm setup
pnpm dev
```

Si deseas correr también el simulador local de la pasarela Quentli en desarrollo (en otra terminal):

```bash
pnpm quentli:mock
```

Admin en http://localhost:3000 y portal en http://localhost:3001. Postgres local en el puerto 5433, con datos ficticios.

`pnpm db:seed` **borra todos los usuarios** de la base local y deja un solo admin ficticio (correo y contraseña en `.env`, variables `SEED_ADMIN_*`). En su primer acceso pide activar la verificación en dos pasos con una app de autenticación y cambiar su contraseña inicial. No corre en producción ni contra una base remota.

## Replicar en un servidor nuevo limpio (producción / staging)

### Opción A: Con Node 24 y PostgreSQL gestionado o local

1. Instala dependencias y genera `.env` con secretos reales sin datos ficticios:

```bash
pnpm install --frozen-lockfile
pnpm setup:env
```

2. Edita `.env` con los valores definitivos de producción:
   - `NODE_ENV=production`
   - `DATABASE_URL` apuntando a tu PostgreSQL de producción
   - `ADMIN_URL` y `PORTAL_URL` con tus dominios HTTPS distintos (por ejemplo `https://admin.tudominio.com` y `https://portal.tudominio.com`)
   - `INIT_ADMIN_EMAIL` e `INIT_ADMIN_PASSWORD` (>= 12 caracteres)
   - `QUENTLI_API_URL`, `QUENTLI_API_KEY`, `QUENTLI_WEBHOOK_SECRET` reales
   - `STORAGE_PROVIDER=local` con almacenamiento local persistente y respaldos verificados en `STORAGE_LOCAL_DIR` (`.storage`) y `BACKUP_DIR` (`.backups`), o `STORAGE_PROVIDER=s3` + credenciales S3/R2; y proveedor SMTP/Resend (`RESEND_API_KEY` o `SMTP_*`)
3. Aplica migraciones (o usa `pnpm setup:server` para generar `.env` y directorios locales en servidor limpio antes de levantar contenedores), crea de forma idempotente el primer administrador y aplica **obligatoriamente** el rol de mínimo privilegio `ruiz_app` (F-14):

```bash
pnpm db:migrate
pnpm db:init-admin
# Obligatorio en producción (`migrate` en docker-compose.prod.yml lo exige con APP_DB_PASSWORD y prod:check --estricto lo verifica en vivo):
psql "$DATABASE_URL_MIGRACIONES" -v ON_ERROR_STOP=1 -v app_pass='CLAVE_FUERTE' -f scripts/hardening-roles-db.sql
```

4. Compila y arranca ambos servidores (`@ruiz/admin` en `:3000` y `@ruiz/portal` en `:3001`):

```bash
pnpm build
pnpm start
```

5. Programa en el cron del servidor o scheduler externo las **9 rutas `GET`** (no aceptan `POST`) con cabecera `Authorization: Bearer $CRON_SECRET` siguiendo la matriz de horarios (CDMX/UTC) en [`docs/infraestructura-y-operacion.md`](./docs/infraestructura-y-operacion.md#3-matriz-completa-de-tareas-programadas-apicron):
   - `/api/cron/vencer-apartados`
   - `/api/cron/expirar-enganches`
   - `/api/cron/preparar-cobros`
   - `/api/cron/actualizar-cobros-vencidos`
   - `/api/cron/conciliar-quentli`
   - `/api/cron/reprocesar-eventos`
   - `/api/cron/sincronizar-convenios`
   - `/api/cron/retencion-datos`
   - `/api/cron/mantenimiento`

### Opción B: Con Docker Compose productivo autoalojado (`docker-compose.prod.yml`)

1. Genera `.env` con `pnpm setup:server` (o `pnpm setup:env`) y ajusta `NODE_ENV=production`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` (obligatoria en producción), `POSTGRES_DB`, `DATABASE_URL_MIGRACIONES=postgres://ruiz:<clave_migrador>@db:5432/ruiz`, `DATABASE_URL=postgres://ruiz_app:<clave_app>@db:5432/ruiz`, dominios `ADMIN_URL`/`PORTAL_URL`, `ADMIN_DOMAIN`/`PORTAL_DOMAIN`, `INIT_ADMIN_*`, Quentli y correo (opcionalmente define `APP_ENV_FILE=.env.app` para aislar aún más el entorno de `admin`/`portal`). Usa almacenamiento local en `${STORAGE_HOST_DIR:-./.storage}` y `${BACKUP_HOST_DIR:-./.backups}` (verificando permisos de UID `1000` en el host).
2. Levanta base, migraciones, alta inicial de administrador, `@ruiz/admin`, `@ruiz/portal` y el planificador autónomo `cron` (`deploy/cron-runner.mjs` con las 9 tareas):

```bash
docker compose -f docker-compose.prod.yml up -d --build
# Con proxy TLS Caddy incluido (puertos 80 y 443 con deploy/Caddyfile):
docker compose -f docker-compose.prod.yml --profile tls up -d --build
# Escalabilidad horizontal 100 % propia (múltiples réplicas sin colisión de puertos detrás de Caddy + PgBouncer + MinIO):
ADMIN_REPLICAS=2 PORTAL_REPLICAS=3 docker compose -f docker-compose.prod.yml -f docker-compose.scale.yml --profile tls --profile scale --profile minio up -d --build
# Activar hooks anti-filtración de Git al clonar el repositorio, auditar higiene y crear respaldo offline (.bundle):
pnpm git:hooks && pnpm git:check
pnpm git:bundle
# Verificación automática pre-salida en servidor productivo:
pnpm prod:check -- --estricto
# Rotación/cifrado en sitio de PII y documentos legados hacia RUIZDOC1 (o --dry-run):
pnpm privacidad:recifrar -- --dry-run
# Respaldo bajo demanda dentro del stack (o en el host con pnpm backup:run):
docker compose -f docker-compose.prod.yml --profile ops run --rm backup
```

## Clonar o migrar datos a otra computadora o servidor

1. En el equipo o servidor de origen genera un respaldo lógico firmado y, opcionalmente, expórtalo como paquete portátil cifrado AES-256-GCM (`.ruizbackup.enc` + `.sha256`, listo para llevar a USB, NAS, SFTP o bucket externo sin dependencia de proveedor):

```bash
pnpm backup:run -- --verificar
pnpm backup:export
```

2. Traslada el archivo `.backups/respaldo-<fecha>.ruizbackup.enc` (y su `.sha256`) al destino deseado y conserva en un gestor de secretos aparte tus llaves de `.env` (`LLAVES_CIFRADO`, `LLAVE_HMAC`, `BETTER_AUTH_SECRET` y `BACKUP_EXPORT_PASSPHRASE`; nunca dentro de `.backups`).
3. En el equipo destino prepara el entorno, importa el paquete cifrado (verifica SHA-256, descifra AES-256-GCM y valida firma HMAC + `pg_restore --list`) y restaura:

```bash
pnpm install --frozen-lockfile
pnpm setup:env
pnpm db:up
pnpm backup:import -- --archivo /ruta/a/respaldo-<fecha>.ruizbackup.enc
pnpm backup:restore -- --confirmar-restauracion --confirmar-bd ruiz
```

Para restaurar una carpeta específica usa `pnpm backup:restore -- --dir .backups/respaldo-<fecha> --confirmar-restauracion --confirmar-bd ruiz` (en producción añade `--confirmar-produccion`).

## Verificar

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

```bash
pnpm backup:run && pnpm backup:verify
```

```bash
pnpm test:e2e
```

`pnpm test:e2e` vuelve a sembrar la base local y corre Playwright contra el admin (lo levanta si no está corriendo). La primera vez: `pnpm exec playwright install chromium`.

`pnpm test` levanta un Postgres desechable con Testcontainers (requiere Docker). Si existe `DATABASE_URL_TEST`, usa esa base: la **vacía** y la migra desde cero, por eso su nombre debe terminar en `_test`, `_ci` o `_e2e`.

## Estructura

```
apps/admin   apps/portal ─► packages/operaciones ─► packages/dominio   (puro: sin I/O)
                                    │             ─► packages/db        (Drizzle: esquema y migraciones)
                                    └────────────► packages/auth      (Better Auth, matriz de capacidades)
packages/ui: componentes (Tailwind)   packages/config: tsconfig base y variables de entorno validadas   e2e/: Playwright
```

- Las apps no importan `@ruiz/db`: escriben a través de una operación. Lo hace cumplir ESLint.
- Cada operación: `Zod.parse` → `autorizar` → `enTransaccion` (bloqueo, validación, escritura; la bitácora la escriben los triggers).
- Permisos: `docs/matriz-permisos.md` es el contrato; una prueba lo compara con el código.

## Estado

### Fase 0 (fundaciones): terminada

- Monorepo, tipos estrictos, lint de arquitectura, CI con dos trabajos (verificar y e2e).
- Dominio: centavos, `hoyMx()`, fechas ancladas, plan de mensualidades, recargos, máquina de estados de la venta.
- Base: identidad, `perfiles_staff`, `audit_log` (solo inserción), `job_runs`, `limites_peticiones`.
- Permisos: matriz única, `autorizar`, alcance `propios`.
- Identidad: Better Auth sin registro público, 2FA obligatorio, cookies separadas por app, límite de peticiones en Postgres.
- Admin: inicio de sesión, activación del 2FA, panel y gestión de usuarios.

### Fase 1 (catálogo): terminada

- Desarrollos, propietarios y lotes, con restricciones en la base (montos positivos, clave y figura únicas, bloqueo siempre con responsable y motivo).
- Precio del lote = superficie × precio por m², con una sola fórmula y sin punto flotante.
- Bloqueo de lotes con responsable, motivo y vigencia; **solo personal puede cancelar ventas o liberar terrenos**, los lotes con adeudo vencido o bloqueo expirado se marcan como **Saldo pendiente** / **Vigencia vencida** y **solo un usuario `admin` puede desbloquear lotes o aprobar extensiones de vigencia** (`desbloquear_lote` y `aprobar_extension_vigencia`).
- Mapa: el admin sube un SVG, se guardan solo figuras y textos, y `MapaLotes` (en `packages/ui`) es el único componente que lo dibuja.
- Carga masiva desde CSV: validación por fila, vista previa, todo o nada. Plantilla descargable.
- Portal: catálogo público y mapa por desarrollo, con una lista fija de campos públicos.
- `pnpm db:seed` crea además un desarrollo de demostración (`DEMO`) con mapa y 24 lotes ficticios.

### Fase 2 (clientes y ventas): terminada

- Expediente del cliente con CURP, RFC y clave de elector **cifrados en la aplicación** (AES‑256‑GCM, llaves por versión). La base rechaza esos datos en claro; verlos es una acción aparte que queda en la bitácora.
- Alcance por vendedor: el vendedor externo solo ve y toca a sus clientes y sus ventas; el filtro va en la consulta.
- Beneficiarios, con porcentajes que no pueden sumar más de 100.
- Ventas: apartar (lote bloqueado dentro de la transacción; la base impide dos ventas vigentes del mismo lote), formalizar con vista previa, cancelar con motivo. Las ventas y las cuotas no se borran.
- Plan de pagos: una sola función (`calcularPlanDeVenta`); descuento autorizado sobre el precio de lista; la política de recargo y la tolerancia se copian del desarrollo al formalizar.
- Tarea programada `/api/cron/vencer-apartados` (con `CRON_SECRET`): detecta y registra alertas de apartados vencidos **sin cancelar ventas ni liberar lotes automáticamente** (solo el personal cancela y libera terrenos; los cron autónomos viven en `deploy/cron-runner.mjs`).
- `pnpm db:seed` crea además dos clientes y dos ventas ficticias.

Variables nuevas (ver `.env.example`): `LLAVES_CIFRADO`, `LLAVE_HMAC`, `CRON_SECRET`. **Si se pierde `LLAVES_CIFRADO`, las identificaciones guardadas no se pueden recuperar**: debe respaldarse en el gestor de secretos antes de capturar datos reales.

### Fase 3 (cobranza en caja): terminada

- Cuentas bancarias de abono, cargos extra por lote y estado de cuenta calculado desde una única fuente (`cargarEstadoCuentaEnDb` + `@ruiz/dominio` `calcularSaldoCuota`).
- Registro de pagos en caja con orden `recargo → cargo_extra → capital → siguiente cuota`, condonación de recargos, cancelación sin borrado físico (`audit_log`), trigger contable diferido y recibos PDF (`@react-pdf/renderer`).

### Fase 4 (operaciones y posventa): terminada

- Convenios de reestructura (límite 3 en 12 meses móviles sin cancelados y sincronización real por pagos), devoluciones automáticas (20 % cuando lo pagado supera 20 % en N parcialidades), traspasos de titularidad, métricas reales de Dashboard, bitácora y exportación CSV protegida.

### Fase 5 (portal de clientes y privacidad): terminada

- Acceso exclusivo por invitación de un solo uso (`/aceptar-invitacion`), registro inmutable de consentimientos LFPDPPP (`solo_insercion`), re-aceptación ante nuevas versiones del aviso (`/consentimiento`), consulta de lotes (`/mis-lotes`), cuotas y recibos (`/mis-pagos`), soporte con rate limit, aviso de privacidad PDF, derechos ARCO (`/privacidad`, `/api/arco`) y retención / re-cifrado de llaves configurable.

### Fase 6 (pagos en línea Quentli): terminada

- Paquete `@ruiz/quentli` con esquema tipado, validación estricta de IDs, verificación HMAC-SHA256 sobre bytes crudos y simulador HTTP local (`pnpm --filter @ruiz/quentli mock`, puerto 8787).
- Webhook idempotente, prevención de pagos duplicados o sobre ventas canceladas (`revisar_reembolso`), apartado en línea limitado a 1 vigente por cliente y crons (`/api/cron/expirar-enganches`, `preparar-cobros`, `actualizar-cobros-vencidos`, `conciliar-quentli`, `reprocesar-eventos`, `sincronizar-convenios`, `retencion-datos`).

### Fase 7 (contratos y documentos privados): terminada

- Plantillas versionadas de contrato y generación de PDF en el servidor sin interpretar HTML del cliente (`C-08`), carga de contrato firmado y almacenamiento privado compatible con directorio local firmado o S3/R2 SigV4 con validación por magic bytes reales y SHA-256.

### Fase 8 (migración): terminada

- Paquete `@ruiz/migracion`: extractor estrictamente `READ ONLY` (`REPEATABLE READ`), perfilado previo, carga idempotente (`migracion_ids`), cuarentena preventiva de anomalías (`migracion_incidencias`, C-01/C-06/C-07/C-08/M-02/M-04 y trigger `aplicaciones_sin_sobrepago_capital_chk`), reconciliación sin liberar terrenos automáticamente (`no_disponible`) y CLI operativo `pnpm migrate:legacy` (`--ayuda`, `--perfilar-solo`, `--simular` por defecto, `--ejecutar --confirmar-produccion`).

### Oleadas de estabilización, UI/UX, accesibilidad y operatividad Admin (Oleada 3)

- **Vistas de gobierno y tesorería Admin (`/usuarios`, `/pagos`, `/integridad`, `/privacidad`):** gestión inline de rol de personal activo en `/usuarios`, pestaña `Revisión pasarela` en `/pagos` con resolución auditable (`resolverCobroRevision`), consola unificada de `job_runs`, `eventos_pasarela` (sin payloads sensibles) y resolución de `migracion_incidencias` en `/integridad`, más padrón y exportación CSV UTF-8 de audiencia comercial autorizada en `/privacidad` (`/api/privacidad/audiencia`).
- **Accesibilidad WCAG 2.1 AA:** indicadores globales `:focus-visible`, skip links al contenido principal en Portal y Admin, `Escape` y restauración de foco en menús móviles/modal Mapa de funciones/visor `MapaLotes`, `prefers-reduced-motion` y controles de pausa en galerías/carruseles, `scope="col"` en tablas y lectores de pantalla para gráficas SVG.

### Cierre de producto, CRM de Prospectos y Blindaje de Seguridad (21 nov 2026)

- **Portal y Admin (`/mi-perfil`, `/mi-cuenta`, `/api/salud`):** bóveda documental unificada, estado de cuenta PDF al corte y adelanto multi-cuota Quentli, cambio obligatorio de `passwordInicial` en el primer acceso de staff (`requiere_cambio_password`) y 2FA TOTP opcional para clientes del Portal.
- **Pipeline CRM (`/prospectos`):** tabla `prospectos` auditada con creación automática desde formularios del Portal, seguimiento por etapas y conversión directa a expediente en `/clientes`.
- **Seguridad avanzada y respaldos verificados:** anti-spoofing de IP en `normalizarIp` y `ipAddressHeaders` en Better Auth, verificación `SHA-256` en lectura de documentos/contratos, enfriamiento 72 h anti-acaparamiento de lotes, timestamp canónico en webhook Quentli, auditoría `auditarIntegridadSistema`, scripts `pnpm backup:run` / `pnpm backup:verify` con manifiesto HMAC y `scripts/hardening-roles-db.sql`.

### Sistema UI / UX (`@ruiz/ui`) y diseño institucional (16 nov 2026)

- Tokens de color `oklch`, cifras tabulares `.cifra`, transiciones CSS sin `style={{}}` (compatible con CSP estricta y `prefers-reduced-motion`).
- Identidad SVG (`LogotipoRuiz`, `SelloSeguridad`), loaders en botones (`cargando`) y `loading.tsx`, visualizaciones SVG nativas (`BarraProgreso`, `LineaTiempoPasos`, `AnilloOcupacion`, `GraficaBarras`), `MedidorPassword`, `BotonCopiar` y `MapaLotes` interactivo con filtros y zoom.
- Navegación lateral agrupada en `apps/admin` y experiencia patrimonial en `apps/portal`. Detalle completo en [`docs/manual-tecnico-codigo.md`](./docs/manual-tecnico-codigo.md).
