# Guía Maestra de Despliegue 100 % Autónomo y Escalabilidad Propia (`ruiz-v2`)

**Empresa:** OTRU ASOCIADOS S.A. DE C.V. (Ruiz Inmobiliaria)  
**Objetivo:** Desplegar, operar, respaldar, auditar y escalar **Ruiz Inmobiliaria v2** de principio a fin bajo **control exclusivo de la empresa**, minimizando al máximo dependencias de terceros para eliminar vectores de filtración de datos y *vendor lock-in*.

> **Documentos complementarios:**
> - Referencia técnica de infraestructura, crons y rotación de llaves: [`docs/infraestructura-y-operacion.md`](./infraestructura-y-operacion.md)
> - Cuestionario ejecutivo de aprobaciones para Dirección / Legal: [`docs/checklist-aprobacion-direccion.md`](./checklist-aprobacion-direccion.md)
> - Manual técnico del código y esquema SQL: [`docs/manual-tecnico-codigo.md`](./manual-tecnico-codigo.md)
> - Matriz de permisos RBAC: [`docs/matriz-permisos.md`](./matriz-permisos.md)
>
> **¿Una sola PC dedicada con Ubuntu Server y Cockpit?** Usa el instalador `deploy/ubuntu/instalar.sh` y sigue [`docs/servidor-ubuntu-cockpit.md`](./servidor-ubuntu-cockpit.md): hace los Días 0 y 1 de esta guía en un solo paso y deja el comando `ruizos` para operar el servidor.

---

## 1. Arquitectura de Soberanía de Datos (Cero Terceros Críticos)

| Capa | Tecnología en `ruiz-v2` | Propiedad / Autonomía |
|---|---|---|
| **Identidad, 2FA y rate-limiting** | Better Auth + PostgreSQL 17 (`sesiones`, `dos_factores`, `limites_peticiones`) | **100 % propio** (sin Auth0, Clerk, Redis ni Upstash externos) |
| **Base de datos y auditoría** | PostgreSQL 17 con 23 triggers inmutables y rol mínimo privilegio `ruiz_app` | **100 % propio** (sin Supabase ni RDS obligatorio; RPO ≤ 24 h sin PITR según D9) |
| **Expedientes, INEs y contratos PDF** | `.storage` local (o **MinIO** propio en perfil `minio`) con cifrado **`AES-256-GCM` en reposo (`RUIZDOC1`)** y AAD ligado a ruta | **100 % propio** (ilegible incluso si roban el disco físico) |
| **Proxy inverso y TLS** | Caddy 2 (`deploy/Caddyfile`) con bloqueo externo `/api/cron/*`, limpieza `-CF-Connecting-IP` y redacción de logs | **100 % propio** (TLS extremo a extremo directo; opcional VPN Tailscale/WireGuard en `ADMIN_DOMAIN`) |
| **Tareas programadas y respaldos** | `deploy/cron-runner.mjs` (9 crons + respaldo diario verificado + `.ruizbackup.enc`) | **100 % propio** (sin Vercel Cron ni SaaS) |
| **Extracción externa anti-ransomware** | `deploy/sincronizar-respaldos-externos.sh` en modo **pull** desde NAS/servidor de oficina | **100 % propio** (sin AWS/Google Drive/Dropbox) |
| **Correo transaccional** | `SMTP_HOST` corporativo propio (`packages/operaciones/src/infra/correo.ts`) | **100 % propio** (Resend es solo alternativa opcional) |
| **Escalamiento horizontal** | Perfiles `scale` (**PgBouncer** propio) + `minio` (**MinIO** propio) en `docker-compose.prod.yml` | **100 % propio** |
| **Pasarela de pagos** | Quentli (única integración bancaria externa; solo recibe monto, folio y correo/nombre, jamás CURP/RFC/INE) | **Aislado al mínimo indispensable** |

---

## 2. Dimensionamiento y Topologías Recomendadas

| Escala esperada | Hardware sugerido (Servidor principal) | Réplica externa propia | Perfiles Docker Compose |
|---|---|---|---|
| **Etapa 1 — Arranque (hasta ~5,000 lotes · ~30 usuarios simultáneos)** | 1 servidor dedicado (*bare-metal*) o físico *on-premise*: **4 vCPU, 8 GB RAM, 2× NVMe en RAID 1 con cifrado de disco LUKS**, Ubuntu 24.04 LTS | NAS o PC Linux en oficina jalando `.ruizbackup.enc` por SSH/WireGuard cada madrugada | `--profile tls` |
| **Etapa 2 — Crecimiento (5,000–25,000 lotes · 30–150 usuarios simultáneos)** | Servidor dedicado **8 vCPU, 16–32 GB RAM, NVMe RAID 10 (LUKS)** + **PgBouncer** (`DB_PREPARE=false`) | Segundo servidor dedicado en ubicación física distinta (pull `.ruizbackup.enc` + réplica *standby* PostgreSQL) | `--profile tls --profile scale` |
| **Etapa 3 — Alta escala / Multi-nodo (> 25,000 lotes · alta disponibilidad)** | 2+ nodos de aplicación (`admin`/`portal`) detrás de balanceador Caddy/HAProxy + nodo PostgreSQL 17 con streaming replication + nodo **MinIO** propio | Sitio secundario con `rclone` solo-subida / Object Lock WORM sobre MinIO espejo | `--profile tls --profile scale --profile minio` |

---

## 3. Día 0 — Aprovisionamiento y Endurecimiento del Servidor Linux

Ejecutar en un servidor limpio **Ubuntu 24.04 LTS** o **Debian 12**:

### 3.1 Acceso SSH por llave Ed25519 y clonación del repositorio

1. Desde tu equipo técnico, instala tu llave pública Ed25519 en un usuario administrativo no-root (p. ej. `deploy`):
   ```bash
   ssh-copy-id -i ~/.ssh/id_ed25519.pub deploy@<IP_SERVIDOR>
   ```
2. Instala Docker Engine + Docker Compose plugin y Node 24 (`pnpm@11.9.0`), y clona tu repositorio Git privado en `/opt/ruiz-v2`:
   ```bash
   git clone <URL_REPO_PRIVADO_GITEA_O_GITHUB> /opt/ruiz-v2
   cd /opt/ruiz-v2
   pnpm install --frozen-lockfile   # lo necesitan pnpm prod:check y los comandos backup:* del host
   ```

### 3.2 Endurecimiento automatizado del host (`deploy/endurecer-servidor-linux.sh`)

Revisa primero las acciones en modo seguro y luego aplica:

```bash
# 1. Inspección sin modificar el sistema
sudo bash deploy/endurecer-servidor-linux.sh --dry-run --app-dir /opt/ruiz-v2 --usuario-ssh deploy

# 2. Aplicar endurecimiento (SSH solo llaves, UFW 80/443/SSH, fail2ban, chrony UTC, unattended-upgrades, permisos)
sudo bash deploy/endurecer-servidor-linux.sh --aplicar --app-dir /opt/ruiz-v2 --usuario-ssh deploy
```

> **Verificación obligatoria de reloj UTC:** confirma `timedatectl status` (`System clock synchronized: yes`). Un reloj desfasado rompe **2FA TOTP** (ventanas de 30 s) y la protección anti-replay de **webhooks Quentli** (ventana de 5 min).

---

## 4. Día 1 — Ceremonia de Llaves ("Doble Sobre"), `.env` y Arranque Productivo

### 4.1 Generación de secretos únicos en el servidor

```bash
cd /opt/ruiz-v2
pnpm setup:server
chmod 600 .env
```

`setup:server` genera las llaves y contraseñas, deja `NODE_ENV=production`, escribe `DATABASE_URL` y `DATABASE_URL_MIGRACIONES` hacia el servicio `db` con esas contraseñas y crea `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` (`docker-compose.prod.yml` las exige aunque el perfil `minio` esté apagado). Edita `.env` (sin copiar llaves de desarrollo ni de `.env.example`) y verifica estos campos obligatorios:

```env
NODE_ENV=production
ADMIN_URL=https://admin.tudominio.mx
PORTAL_URL=https://tudominio.mx
ADMIN_DOMAIN=admin.tudominio.mx
PORTAL_DOMAIN=tudominio.mx
TRUST_CLOUDFLARE=false
# Opcional: panel interno solo desde la oficina y la VPN (vacío = desde cualquier red)
# ADMIN_REDES_PERMITIDAS=192.168.1.0/24 100.64.0.0/10

# PostgreSQL con separación de roles (migrador vs runtime ruiz_app)
POSTGRES_USER=ruiz
POSTGRES_PASSWORD=<contrasena-fuerte-migrador>
POSTGRES_DB=ruiz
APP_DB_PASSWORD=<contrasena-fuerte-ruiz-app>
DATABASE_URL_MIGRACIONES=postgres://ruiz:<contrasena-fuerte-migrador>@db:5432/ruiz
DATABASE_URL=postgres://ruiz_app:<contrasena-fuerte-ruiz-app>@db:5432/ruiz

# Primer administrador (cambiará su clave y activará 2FA en el primer acceso)
INIT_ADMIN_EMAIL=direccion@tudominio.mx
INIT_ADMIN_PASSWORD=<clave-temporal-fuerte-min-16-chars>
INIT_ADMIN_NOMBRE=Administrador Principal

# Correo corporativo propio (cero dependencia de SaaS externo)
EMAIL_FROM="Ruiz Inmobiliaria <no-responder@tudominio.mx>"
SMTP_HOST=mail.tudominio.mx
SMTP_PORT=587
SMTP_USER=no-responder@tudominio.mx
SMTP_PASS=<clave-smtp>
SMTP_SECURE=false

# Pasarela Quentli de producción
QUENTLI_API_URL=https://api.quentli.com
QUENTLI_API_KEY=<llave-productiva-quentli>
QUENTLI_WEBHOOK_SECRET=<secreto-webhook-productivo-quentli>

# Almacenamiento privado con cifrado AES-256-GCM en reposo (RUIZDOC1)
STORAGE_PROVIDER=local
STORAGE_LOCAL_DIR=.storage
STORAGE_ENCRYPT_AT_REST=true
# STORAGE_URL_SECRET=<generado-por-setup-server>

# Respaldos automáticos diarios + exportación cifrada portátil para extracción pull
BACKUP_DIR=.backups
BACKUP_AUTO_ENABLED=true
BACKUP_AUTO_EXPORT=true
BACKUP_HORA_UTC=9
BACKUP_RETENCION_DIAS=14
BACKUP_EXPORT_PASSPHRASE=<frase-de-paso-fuerte-min-20-chars>

# MinIO apagado, pero docker-compose.prod.yml exige las variables (las genera setup:server)
MINIO_ROOT_USER=<generado-por-setup-server>
MINIO_ROOT_PASSWORD=<generado-por-setup-server>
```

> **Custodia "Doble Sobre" (obligatoria antes de capturar el primer cliente real):**  
> Respalda fuera del servidor (bóveda cifrada corporativa con 2FA + USB cifrada en caja fuerte física bajo custodia de Dirección) exactamente estas 5 claves: `LLAVES_CIFRADO`, `LLAVE_HMAC`, `BETTER_AUTH_SECRET`, `STORAGE_URL_SECRET` y `BACKUP_EXPORT_PASSPHRASE`. **Si se pierde `LLAVES_CIFRADO`, CURP/RFC/INE y archivos cifrados en `.storage` son matemáticamente irrecuperables.**

### 4.2 Verificación pre-vuelo y despliegue

```bash
# 1. Verificación automática estricta de producción (no imprime secretos)
pnpm prod:check -- --estricto

# 2. Construir y levantar DB, migraciones, hardening automático de ruiz_app, Admin, Portal, Cron y Caddy TLS
docker compose -f docker-compose.prod.yml --profile tls up -d --build

# 3. Confirmar contenedores sanos y puertos de app enlazados solo a loopback (127.0.0.1)
docker compose -f docker-compose.prod.yml --profile tls ps
ss -tulpn | grep -E ':(80|443|3000|3001|5432)\b'
```

### 4.3 Validación inmediata de Go-Live

1. Confirmar `https://admin.tudominio.mx/api/salud` y `https://tudominio.mx/api/salud` responden `HTTP 200` (`"ok": true, "db": "ok"`).
2. Confirmar que `curl -i https://admin.tudominio.mx/api/cron/vencer-apartados` devuelve **`HTTP 403`** desde Internet (bloqueado por Caddy).
3. Iniciar sesión con `INIT_ADMIN_EMAIL`, activar **2FA TOTP**, guardar códigos de respaldo en la bóveda de Dirección y completar el cambio obligatorio de contraseña.
4. Abrir `/integridad`: confirmar **`Sistema íntegro (6/6 auditorías)`** y **`23 / 23 activos`** en triggers SQL.
5. Ejecutar el primer respaldo y probar exportación cifrada:
   ```bash
   docker compose -f docker-compose.prod.yml --profile ops run --rm backup
   pnpm backup:export
   ```

---

## 5. Configuración de Réplica Externa 100 % Propia (Modo *Pull* Anti-Ransomware)

Para sacar diariamente los respaldos a **tu oficina o segundo servidor propio sin depender de nubes externas**:

1. En el servidor de producción, crea un usuario Linux dedicado de **solo lectura** (p. ej. `backup-ro`) con acceso restringido únicamente de lectura a `/opt/ruiz-v2/.backups` (sin shell interactiva ni permisos de escritura).
2. En el NAS o segundo servidor de oficina, instala una llave Ed25519 exclusiva para `backup-ro` y programa `deploy/sincronizar-respaldos-externos.sh` vía `crontab` a las **04:00 AM** (1 hora después del respaldo nocturno de las 03:00 AM CDMX / 09:00 UTC):
   ```cron
   0 4 * * * RUIZ_ORIG_SSH="backup-ro@<IP_O_WIREGUARD_PROD>" RUIZ_ORIG_DIR="/opt/ruiz-v2/.backups" RUIZ_DEST_DIR="/srv/respaldos-ruiz" RUIZ_SSH_KEY="/home/operador/.ssh/id_ed25519_ruiz_pull" /usr/local/bin/sincronizar-respaldos-externos.sh >> /var/log/ruiz-pull-backup.log 2>&1
   ```
3. Porque el flujo es **pull sin `--delete`**:
   - Producción nunca conoce credenciales del servidor de oficina.
   - Si un atacante tomara producción y borrara `.backups/`, el histórico en oficina permanece intacto.
   - Cada archivo `.ruizbackup.enc` ya viaja cifrado con `AES-256-GCM` + `scrypt` y se valida con `sha256sum -c`.

### Restauración verificada en un servidor nuevo (Simulacro DR trimestral)

```bash
git clone <URL_REPO_PRIVADO> /opt/ruiz-dr && cd /opt/ruiz-dr
pnpm install --frozen-lockfile
# Copiar .env productivo (o las llaves LLAVES_CIFRADO, LLAVE_HMAC y BACKUP_EXPORT_PASSPHRASE) con chmod 600
docker compose -f docker-compose.prod.yml up -d --wait db
pnpm backup:import -- --archivo /ruta/al/respaldo-<fecha>.ruizbackup.enc
# Detener admin, portal y cron si existen en ese host antes de restaurar (en producción agregar --confirmar-produccion):
pnpm backup:restore -- --dir .backups/respaldo-<fecha> --confirmar-restauracion --confirmar-bd ruiz
```

---

## 6. Escalamiento Autónomo sin Reescribir Código

### Nivel A — Escalamiento vertical (1 servidor dedicado más potente)
- Aumentar `mem_limit` en `docker-compose.prod.yml`, subir `DB_MAX_CONNECTIONS=15` y ajustar `shared_buffers`/`work_mem` en el servicio `db`.
- No requiere cambios en aplicación ni migraciones.

### Nivel B — Alta concurrencia con Pooler propio (`--profile scale`)
1. Levanta **PgBouncer propio** incluido en `docker-compose.prod.yml`:
   ```bash
   docker compose -f docker-compose.prod.yml --profile tls --profile scale up -d --build
   ```
2. En `.env`, apunta las apps a PgBouncer en modo transacción y desactiva *prepared statements* en el pooler, manteniendo `DATABASE_URL_MIGRACIONES` directo a `db:5432`:
   ```env
   DATABASE_URL=postgres://ruiz_app:<clave>@pgbouncer:6432/ruiz
   DATABASE_URL_MIGRACIONES=postgres://ruiz:<clave>@db:5432/ruiz
   DB_PREPARE=false
   DB_MAX_CONNECTIONS=20
   ```

### Nivel C — Múltiples réplicas de `admin` / `portal` con almacenamiento propio (`docker-compose.scale.yml` + `--profile minio`)
1. Levanta **MinIO propio** (`--profile minio`, basado en la imagen endurecida `${MINIO_IMAGE:-cgr.dev/chainguard/minio:latest}` con descarga pública sin login tras el cierre de `minio/minio` en Docker Hub), crea un bucket privado `ruiz-docs` y configura en `.env`:
   ```env
   STORAGE_PROVIDER=s3
   STORAGE_ENCRYPT_AT_REST=true
   STORAGE_S3_ENDPOINT=http://minio:9000
   STORAGE_S3_REGION=us-east-1
   STORAGE_S3_BUCKET=ruiz-docs
   STORAGE_S3_ACCESS_KEY_ID=<usuario-minio-app>
   STORAGE_S3_SECRET_ACCESS_KEY=<clave-minio-app>
   ```
2. Arranca múltiples réplicas sin colisión de puertos usando el override **`docker-compose.scale.yml`** (elimina los `ports:` fijos en loopback de `admin`/`portal`, fuerza `DB_PREPARE=false` y enruta todo vía Caddy con `lb_policy least_conn` y healthchecks activos `/api/salud`):
   ```bash
   ADMIN_REPLICAS=2 PORTAL_REPLICAS=3 docker compose \
     -f docker-compose.prod.yml -f docker-compose.scale.yml \
     --profile tls --profile scale --profile minio up -d --build
   ```
3. Al conservar `STORAGE_ENCRYPT_AT_REST=true`, todos los archivos subidos a MinIO quedan cifrados `AES-256-GCM` (`RUIZDOC1`) y se entregan siempre descifrados y verificados con `SHA-256` a través de `/api/documentos/[token]`, sin exponer el puerto de MinIO a Internet.

---

## 7. Operación Día 2 y Respuesta ante Incidentes de Seguridad

| Escenario | Acción inmediata (< 5 minutos) |
|---|---|
| **Baja de personal o sospecha de cuenta comprometida** | En `/usuarios` → desactivar usuario. Como `cookieCache: false` consulta `perfiles_staff.activo` en cada petición, el acceso cae de inmediato. Revisar `/bitacora` por `usuarioId` e `ip`. |
| **Alerta anti-filtración en `/integridad`** (`alerta_exfiltracion`) | Abrir `/bitacora?accion=alerta_exfiltracion` para identificar usuario, categoría (`pii_expediente` o `exportacion_masiva`), ventana e IP; validar con Dirección y desactivar cuenta si no estaba autorizada. Si Finanzas requiere más margen en cierres de mes, calibra `ANTIFILTRACION_*` en `.env` (acotados en `env.ts`) sin recompilar. |
| **Rotación programada o de emergencia de `LLAVES_CIFRADO`** | 1) Añadir `,v2:<nueva_llave_32b>` al final de `LLAVES_CIFRADO`.<br>2) Reiniciar `admin` y `portal`.<br>3) Auditar con `pnpm privacidad:recifrar -- --dry-run` y aplicar con `pnpm privacidad:recifrar` (o `pnpm docs:recifrar` solo para `.storage`/MinIO; también corre en `/api/cron/mantenimiento`).<br>4) Confirmar `/integridad` 6/6 en verde y retirar `v1`. |
| **Fuga sospechada de `BETTER_AUTH_SECRET`** | Rotar `BETTER_AUTH_SECRET` y reiniciar `admin` + `portal` (invalida todas las sesiones activas al instante). |
| **Discrepancia o pago tardío en Quentli** | Revisar `/pagos?tab=revision` y `/integridad?tab=pasarela`; resolver de forma auditable (`resolverCobroRevision`). |
