# ADR-0001 · Arquitectura 100 % Autoalojada, Alertas Nativas y RPO de 24 h sin PITR (`D9`)

- **Fecha:** 29 de noviembre de 2026 (actualizado 7 de diciembre de 2026)
- **Estado:** Aceptada e implementada
- **Aprobador:** Dirección / Responsable del proyecto (`OTRU ASOCIADOS S.A. DE C.V.`)
- **Contexto:** La especificación original del proyecto contemplaba hospedaje administrado (Vercel, PostgreSQL gestionado con PITR, almacenamiento en nube externa y monitoreo SaaS tipo Sentry). Durante la consolidación de producción se decidió priorizar soberanía total de datos, control de costos y cero dependencia de terceros salvo la pasarela bancaria Quentli.

## Decisión

1. **Hospedaje 100 % autoalojado en servidor/VPS propio (`docker-compose.prod.yml` + `docker-compose.scale.yml`):**
   - Aplicaciones `apps/admin` y `apps/portal` en contenedores `node:24-bookworm-slim` (fijado por digest `@sha256:`) detrás de **Caddy 2** (`deploy/Caddyfile`, TLS automático, bloqueo externo `/api/cron/*`, limpieza de cabeceras IP).
   - Base de datos **PostgreSQL 17** autoalojada con rol de mínimo privilegio obligatorio `ruiz_app` (`scripts/hardening-roles-db.sql`), pooler propio **PgBouncer** (`--profile scale`) y almacenamiento cifrado en reposo `RUIZDOC1` en `.storage` local o **MinIO** propio (`--profile minio`).
   - Imágenes publicadas por digest desde CI (`.github/workflows/release.yml` → `ghcr.io`) para despliegue reproducible y *rollback* sin compilar en el servidor (`M-46`, `M-47`).

2. **Política de recuperación ante desastres (`D9` — sin PITR local):**
   - No se implementa archivado continuo WAL / PITR (`pgBackRest`/`WAL-G`) en esta etapa.
   - Se acepta formalmente un **RPO máximo de 24 horas** ante pérdida catastrófica del servidor principal.
   - Como contrapartida obligatoria:
     - `BACKUP_AUTO_EXPORT=true` permanece activo por defecto (`deploy/cron-runner.mjs` + `docker-compose.prod.yml`) generando cada madrugada el paquete cifrado `.ruizbackup.enc` en *streaming* (`F-22`, `F-25`).
     - `pnpm prod:check -- --estricto` falla si falta `BACKUP_EXPORT_PASSPHRASE` o si la exportación automática está desactivada (`F-23`).
     - La oficina/NAS extrae diariamente los `.ruizbackup.enc` en modo *pull* sin `--delete` (`deploy/sincronizar-respaldos-externos.sh`).
     - La restauración (`pnpm backup:restore`) exige confirmación explícita (`--confirmar-restauracion --confirmar-bd <bd>`, más `--confirmar-produccion` en producción), toma un respaldo de seguridad previo en `.backups/pre-restore/` y restaura mediante base temporal (`F-24`).

3. **Observabilidad y alertas sin SaaS externos (`F-26`, `M-50`):**
   - En lugar de Sentry, el sistema combina registros estructurados Pino sin PII con folios de error (`E-XXXXXX` / `digest`, `F-13`), alertas por correo SMTP propio (`packages/operaciones/src/infra/alertas.ts`, `ALERTA_EMAIL`) con enfriamiento en PostgreSQL (`limites_peticiones`), sonda *heartbeat* externa `GET /api/salud?profundo=1` (`HEARTBEAT_SECRET` opcional) y monitoreo de ocupación de disco al 80 %.

## Riesgos aceptados y mitigaciones

- **Pérdida máxima de hasta 24 h de transacciones si falla el disco principal sin réplica:** aceptado por escrito en [`docs/checklist-aprobacion-direccion.md`](../checklist-aprobacion-direccion.md); mitigado con RAID 1/10 en el servidor principal, copia diaria cifrada fuera del servidor y simulacro DR automatizado en pruebas (`packages/operaciones/test/respaldos-seguros-p8.test.ts`).
- **Custodia de llaves criptográficas:** sin `LLAVES_CIFRADO`, `LLAVE_HMAC` y `BACKUP_EXPORT_PASSPHRASE`, los datos y respaldos son irrecuperables; mitigado con el protocolo *Doble Sobre* (bóveda digital + copia física sellada).
