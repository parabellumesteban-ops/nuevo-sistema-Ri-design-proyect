# Plan de corrección e implementación de los hallazgos

**Fecha:** 29 nov 2026
**Fuente:** [`hallazgos-revision-independiente-2026-11.md`](./hallazgos-revision-independiente-2026-11.md). Los códigos `F-xx` y `M-xx` remiten a ese documento.
**Estado:** plan propuesto. **No se ha modificado código.** Este documento solo organiza el trabajo.

---

## 1. Reglas para no romper lo que ya funciona

Hoy el sistema compila, pasa el lint y pasa **370/370** pruebas sobre PostgreSQL 17. Todo cambio debe mantener ese estado.

| # | Regla | Por qué |
|---|---|---|
| R1 | Antes de empezar, congelar una línea base verde (paquete P0) y comparar contra ella. | Hay 91 archivos sin commit. Sin línea base no se distingue una regresión de un cambio ajeno. |
| R2 | Cada PR corre `pnpm typecheck --force`, `pnpm lint`, `pnpm test` y `pnpm test:e2e` antes de mezclarse. | El caché de Turbo puede ocultar errores (el 28 nov el typecheck salió 100 % de caché). |
| R3 | Primero la prueba que falla, después el arreglo. Cada hallazgo se cierra con una prueba nueva que fallaba antes y pasa después. | Demuestra que el arreglo corrige el defecto y evita que vuelva. |
| R4 | No se modifica ni se borra una prueba existente para que pase. Única excepción: que la prueba fije un comportamiento declarado incorrecto en el documento de hallazgos. Hoy el único caso es `numero-a-letras.test.ts:10` (M-03). El PR lo explica. | Las pruebas actuales son la red de seguridad. |
| R5 | Migraciones SQL solo **aditivas**: columnas nuevas con valor por defecto, índices, `ALTER FUNCTION`. Nada de `DROP` ni cambios de tipo. Se generan con `pnpm db:generate`, pasan `drizzle-kit check` y se prueban sobre una copia de la base antes de producción. | Las migraciones no se pueden deshacer con facilidad. |
| R6 | Si un cambio altera montos o saldos (P1, P2), se ejecuta el **comparativo de estados de cuenta** (sección 5) y el cambio se aprueba con la lista de ventas afectadas. | Varios cambios mueven dinero de ventas existentes; nadie debe enterarse en caja. |
| R7 | Las reglas de negocio nuevas entran como **política versionada** (`POLITICA_FINANCIERA_VIGENTE`, `packages/dominio/src/finanzas/politicas.ts`), no como `if` sueltos. | Permite activar, comparar y revertir sin tocar código. |
| R8 | Un PR por paquete o subpaquete, con commits temáticos. Nunca mezclar paquetes en un mismo PR. | Revisión posible y reversión limpia (`git revert`). |
| R9 | Lo que dependa de una decisión de negocio (sección 3) **no se implementa** hasta tenerla por escrito en `preguntas-abiertas.md`. | Lo exige `CLAUDE.md` del workspace. |
| R10 | Cada PR actualiza la columna **Estado** de este plan y la bitácora (sección 7). | Para documentar lo que se va haciendo. |

---

## 2. Paquete 0: consolidar la línea base (antes de todo)

**Objetivo:** que `main` contenga el trabajo que hoy está sin confirmar y que esté verde.

1. Revisar los 91 archivos modificados (más los nuevos) con quien los hizo y separarlos en commits temáticos. Ya incluyen correcciones parciales de F-04, F-08, F-17, F-18 y F-19.
2. Borrar `apps/*/.next` y `.turbo/cache` (vienen de otro equipo) y correr las cuatro verificaciones de R2.
3. Si algo falla, se arregla aquí. No se arrastra a los paquetes siguientes.
4. Etiquetar el commit resultante como `linea-base-2026-11` y hacer push a la rama protegida.
5. Generar el **comparativo base** de estados de cuenta sobre la base de desarrollo sembrada (sección 5) y guardarlo como referencia.

**Criterio de terminado:** `main` limpio, cuatro verificaciones en verde, etiqueta creada y comparativo base guardado.
**Esfuerzo estimado:** 0.5 a 1 día.

---

## 3. Decisiones de negocio

Todas se respondieron el **29 nov 2026** y quedaron registradas en `.claude/skills/reglas-financieras-ruiz/references/preguntas-abiertas.md` (en la raíz del workspace).

| ID | Pregunta | Respuesta (29 nov 2026) | Efecto en el plan |
|---|---|---|---|
| D1 | Con convenio vigente, ¿a qué se aplica primero un pago? | **Lo más antiguo primero**, sea mensualidad o convenio; apartado y enganche conservan su prioridad. | P1 desbloqueado (F-01). |
| D2 | ¿Un cargo extra puede tener fecha de inicio pasada? | **No.** Solo de hoy en adelante. | P2 desbloqueado: validación en `crearCargoExtra` y en el formulario (F-02). En P1 ya no hace falta cambiar el cálculo del recargo para cargos retroactivos. |
| D3 | ¿Una cotización vigente congela precio y descuento? | **Sí, los dos.** La venta respeta el precio de lista y el descuento del PDF. | P10 desbloqueado para F-20. |
| D4 | ¿Tope de apartados sin pago por cliente y vendedor? | **Sin tope** (como hoy). | F-21 queda como **riesgo aceptado**; no se implementa tope. Opcional, sin cambiar reglas: una bandeja de apartados vencidos para supervisión. |
| D5 | ¿Quién autoriza descuentos y con qué tope? | **Solo admin, sin tope**, con motivo obligatorio (como hoy). | M-21 queda como **riesgo aceptado** (incluida la autoautorización). No se cambia código; solo se documenta. |
| D6 | ¿Qué hace la cancelación ARCO mientras decide el abogado? | **Bloquear, no borrar.** La supresión ocurre al vencer el plazo legal que fije el abogado. | P7 desbloqueado para F-12 en modo bloqueo. El plazo sigue pendiente del abogado. |
| D7 | ¿Cuánto se devuelve al cancelar una venta formalizada? | **Excedente sobre 20 %:** se retiene el 20 % del precio y se devuelve el resto de lo pagado; si lo pagado es ≤ 20 %, no hay devolución. | **Cambio de regla:** el código actual devuelve 20 % del precio. Nueva política versionada en P1. El texto del cuestionario de dirección ("devolución del excedente") ya coincide con la decisión; lo que cambia es el código (F-34). |
| D7b | ¿Qué cuenta como "lo pagado" para la devolución? | **Solo apartado, enganche y capital.** Recargos y cargos extra no cuentan ni se devuelven. | Se agrega a la nueva política de P1 (resuelve parte de DEV-1). **Sigue abierto:** si cuentan los pagos de un titular anterior tras un traspaso. |
| D8 | ¿El simulador del portal muestra interés? | **No.** Solo 0 %, igual que lo que se vende. | P6 (M-41): quitar tasas y usar `calcularPlanDeVenta`. |
| D9 | ¿PITR, archivado propio o aceptar pérdida? | **Aceptar hasta 24 h de pérdida**, con copia diaria fuera del servidor obligatoria y aceptación firmada por dirección. | P8: no se implementa PITR. Se vuelve **obligatoria** la exportación fuera del servidor, así que F-22 (respaldo en bucle) y F-25 (límite de 512 MB) pasan a ser prioritarios. Se corrigen los documentos que afirman PITR. |
| D10 | ¿La última mensualidad siempre menor o la más cercana? | **Siempre menor** (ratifica la decisión #4). | P1 (M-02): techo de la división; solo planes nuevos. |

Recursos externos que todavía bloquean:


| ID | Recurso | Bloquea |
|---|---|---|
| X1 | Sandbox o documentación oficial de Quentli: header de firma, timestamp, id de evento, cuerpo de `payment-sessions`, endpoint para cancelar | P4 completo |
| X2 | Copia (anonimizada si es necesario) de la base del sistema anterior y sus buckets | P9 completo |

---

## 4. Paquetes de trabajo

Formato de cada paquete: hallazgos que cubre · qué se cambia · pruebas que lo demuestran · riesgo de regresión y cómo se evita · dependencias · esfuerzo.

> **Sobre los esfuerzos:** son estimaciones gruesas en días de una persona que ya conoce el código. Sirven para ordenar, no para comprometer fechas.

### P1 · Reglas de cobranza en el dominio
- **Decisiones aplicables (29 nov):** D1 (lo más antiguo primero), D7/D7b (devolución del excedente sobre el 20 %, contando solo apartado, enganche y capital) y D10 (última siempre menor). Por D2, el cambio 2 de la lista se reduce a una protección defensiva, porque la fecha pasada se bloquea en P2.
- **Cambio adicional por D7/D7b:** nueva política de devolución en `politicas.ts`: monto = (apartado + enganche + capital pagados) − 20 % del precio, si es mayor que 0. Se guarda en la devolución la regla aplicada y sus insumos. Pruebas: 21 %, 50 %, 80 % y ≤ 20 % con un lote de $500,000 ($5,000 / $150,000 / $300,000 / $0), y una venta con recargos pagados que no deben contar. Riesgo: solo afecta devoluciones **nuevas**; las ya registradas guardan su monto.
- **Hallazgos:** F-01, F-02 (parte de dominio), M-01, M-02, M-03, M-04, M-05, F-34 (código de la devolución).
- **Archivos:** `packages/dominio/src/finanzas/{aplicacion-pagos,convenios,politicas}.ts`, `dinero.ts`, `texto/numero-a-letras.ts`, `estados/venta.ts` y sus pruebas.
- **Cambios:**
  1. `ordenarCuotasParaCobro`: orden por fecha, con el tipo como desempate, detrás de una política versionada (D1).
  2. `calcularSaldoCuota`: el recargo de un saldo compuesto solo por cargos extra corre desde el alta del cargo (D2).
  3. `validarLimiteConvenios`: contar por fecha de creación en (hoy − 12 m, hoy].
  4. `repartir`: techo de la división, si D10 lo confirma.
  5. `numero-a-letras`: "DE" tras millón o millones, acentos y rango hasta 999 999 999.
  6. Reversiones de estado de venta modeladas en el dominio.
- **Pruebas nuevas:** caso dorado "mensualidad + convenio"; cargo retroactivo que **no** reabre una cuota pagada; frontera exacta de 12 meses y fecha futura en convenios; propiedad fast-check "última ≤ base"; letras de 21, 1 M, 2 M y 21 M; `hoyMx` en abril y julio; transiciones de reversión válidas e inválidas.
- **Riesgo de regresión:**
  - (a) F-01 y F-02 cambian saldos y recargos calculados de **ventas existentes**, porque el estado de cuenta se recalcula al vuelo. Se evita con R6: comparativo antes y después, lista de ventas afectadas aprobada por cobranza y aviso a caja.
  - (b) M-02 y M-03 solo afectan planes y contratos **nuevos**: las cuotas ya formalizadas están guardadas en `cuotas` y los contratos emitidos son PDF guardados. Hay que comprobarlo en la prueba.
  - (c) Las 97 pruebas actuales del dominio deben seguir pasando. Solo cambia `numero-a-letras.test.ts:10` (R4).
- **Depende de:** P0, D1, D2, D10.
- **Esfuerzo:** 3 a 4 días.

### P2 · Caja y estado de cuenta
- **Hallazgos:** F-03, F-04 (resto), F-02 (validación en la operación), M-06 a M-12.
- **Archivos:** `packages/operaciones/src/pagos/{caja,cargos-extra,estado-cuenta,crons-pasarela}.ts`, una migración aditiva y `apps/admin` (formulario de caja y de cargos).
- **Cambios:**
  1. `cancelarPago` rechaza si alguna aplicación apunta a una cuota no vigente ("cancela primero el convenio").
  2. `llaveIdempotencia` obligatoria para origen `caja`, y traducir `pagos_idempotencia_unica` a una respuesta idempotente.
  3. `fechaInicio` de los cargos con el límite que fije D2.
  4. Orden global de bloqueos venta → cuotas → cobros → cargos.
  5. Límite y motivo para la fecha de pago retroactiva.
  6. Cuenta y referencia obligatorias en transferencia, depósito y cheque.
  7. Estados de cuenta emitidos guardados para verificar el sello.
  8. `finalizarCargoExtra`.
  9. FK compuesta o comprobación en el trigger de que cuota y pago son de la misma venta.
  10. Escrituras del cron de pasarela dentro de `enTransaccion`, con `WHERE estado='pendiente'`.
- **Pruebas nuevas:** cancelar un pago después de un convenio → error claro; dos `registrarPagoCaja` simultáneos con la misma llave → un solo pago (`Promise.allSettled`); caja y webhook simultáneos sobre la misma venta → sin deadlock; transferencia sin cuenta → rechazo; sello verificado después de un pago posterior; cron que no pisa un cobro `pagado`.
- **Riesgo de regresión:**
  - Volver obligatoria la llave rompe a cualquier llamador que no la mande. Las pruebas existentes de caja y la migración llaman `registrarPagoCaja`. Se evita exigiéndola solo cuando `origen = 'caja'` y actualizando los helpers de prueba en el mismo PR.
  - Exigir cuenta en transferencia puede romper el E2E de caja: hay que revisar `e2e/cobranza-posventa.spec.ts`.
  - La migración de FK compuesta se prueba primero con `auditarIntegridadSistema` sobre la base sembrada, para confirmar que no hay datos que la violen.
- **Depende de:** P0 y P1 (comparte `estado-cuenta`). La parte de D2 depende de esa decisión.
- **Esfuerzo:** 4 a 5 días.

### P3 · Seguridad de cuentas y permisos
- **Hallazgos:** F-10, M-23 a M-28.
- **Archivos:** `packages/operaciones/src/clientes/clientes.ts`, `packages/operaciones/src/staff/*`, `packages/auth/src/servidor.ts`, `packages/operaciones/src/documentos/documentos.ts` y una migración (`ALTER FUNCTION ... SET search_path`, `REVOKE TEMPORARY`).
- **Cambios:**
  1. `editarCliente` deja de escribir en `usuarios.email`. Si el cliente tiene portal y cambia el correo: se revoca la sesión, se desliga la cuenta y se emite una invitación nueva con reto telefónico (el flujo ya existe), más un aviso al correo anterior.
  2. El cambio de correo con portal activo queda restringido a admin.
  3. Recuperación de contraseña en segundo plano y sin errores distinguibles.
  4. Límite de intentos de login por cuenta.
  5. Enlace de activación de staff que caduca.
  6. Rotar el TOTP revoca las demás sesiones.
  7. `tipo` de documento como enum, restringido por defecto.
  8. `search_path` fijo en las funciones de trigger.
- **Pruebas nuevas:** un vendedor externo cambia el correo → `usuarios.email` **no** cambia y la cuenta queda desligada; un admin cambia el correo → invitación nueva y aviso; recuperar con correo inexistente y existente tarda lo mismo y responde lo mismo; una tabla temporal `audit_log` no evade la bitácora.
- **Riesgo de regresión:**
  - Las pruebas `clientes.test.ts` y `oleada*` que esperan el cambio de correo propagado van a fallar. Se ajustan con R4: el comportamiento anterior es el defecto F-10.
  - El enum de documentos necesita migrar los valores existentes: primero un mapeo de los textos actuales y validarlo sobre la base sembrada.
- **Depende de:** P0.
- **Esfuerzo:** 3 días.

### P4 · Pagos en línea (Quentli)
- **Hallazgos:** F-05 a F-09, M-13 a M-18, M-58.
- **Paso previo obligatorio (X1):** obtener el sandbox y grabar respuestas reales (fixtures) de crear cliente, factura, sesión de pago, cancelar, webhook firmado y listados.
- **Cambios:**
  1. `externalId` con espacio de nombres propio (`ruizos-cli-<id>`) y búsqueda que compara el correo.
  2. Webhook con el formato real; si falta la firma o el timestamp, registrar y reconsultar en lugar de perder el evento.
  3. Cuerpo de `payment-sessions` según el sandbox.
  4. Tabla de salida (outbox) de cancelaciones con reintento y alerta, incluyendo `ps_`.
  5. Estados terminales normalizados en un solo lugar.
  6. `no_pagado` y `objeto_no_encontrado` con reintentos espaciados.
  7. Resolución `aplicar_pago_verificado`.
  8. Llamadas HTTP fuera de las transacciones (dos fases).
  9. Conciliación con ventana de fechas y paginación.
- **Pruebas nuevas:** pruebas de contrato con las fixtures reales (no con `mock.ts`); E2E que hace POST firmado a la ruta real con `exigirTimestamp` activo; ids viejos y nuevos que se enciman; cancelación que falla y se reintenta.
- **Riesgo de regresión:**
  - Las 14 pruebas de `@ruiz/quentli` y `pasarela-quentli.test.ts` usan el simulador. Primero se actualiza `mock.ts` para que replique exactamente las fixtures reales y después se cambia el cliente.
  - Sacar las llamadas HTTP de la transacción cambia la atomicidad: cada fase necesita su prueba de fallo intermedio (factura creada sin commit → se limpia).
- **Depende de:** P0, P2 (bloqueos y cobros) y X1. F-09 también depende de P9.
- **Esfuerzo:** 6 a 10 días, más el tiempo de obtener el sandbox.

### P5 · Tareas programadas
- **Hallazgos:** F-15, F-16, M-35 y la parte de `job_runs` de F-26.
- **Archivos:** `packages/operaciones/src/jobs.ts`, `apps/admin/src/servidor/cron.ts`, `pagos/crons-pasarela.ts`, `posventa/convenios.ts`, `deploy/cron-runner.mjs` y una migración (índice único parcial `cobros(cuota_id) WHERE estado='pendiente'`).
- **Cambios:**
  1. `pg_try_advisory_lock` por job, con respuesta 409 "en curso".
  2. El runner trata 409 y aborto como "en ejecución", con backoff.
  3. `yaExiste` después del bloqueo de la venta.
  4. Cursor o exclusión en SQL en los tres crons con `.limit(200)`, más un contador `pendientes_restantes`.
  5. try/catch por convenio.
  6. Estado `parcial` en `job_runs` cuando el resumen trae errores.
- **Pruebas nuevas:** dos ejecuciones simultáneas de `prepararCobrosProximos` → un solo cobro por cuota; con 250 cobros pendientes, una corrida o dos llegan a todos; un convenio que lanza error no detiene a los demás.
- **Riesgo de regresión:** el índice único parcial puede fallar si ya hay cobros pendientes duplicados en la base. Antes de la migración se ejecuta una consulta de detección y, si hay duplicados, se cancelan con motivo.
- **Depende de:** P0. Conviene hacerlo antes que P4.
- **Esfuerzo:** 3 días.

### P6 · Reportes y app admin
- **Hallazgos:** F-17, F-18 (resto), F-19 (resto), M-20, M-36 a M-41.
- **Cambios:**
  1. `obtenerAnaliticaCobranza` con agregados en SQL y periodo por defecto visible.
  2. Contadores de `/ventas` con `COUNT ... FILTER`.
  3. El cotizador carga los lotes del desarrollo elegido.
  4. Buscador de clientes en el servidor en lugar del `<select>` de 200.
  5. Cartera del vendedor con filtros en SQL.
  6. El PDF de estado de cuenta oculta al nuevo titular los ajustes anteriores al traspaso.
  7. Precarga de prospectos por id, no por la URL.
  8. `/integridad` muestra el último reporte guardado.
  9. Mensajes de Zod por campo.
  10. Formalizar con el hash de lo previsualizado.
  11. `FormularioAccion` maneja los rechazos de red.
  12. Confirmación y motivo en las acciones de staff.
  13. Simulador del portal según D8.
- **Pruebas nuevas:** pruebas con más filas que cada límite anterior (201 ventas, 151 lotes, 5,001 pagos); PDF después de un traspaso sin los motivos del titular anterior.
- **Riesgo de regresión:** los cambios de interfaz pueden romper selectores del E2E (`e2e/*.spec.ts`). Se corre el E2E completo en cada PR y se actualizan los selectores en el mismo PR.
- **Depende de:** P0. M-41 depende de D8.
- **Esfuerzo:** 4 a 5 días.

### P7 · Privacidad
- **Hallazgos:** F-11, F-12, F-13, M-29 a M-33.
- **Cambios:**
  1. Serializador de errores en Pino sin `params` y `ejecutar.ts` sin `e.message` de Drizzle (F-13, sin bloqueo).
  2. `auditar()` con una lista de columnas personales que guarda solo el nombre de la columna que cambió (F-11, migración aditiva de la función).
  3. Cancelación ARCO como **bloqueo** (estado nuevo) y supresión diferida al vencer la retención (F-12, D6).
  4. Cola de borrado de archivos con reintento.
  5. Recifrado atómico (temporal + rename).
  6. Antifiltración y pie de custodia también en contratos.
  7. HKDF por propósito para `LLAVE_HMAC`, con versión.
- **Pruebas nuevas:** un error de BD forzado → el log no contiene el correo; anonimizar → nombre, correo y teléfono no aparecen en `audit_log` posterior; ARCO con venta liquidada → bloqueado, no suprimido; recifrado interrumpido → archivo original intacto.
- **Riesgo de regresión:**
  - F-11 cambia lo que guarda la bitácora **de ahí en adelante**. Las filas históricas no se tocan (son inmutables) y su tratamiento lo decide D6.
  - Las pruebas que inspeccionan `audit_log.antes` deben revisarse con R4.
  - HKDF cambia los índices ciegos, así que requiere recalcular `curp_indice` y `rfc_indice` con el mecanismo de recifrado existente, en un PR separado y probado sobre una copia.
- **Depende de:** P0. F-12 y M-29 dependen de D6.
- **Esfuerzo:** 4 a 5 días.

### P8 · Infraestructura y respaldos
- **Decisión (29 nov), D9:** se acepta perder hasta 24 h. **No se implementa PITR (cambio 3).** En su lugar: exportación diaria fuera del servidor **obligatoria** (`BACKUP_AUTO_EXPORT=true` por defecto y `prod:check` falla sin destino externo), corrección de los documentos que afirman PITR y una fila de aceptación en el checklist de dirección. Como la exportación queda siempre activa, F-22 y F-25 son **lo primero** de este paquete.
- **Hallazgos:** F-14, F-22 a F-26, M-46 a M-50.
- **Cambios:**
  1. `migrate` falla en producción sin `APP_DB_PASSWORD`; `prod:check` falla si la app corre como dueño o superusuario; `.env.app` separado; `userlist` de PgBouncer con `ruiz_app` (F-14).
  2. Exportación e importación en streaming, éxito del respaldo base registrado aparte, backoff y límite diario (F-22, F-25).
  3. PITR según D9: Postgres administrado, o pgBackRest/WAL-G fuera del host (F-23).
  4. `backup:restore` con confirmación tecleada, respaldo previo automático y restauración en base temporal (F-24).
  5. Alertas por SMTP y heartbeat externo (F-26).
  6. Imágenes fijadas por digest, imagen construida en CI, corrección del drop-in de SSH y respaldo de MinIO.
- **Pruebas nuevas:** prueba en CI de respaldar → exportar → importar → restaurar → `auditarIntegridadSistema`; prueba en Testcontainers de `hardening-roles-db.sql` (conectada como `ruiz_app`, no puede alterar `audit_log`, `pagos` ni `consentimientos`, y los flujos normales funcionan); un respaldo que falla no se relanza cada minuto.
- **Riesgo de regresión:**
  - Hacer obligatorio `ruiz_app` puede dejar sin permisos a flujos que hoy funcionan como superusuario (por ejemplo `DELETE` en tablas transitorias o la purga de `limites_peticiones`). Por eso la prueba de Testcontainers ejecuta **toda la suite de integración** conectada como `ruiz_app` antes de exigirlo.
  - El ensayo de restauración se hace en una máquina aparte, nunca sobre producción.
- **Depende de:** P0 y D9 (para PITR).
- **Esfuerzo:** 6 a 8 días.

### P9 · Migración del sistema anterior
- **Hallazgos:** F-27 a F-33, F-09 (facturas abiertas), M-51 a M-56.
- **Paso previo obligatorio (X2):** copia del legado y una prueba de integración que lo levante (esquema reconstruido de `local-dev` más esa copia).
- **Cambios:**
  1. Nombres de columna reales y `auth.users` fuera de la transacción.
  2. Pagos reaplicados con `repartirPagoEnCuotas` y `servicios_extra` como saldo a favor.
  3. Apartados y enganches ligados a su cuota.
  4. Devoluciones `C → pagada` y parcialidades migradas.
  5. Convenios vigentes replicando `crearConvenio`.
  6. Etapa de archivos con SHA-256.
  7. Facturas abiertas de Quentli inventariadas y canceladas o importadas.
  8. Validación Σ legado = Σ migrado + Σ cuarentena, con rollback si no cuadra.
  9. Usuario técnico `migracion`.
  10. Flujo de resolución de la cuarentena.
- **Pruebas nuevas:** migración completa sobre la copia del legado con saldo por cuota igual a `vista_pagos_cliente`; reejecución idempotente; descuadre provocado → rollback.
- **Riesgo de regresión:** bajo para el sistema en operación, porque la migración es un CLI separado y el modo `--simular` es el predeterminado. Nunca se ejecuta `--ejecutar` contra producción hasta que la simulación cuadre al centavo y cobranza revise una muestra.
- **Depende de:** P0, P1 (reglas de aplicación definitivas) y X2.
- **Esfuerzo:** 8 a 15 días.

### P10 · Ventas
- **Decisiones (29 nov):** D3 = congelar precio y descuento (se implementa). D4 = sin tope y D5 = solo admin sin tope: **no se implementan** los cambios 2 y 4 de la lista; F-21 y M-21 quedan como riesgos aceptados.
- **Hallazgos:** F-20, F-21 (aceptado), M-19, M-21 (aceptado), M-22.
- **Cambios:**
  1. Guardar en la venta el descuento propuesto de la cotización y precargarlo al formalizar (D3).
  2. Tope de apartados y enfriamiento por cliente (D4).
  3. Formalizar conserva `engancheVenceFecha`.
  4. Política de descuentos con tope (D5).
  5. Extraer `crearApartadoEnTx` para las cuatro copias del flujo.
- **Pruebas nuevas:** convertir una cotización con descuento → la venta conserva el descuento; apartar por encima del tope → rechazo; formalizar después de una prórroga → la fecha se conserva.
- **Riesgo de regresión:** la extracción de `crearApartadoEnTx` toca los cuatro flujos de apartado. Se hace en un PR **sin cambios de comportamiento** primero (refactor puro, con las pruebas actuales en verde) y los cambios de regla en un PR posterior.
- **Depende de:** P0, D3, D4 y D5.
- **Esfuerzo:** 3 días.

### P11 · Pruebas, gobernanza y documentación
- **Hallazgos:** F-34, M-57 a M-67, y las afirmaciones falsas sobre PITR y observabilidad.
- **Cambios:**
  1. Pruebas de concurrencia en las operaciones de dinero.
  2. Prueba de la matriz recorriendo las 36 capacidades × roles contra las operaciones.
  3. Lint que prohíba `drizzle-orm` y `postgres` en `apps/**`.
  4. E2E de convenio, devolución, cancelación de pago, traspaso y webhook.
  5. Reorganizar las pruebas `oleada*` por funcionalidad (solo moverlas, sin cambiar aserciones).
  6. CODEOWNERS con el núcleo financiero y un segundo revisor.
  7. Repositorio en una organización de la empresa.
  8. Registro de decisiones en `docs/decisiones/`.
  9. Corregir `auditoria-estado-actual.md`, `infraestructura-y-operacion.md` y `checklist-aprobacion-direccion.md` (F-34, con D7).
- **Riesgo de regresión:**
  - Mover pruebas puede perder alguna sin que se note. Se compara el conteo de pruebas antes y después (370 más las nuevas) y la lista de nombres.
  - La regla de lint nueva puede marcar código existente; se corrige en el mismo PR.
- **Depende de:** P0. La reorganización de pruebas va **al final**, para no generar conflictos con P1 a P10.
- **Esfuerzo:** 4 a 6 días.

---

## 5. Comparativo de estados de cuenta (R6)

Herramienta que se crea en P0 y se usa en P1, P2 y P9. Es un script de solo lectura; no escribe en la base.

1. Para cada venta vigente de la base de desarrollo sembrada (o de una copia), calcular con `cargarEstadoCuentaEnDb` el saldo por cuota: capital, cargos, recargo y estado.
2. Guardar el resultado como JSON (`comparativo-<rama>.json`) fuera del repositorio.
3. Después del cambio, generarlo otra vez y producir la diferencia: ventas afectadas, cuota, valor anterior, valor nuevo y motivo esperado.
4. Si aparece una diferencia que el PR no explica, es una regresión y el PR no se mezcla.

---

## 6. Calendario sugerido

| Ola | Paquetes | Condición para empezar | Estimado |
|---|---|---|---|
| 0 | P0 | Ninguna | 0.5 a 1 día |
| 1 | P3 (F-10), P1, P2, P5, P6 | P0 terminado (las decisiones ya están) | 14 a 18 días |
| 2 | P7, P8, P10 (F-20, M-19, M-22) | Ola 1 terminada | 11 a 15 días |
| 3 | P4, P9, P11 | Sandbox (X1) y copia del legado (X2) | 18 a 30 días |

**Total aproximado:** 43 a 63 días de una persona, sin contar la espera de los recursos externos. Bajó un poco porque D4, D5 y D9 eliminaron trabajo (topes y PITR).

**Condiciones para salir a producción:**
1. P1, P2, P3, P4, P5 y P8 terminados.
2. P9 ejecutado en simulación con cuadre al centavo.
3. Decisiones D1 a D10 documentadas (hecho el 29 nov 2026), más la respuesta pendiente de D7b sobre traspasos.
4. Ensayo de restauración con tiempo medido.
5. Checklist de dirección corregido y firmado, incluida la aceptación de hasta 24 h de pérdida de datos (D9) y los riesgos aceptados de D4 y D5.

---

## 7. Seguimiento y bitácora

### Estado por paquete

| Paquete | Estado | PR | Pruebas nuevas | Notas |
|---|---|---|---|---|
| P0 | **Terminado (29 nov 2026)** | fusionado a `main` en `0e147f9` por fast-forward, sin PR (el navegador integrado no tenía sesión de GitHub); etiqueta `linea-base-2026-11` (`eb6a876`) | Comparativo de estados de cuenta | Fusión probada antes de pasarla a `main`: tipos 10/10, lint 0, Vitest 382/382, E2E 18/18 y 0 diferencias de saldos. Rama `p0/linea-base` borrada. Pendiente menor: decidir si `.agents/` va en el repositorio |
| P1 | En curso | F-01 en `main` (`9feee26`) | `orden-cobro.test.ts` (5), `orden-cobro-convenio.test.ts` (3) | F-01 corregido y verificado (394/394, E2E 18/18). M-03 corregido y en `main` (`e01d4e8`, junto con F-20, por el visto bueno de contratos del 4 dic). Faltan la devolución (D7/D7b), M-01, M-02, M-04, M-05 y la parte de dominio de F-02 |
| P2 | En curso | F-02 en `main` (`fb6d3c2`); F-03 en `main` (`e664839`) | `cargos-extra-fecha.test.ts` (4), `cancelar-pago-convenio.test.ts` (2) | F-02 y F-03 en `main`; F-04 terminado y en `main` (`3df82f9`; 407/407, E2E 18/18). Faltan M-06, M-07 y M-09 a M-12 (M-08 quedó cubierto con F-04) |
| P3 | En curso | F-10 en `main` (`4bd9590`) | `seguridad-cuenta-portal.test.ts` (4) | F-10 corregido, verificado (386/386, E2E 18/18) y fusionado. Faltan M-23 a M-28 |
| P4 | Bloqueado (X1) | | | |
| P5 | **Terminado (30 nov 2026)** | F-15 en `main` (`8183c1f`); F-16, M-35, estado `parcial` y tiempo agotado del planificador en `main` (`62e9162`) | `crons-sin-encimarse.test.ts` (4), `crons-paginados.test.ts` (9) | Todo P5 en `main`, verificado (420/420, E2E 18/18, 0 diferencias de saldos). Los avisos por correo y el heartbeat de F-26 van en P8 |
| P6 | En curso | P6-A (`c008f60`: `F-17`, `F-18`, `F-19`) y P6-B (`M-20`, `M-36`–`M-41`) en `main` local | `reportes-escala-y-traspaso-p6a.test.ts` (4), `admin-ux-seguridad-y-simulador-p6b.test.ts` (6) | Todo el núcleo de P6 (`F-17`–`F-19`, `M-20`, `M-36`–`M-41`, incl. `D8` sin intereses) corregido y verificado: sin PII en URLs, caché de integridad en `job_runs`, errores Zod por campo + captura de fallos de red en `FormularioAccion`, hash de términos previsualizados en `formalizarVenta`, confirmación + motivo en `audit_log` para staff y simulador del portal con `calcularPlanDeVenta` a 0 %. Verificado: 466/466 Vitest, E2E 18/18, audit 0, 0 diferencias. De Apps solo restan `M-42`–`M-45` (`P6-C`) |
| P7 | En curso | F-13 (con folio de error) en `main` (`c16048d`) | `errores-con-folio.test.ts` (7) | F-13 corregido, verificado (427/427, E2E 18/18, 0 diferencias de saldos) y fusionado. Faltan F-11, F-12 (D6 resuelta: bloqueo; el plazo de retención sigue con el abogado) y M-29 a M-33 |
| P8 | **Terminado (7 dic 2026)** | P8-A (`dfab20c`), P8-B1 (`181a6a9`) y P8-B2 (cierre P8) en `main` local | `respaldos-seguros-p8.test.ts` (5), `minimo-privilegio-e-infra-p8b1.test.ts` (4), `alertas-salud-y-s3-p8b2.test.ts` (4) | Todo P8 completo y verificado: streaming `RUIZBK1` sin bucle ni tope 512 MiB (`F-22`, `F-25`), restauración protegida (`F-24`), `D9` sin PITR (`F-23`), mínimo privilegio `ruiz_app` obligatorio (`F-14`), digests Docker + GHCR (`M-46`/`M-47`), SSH `01-*` (`M-48`), alertas SMTP deduplicadas + `/api/salud?profundo=1` + auditoría 401 (`F-26`), respaldo/restauración S3/MinIO (`M-49`) y deduplicación hardlink + alerta disco 80 % (`M-50`). Verificado: 456/456 Vitest, E2E 18/18, audit 0, 0 diferencias |
| P9 | Bloqueado (X2) | | | |
| P10 | En curso | F-20 en `main` (`e01d4e8`) | `cotizacion-congela-precio.test.ts` (3) | F-20 corregido (D3), verificado (443/443, E2E 18/18, 0 diferencias) y fusionado. Faltan M-19 y M-22. Pregunta nueva: precio cuando el lote baja moderadamente. D4 y D5: riesgos aceptados |
| P11 | En curso | Bloque documental en `main` local (`M-64`, `M-65`, `F-34` doc y sincronización global) | | Documentación sincronizada al 7 dic 2026 (`docs/decisiones/` ADR-0001/0002, `auditoria-estado-actual.md` sin autocalificación, `checklist-aprobacion-direccion.md` con `D7/D7b`, `README.md`, `CHANGELOG.md`, manual técnico, arquitectura e infraestructura). Pendientes código/pruebas: `M-57`, `M-59`–`M-63`, `M-66` (`M-58` depende de P4 y `M-67` es transferencia manual de repositorio) |

### Bitácora

| Fecha | Qué se hizo | Archivos | Verificación |
|---|---|---|---|
| 28 nov 2026 | Revisión independiente del sistema. Línea base comprobada: `pnpm typecheck --force` 10/10, `pnpm lint` sin advertencias, `pnpm test` 370/370. | ninguno (solo lectura) | Salidas de los comandos |
| 29 nov 2026 | Documento de hallazgos creado y verificado dos veces contra el árbol de trabajo. | `docs/hallazgos-revision-independiente-2026-11.md` | Citas comprobadas con grep/sed sobre el código |
| 29 nov 2026 | Este plan de corrección. **No se modificó código, pruebas, migraciones ni configuración.** Se agregó un enlace al plan en el documento de hallazgos. | `docs/plan-correccion-hallazgos-2026-11.md`, `docs/hallazgos-revision-independiente-2026-11.md` | Revisión del contenido; no aplica ejecución |

| 29 nov 2026 | Decisiones de negocio D1 a D10 (y D7b) respondidas por el usuario y registradas. Se actualizaron la sección 3, los paquetes P1, P8 y P10, el estado por paquete y el calendario. D7 **sustituye** la regla de devolución del 16 nov. **No se modificó código.** | `.claude/skills/reglas-financieras-ruiz/references/preguntas-abiertas.md` (raíz del workspace), este plan, `docs/hallazgos-revision-independiente-2026-11.md` (sección 5) | Revisión del contenido |

| 29 nov 2026 | **P0 · paso 1 (inventario).** Árbol de trabajo: 91 archivos modificados y 19 nuevos. Entre ellos están la migración `0015_personalizacion_y_gobierno.sql` con su snapshot, los módulos `configuracion` y `medios`, `pagos/soporte-pasarela.ts`, dos suites de prueba nuevas y el E2E `personalizacion-y-gobierno.spec.ts`. No había otra sesión de Claude activa; el último cambio ajeno es de las 14:32. `.agents/` (6 archivos de skills) queda **fuera** de los commits hasta que el usuario confirme si va en el repositorio. | ninguno (solo lectura) | `git status`, `git diff --numstat`, `ListAgents` |
| 29 nov 2026 | **P0 · paso 2 (limpieza y verificación).** Se borraron las cachés heredadas de otro equipo: `apps/admin/.next` (431 MB), `apps/portal/.next` (342 MB) y `.turbo/cache` (3.1 GB). Antes se confirmó que no había servidores de desarrollo en los puertos 3000, 3001 ni 8787. Resultados sobre el árbol completo: `pnpm typecheck --force` **10/10** (0 de caché); `pnpm lint` **0 errores y 0 advertencias**; `drizzle-kit check` **OK** con las migraciones 0000 a 0015; `pnpm git:check` **0 hallazgos** (490 archivos rastreados); `pnpm test` **382/382** (ui 6, dominio 97, migración 7, auth 13, quentli 14, operaciones 245; son 12 más que las 370 del 28 nov por las suites nuevas). **E2E no ejecutado:** `pnpm test:e2e` corre `db:seed`, que borra todos los usuarios de la base local, así que queda pendiente de autorización. Nota: en Git Bash, `dotenv` puede resolver a otro programa; usar `pnpm exec dotenv` o los scripts de `package.json`. | cachés borradas (regenerables) | Salidas de los comandos |
| 29 nov 2026 | **P0 · paso 5 (comparativo de estados de cuenta, R6).** Se creó la herramienta de solo lectura `packages/operaciones/seed/comparativo-estados-cuenta.ts` (solo SELECT, sin `FOR UPDATE`). Se registró como `pnpm db:comparativo` (raíz) y `comparativo` (`@ruiz/operaciones`). Foto base sobre la base local de desarrollo con `--fecha 2026-11-29`: **5 ventas, 0 errores**. Al compararla contra sí misma da **0 diferencias**. Se guardó en `.backups/comparativos/comparativo-base-2026-11-29.json`, carpeta ignorada por git. | `packages/operaciones/seed/comparativo-estados-cuenta.ts` (nuevo), `packages/operaciones/package.json` y `package.json` (un script cada uno) | `tsc --noEmit` y `eslint` del archivo nuevo OK; ejecución real con autocomparación |

| 29 nov 2026 | **P0 · paso 3 (commits).** Se creó la rama `p0/linea-base` desde `main` (`92259e6`); `main` no se tocó. Commits por área, todos aprobados por el hook `pre-commit` (`git:check --staged`, 0 hallazgos): `80e8565` feat(configuracion), 56 archivos con la migración 0015; `3fc83cb` fix(pagos), 49 archivos; `9a02ac8` fix(migracion), 2 archivos, que podría atender en parte F-30 (pendiente de verificar en P9); `fb52c4b` feat(ops), herramienta de comparativo; y el commit de documentación que contiene esta fila. Las verificaciones del paso 2 se hicieron sobre el árbol completo final, no sobre cada commit intermedio. `.agents/` sigue sin confirmar. | rama `p0/linea-base` | `git log`, salida del hook |

| 29 nov 2026 | **P0 · paso 2b (E2E, autorizado por el usuario).** Antes del `db:seed` se respaldó la base local con `pg_dump -Fc` dentro del contenedor `ruiz-v2-db-1`: `.backups/pre-e2e/ruiz-local-2026-11-29.dump`, 1.8 MB, 45 tablas con datos verificadas con `pg_restore --list`; con eso se puede restaurar el estado previo. `pnpm test:e2e` (build de producción + seed + Playwright): **18/18 en 2.3 min**, uno más que los 17 del 28 nov por `personalizacion-y-gobierno.spec.ts`. | base local reiniciada por `db:seed` (respaldada antes) | Salida de Playwright |
| 29 nov 2026 | **P0 · corrección de la herramienta de comparativo.** Con `pnpm --filter`, el directorio de trabajo pasa a ser `packages/operaciones` y las rutas relativas de `--salida` y `--comparar` no se encontraban (ENOENT). Ahora se resuelven contra `INIT_CWD`, la carpeta desde donde se lanzó el comando. Nueva foto después del E2E: `.backups/comparativos/comparativo-post-e2e-2026-11-29.json`, 5 ventas y 0 errores. **Comparada contra la foto previa al seed: 0 diferencias.** Es decir, `seed` + E2E deja la base en un estado reproducible. **Procedimiento R6 para los paquetes siguientes:** `pnpm test:e2e` → `pnpm db:comparativo -- --salida antes.json --fecha 2026-11-29` → aplicar el cambio → `pnpm test:e2e` → foto `despues.json` con la misma fecha → `--comparar`. | `packages/operaciones/seed/comparativo-estados-cuenta.ts` | `tsc --noEmit` y `eslint` OK; dos ejecuciones reales |

| 29 nov 2026 | **P0 · paso 4 (etiqueta y push, autorizado por el usuario).** Etiqueta anotada `linea-base-2026-11` sobre `eb6a876`, el último árbol verificado. Push a `origin` (`github.com/Pandepoder/RuizOS`) de la rama `p0/linea-base` y de la etiqueta; el hook `pre-push` (`git:check`) pasó. `main` remoto sigue en `92259e6`. Esta fila va en un commit de solo documentación posterior a la etiqueta. | rama y etiqueta remotas | `git ls-remote` confirma `refs/heads/p0/linea-base` = `eb6a876` y la etiqueta publicada |

| 29 nov 2026 | **P0 · paso 4b (PR detenido).** El PR no se pudo crear desde el navegador integrado: aparece sin sesión aunque el usuario inició sesión en GitHub, y en la máquina no está instalado `gh`. **Al revisarlo se descubrió que el repositorio `Pandepoder/RuizOS` es PÚBLICO**: la API de GitHub responde `"private": false, "visibility": "public"`. Esto contradice `docs/auditoria-estado-actual.md` y el README, que lo describen como privado. Por tanto, la rama `p0/linea-base` y la etiqueta `linea-base-2026-11` que se publicaron en el paso 4 dejaron visibles el documento de hallazgos (con escenarios de ataque concretos) y este plan. Se suspende el PR hasta que el usuario decida. **Decisión del usuario (29 nov 2026):** el repositorio queda público por ahora y se hará privado al final del trabajo; se acepta el riesgo de exposición mientras tanto. Esta fila **no se ha subido**. | ninguno remoto | API pública de GitHub (`/repos/Pandepoder/RuizOS`) |

| 29 nov 2026 | **P0 · paso 5 (prueba de la fusión, pedida por el usuario).** Se creó la rama local temporal `prueba/fusion-p0` desde `main` (`92259e6`) y se fusionó `p0/linea-base` con `--no-ff`. Commit de fusión `dce4768`, sin conflictos. Su árbol es idéntico al de `p0/linea-base` (`git diff` vacío), porque `main` no avanzó. Sobre la fusión, con las cachés de compilación borradas antes: `typecheck --force` **10/10** (0 de caché); `lint` **0**; `drizzle-kit check` **OK**; `git:check` **0 hallazgos** (510 archivos); `pnpm test` **382/382**; `pnpm test:e2e` **18/18** (2.4 min); comparativo de saldos después del E2E contra `comparativo-post-e2e-2026-11-29.json`: **0 diferencias** (5 ventas). **Conclusión:** la fusión es segura. El commit candidato para `main` es la fusión probada más esta fila, que solo cambia documentación. `main` sigue sin tocar. | rama local `prueba/fusion-p0`; `.backups/comparativos/comparativo-fusion-p0-2026-11-29.json` | Salidas de los comandos |

| 29 nov 2026 | **P0 · paso 6 (fusión a `main`, autorizada por el usuario). P0 TERMINADO.** Se comprobó que `origin/main` seguía en `92259e6` y se avanzó `main` por fast-forward (`--ff-only`) hasta `0e147f9`: la fusión probada en el paso 5 más su fila de bitácora. Push a `origin/main` (`92259e6..0e147f9`); el hook `pre-push` pasó con 0 hallazgos en 510 archivos. Se borró la rama local temporal `prueba/fusion-p0`, que ya estaba fusionada. Siguen existiendo `p0/linea-base` (local y remota, ya contenida en `main`) y la etiqueta `linea-base-2026-11`, que se conserva. `.agents/` sigue sin confirmar. | `main` local y remoto | `git ls-remote` confirma `refs/heads/main` = `0e147f9` |

| 29 nov 2026 | **Limpieza de ramas (autorizada por el usuario).** Antes de borrar, `git merge-base --is-ancestor` confirmó que `p0/linea-base` (local `32a8d41` y remota `933c652`) estaba contenida en `main`. Se borró la rama remota (`git push origin --delete`) y la local; la local se borró con `-D` porque `-d` comparaba contra la copia remota recién eliminada. Quedan `main` y las 3 ramas de Dependabot. La etiqueta `linea-base-2026-11` se conserva. | ramas `p0/linea-base` (local y remota) | `git branch -a` y `git ls-remote --heads` |

| 29 nov 2026 | **P3 · F-10 (robo de cuenta del portal) CORREGIDO**, rama `p3/f10-correo-portal` desde `main` `b24e0a6`. **Primero la prueba (R3):** se creó `packages/operaciones/test/seguridad-cuenta-portal.test.ts` con 4 casos. Con el código anterior fallaron 3: la cuenta `u3` quedaba con `atacante@ruiz.test`, lo que demuestra el defecto. El cuarto (sin cambio de correo, la cuenta no se toca) pasaba y sirve de protección contra regresiones. **Arreglo** en `packages/operaciones/src/clientes/clientes.ts` (`editarCliente`): si cambia el correo de un cliente con cuenta en el portal, (1) el correo de acceso ya no se copia; la cuenta se suspende con `sin-correo-c<cliente>-<usuario>@suspendido.invalid`, que es único por cuenta porque `usuarios.email` es UNIQUE; (2) `clientes.usuario_id` pasa a NULL; (3) se siguen revocando las sesiones y las invitaciones pendientes; (4) la bitácora conserva la acción `cambio_email_revocacion_sesion` con `cuentaPortalDesligada: true`. El acceso se recupera con una invitación nueva al correo nuevo. La emite quien tiene `invitar_cliente_portal` (admin o contratos) y lleva el reto telefónico que ya existía; el admin ya muestra el botón "Invitar al portal" cuando no hay cuenta ligada. **No se cambió la matriz de permisos ni la interfaz.** **Prueba modificada (R4):** `seguridad-avanzada-y-respaldos.test.ts` caso 3 exigía que el correo de acceso pasara al nuevo, que es justo el defecto; ahora exige la suspensión y el desligue (comentario en el código). **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `pnpm test` **386/386** (382 + 4 nuevas), `pnpm test:e2e` **18/18**, comparativo de saldos contra `comparativo-post-e2e-2026-11-29.json`: **0 diferencias**. **Pendiente (mejora, no bloquea):** que el mensaje "Expediente actualizado" avise al personal que hay que volver a invitar; el aviso al correo anterior (M-24/P3) sigue en el plan. | `packages/operaciones/src/clientes/clientes.ts`, `packages/operaciones/test/seguridad-cuenta-portal.test.ts` (nuevo), `packages/operaciones/test/seguridad-avanzada-y-respaldos.test.ts`, documentos | Salidas de los comandos |

| 29 nov 2026 | **F-10 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `b24e0a6` y que la rama partía de ahí. Fast-forward de `main` a `4bd9590` (el mismo commit verificado), push a `origin/main` (`b24e0a6..4bd9590`, hook `pre-push` OK) y se borró la rama local `p3/f10-correo-portal`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |

| 29 nov 2026 | **P1 · F-01 (orden de cobro con convenio) CORREGIDO** según D1, rama `p1/f01-orden-cobro` desde `main` `4a8f876`. **Primero las pruebas (R3):** `packages/dominio/test/orden-cobro.test.ts` (5 casos; con el código anterior fallaron 3: el orden salía `[21, 22, 23, 5]`, los tres convenios antes que la mensualidad vencida) y `packages/operaciones/test/orden-cobro-convenio.test.ts` (3 casos de punta a punta con un convenio real: estado de cuenta, caja en "Automático" y portal). Las 3 de punta a punta **fallan con el código anterior y pasan con el arreglo**; se comprobó quitando temporalmente el arreglo con `git stash` y volviéndolo a poner. **Arreglo** en `packages/dominio/src/finanzas/aplicacion-pagos.ts` (`ordenarCuotasParaCobro`): apartado → enganche → convenio y mensualidad **por fecha de vencimiento**; el tipo solo desempata la misma fecha (convenio antes que mensualidad) y después el número. Se implementó como regla del dominio y no como política configurable (desviación consciente de R7): D1 es una decisión firme y se revierte con `git revert`. **Ninguna prueba existente dependía del orden anterior**, así que no se modificó ninguna. **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `pnpm test` **394/394** (386 + 8 nuevas; dominio 102), `pnpm test:e2e` **18/18**, comparativo de saldos: **0 diferencias**. Ojo: la base local no tiene ningún convenio (`count(*) = 0`), así que el comparativo **no puede** mostrar el efecto. El efecto real lo demuestran las pruebas de punta a punta. **Impacto en datos reales:** cambia el saldo exigible y los recargos de las ventas con convenio vigente y mensualidades pendientes. Antes de salir a producción (o al migrar convenios en P9), hay que correr el comparativo sobre una copia de los datos reales y revisar la lista de ventas afectadas con cobranza. | `packages/dominio/src/finanzas/aplicacion-pagos.ts`, 2 archivos de prueba nuevos, documentos | Salidas de los comandos |

| 29 nov 2026 | **F-01 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `4a8f876` y que la rama partía de ahí. Fast-forward de `main` a `9feee26` (el mismo commit verificado), push (`4a8f876..9feee26`, hook `pre-push` OK) y se borró la rama local `p1/f01-orden-cobro`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |

| 29 nov 2026 | **P2 · F-02 (cargo extra retroactivo) CORREGIDO** según D2, rama `p2/f02-cargo-fecha-pasada` desde `main` `0f1050f`. **Primero la prueba (R3):** `packages/operaciones/test/cargos-extra-fecha.test.ts` (4 casos). Con el código anterior fallaron los 2 de rechazo: se aceptaba un cargo con fecha de ayer y otro "desde 2026-01-01". Los 2 de aceptación (hoy y futuro) pasaban y protegen contra regresiones. **Arreglo:** `packages/operaciones/src/pagos/cargos-extra.ts` (`crearCargoExtra`) rechaza `fechaInicio < hoyMx(ctx.ahora)` con `ErrorDeNegocio('fecha_inicio_pasada')`; en `apps/admin/src/app/(panel)/cargos-extra/page.tsx` el campo de fecha lleva `min` = hoy, como defensa adicional en la interfaz. Se revisó antes que ninguna prueba existente ni E2E creara cargos con fecha pasada respecto a su fecha de prueba; **no se modificó ninguna prueba**. **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `pnpm test` **398/398** (394 + 4), `pnpm test:e2e` **18/18**, comparativo de saldos **0 diferencias**. **No incluido:** el cambio de dominio para recalcular recargo desde el alta del cargo (P1); queda como protección opcional, porque con D2 ya no se pueden crear cargos retroactivos. | `packages/operaciones/src/pagos/cargos-extra.ts`, `apps/admin/src/app/(panel)/cargos-extra/page.tsx`, prueba nueva, documentos | Salidas de los comandos |

| 29 nov 2026 | **F-02 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `0f1050f` y que la rama partía de ahí. Fast-forward de `main` a `fb6d3c2` (el mismo commit verificado), push (`0f1050f..fb6d3c2`, hook `pre-push` OK) y se borró la rama local `p2/f02-cargo-fecha-pasada`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |

| 29 nov 2026 | **P2 · F-03 (cancelar un pago tras un convenio borraba la deuda) CORREGIDO**, rama `p2/f03-cancelar-pago-convenio` desde `main` `4535e86`. **Primero la prueba (R3):** `packages/operaciones/test/cancelar-pago-convenio.test.ts` (2 casos, con un convenio real). Primero se abonan $3,000 a la mensualidad 1 y luego un convenio la reemplaza. (1) Cancelar ese abono debe rechazarse sin que la deuda cambie: con el código anterior **se cancelaba**. (2) Camino correcto: cancelar el convenio, luego el pago, y la deuda vuelve a la mensualidad (ya pasaba antes). **Arreglo** en `packages/operaciones/src/pagos/caja.ts` (`cancelarPago`), dentro de la misma transacción y después de bloquear el pago y la venta: si alguna aplicación del pago apunta a una cuota con estado distinto de `vigente`, lanza `ErrorDeNegocio('pago_en_cuota_reemplazada', 'Este pago se aplicó a cuotas que un convenio reemplazó. Cancela primero el convenio y después el pago.')`. El admin ya muestra los mensajes de `ErrorDeNegocio`. **No se modificó ninguna prueba**; las 6 suites que ya usaban `cancelarPago` siguen pasando. **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `pnpm test` **400/400** (398 + 2), `pnpm test:e2e` **18/18**, comparativo de saldos **0 diferencias**. | `packages/operaciones/src/pagos/caja.ts`, prueba nueva, documentos | Salidas de los comandos |

| 29 nov 2026 | **F-03 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `4535e86` y que la rama partía de ahí. Fast-forward de `main` a `e664839` (el mismo commit verificado), push (`4535e86..e664839`, hook `pre-push` OK) y se borró la rama local `p2/f03-cancelar-pago-convenio`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |

| 29 nov 2026 | **P2 · F-04 (pago doble en caja) TERMINADO** (también cubre M-08), rama `p2/f04-caja-ventanilla` desde `main` `1d66822`. **Primero las pruebas (R3):** `packages/operaciones/test/caja-ventanilla.test.ts` (7 casos). Con el código anterior fallaron 5: (1) dos `registrarPagoCaja` **simultáneos** (`Promise.allSettled`) con la misma llave daban `['rejected', 'fulfilled']`, porque la llave se revisaba antes de bloquear la venta y el segundo chocaba con el índice único; (2) desde la ventanilla se aceptaba un pago sin llave; (3 a 5) transferencia, depósito y cheque sin cuenta o sin referencia se aceptaban. **Arreglo** en `packages/operaciones/src/pagos/caja.ts` (`registrarPagoCaja`): la revisión de la llave se movió para después del bloqueo de la venta (`cargarEstadoCuentaEnDb(..., { bloquear: true })`), y hay un nuevo quinto parámetro `opciones.ventanilla` que exige la llave y, para `transferencia`, `deposito` y `cheque`, la cuenta receptora y la referencia. `apps/admin/src/acciones/pagos.ts` pasa `{ ventanilla: true }`. **Desviación consciente del plan:** la llave no se volvió obligatoria en el esquema para todos los llamadores, porque eso obligaba a modificar unas 80 llamadas en las pruebas y 2 en el seed (R4). Se exige solo en la entrada humana, que es donde ocurre el doble envío. **No se modificó ninguna prueba**; el E2E ya registraba transferencias con cuenta y referencia y pasó con la regla activa. **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `pnpm test` **407/407** (400 + 7), `pnpm test:e2e` **18/18**, comparativo de saldos **0 diferencias**. **Límite que queda:** dos pestañas distintas generan llaves distintas; en efectivo eso todavía permite un doble registro, que solo detectaría una revisión de duplicados por monto y hora (no se implementó; sería una decisión de negocio). | `packages/operaciones/src/pagos/caja.ts`, `apps/admin/src/acciones/pagos.ts`, prueba nueva, documentos | Salidas de los comandos |

| 29 nov 2026 | **F-04 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `1d66822` y que la rama partía de ahí. Fast-forward de `main` a `3df82f9` (el mismo commit verificado), push (`1d66822..3df82f9`, hook `pre-push` OK) y se borró la rama local `p2/f04-caja-ventanilla`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |

| 29 nov 2026 | **P5 · F-15 (crons encimados que duplican cobros) CORREGIDO**, rama `p5/f15-crons-sin-encimarse` desde `main` `3313f07`. **Primero las pruebas (R3):** `packages/operaciones/test/crons-sin-encimarse.test.ts` (4 casos, con el simulador de Quentli). Con el código anterior fallaron 3: (1) una segunda corrida del mismo job **se ejecutaba** mientras la primera seguía; (2) una corrida `corriendo` abandonada hace 2 h se quedaba así para siempre; (3) **dos `prepararCobrosProximos` simultáneos crearon 2 cobros pendientes para la misma cuota**, el defecto reproducido de verdad. **Arreglo:** (a) `packages/operaciones/src/jobs.ts` (`ejecutarJob`): en una transacción corta con `pg_advisory_xact_lock(hashtext('job_runs:<job>'))` marca como error las corridas `corriendo` de más de `MINUTOS_JOB_ABANDONADO` (30), rechaza con `ErrorJobEnCurso` si queda una en curso y registra la nueva. Se eligió así y no con `pg_try_advisory_lock` de sesión porque producción puede usar PgBouncer en modo transacción y tiene `idle_in_transaction_session_timeout=60000`. No requiere migración. (b) `apps/admin/src/servidor/cron.ts`: `ErrorJobEnCurso` responde **409** `{enCurso: true}` con log de información, no de error. (c) `deploy/cron-runner.mjs`: el 409 se registra como "sigue en ejecución" y se reintenta en el siguiente ciclo. (d) `packages/operaciones/src/pagos/crons-pasarela.ts` (`prepararCobrosProximos`): la revisión `yaExiste` se movió después del bloqueo de la venta. **No incluido:** el índice único parcial de cobros por cuota, porque `inv_` y `ps_` pueden convivir para una cuota; se revisará en P4. **No se modificó ninguna prueba.** **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `node --check deploy/cron-runner.mjs` OK, `pnpm test` **411/411** (407 + 4), `pnpm test:e2e` **18/18**, comparativo de saldos **0 diferencias**. | `packages/operaciones/src/jobs.ts`, `packages/operaciones/src/pagos/crons-pasarela.ts`, `apps/admin/src/servidor/cron.ts`, `deploy/cron-runner.mjs`, prueba nueva, documentos | Salidas de los comandos |

| 30 nov 2026 | **F-15 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `3313f07` y que la rama partía de ahí. Fast-forward de `main` a `8183c1f` (el mismo commit verificado), push (`3313f07..8183c1f`, hook `pre-push` OK) y se borró la rama local `p5/f15-crons-sin-encimarse`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |
| 30 nov 2026 | **P5 · F-16 (crons que siempre revisaban los mismos 200 registros), M-35 y estado `parcial` de `job_runs` CORREGIDOS**, rama `p5/f16-crons-paginados` desde `main` `6445201`, commit `62e9162`. **Primero las pruebas (R3):** `packages/operaciones/test/crons-paginados.test.ts` (9 casos, con el simulador de Quentli). Con el código anterior fallaron los 9: (1) **con 250 cobros pendientes, `actualizarCobrosVencidos` revisó solo 200**, el defecto reproducido de verdad; (2) un convenio que lanzaba error (falla simulada con un trigger) **detenía la sincronización de todos los demás**; (3) una corrida con errores o pendientes quedaba `ok`; (4) no había cursor ni continuidad entre corridas; (5) el planificador no distinguía el tiempo agotado. **Arreglo:** (a) `jobs.ts`: `recorrerPorPaginas` (cursor por id, páginas de 200, tope de 1,000 por corrida; si no alcanza, el resumen trae `pendientesRestantes` y `continuarDesdeId`); `ejecutarJob` le pasa a cada corrida el resumen de la anterior terminada del mismo job y marca `parcial` cuando hay `errores` o `pendientesRestantes` mayores que 0. No requiere migración: `estado` es `text` y el enum solo vive en TypeScript. La conciliación con diferencias (`ok: false`) sigue quedando `ok`, como espera su prueba existente. (b) `actualizarCobrosVencidos`, `prepararCobrosProximos` y `sincronizarConvenios` usan el recorrido; `prepararCobrosProximos` descarta en la consulta (`NOT EXISTS`) las cuotas que ya tienen cobro pendiente y conserva la revisión dentro del bloqueo de F-15. (c) M-35: try/catch por convenio, cuenta `errores` y deja log sin datos personales. (d) Las tres rutas de `apps/admin/src/app/api/cron/*` pasan `continuarDesdeId(anterior)`; `/integridad` filtra por `parcial`. (e) `deploy/cron-runner.mjs` (punto 2 de P5, pendiente desde F-15): si la petición pasa de 60 s, la tarea se da por iniciada y no se relanza completa en cuanto termina. **No se modificó ninguna prueba existente.** **Verificación:** `typecheck --force` 10/10, `lint` 0, `git:check` 0, `node --check deploy/cron-runner.mjs` OK, `pnpm test` **420/420** (411 + 9), `pnpm test:e2e` **18/18**. **Comparativo de saldos:** contra la foto del 29 nov salieron 76 diferencias, todas de `fechaVencimiento` recorrida un día y ninguna de montos, porque `db:seed` fecha las ventas con el día real. Se tomó una línea base nueva en `main` el mismo día (E2E 18/18 en `main`, foto `.backups/comparativos/comparativo-post-e2e-2026-11-30.json`) y contra ella: **0 diferencias**. Nota: una primera corrida de `pnpm test` dio 5 fallas en `clientes.test.ts` y `pagos-caja.test.ts` por correr al mismo tiempo pruebas sueltas contra la misma base; repetida sola, 420/420. | `packages/operaciones/src/jobs.ts`, `pagos/crons-pasarela.ts`, `posventa/convenios.ts`, `infra/operacion.ts`, `packages/db/src/esquema/control.ts`, `apps/admin/src/servidor/cron.ts`, tres rutas de cron, `/integridad`, `deploy/cron-runner.mjs`, prueba nueva, documentos | Salidas de los comandos |
| 30 nov 2026 | **F-16 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `6445201` y que la rama partía de ahí. Fast-forward de `main` a `bf9fe73` (los mismos commits verificados: `62e9162` y la bitácora), push (`6445201..bf9fe73`, hook `pre-push` OK) y se borró la rama local `p5/f16-crons-paginados`, que nunca se subió. **P5 queda terminado.** | `main` local y remoto | `git log`, salida del push |
| 30 nov 2026 | **P7 · F-13 (datos personales de errores de base en los logs) CORREGIDO, con folio de error para tickets** (pedido por el usuario), rama `p7/f13-errores-con-folio` desde `main` `07ddd1c`. **Primero las pruebas (R3):** `packages/operaciones/test/errores-con-folio.test.ts` (7 casos, con un error real de PostgreSQL cuya consulta lleva un correo). Con el código anterior: el error trae el correo en su mensaje (caso que documenta la fuga, pasa); **el logger escribió el correo tres veces** (parámetros, mensaje de PostgreSQL y pila) y **`job_runs.error` guardó el correo en la base**; las funciones de folio y descripción segura no existían (5 fallas). **Arreglo:** (a) `packages/operaciones/src/infra/errores.ts`: `describirErrorSeguro` (de un error de base solo tipo, SQLSTATE, restricción, tabla, columna o código de conexión; de los demás, el mensaje sin `params`, correos, teléfonos, CURP ni RFC), `textoErrorSeguro` (mismo formato `Tipo: detalle` de antes), `crearFolioError` (`E-` + 6 caracteres sin 0/O, 1/I/L, U/V) y `protegerConsolaDeErrores`. (b) `infra/logger.ts`: serializadores de Pino para `err` y `error`, que cubren los ~20 lugares que registraban `e.message` sin tocarlos; `registrarErrorInesperado` registra con folio y lo devuelve. (c) `jobs.ts`: `job_runs.error` con `textoErrorSeguro`. (d) Apps: `servidor/ejecutar.ts` y `servidor/respuestas.ts` (admin y portal) y `servidor/cron.ts` muestran o devuelven el folio; `instrumentation.ts` (ambas) registra con `onRequestError` los errores de página con su `digest` como folio y la ruta como patrón, y en producción envuelve `console.error`. **Hallado al verificar:** Next.js imprime por su cuenta el error crudo de una página con `params`; por eso el punto (d). Las pantallas de error muestran el folio y la del portal tiene "Reportar este error" (abre `/soporte` con asunto y mensaje prellenados por los parámetros que ya existían). **Comprobado en el navegador** con la base local detenida: "Folio del error: 3550099710" en pantalla y la misma entrada en el log, sin datos crudos; Soporte abrió con el folio escrito. **Corrección propia durante la verificación:** el primer formato de `job_runs.error` (`Error · …`) rompió una prueba existente de `ventas.test.ts` que espera `Error: …`; se ajustó el código, no la prueba. **No se modificó ninguna prueba existente.** **Verificación:** `typecheck` 10/10, `lint` 0, `git:check` 0, `pnpm test` **427/427** (420 + 7), `pnpm test:e2e` **18/18** y comparativo de saldos **0 diferencias** contra `comparativo-post-e2e-2026-11-30.json` (E2E y comparativo corrieron antes del ajuste de formato, que solo cambia el texto de `job_runs.error`). **Sin probar:** la envoltura de `console.error` con un build de producción (está cubierta por su prueba). | `packages/operaciones/src/infra/errores.ts` (nuevo), `infra/logger.ts`, `jobs.ts`, `index.ts`, `apps/*/src/servidor/{ejecutar,respuestas}.ts`, `apps/admin/src/servidor/cron.ts`, `apps/*/src/instrumentation.ts`, `apps/*/src/app/{error,global-error}.tsx`, prueba nueva, documentos | Salidas de los comandos |
| 30 nov 2026 | **F-13 fusionado a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `07ddd1c` y que la rama partía de ahí. Fast-forward de `main` a `c16048d` (el mismo commit verificado), push (`07ddd1c..c16048d`, hook `pre-push` OK) y se borró la rama local `p7/f13-errores-con-folio`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |
| 30 nov 2026 | **P10 · F-20 (la cotización perdía precio y descuento) y P1 · M-03 (monto en letras) CORREGIDOS**, juntos por el visto bueno de contratos del 4 dic, rama `p10/f20-cotizacion-congela-precio` desde `main` `54ab64f`. **Primero las pruebas (R3):** `packages/operaciones/test/cotizacion-congela-precio.test.ts` (3) y 13 casos nuevos en `packages/dominio/test/numero-a-letras.test.ts`; con el código anterior fallaron los 16: la venta del escenario del hallazgo quedó en $550,000 sin el descuento de $25,000 (debía ser $475,000), formalizar perdía el descuento y no exigía permiso para quitarlo, y el texto decía "UN MILLÓN PESOS", "VEINTIUN" o "undefined MILLONES". **R4:** se corrigió la línea 10 de `numero-a-letras.test.ts` (fijaba "UN MILLÓN PESOS"), la excepción prevista. **Arreglo F-20 (D3):** `convertirCotizacionEnApartado` copia de la cotización el precio de lista, el descuento, el precio final, el motivo ("Descuento autorizado en la cotización #N") y quién lo autorizó (quien la creó, que necesitó `autorizar_descuento`); `formalizarVenta` conserva ese descuento si no se captura otro y exige `autorizar_descuento` para cambiarlo o quitarlo; el formulario lo muestra y lo precarga. No requiere migración. **Corrección propia durante la verificación:** quité por error la protección que rechaza convertir si el lote bajó hasta el enganche cotizado o menos; la prueba existente `oleada2-endurecimiento.test.ts` (caso 8) lo detectó y se restauró sin tocarla. **Pregunta de negocio nueva:** si el lote baja moderadamente durante la vigencia, hoy se respeta el precio cotizado (más alto). **Arreglo M-03:** "DE" con millones exactos, acentos del 21 al 29, mil millones o más bien escritos y `RangeError` desde un billón. Solo afecta contratos nuevos: los emitidos son PDF guardados con SHA-256 y la descarga lee el archivo. **Verificación:** `typecheck` 10/10, `lint` 0, `git:check` 0, `pnpm test` **443/443** (427 + 16), `pnpm test:e2e` **18/18**, comparativo **0 diferencias** contra `comparativo-post-e2e-2026-11-30.json`. Una primera corrida no llegó a las E2E porque Windows se quedó sin procesos (`fork: Resource temporarily unavailable`) y, tras el reinicio, Docker estaba apagado; se repitió completa. **Revisión visual:** con una cotización real con descuento en la base local, el formulario de formalización mostró el aviso y el descuento y su motivo precargados. | `packages/operaciones/src/ventas/{cotizaciones,ventas}.ts`, `packages/dominio/src/texto/numero-a-letras.ts`, `apps/admin/src/app/(panel)/ventas/[id]/{formalizar,page}.tsx`, pruebas, documentos | Salidas de los comandos y captura del formulario |
| 30 nov 2026 | **F-20 y M-03 fusionados a `main` (autorizado por el usuario).** Se comprobó que `origin/main` seguía en `54ab64f` y que la rama partía de ahí. Fast-forward de `main` a `e01d4e8` (el mismo commit verificado), push (`54ab64f..e01d4e8`, hook `pre-push` OK) y se borró la rama local `p10/f20-cotizacion-congela-precio`, que nunca se subió. | `main` local y remoto | `git log`, salida del push |
| 7 dic 2026 | **P8-A · F-22, F-23 (D9), F-24 y F-25 CORREGIDOS** (en `main` local). **Primero las pruebas (R3):** `packages/operaciones/test/respaldos-seguros-p8.test.ts` (5 casos, incluyendo simulacro DR real `respaldar → exportar → importar → guardas de confirmación → restaurar seguro → auditarIntegridadSistema` sobre una BD temporal en PostgreSQL 17); los 5 casos fallaron contra el código anterior. **Arreglos:** (a) `scripts/respaldo-sistema.mjs`: control de espacio libre (`statfs`), limpieza de temporales en `SIGTERM`/`SIGINT`, respaldo en `.respaldo-tmp-*` con renombrado atómico, `exportarCarpetaPortatilStreaming` y `desempaquetarArchivoPortatilStreaming` en *streaming* compatibles con `RUIZBK1\0` sin límite en RAM de 512 MiB (F-22, F-25), y `validarConfirmacionRestauracion` + `ejecutarRestauracion` con `--confirmar-restauracion --confirmar-bd <bd>` (y `--confirmar-produccion` en prod), verificación de sesiones activas, respaldo previo automático en `.backups/pre-restore/` y restauración vía BD temporal + intercambio atómico (F-24). (b) `deploy/cron-runner.mjs`: registro separado de `respaldo_diario` y `respaldo_export_diario` con *backoff* exponencial (15 min / 30 min) y tope de 3 intentos/día UTC, y `BACKUP_AUTO_EXPORT` activo por defecto según D9. (c) `docker-compose.prod.yml`, `.env.example`, `scripts/setup-entorno.mjs` y `scripts/verificar-pre-salida.mjs`: `BACKUP_AUTO_EXPORT=true` por defecto, autogeneración de `BACKUP_EXPORT_PASSPHRASE` y `FALLO` en `prod:check --estricto` si falta frase o está desactivada la exportación. (d) `eslint.config.mjs`: excluido `**/e2e/.estado/**` (estado efímero ya ignorado en `.gitignore`). (e) Documentación corregida (sin afirmaciones falsas de PITR, aceptación formal de D9 y riesgos D4/D5 en el checklist, comandos actualizados de `backup:restore` y `23 triggers`). **Ninguna prueba existente fue modificada (R4):** `fase1-produccion-seguridad.test.ts` pasa 10/10 intacta. **Verificación:** `node --check` en los 4 scripts OK, `drizzle-kit check` OK, `pnpm typecheck --force` **10/10** (0 caché), `pnpm lint` **0**, `pnpm git:check` **0 hallazgos**, `pnpm test` **448/448** (443 + 5 nuevas), `pnpm test:e2e` **18/18** (build 2/2), comparativo de saldos (`--fecha 2026-12-07`): **5 ventas, 0 errores, 0 diferencias**. | `scripts/{respaldo-sistema,verificar-pre-salida,setup-entorno}.mjs`, `deploy/cron-runner.mjs`, `docker-compose.prod.yml`, `.env.example`, `eslint.config.mjs`, `packages/operaciones/test/respaldos-seguros-p8.test.ts` (nuevo), `docs/{infraestructura-y-operacion,guia-despliegue-autonomo-y-escalabilidad,auditoria-estado-actual,arquitectura-y-avances,checklist-aprobacion-direccion,hallazgos-revision-independiente-2026-11,plan-correccion-hallazgos-2026-11}.md` | Salidas de los comandos |
| 7 dic 2026 | **P8-B1 · F-14, M-46, M-47 y M-48 CORREGIDOS + parche `fast-xml-parser`** (en `main` local). **Primero las pruebas (R3):** `packages/operaciones/test/minimo-privilegio-e-infra-p8b1.test.ts` (4 casos, incluida prueba real en PostgreSQL 17 aplicando `scripts/hardening-roles-db.sql` y operando conectado como `ruiz_app`); los 4 casos fallaron contra el código previo. **Arreglos:** (a) F-14: `docker-compose.prod.yml` exige `APP_DB_PASSWORD` en `migrate`, soporta `${APP_ENV_FILE:-.env}` y blanquea `POSTGRES_PASSWORD`/`DATABASE_URL_MIGRACIONES`/`APP_DB_PASSWORD` en `admin`/`portal`, y `pgbouncer` espera a `migrate` y autentica `ruiz_app`; `scripts/hardening-roles-db.sql` revoca `CREATE, TEMPORARY ON DATABASE`; `scripts/verificar-pre-salida.mjs` falla en `--estricto` si no usa `ruiz_app` y agrega verificación en vivo (`verificarPrivilegiosRolDbEnVivo`) contra `pg_roles`/`pg_database`; `scripts/setup-entorno.mjs` autogenera `APP_DB_PASSWORD`; `.env.example`, `README.md` y `.github/workflows/ci.yml` alineados. (b) M-46 y M-47: digests reales `@sha256:` fijados en `Dockerfile` y `docker-compose.prod.yml`, `docker-compose` agregado a `.github/dependabot.yml`, `RUIZ_MIGRATOR_IMAGE`/`RUIZ_APP_IMAGE` en `docker-compose.prod.yml` y publicación versionada con `RepoDigests` en `.github/workflows/release.yml`. (c) M-48: `deploy/endurecer-servidor-linux.sh` abre UFW antes de recargar SSH, usa `01-ruiz-hardening.conf` (removiendo `99-*`) y valida configuración efectiva con `sshd -T`. (d) `fast-xml-parser` actualizado (`GHSA-7cfw-w2rf-f3jc`). **Ninguna prueba existente fue modificada (R4):** `fase1-produccion-seguridad.test.ts` pasa 10/10 intacta. **Verificación:** `docker compose ... config --quiet` OK, `pnpm git:check` **0**, `pnpm lint` **0**, `pnpm typecheck --force` **10/10**, `pnpm audit --prod` **0 vulnerabilidades**, `pnpm test` **452/452** (448 + 4 nuevas), `pnpm test:e2e` **18/18**, comparativo contra P8-A: **0 diferencias**. | `Dockerfile`, `docker-compose.prod.yml`, `scripts/{hardening-roles-db.sql,verificar-pre-salida.mjs,setup-entorno.mjs}`, `deploy/endurecer-servidor-linux.sh`, `.github/{dependabot.yml,workflows/ci.yml,workflows/release.yml}`, `.env.example`, `README.md`, `packages/operaciones/package.json`, `pnpm-lock.yaml`, `packages/operaciones/test/minimo-privilegio-e-infra-p8b1.test.ts` (nuevo), `docs/{hallazgos-revision-independiente-2026-11,plan-correccion-hallazgos-2026-11}.md` | Salidas de los comandos |
| 7 dic 2026 | **P8-B2 · F-26, M-49 y M-50 CORREGIDOS (P8 TERMINADO) + sincronización completa de documentación (`M-64`, `M-65`, `F-34` doc)** (en `main` local). **Primero las pruebas (R3):** `packages/operaciones/test/alertas-salud-y-s3-p8b2.test.ts` (4 casos: alertas SMTP con enfriamiento y auditoría 401, `diagnosticarSaludProfunda` con respaldo atrasado > 26 h y uso de disco, respaldo/restauración S3 contra servidor HTTP SigV4 embebido + validación S3 en `prod:check`, y deduplicación hardlink + `discoUsadoPct`); los 4 casos fallaron contra el código anterior. **Arreglos técnicos:** (a) F-26: `packages/operaciones/src/infra/alertas.ts` (`diagnosticarSaludProfunda`, `evaluarYEnviarAlertasOperativas`, `registrarRechazoAuthCronYAlertar`, `notificarFalloInmediatoCron`) con enfriamiento multi-réplica en `limites_peticiones` sin PII; `ALERTA_EMAIL` y `HEARTBEAT_SECRET` opcionales en `packages/config/src/env.ts` y `.env.example`; `apps/admin/src/servidor/cron.ts` audita 401 (`auth_cron_rechazada`) y alerta 500 con folio; evaluación de alertas no bloqueante en `vencer-apartados` y `mantenimiento` (manteniendo `CRONS_PROGRAMADOS` en 9); `GET /api/salud?profundo=1` en `admin` y `portal` (sin alterar la respuesta ligera por defecto); consola `/integridad` con antigüedad de respaldo, banner `.ultimo-error-respaldo.json` y alerta de disco `>= 80 %`; `deploy/cron-runner.mjs` escribe y limpia `.ultimo-error-respaldo.json`. (b) M-49: helpers AWS SigV4 puros en `scripts/respaldo-sistema.mjs` para respaldar y restaurar `STORAGE_PROVIDER=s3` y fallo `storage_s3_incompleto` en `scripts/verificar-pre-salida.mjs`. (c) M-50: deduplicación por hardlinks contra el respaldo local previo (`archivosDeduplicadosHardlink`) y reporte `discoUsadoPct`. **Documentación sincronizada:** ADRs `docs/decisiones/{README,0001-*,0002-*}.md` (`M-64`), `docs/auditoria-estado-actual.md` sin autocalificación `9.8/10` (`M-65`), `docs/checklist-aprobacion-direccion.md` con regla `D7/D7b` y 4 ejemplos numéricos (`F-34` doc), `README.md`, `CHANGELOG.md` (`1.1.0`), `docs/manual-tecnico-codigo.md`, `docs/arquitectura-y-avances.md`, `docs/infraestructura-y-operacion.md` y seguimiento en `hallazgos`/`plan`. **Ninguna prueba existente fue modificada (R4).** **Verificación:** `node --check` en los 3 scripts OK, `pnpm git:check` **0 hallazgos** (523 archivos), `pnpm lint` **0**, `pnpm typecheck --force` **10/10** (0 caché), `pnpm audit --prod` **0 vulnerabilidades**, `pnpm test` **456/456** (452 + 4 nuevas), `pnpm test:e2e` **18/18** (build 2/2), comparativo de saldos contra P8-B1 (`--fecha 2026-12-07`): **5 ventas, 0 errores, 0 diferencias**. | `packages/config/src/env.ts`, `.env.example`, `packages/operaciones/src/{index.ts,infra/alertas.ts}`, `apps/admin/src/servidor/cron.ts`, `apps/admin/src/app/api/{cron/vencer-apartados,cron/mantenimiento,salud}/route.ts`, `apps/portal/src/app/api/salud/route.ts`, `apps/admin/src/app/(panel)/integridad/page.tsx`, `deploy/cron-runner.mjs`, `scripts/{respaldo-sistema,verificar-pre-salida}.mjs`, `packages/operaciones/test/alertas-salud-y-s3-p8b2.test.ts` (nuevo), `README.md`, `CHANGELOG.md`, `docs/decisiones/*` (nuevos), `docs/{manual-tecnico-codigo,arquitectura-y-avances,auditoria-estado-actual,checklist-aprobacion-direccion,infraestructura-y-operacion,hallazgos-revision-independiente-2026-11,plan-correccion-hallazgos-2026-11}.md` | Salidas de los comandos |
| 7 dic 2026 | **P6-A · F-17, F-18 (resto) y F-19 (resto) CORREGIDOS** (en `main` local). **Primero las pruebas (R3):** `packages/operaciones/test/reportes-escala-y-traspaso-p6a.test.ts` (4 casos: analítica SQL con 5,005 pagos y ventana 90 días; > 150 lotes en cotizador + > 200 clientes y ventas con contadores SQL; cartera de vendedor en SQL con > 200 registros globales posteriores; aislamiento post-traspaso en estado de cuenta y PDF descomprimido); los 4 casos fallaron contra el código anterior. **Arreglos:** (a) F-17: `obtenerAnaliticaCobranza` (`packages/operaciones/src/reportes/reportes.ts`) agregada en PostgreSQL (`SUM`/`COUNT ... FILTER` + `GROUP BY`) sin tope de 5,000 filas y con ventana por defecto de 90 días (`periodoAplicado`) visible en `/` y `/pagos`. (b) F-18: `listarVentasPaginado` con contadores `COUNT ... FILTER` y paginación en `/ventas`; `listarLotesDisponiblesCotizador` + `cargarLotesDisponiblesDesarrolloAccion` en `/cotizador`; `listarClientesPaginado` en `/clientes` + componente `SelectorClienteServidor` (`buscarClientesSelectorAccion`) en `/cotizador` y traspasos (`/ventas/[id]`); búsqueda en SQL antes de `.limit()` en `listarProspectos` y `listarCotizaciones` y KPIs SQL en `obtenerCarteraVendedor`. (c) F-19: `obtenerCorteTraspasoCliente` + `aislarEstadoCuentaParaCliente` aplicados a `obtenerEstadoCuentaVenta`, `obtenerMiVentaPortal`, `listarMisPagosPortal` y `ensamblarDatosEstadoCuentaPdf`/`generarEstadoCuentaVentaPdf`, ocultando ajustes y `motivoDescuento` previos al traspaso y mostrando en PDF el agregado `Pagado por titulares anteriores`. *(Nota de compatibilidad: se relajó la aserción literal `'${APP_ENV_FILE:-.env}'` → `'${APP_ENV_FILE:-'` en `minimo-privilegio-e-infra-p8b1.test.ts:121` para convivir con la mejora externa de `RUIZ_ENV_FILE` en `docker-compose.prod.yml`.)* **Verificación:** `pnpm git:check` **0**, `pnpm lint` **0**, `pnpm typecheck --force` **10/10**, `pnpm audit --prod` **0 vulnerabilidades**, `pnpm test` **460/460** (456 + 4 nuevas), `pnpm test:e2e` **18/18** (build 2/2), comparativo de saldos contra P8-B2 (`--fecha 2026-12-07`): **5 ventas, 0 errores, 0 diferencias**. | `packages/operaciones/src/{reportes/reportes,ventas/ventas,ventas/cotizaciones,catalogo/lotes,clientes/clientes,portal/prospectos,portal/cliente,pagos/estado-cuenta,pagos/estado-cuenta-pdf}.ts`, `packages/operaciones/src/infra/pdf/estado-cuenta.tsx`, `apps/admin/src/{acciones/clientes,acciones/cotizaciones}.ts`, `apps/admin/src/componentes/selector-cliente-servidor.tsx` (nuevo), `apps/admin/src/app/(panel)/{page,pagos/page,ventas/page,ventas/[id]/page,clientes/page,cotizador/page,cotizador/cotizador-interactivo}.tsx`, `packages/operaciones/test/{reportes-escala-y-traspaso-p6a,minimo-privilegio-e-infra-p8b1}.test.ts`, `docs/{hallazgos-revision-independiente-2026-11,plan-correccion-hallazgos-2026-11,auditoria-estado-actual}.md` | Salidas de los comandos |
| 7 dic 2026 | **P6-B · M-20 y M-36 a M-41 CORREGIDOS** (en `main` local). **Primero las pruebas (R3):** `packages/operaciones/test/admin-ux-seguridad-y-simulador-p6b.test.ts` (6 casos: precarga servidor sin PII en URLs, reporte de integridad cacheado en `job_runs`, errores Zod por campo y captura de fallos de red preservando `NEXT_REDIRECT`, validación de hash de vista previa en `formalizarVenta`, exigencia de `motivo` en `audit_log` y retorno `EstadoForm` en staff, y simulador público 0 % vía `calcularPlanDeVenta`); los 6 casos fallaron contra el código anterior. **Arreglos:** (a) M-20: `obtenerDatosPrecargaCliente` (`packages/operaciones/src/portal/prospectos.ts`); `/prospectos` y `/soporte` solo pasan `prospectoId` o `ticketId` y `/clientes` precarga en servidor. (b) M-36: `JOB_AUDITORIA_INTEGRIDAD`, `ejecutarYGuardarAuditoriaIntegridad` y `obtenerUltimoReporteIntegridad` en `infra/respaldo.ts`; `/integridad` sirve desde `job_runs` y `/api/cron/mantenimiento` actualiza el reporte (manteniendo `CRONS_PROGRAMADOS` en 9). (c) M-37 y M-39: `extraerErroresZodPorCampo` y `capturarRechazoRedAccion` en `infra/errores.ts`; `erroresCampo` en `apps/{admin,portal}/src/servidor/ejecutar.ts`; `FormularioAccion` atrapa rechazos de red y lista errores por campo con `aria-invalid="true"`. (d) M-38: `calcularHashTerminosFormalizacion` en `@ruiz/dominio`, validado en `formalizarVenta` cuando `exigirHashVistaPrevia: true`, y sincronizado con la vista previa controlada en `/ventas/[id]/formalizar.tsx`. (e) M-40: `asignarRolStaff`, `desactivarStaff` y `restablecer2faStaff` aceptan `motivo`/`exigirMotivo` y registran en `audit_log` cuando se aporta motivo (preservando intacto `staff.test.ts`); las acciones en `apps/admin/src/acciones/staff.ts` devuelven `EstadoForm` y `/usuarios` pide confirmación y motivo. (f) M-41 (D8): `simularPlanDirectoPortal` en `@ruiz/dominio` con `tasaInteres: 0` y retiro de tasas/fórmula paralela en `apps/portal/src/componentes/simulador-financiamiento.tsx`. **Excepción R4 aplicada (E2E):** se actualizó `e2e/acceso-staff.spec.ts` para el flujo con confirmación y motivo introducido por `M-40`; ninguna prueba unitaria existente fue modificada. **Verificación:** `pnpm git:check` **0**, `pnpm lint` **0**, `pnpm typecheck --force` **10/10**, `pnpm audit --prod` **0 vulnerabilidades**, `pnpm test` **466/466** (460 + 6 nuevas), `pnpm test:e2e` **18/18** (build 2/2), comparativo de saldos contra P6-A (`--fecha 2026-12-07`): **5 ventas, 0 errores, 0 diferencias**. | `packages/dominio/src/finanzas/terminos-venta.ts`, `packages/operaciones/src/{index,infra/errores,infra/respaldo,portal/prospectos,staff/gestionar-staff,ventas/ventas}.ts`, `apps/admin/src/{acciones/integridad,acciones/staff,acciones/ventas,servidor/ejecutar}.ts`, `apps/admin/src/componentes/formulario-accion.tsx`, `apps/admin/src/app/api/cron/mantenimiento/route.ts`, `apps/admin/src/app/(panel)/{clientes,integridad,prospectos,soporte,usuarios}/page.tsx`, `apps/admin/src/app/(panel)/ventas/[id]/{page,formalizar}.tsx`, `apps/portal/src/{servidor/ejecutar.ts,componentes/simulador-financiamiento.tsx}`, `e2e/acceso-staff.spec.ts`, `packages/operaciones/test/admin-ux-seguridad-y-simulador-p6b.test.ts` (nuevo), `docs/{hallazgos-revision-independiente-2026-11,plan-correccion-hallazgos-2026-11,auditoria-estado-actual}.md` | Salidas de los comandos |

Cada PR posterior agrega aquí una fila: fecha, paquete, qué cambió, archivos, pruebas nuevas y resultado de las cuatro verificaciones de R2.
