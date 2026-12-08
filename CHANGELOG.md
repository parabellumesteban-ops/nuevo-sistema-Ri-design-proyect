# Changelog

Todos los cambios relevantes de **RuizOS** se documentan en este archivo siguiendo [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [Sin publicar]

### Añadido
- Versión comercial en Windows (`iniciar.cmd` → `scripts/iniciar.ps1`): instala Docker Desktop si falta, genera `.env.produccion` con llaves únicas, compila las imágenes de producción, crea el primer administrador sin guardar su contraseña en archivos, arranca `docker-compose.prod.yml` con HTTPS (Caddy, `admin.localhost` / `portal.localhost`), espera a que los servicios estén sanos y ofrece confiar en el certificado local. `-Detener` y `-Recompilar`.
- Entorno de desarrollo en Windows (`scripts/desarrollo.ps1`): instala Node.js 24, pnpm 11 y Docker Desktop si faltan, repara `node_modules` rotos, crea `.env`, migra, permite datos de demostración y arranca admin, portal y simulador de Quentli (`turbo run dev mock`).
- Servidor dedicado con Ubuntu Server 24.04 y Cockpit (`deploy/ubuntu/instalar.sh`, guía `docs/servidor-ubuntu-cockpit.md`): instala Docker Engine y Cockpit, aplica la seguridad con SSH y Cockpit solo desde la red de la oficina, pide los dominios, genera `.env.produccion`, compila, crea el primer administrador y deja RuizOS como servicio `ruizos` de systemd.
- Comando `ruizos` para operar el servidor: `estado`, `registros`, `iniciar`/`detener`/`reiniciar`, `respaldar`, `restaurar`, `copiar-llaves`, `editar-config`, `actualizar` (respalda, `git pull`, compila y aplica) y `verificar`. Al conectar una USB con la etiqueta `RUIZRESP` se copian solos los paquetes cifrados que falten.
- `ADMIN_REDES_PERMITIDAS`: Caddy limita el panel interno a las redes indicadas (por omisión, todas).
- `deploy/endurecer-servidor-linux.sh`: `--red-local <CIDR>` (SSH solo desde esa red), `--cockpit` (9090 solo desde la red local) y `--permitir-clave-ssh`.

### Cambiado
- `docker-compose.prod.yml` acepta otro archivo de entorno con `RUIZ_ENV_FILE` (por omisión `.env`), para convivir con el `.env` de desarrollo, y `CADDY_ESCUCHA` para publicar 80/443 solo en una interfaz (por omisión, todas).
- Identidad visual de ruizinmobiliaria.com en portal y admin: Montserrat como única tipografía, gris carbón `#4D4C4F` y dorado corona `#FCB640` (con dorado oscuro `#9A6B12` para texto sobre blanco), monograma "RI" con corona, logotipo enmarcado, favicon y botones principales dorados. Los logos viven en `public/marca/` (mismo origen, compatible con la CSP).
- Pie del portal como el de la página institucional: domicilio y teléfono destacados, logotipo enmarcado, redes sociales de la configuración y afiliaciones (Contraloría de Jalisco, Cámara de Comercio de Guadalajara, Pro Integridad, AMPI).

### Corregido
- `pnpm setup:server` ya deja un `.env` que arranca con `docker-compose.prod.yml`: `NODE_ENV=production`, `DATABASE_URL` y `DATABASE_URL_MIGRACIONES` hacia el servicio `db` con las contraseñas generadas y `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` (el compose los exige aunque el perfil `minio` esté apagado). La guía de despliegue suma `pnpm install` antes de `pnpm prod:check`.
- Admin: en tableta (768–1024 px) el botón "Mapa de funciones" tapaba el nombre de la sección; el sello de doble factor ya solo aparece desde 1024 px.
- Admin en desarrollo: el indicador de Next.js quedaba encima del botón "Salir" del menú lateral; ahora va abajo a la derecha.
- Portal en celular: una lista con opciones largas ensanchaba la página y el botón "Iniciar sesión" quedaba fuera de la pantalla; las listas ya no exceden su contenedor y el encabezado muestra solo el monograma.

## [1.1.0] - 2026-12-07

### Personalización 360°, CMS del Portal y Gobierno Legal/Financiero
- Migración `0015_personalizacion_y_gobierno.sql`: el esquema evoluciona a **44 tablas**, **16 migraciones** (`0000`–`0015`) y **23 triggers inmutables** (`avisos_privacidad_texto_inmutable`, `avisos_privacidad_sin_borrado`, `medios_publicos_sin_borrado`, `configuracion_sistema_sin_borrado`).
- Ampliación de la matriz RBAC a **39 capacidades** (`gestionar_configuracion_sistema`, `gestionar_contenido_portal`, `ver_auditoria_catalogo`).
- Consola `/configuracion` (9 pestañas con versionado y *rollback*), ficha 360° de desarrollos (borrador, clonado, *checklist*, simulador y *override* financiero), `medios_publicos` con limpieza de metadatos EXIF/XMP/tEXt y endpoint `/api/medios/[id]`, CMS tipado (`/noticias` y `bloques_portal`), `avisos_privacidad` inmutables, `politica_snapshot` congelado al formalizar ventas y `DiffAuditoria` en `/bitacora`.

### Correcciones del Plan Maestro (`P0`, `P5`, `P8` completos + avances `P1`, `P2`, `P3`, `P7`, `P10`)
- **Cobranza, ventas y seguridad de cuentas (`F-01`, `F-02`, `F-03`, `F-04`, `F-10`, `F-20`, `M-03`, `M-08`):** orden de cobro por antigüedad con convenio (`D1`), bloqueo de cargos extra con fecha pasada (`D2`), bloqueo de cancelación de pagos en cuotas reemplazadas por convenio, idempotencia concurrente en ventanilla con cuenta/referencia obligatorias en transferencia/depósito/cheque, desvinculación segura de cuenta del portal al editar correo de cliente, congelamiento de precio y descuento en cotizaciones vigentes (`D3`) y corrección de montos en letras para contratos.
- **Privacidad en logs y crons resilientes (`F-13`, `F-15`, `F-16`, `M-35`):** redacción de parámetros SQL/PII en Pino y `instrumentation.ts` con folios `E-XXXXXX` para tickets, candado transaccional `pg_advisory_xact_lock` anti-solapamiento en crons, recorrido paginado por cursor (`recorrerPorPaginas`), aislamiento de fallos por convenio y estado `parcial` en `job_runs`.
- **Infraestructura, respaldos y alertas operativas (`P8` 100 % completado — `F-14`, `F-22`–`F-26`, `M-46`–`M-50`):**
  - Exportación/importación `.ruizbackup.enc` en *streaming* sin tope en memoria de 512 MiB (`RUIZBK1`), verificación de espacio libre (`statfs`), separación de estado y *backoff* exponencial (máx. 3 intentos/día) en `deploy/cron-runner.mjs`, restauración protegida (`--confirmar-restauracion --confirmar-bd <bd>`, respaldo previo automático en `.backups/pre-restore/` y base temporal atómica), respaldo y restauración nativos de objetos `STORAGE_PROVIDER=s3` (MinIO) y deduplicación por *hardlinks* en respaldos locales.
  - Política `D9` activa por defecto (`BACKUP_AUTO_EXPORT=true`, `prod:check --estricto`), rol mínimo `ruiz_app` obligatorio en producción (con `REVOKE CREATE, TEMPORARY ON DATABASE`, blanqueo de credenciales privilegiadas en `admin`/`portal`, `pgbouncer` con `ruiz_app` y verificación en vivo de privilegios SQL).
  - Imágenes Docker fijadas por digest `@sha256:`, publicación versionada en `ghcr.io` desde `release.yml`, Dependabot `docker-compose`, drop-in SSH `01-ruiz-hardening.conf` validado con `sshd -T` y UFW previo a recarga.
  - Alertas operativas deduplicadas por SMTP (`ALERTA_EMAIL`, enfriamiento en `limites_peticiones`), auditoría de `401` en `/api/cron/*`, *heartbeat* `GET /api/salud?profundo=1` (`HEARTBEAT_SECRET` opcional) y monitoreo de antigüedad de respaldo (> 26 h) y disco (≥ 80 %) en `/integridad`.
- **Seguridad de dependencias y gobernanza (`M-64`, `M-65`, `F-34` doc):** actualizado `fast-xml-parser` (`GHSA-7cfw-w2rf-f3jc`, `0` vulnerabilidades en `pnpm audit --prod`), creados ADRs en `docs/decisiones/` y sincronizada toda la documentación del repositorio.

## [1.0.1] - 2026-11-28

### CI/CD, seguridad de cadena de suministro y repositorio
- Fijadas todas las GitHub Actions (`checkout`, `setup-node`, `upload-artifact`, `cache`, `pnpm/action-setup`) por **commit SHA completo** en versiones nativas Node 24 (`ci.yml`, `security.yml` y `release.yml`).
- Añadido workflow `release.yml` en etiquetas `v*.*.*` que verifica `git:check`, `pnpm audit --prod`, compilación de imágenes `Dockerfile` (`migrator` y `runner`) y publica automáticamente el GitHub Release.
- Añadida caché de Chromium para Playwright en `ci.yml`, healthchecks de PostgreSQL explícitos (`-d ruiz_ci` / `-d ruiz_e2e`) y espera determinista de hidratación SSR en `e2e/fases-cierre.spec.ts`.
- Configurado `.github/dependabot.yml` con agrupación de actualizaciones menores/parches y bloqueo de saltos mayores de Node (`24 → 26`).
- Añadido `pnpm git:bundle` (`scripts/respaldo-repo-git.mjs`) para generar respaldos soberanos offline verificados del repositorio Git completo (`.bundle` + `.sha256`).
- Optimizadas las imágenes `.jpg` públicas (JPEG progresivo sin metadatos EXIF manteniendo rutas intactas) y excluidos `apps/*/AGENTS.md` autogenerados por Next.js.

## [1.0.0] - 2026-11-28

### Plataforma y dominio financiero
- Monorepo modular con Turborepo (`@ruiz/admin`, `@ruiz/portal`, `@ruiz/dominio`, `@ruiz/db`, `@ruiz/auth`, `@ruiz/config`, `@ruiz/operaciones`, `@ruiz/quentli`, `@ruiz/ui`, `@ruiz/migracion`).
- Catálogo de desarrollos y lotes con mapas CAD/SVG interactivos, importación masiva CSV con validación atómica y política de solo-personal para liberación de terrenos.
- Gestión integral de ventas (apartados, formalización con plan de pagos en centavos `bigint`, cobranza en caja, cargos extra, convenios de reestructura, devoluciones y traspasos), CRM de prospectos, cotizador con sellos HMAC-SHA256 y generación de PDFs en servidor.
- Portal público y privado para clientes con acceso por invitación de un solo uso, pagos en línea vía pasarela Quentli (webhooks HMAC-SHA256 + conciliación automática), bóveda documental y derechos ARCO (LFPDPPP).
- Migrador `READ ONLY` idempotente (`@ruiz/migracion`) con cuarentena preventiva de incidencias.

### Seguridad, privacidad y soberanía de datos
- PostgreSQL 17 con 39 tablas, 15 migraciones verificadas, **19 triggers inmutables** y rol runtime de mínimo privilegio (`ruiz_app` vía `scripts/hardening-roles-db.sql`).
- Autenticación aislada con Better Auth (`cookieCache: false`), 2FA TOTP obligatorio en staff, cambio forzoso de contraseña inicial, CSP estricta con `nonce` dinámico y defensa anti-spoofing de IP (`Caddyfile` + `normalizarIp`).
- Cifrado autenticado **AES-256-GCM** con versión en AAD tanto en PII (CURP, RFC, clave de elector) como en archivos binarios de `.storage`/MinIO (`RUIZDOC1`), más CLI `pnpm privacidad:recifrar` / `pnpm docs:recifrar` y rotación automática en `/api/cron/mantenimiento`.
- Defensa anti-filtración interna (`antifiltracion.ts`) con umbrales calibrables (`ANTIFILTRACION_*`), alerta forense inmutable `alerta_exfiltracion` visible en `/integridad` y pie de custodia en PDFs dinámicos de staff.

### Operación autónoma, escalabilidad y CI/CD
- Orquestación 100 % autoalojada (`docker-compose.prod.yml` + `docker-compose.scale.yml`) con Caddy TLS (`lb_policy least_conn`, healthchecks `/api/salud`, bloqueo externo `/api/cron/*`), PgBouncer (`scram-sha-256`, `transaction` pooling), MinIO endurecido (`cgr.dev/chainguard/minio:latest`) y cron autónomo (`deploy/cron-runner.mjs`).
- Respaldos `3-2-1-1-0` firmados con HMAC-SHA256, paquetes portátiles cifrados `.ruizbackup.enc` (`AES-256-GCM + scrypt`), sincronización externa en modo *pull* y scripts de endurecimiento Linux (`deploy/endurecer-servidor-linux.sh`).
- Guardrails Git anti-filtración (`.githooks/`, `scripts/verificar-higiene-git.mjs`), flujos CI/Security, Dependabot, plantillas de PR/Issues, `CODEOWNERS`, `SECURITY.md` y `CONTRIBUTING.md`.
