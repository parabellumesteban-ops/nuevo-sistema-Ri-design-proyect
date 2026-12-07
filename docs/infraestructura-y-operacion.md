# Guía de Infraestructura, Despliegue y Operación (`ruiz-v2`)

Documentación operativa autocontenida dentro del repositorio para desplegar, endurecer, monitorear, respaldar, rotar llaves y migrar hacia **Ruiz Inmobiliaria v2** en staging y producción.

> Complementa a [`README.md`](../README.md), [`docs/guia-despliegue-autonomo-y-escalabilidad.md`](./guia-despliegue-autonomo-y-escalabilidad.md), [`docs/arquitectura-y-avances.md`](./arquitectura-y-avances.md), [`docs/manual-tecnico-codigo.md`](./manual-tecnico-codigo.md), [`docs/matriz-permisos.md`](./matriz-permisos.md) y [`docs/checklist-aprobacion-direccion.md`](./checklist-aprobacion-direccion.md).

---

## 1. Topología de entornos y aislamiento de orígenes

| Entorno | Base de datos | Aplicaciones | Pasarela Quentli | Almacenamiento |
|---|---|---|---|---|
| **Local (Dev / QA)** | Docker Compose (`postgres:17`, puerto `127.0.0.1:5433`) | `apps/admin` (`:3000`) y `apps/portal` (`:3001`) | Simulador local `@ruiz/quentli/mock` (`:8787`) | Local (`.storage`) |
| **CI (GitHub Actions)** | Servicio `postgres:17` (`ruiz_ci`, `ruiz_e2e`) | Compilación producción (`next build` + `next start`) | Simulador local (`:8787`) | Local (`.storage`) |
| **Staging** | PostgreSQL administrado independiente | `https://staging-admin.<dominio>` y `https://staging-portal.<dominio>` | Entorno Sandbox / Demo Quentli | Bucket S3/R2 de staging |
| **Producción (Opción A autoalojada)** | PostgreSQL 17 en Docker / host con respaldo lógico diario firmado + exportación cifrada externa obligatoria (`RPO <= 24 h` aceptado en D9; sin PITR local) | `https://admin.<dominio>` y `https://portal.<dominio>` vía Caddy (`deploy/Caddyfile`, `80/443`) | Credenciales reales de producción | Almacenamiento local persistente (`${STORAGE_HOST_DIR:-./.storage}`) con respaldos en `${BACKUP_HOST_DIR:-./.backups}` (o S3/R2 / MinIO opcional) |

### Reglas críticas de entorno (`packages/config/src/env.ts`)

1. **Orígenes HTTPS separados en producción:** `leerEnv()` valida que `ADMIN_URL` y `PORTAL_URL` tengan orígenes distintos cuando `NODE_ENV=production` para aislar cookies (`ruiz-admin` vs `ruiz-portal`) y evitar contagio por XSS entre paneles.
2. **Sin credenciales por defecto de Quentli en producción:** `QUENTLI_API_URL`, `QUENTLI_API_KEY` y `QUENTLI_WEBHOOK_SECRET` (mínimo 16 caracteres) son obligatorias al arrancar con `NODE_ENV=production` (y bloquea llaves demo).
3. **Almacenamiento privado local con respaldos (o S3 opcional):** el modo recomendado para autonomía total es `STORAGE_PROVIDER=local` montando los directorios persistentes del host `${STORAGE_HOST_DIR:-./.storage}:/app/.storage` y `${BACKUP_HOST_DIR:-./.backups}:/app/.backups` (UID `1000` `node`) con `STORAGE_URL_SECRET` (>= 32 chars). Para múltiples réplicas sin almacenamiento compartido existe el modo opcional `STORAGE_PROVIDER=s3` / perfil `minio` en `docker-compose.prod.yml`.
4. **Llaves criptográficas únicas por entorno:** jamás reutilizar las llaves de ejemplo de `.env.example` ni compartir `LLAVES_CIFRADO`, `LLAVE_HMAC`, `BETTER_AUTH_SECRET` o `CRON_SECRET` entre staging y producción.
5. **Correo transaccional real:** configurar `RESEND_API_KEY` o `SMTP_HOST` (+ credenciales) antes de habilitar accesos reales; sin ellos, `crearServicioCorreo` (`packages/operaciones/src/infra/correo.ts`) registra una advertencia y no entrega correos externos.

---

## 2. Arquitectura de red, Reverse Proxy TLS y cabeceras IP

Tanto `@ruiz/admin` (`:3000`) como `@ruiz/portal` (`:3001`) aplican cabeceras de seguridad estrictas en `src/proxy.ts` y `next.config.ts` (`Strict-Transport-Security`, CSP con `nonce`, `upgrade-insecure-requests`, cookies `Secure` cuando la URL base inicia con `https://`). **No deben exponerse directamente a Internet sin un reverse proxy TLS.**

### Manejo seguro de IP cliente (`CF-Connecting-IP` y `X-Forwarded-For`)

- `packages/auth/src/servidor.ts` lee `ipAddressHeaders: ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for']`.
- `normalizarIp` en `packages/operaciones/src/contexto.ts` recorre `x-forwarded-for` de **derecha a izquierda** para descartar saltos privados/loopback y mitigar spoofing hacia `audit_log` y rate limits.
- **Requisito obligatorio en el proxy:**
  - Si **NO** usas Cloudflare delante del servidor, el reverse proxy **debe eliminar cualquier cabecera `CF-Connecting-IP` entrante** del cliente y sobrescribir `X-Real-IP` con la IP remota real del socket (`remote_ip` / `$remote_addr`), evitando que un atacante falsifique `CF-Connecting-IP` para evadir los límites de tasa de Better Auth.
  - Si **SÍ** usas Cloudflare delante del proxy/VPS, restringe el firewall del servidor (puertos 80/443) exclusivamente a los rangos IP de Cloudflare para que nadie envíe `CF-Connecting-IP` directo al origen.

### Ejemplo de referencia con Caddy (TLS automático + limpieza de cabeceras)

```caddyfile
admin.tudominio.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000 {
    header_up -CF-Connecting-IP
    header_up X-Real-IP {remote_host}
  }
}

portal.tudominio.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3001 {
    header_up -CF-Connecting-IP
    header_up X-Real-IP {remote_host}
  }
}
```

### Ejemplo equivalente en Nginx

```nginx
server {
  listen 443 ssl http2;
  server_name admin.tudominio.com;

  # Configurar ssl_certificate / ssl_certificate_key
  client_max_body_size 12m; # Alineado con bodySizeLimit de apps/admin

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header CF-Connecting-IP "";
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

> Para `portal.tudominio.com` (`127.0.0.1:3001`), mantener `client_max_body_size 1m;` (en `apps/portal/next.config.ts` el límite de Server Actions es `512kb`, y el webhook Quentli en `/api/pasarela/quentli/webhook` limita el cuerpo a `256 KB`).

---

## 3. Matriz completa de tareas programadas (`/api/cron/*`)

Todas las **9 rutas** programadas viven en `apps/admin/src/app/api/cron/*/route.ts`, **aceptan exclusivamente el método `GET`** (cualquier `POST` responde `405 Method Not Allowed`) y requieren el encabezado:

```http
Authorization: Bearer <CRON_SECRET>
```

La verificación se hace en tiempo constante (`timingSafeEqual` en `apps/admin/src/servidor/cron.ts`), cada corrida queda registrada en `job_runs` mediante `ejecutarJob` (`packages/operaciones/src/jobs.ts`) y en despliegue Opción A las ejecuta automáticamente el contenedor `cron` (`deploy/cron-runner.mjs`).

| Ruta en `apps/admin` | Método | Frecuencia recomendada (CDMX UTC-6) | Expresión Cron (UTC) | Operación ejecutada | Propósito e impacto operativo |
|---|---|---|---|---|---|
| `/api/cron/vencer-apartados` | `GET` | Cada 15 min | `*/15 * * * *` | `vencerApartados` | Detecta apartados sin formalizar vencidos (`apartado_vence_at`) y registra alerta en bitácora/logs **sin cancelar ventas ni liberar lotes automáticamente** (solo el personal cancela y libera terrenos; `admin` extiende vigencias). |
| `/api/cron/reprocesar-eventos` | `GET` | Cada 15 min | `*/15 * * * *` | `reprocesarEventosPasarela` | Reintenta webhooks válidos de Quentli en `eventos_pasarela` con `procesado_at IS NULL` (hasta 5 intentos). |
| `/api/cron/expirar-enganches` | `GET` | Diario 06:10 CDMX | `10 12 * * *` | `vencerEnganches` | Detecta ventas `en_enganche` con `enganche_vence_fecha` vencida **sin cancelar ventas ni liberar lotes automáticamente**; las marca con saldo pendiente hasta atención del personal o extensión por `admin`. |
| `/api/cron/preparar-cobros` | `GET` | Diario 06:00 CDMX | `0 12 * * *` | `prepararCobrosProximos` | Pre-genera facturas (`inv_*`) en Quentli para cuotas vigentes que vencen en los próximos 7 días. |
| `/api/cron/actualizar-cobros-vencidos` | `GET` | Cada 60 min | `0 * * * *` | `actualizarCobrosVencidos` | Recalcula montos con recargo moratorio tras tolerancia en cuotas/enganches (`inv_*`) y concilia/cancela sesiones multi-cuota `ps_*` desfasadas. |
| `/api/cron/conciliar-quentli` | `GET` | Diario 06:15 CDMX | `15 12 * * *` | `conciliarQuentli` | Compara facturas/sesiones pagadas en Quentli contra `pagos` vigentes y registra discrepancias (incluidos cobros `reembolsado` o `en_revision`) en `logger.error`. |
| `/api/cron/sincronizar-convenios` | `GET` | Diario 06:05 CDMX | `5 12 * * *` | `sincronizarConvenios` | Evalúa convenios vigentes y los actualiza a `cumplido` o `incumplido` restaurando cuotas originales si vencieron sin pago. |
| `/api/cron/retencion-datos` | `GET` | Diario 06:20 CDMX | `20 12 * * *` | `anonimizarClientesPorRetencion` | Anonimiza expedientes inactivos elegibles según `RETENCION_MESES_INACTIVIDAD` (si no se define la variable, responde `configurado: false` de forma segura). |
| `/api/cron/mantenimiento` | `GET` | Diario 06:30 CDMX | `30 12 * * *` | `purgarRegistrosExpirados` | Depura filas vencidas de `limites_peticiones`, `sesiones` y `verificaciones` expiradas. |

### Planificador interno (`deploy/cron-runner.mjs`) y ejemplo alternativo en `crontab`

En `docker-compose.prod.yml`, el servicio `cron` ejecuta `node deploy/cron-runner.mjs` con bloqueo anti-solapamiento, persistencia de estado diaria (evita ráfagas al reiniciar si `CRON_RUN_MISSED_ON_START` no es `'true'`) y reintentos ante error HTTP. Si el servidor responde 409, la corrida anterior de esa tarea sigue en curso y se reintenta en el siguiente ciclo. Si la petición pasa de 60 s, la tarea se da por iniciada, porque sigue corriendo en el servidor y su resultado queda en `job_runs`. Así no se vuelve a lanzar completa en cuanto termina. Si prefieres `crontab` externo en servidor:

```cron
# Ajustar ADMIN_INTERNAL_URL (p. ej. http://127.0.0.1:3000) y CRON_SECRET desde archivo protegido root-only
*/15 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/vencer-apartados >/dev/null
*/15 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/reprocesar-eventos >/dev/null
0 * * * *    curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/actualizar-cobros-vencidos >/dev/null
0 12 * * *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/preparar-cobros >/dev/null
5 12 * * *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/sincronizar-convenios >/dev/null
10 12 * * *  curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/expirar-enganches >/dev/null
15 12 * * *  curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/conciliar-quentli >/dev/null
20 12 * * *  curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/retencion-datos >/dev/null
30 12 * * *  curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/mantenimiento >/dev/null
```

> En Vercel (`apps/admin/vercel.json`), declarar el arreglo `crons` apuntando a cada `path` y `schedule` (expresión UTC de la tabla superior); Vercel inyecta automáticamente `Authorization: Bearer $CRON_SECRET` en solicitudes `GET`.

---

## 4. Endurecimiento de PostgreSQL y uso de Poolers (`PgBouncer`)

### Separación de roles (`scripts/hardening-roles-db.sql`)

El script `scripts/hardening-roles-db.sql` implementa la separación entre el rol propietario/migrador (`DATABASE_URL_MIGRACIONES`, usado en `pnpm db:migrate` durante despliegues) y el rol runtime `ruiz_app` (usado por `DATABASE_URL` de `@ruiz/admin` y `@ruiz/portal`):

1. Revoca `CREATE ON SCHEMA public FROM PUBLIC` y asigna contraseña al rol `ruiz_app` cuando se pasa `-v app_pass='...'`.
2. Otorga únicamente `SELECT, INSERT, UPDATE` en el esquema `public` y restringe `DELETE` de forma explícita a las 6 tablas operativas transitorias (`limites_peticiones`, `sesiones`, `verificaciones`, `beneficiarios`, `cuentas`, `dos_factores`).
3. Habilita lectura (`USAGE` / `SELECT`) sobre el esquema `drizzle` para permitir `pg_dump` con `ruiz_app`, revoca `UPDATE, DELETE, TRUNCATE` en `audit_log` y `consentimientos`, y define `ALTER DEFAULT PRIVILEGES` (con soporte opcional `-v migrator_role='...'`).

### Conexión detrás de PgBouncer / perfil autónomo `scale`

`packages/db/src/cliente.ts` expone `crearDb(url, { max, prepare })`, y tanto `packages/config/src/env.ts` como `packages/operaciones/src/infra.ts` ya exponen `DB_PREPARE` y `DB_MAX_CONNECTIONS` (por defecto `max: 5`, `prepare: true`). Para escalar múltiples réplicas de `admin`/`portal` sin depender de terceros, `docker-compose.prod.yml` incluye el perfil opcional `scale` con **PgBouncer autoalojado** (`pgbouncer:6432`, `POOL_MODE=transaction`, `AUTH_TYPE=scram-sha-256`, validado en contenedores vivos tanto con `ruiz` como con el rol mínimo `ruiz_app`) complementando al perfil `minio` (`${MINIO_IMAGE:-cgr.dev/chainguard/minio:latest}`, validado en vivo con nuestro adaptador `SigV4` + `RUIZDOC1`). Al apuntar `DATABASE_URL` a `pgbouncer:6432` en modo transacción, define `DB_PREPARE=false` (y mantén `DATABASE_URL_MIGRACIONES` directo contra `db:5432`).

### Endurecimiento del servidor Linux y verificación automática pre-salida

- **Host Linux (Ubuntu 24.04 / Debian 12):** ejecuta primero en modo inspección `sudo bash deploy/endurecer-servidor-linux.sh --dry-run` y luego `--aplicar --app-dir /opt/ruiz-v2 --usuario-ssh <tu_usuario>` (configura SSH solo llaves Ed25519, UFW `80/443/ssh`, `fail2ban`, `chrony` NTP UTC, `unattended-upgrades`, `chmod 600 .env` y `chown 1000:1000` en `.storage`/`.backups`).
- **Observabilidad activa, alertas SMTP y *heartbeat* externo (`F-26`, `M-50`):** define `ALERTA_EMAIL` (si se omite usa `EMAIL_SOPORTE` o el primer `admin` activo) para recibir alertas deduplicadas vía SMTP ante fallos de cron/401, respaldos > 26 h, diferencias en conciliación Quentli, webhooks atorados > 15 min, cobros `en_revision` y disco ≥ 80 %. Configura un monitor externo contra `GET https://admin.<dominio>/api/salud?profundo=1` (protegible con `Authorization: Bearer $HEARTBEAT_SECRET`).
- **Calibración anti-filtración sin recompilar:** si Finanzas necesita ajustar los topes por defecto (`15/min`, `60/h` PII; `10/15m`, `25/h` CSV) en cierres de mes, define `ANTIFILTRACION_PII_POR_MIN`, `ANTIFILTRACION_PII_POR_HORA`, `ANTIFILTRACION_EXPORT_POR_15M` o `ANTIFILTRACION_EXPORT_POR_HORA` en `.env` (validados y acotados por Zod en `env.ts`).
- **Extracción externa 100 % propia en modo *pull* (obligatoria según D9):** instala `deploy/sincronizar-respaldos-externos.sh` en el NAS o segundo servidor de oficina para descargar cada madrugada los paquetes `.ruizbackup.enc` (`BACKUP_AUTO_EXPORT=true` está activo por defecto en `cron`) sin `--delete` y con verificación automática `sha256sum -c`.

---

## 5. Procedimiento de rotación de llaves y secretos

| Secreto / Variable | Impacto de rotar | Procedimiento operativo seguro |
|---|---|---|
| **`LLAVES_CIFRADO`** | Sin interrupción (multi-versión en AAD para PII y archivos `.storage`/MinIO) | 1. Generar nueva llave de 32 bytes base64 (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).<br>2. Agregarla **al final** de la lista: `LLAVES_CIFRADO=v1:<anterior>,v2:<nueva>` (se cifra con la última; las anteriores solo descifran).<br>3. Redesplegar apps.<br>4. Auditar pendientes con `pnpm privacidad:recifrar -- --dry-run` y aplicar con `pnpm privacidad:recifrar` (o `pnpm docs:recifrar` solo para documentos; también corre de forma idempotente en `/api/cron/mantenimiento`).<br>5. Confirmar en `/integridad` (`criptografiaPii` y bloque 6 de documentos) 0 errores y luego retirar `v1`. |
| **`LLAVE_HMAC`** | **Rompe búsquedas/unicidad de `curp_indice` y `rfc_indice`** si se cambia sin recalcular | **No rotar en caliente sin ventana de mantenimiento:** exige recalcular simultáneamente `curp_indice` y `rfc_indice` de todos los registros en `clientes` descifrando con `LLAVES_CIFRADO` y re-indexando con la nueva `LLAVE_HMAC`. |
| **`BETTER_AUTH_SECRET`** | Invalida sesiones activas de staff y clientes | 1. Generar nuevo secreto (>= 32 chars).<br>2. Actualizar `.env` / gestor de secretos y reiniciar `admin` y `portal`.<br>3. Todos los usuarios deberán volver a iniciar sesión. |
| **`CRON_SECRET`** | Rechaza llamadas cron con el secreto previo (`401`) | Actualizar simultáneamente `CRON_SECRET` en `apps/admin` y en el scheduler externo (crontab/Vercel). |
| **`STORAGE_URL_SECRET`** | Invalida enlaces temporales locales (`/api/documentos/<token>`) | Vigencia máxima actual de enlaces = 300 s. Actualizar y reiniciar `admin` + `portal` juntos. |
| **`QUENTLI_WEBHOOK_SECRET`** | Rechaza webhooks firmados con el secreto anterior | Coordinar ventana de rotación con Quentli; si algún webhook falló durante el corte, `/api/cron/conciliar-quentli` recupera los pagos pendientes. |
| **`QUENTLI_API_KEY`** | Falla comunicación saliente si se revoca antes del deploy | Generar nueva llave en Quentli → actualizar entorno → redesplegar → revocar llave anterior. |

> **Regla de incidente:** Si cualquier llave (`LLAVES_CIFRADO`, `LLAVE_HMAC`, `BETTER_AUTH_SECRET`, `CRON_SECRET`, `QUENTLI_*`) queda expuesta en logs, tickets o repositorios, rotar **el mismo día** y auditar `audit_log`.

---

## 6. Respaldos `3-2-1-1-0`, RPO de 24 h (D9) y recuperación ante desastres (DR)

El sistema implementa respaldos lógicos firmados y exportación/importación cifrada en *streaming* mediante `scripts/respaldo-sistema.mjs` y verificación forense en vivo mediante `auditarIntegridadSistema` (`packages/operaciones/src/infra/respaldo.ts`).

> **Política de recuperación (decisión D9 — 29 nov 2026):** el despliegue autoalojado en Docker **no incluye archivado continuo WAL / PITR**. Dirección acepta un **RPO máximo de 24 horas** (pérdida máxima de 1 día ante falla catastrófica total del servidor) a cambio de mantener **obligatoria** la exportación diaria cifrada fuera del servidor (`BACKUP_AUTO_EXPORT=true` por defecto, exigido por `pnpm prod:check -- --estricto`, y extracción diaria en modo *pull*).

### Flujo estándar de respaldo, retención y exportación cifrada portátil

```powershell
pnpm backup:run                                             # Genera .backups/respaldo-<timestamp>/{base-datos.dump, storage/, manifiesto-integridad.json}
pnpm backup:run -- --verificar --retener-dias 14            # Crea, verifica firma/hashes/dump y depura respaldos > 14 días (conservando mínimo 3)
pnpm backup:verify                                          # Valida firma HMAC-SHA256 del manifiesto, hashes SHA-256 de archivos y TABLE DATA en pg_restore --list
pnpm backup:export                                          # Empaqueta y cifra en streaming el último respaldo verificado en .ruizbackup.enc (AES-256-GCM + scrypt) + .sha256
pnpm backup:import -- --archivo .backups/<archivo>.enc      # Verifica .sha256, descifra en streaming, valida HMAC/hashes/pg_restore y prepara carpeta en .backups/
pnpm backup:restore -- --confirmar-restauracion --confirmar-bd ruiz  # Toma respaldo previo en .backups/pre-restore/, restaura en BD temporal e intercambia atómicamente (en producción requiere también --confirmar-produccion)
```

1. **Respaldo diario automático y exportación obligatoria en `docker-compose.prod.yml`:** el servicio `cron` (`deploy/cron-runner.mjs`) monta `.storage` en solo lectura y `.backups` en lectura/escritura, ejecuta diariamente a `BACKUP_HORA_UTC` (por defecto `9` UTC ≈ 03:00 CDMX) un respaldo completo con `--verificar --retener-dias ${BACKUP_RETENCION_DIAS:-14}` y genera el paquete `.ruizbackup.enc` en *streaming* (`BACKUP_AUTO_EXPORT=true` por defecto). El éxito del respaldo base y el de la exportación se registran por separado y cada etapa aplica *backoff* exponencial (15 min / 30 min) con un tope de 3 intentos por día UTC para evitar bucles que llenen el disco.
2. **Custodia separada de llaves (regla obligatoria):** `manifiesto-integridad.json` documenta explícitamente que el respaldo **nunca** incluye `.env`, `LLAVES_CIFRADO`, `LLAVE_HMAC`, `BETTER_AUTH_SECRET` ni `BACKUP_EXPORT_PASSPHRASE`. Respalda dichas llaves en un gestor de secretos cifrado aparte (p. ej. 1Password/Bitwarden/KeePassXC); sin `LLAVES_CIFRADO`, CURP, RFC y clave de elector son irrecuperables.
3. **Extracción portátil fuera del servidor (sin vendor lock-in — regla `3-2-1-1-0`):**
   - Usa `pnpm backup:export` (con `BACKUP_EXPORT_PASSPHRASE` >= 16 caracteres o `--clave-archivo <ruta>`) para generar un único paquete autocontenido `.ruizbackup.enc` cifrado con AES-256-GCM + `scrypt` y su archivo `.sha256`.
   - Opciones portátiles para extraer ese paquete a cualquier destino:
     - **A. Descarga directa / disco físico en oficina:** `scp`/`sftp` hacia equipo administrativo o disco USB/externo cifrado.
     - **B. Sincronización automática hacia NAS o PC de oficina:** `rsync`/`rclone` programado por SSH o túnel WireGuard/Tailscale (en modo *pull* desde la oficina para que un compromiso del servidor no pueda borrar copias históricas).
     - **C. Almacenamiento externo inmutable (Object Lock / WORM):** `rclone copy` hacia Backblaze B2, Cloudflare R2 o S3 compatible con credencial de **solo subida** (`PutObject`, sin permiso de borrado) y retención inmutable anti-ransomware.
   - Cuando `STORAGE_PROVIDER=s3` (MinIO/R2/S3), `pnpm backup:run` respalda automáticamente los objetos del bucket vía SigV4 dentro del paquete y `pnpm backup:restore` los vuelve a cargar al bucket (`M-49`); adicionalmente se recomienda activar versionado en el bucket.
   - En `STORAGE_PROVIDER=local`, los respaldos diarios consecutivos deduplican archivos inmutables mediante *hardlinks* (`M-50`) y reportan el porcentaje de uso de disco (`discoUsadoPct`), con alerta automática al superar el 80 %.
4. **Simulacro de restauración trimestral (DR Drill):**
   - En un servidor/base limpia aislada:
     ```bash
     pnpm install --frozen-lockfile
     pnpm setup:env
     # Restaurar variables productivas en .env (incluidas LLAVES_CIFRADO, LLAVE_HMAC y BACKUP_EXPORT_PASSPHRASE)
     pnpm backup:import -- --archivo /ruta/al/respaldo-<fecha>.ruizbackup.enc
     pnpm backup:restore -- --dir .backups/respaldo-<fecha> --confirmar-restauracion --confirmar-bd ruiz
     ```
   - Iniciar la app en entorno de prueba y ejecutar en `/integridad` (o vía `auditarIntegridadSistema`) los 6 frentes de verificación:
     1. **23 triggers** inmutables y candados contables (`TRIGGERS_INMUTABLES_REQUERIDOS`) más triggers `*_auditar` activos (`tgenabled = 'O'`) en `pg_trigger`.
     2. Cuadratura `pagos.monto_centavos == SUM(aplicaciones_pago.monto_centavos)`.
     3. Cuadratura `ventas` (precios netos y cero sobrepago de capital en cuotas, considerando recargos/cargos en convenios).
     4. Coherencia inventario (`lotes` ↔ `ventas` vigentes).
     5. Descifrado AES-256-GCM e índices HMAC en `clientes`.
     6. Existencia, tamaño, `SHA-256` y cabecera `%PDF-` en `documentos` y `contratos`.

---

## 7. Runbook de migración y corte desde el sistema legado (`@ruiz/migracion`)

El paquete `packages/migracion` ejecuta una migración determinista e idempotente desde PostgreSQL legado hacia `ruiz-v2`:

1. **Extracción en solo lectura:** usar `pnpm migrate:legacy -- --perfilar-solo --origen "$LEGACY_DATABASE_URL"` (o `extraerFuenteDesdePostgres` en `packages/migracion/src/extraer-pg.ts`, con transacción `READ ONLY ISOLATION LEVEL REPEATABLE READ`) apuntando a una réplica o dump restaurado del sistema anterior (nunca escribe en la base vieja).
2. **Perfilado previo no destructivo:** `perfilarFuenteVieja(fuente)` (`packages/migracion/src/perfilado.ts`) reporta y previene antes del corte:
   - `correosDuplicados` y `curpsDuplicadas`
   - `clientesDeStaffSinVentas`
   - `clientesConHtml` (protección `C-08`)
   - `lotesEstatusInvalido`, `lotesDuplicadosEnVenta` y `ventasEstatusInvalido`
   - `ventasActivasSinCorrida`, `pagosSinCorrida` y `pagosConSobreaplicacionCapital`
   - `referenciasSospechosas`, `referenciasRepetidas` (case-insensitive) y `montosConMasDeDosDecimales`
3. **Respaldo previo del destino, simulación (`--simular`) y carga idempotente (`--ejecutar`):**
   - Tomar `pnpm backup:run` antes de migrar.
   - Ejecutar primero en dry-run (por defecto): `pnpm migrate:legacy -- --simular --json` (`SET CONSTRAINTS ALL IMMEDIATE` + rollback íntegro).
   - Para aplicar en carga definitiva: `pnpm migrate:legacy -- --ejecutar --corrida-id corte-oficial-01` (en `NODE_ENV=production` exige además `--confirmar-produccion` y llaves reales).
   - La corrida mapea equivalencias en `migracion_ids`, cifra `curp`/`rfc`/`claveElector` en AES-256-GCM, respeta la política de no liberar terrenos automáticamente (`no_disponible`) y envía anomalías/sobrepagos a `migracion_incidencias` (`severidad: 'advertencia' | 'cuarentena'`), gestionables luego desde `/integridad`.
4. **Validación contable al centavo:**
   - Revisar `resultado.validacion` (o invocar `validarMigracion`): `cuadraAlCentavo` debe ser `true`, `diferenciasPorVenta`, `pagosDescuadrados`, `lotesVendidosSinVenta` y `ventasActivasSinCuotas` en `0`.
   - Ejecutar `auditarIntegridadSistema` en `/integridad` tras la carga final.
5. **Activación progresiva del Portal de Clientes:**
   - El sistema nuevo no migra contraseñas viejas ni permite registro abierto (`disableSignUp: true`).
   - Desde `/clientes/invitaciones` (o `invitarClientesEnLote`, hasta 40 clientes por lote en `packages/operaciones/src/privacidad/invitaciones.ts`), emitir invitaciones de un solo uso (vigencia 72 h, verificación de últimos 4 dígitos de teléfono y aceptación del aviso `JU-FO-001 REV 1`).
6. **Plan de reversa en corte:**
   - Congelar escrituras en el sistema legado durante la ventana de corte; conservar el legado en modo solo lectura durante al menos 15 días tras la validación en producción; si surge un bloqueo crítico antes de operar pagos reales en `ruiz-v2`, revertir DNS y reactivar el sistema anterior.

---

## 8. Monitoreo, salud y alertas operativas recomendadas

### Endpoints de salud (`/api/salud`)

- `GET https://admin.<dominio>/api/salud`
- `GET https://portal.<dominio>/api/salud`

Devuelven HTTP `200` (`ok: true`) o `503` (`ok: false`, `db: "error"`) con `Cache-Control: no-store`, latencia a PostgreSQL (`latenciaDbMs`), tipo de almacenamiento y estado de configuración Quentli. Configurar un monitor externo (p. ej. UptimeRobot, Better Stack o Checkly) cada 60 segundos.

### Señales críticas a vigilar en base de datos y logs (`logger`)

| Señal | Dónde consultar | Acción operativa |
|---|---|---|
| Fallo en tareas cron | `SELECT * FROM job_runs WHERE estado IN ('error', 'parcial') ORDER BY iniciado_at DESC` (o el filtro de estado en `/integridad`, pestaña Crons) o ausencias de corrida esperada | `error`: revisar logs de `apps/admin`, validar `CRON_SECRET` y disponibilidad de Quentli; re-ejecutar manualmente la ruta `GET /api/cron/...`. `parcial`: la corrida terminó, pero su resumen trae `errores` (registros que fallaron, con detalle en el log) o `pendientesRestantes` (pasó del tope de 1,000 por corrida; la siguiente continúa desde `continuarDesdeId`). Si `pendientesRestantes` se repite en varias corridas seguidas, el volumen ya supera el tope. |
| Un usuario reporta un error con folio (ticket o captura) | `docker compose -f docker-compose.prod.yml logs admin portal \| grep '<folio>'`. Los folios `E-XXXXXX` vienen de acciones, descargas y crons; los numéricos son el `digest` de una página con error (`origen: "pagina"`, con la ruta como patrón) | La entrada trae `app`, `origen`, la descripción segura del error (tipo, SQLSTATE, restricción o código, sin datos personales) y, en páginas, la ruta. Con eso se reproduce el caso; el detalle crudo no se guarda (F-13). |
| Discrepancia en conciliación Quentli | Logs `Diferencias detectadas en conciliación diaria de Quentli` (`crons-pasarela.ts`) | Revisar `cobros` en `en_revision` y `eventos_pasarela`; contrastar contra panel Quentli. |
| Pagos tardíos sobre ventas cerradas | `SELECT * FROM cobros WHERE revisar_reembolso = true OR estado = 'en_revision'` | Gestionar reembolso o revisión manual en `/pagos`. |
| Eventos webhook sin procesar | `SELECT * FROM eventos_pasarela WHERE firma_valida = true AND procesado_at IS NULL` | Verificar `/api/cron/reprocesar-eventos`; si `intentos >= 5`, inspeccionar payload. |
| Corrupción o descuadre | Consola `/integridad` (`auditarIntegridadSistema`) y `audit_log` | Investigar inmediatamente cualquier elemento en `triggersFaltantes`, `pagosDescuadrados`, `anomaliasVentas`, `clientesCorruptos` o `documentosCorruptos`. |
| Alerta anti-filtración interna | Banner en `/integridad` y `/bitacora?accion=alerta_exfiltracion` | Identificar usuario staff, categoría (`pii_expediente` / `exportacion_masiva`), ventana e IP; validar autorización y desactivar cuenta en `/usuarios` si corresponde. |
