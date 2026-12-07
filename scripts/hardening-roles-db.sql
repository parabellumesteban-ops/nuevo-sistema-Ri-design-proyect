-- =============================================================================
-- Endurecimiento de privilegios PostgreSQL para producción (Principio de mínimo privilegio)
-- =============================================================================
-- Propósito:
--   Separar el rol propietario/migrador (`ruiz_migrator`, usado en CI/despliegues
--   para `drizzle-kit migrate`) del rol de runtime de la aplicación (`ruiz_app`,
--   usado en `DATABASE_URL` por `@ruiz/portal` y `@ruiz/admin`).
--
-- Beneficio de seguridad:
--   Si las credenciales de runtime (`ruiz_app`) se filtran, el atacante NO puede
--   ejecutar `ALTER TABLE`, `DROP TRIGGER`, `TRUNCATE` ni `DELETE` sobre tablas
--   financieras/auditoría protegidas por triggers (`audit_log`, `consentimientos`,
--   `pagos`, `aplicaciones_pago`).
--
-- Uso en producción (ejecutar como superusuario o `ruiz_migrator`):
--   psql "$DATABASE_URL_MIGRACIONES" -v app_pass='CLAVE_FUERTE_DE_GESTOR' [-v migrator_role='ruiz_migrator'] -f scripts/hardening-roles-db.sql
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ruiz_app') THEN
    CREATE ROLE ruiz_app LOGIN;
  END IF;
END
$$;

\if :{?app_pass}
ALTER ROLE ruiz_app WITH LOGIN PASSWORD :'app_pass';
\endif

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
DO $$
BEGIN
  EXECUTE format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC, ruiz_app', current_database());
END
$$;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ruiz_app;
GRANT USAGE ON SCHEMA public TO ruiz_app;

-- Permisos operativos por defecto para tablas y secuencias (sin DDL/TRUNCATE y sin DELETE global).
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ruiz_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ruiz_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO ruiz_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ruiz_app;
\if :{?migrator_role}
ALTER DEFAULT PRIVILEGES FOR ROLE :migrator_role IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO ruiz_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :migrator_role IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ruiz_app;
\endif

-- Permitir DELETE únicamente en tablas operativas donde Better Auth/flujos eliminan filas transitorias.
GRANT DELETE ON TABLE
  limites_peticiones,
  sesiones,
  verificaciones,
  beneficiarios,
  cuentas,
  dos_factores
TO ruiz_app;

-- Habilitar lectura del esquema de migraciones Drizzle para permitir pg_dump bajo ruiz_app.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'drizzle') THEN
    GRANT USAGE ON SCHEMA drizzle TO ruiz_app;
    GRANT SELECT ON ALL TABLES IN SCHEMA drizzle TO ruiz_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA drizzle TO ruiz_app;
  END IF;
END
$$;

-- Tablas de bitácora y consentimientos LFPDPPP: solo lectura e inserción.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_log, consentimientos FROM ruiz_app;

COMMIT;
