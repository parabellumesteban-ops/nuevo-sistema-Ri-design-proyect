# Revisión independiente de RuizOS: hallazgos y cómo corregirlos

**Fecha:** 29 nov 2026
**Base revisada:** commit `92259e6` (rama `main`) y, para los hallazgos graves, el árbol de trabajo al 29 nov 2026: 91 archivos modificados sin confirmar (109 entradas en `git status`, contando archivos nuevos).
**Segunda verificación (29 nov 2026):** se volvieron a revisar contra el árbol de trabajo las 34 citas graves y una muestra de las medias. Se corrigieron un estado (F-04), dos estados desactualizados (F-08, F-18), las líneas que se movieron por los cambios sin confirmar y un dato de M-41. Las líneas citadas corresponden al árbol de trabajo de esa fecha y pueden moverse otra vez.
**Alcance:** código, esquema SQL, despliegue, pruebas y documentación del monorepo. No se modificó código.

---

## 1. Cómo se hizo y cómo leer este documento

1. Revisión por área: dominio, datos, caja, Quentli, ventas, posventa, permisos, privacidad, admin, portal, infraestructura, pruebas, migración, documentación y arquitectura.
2. Cada hallazgo crítico o alto pasó por una segunda revisión que intentó refutarlo leyendo el código que lo rodea: llamadores, Zod, permisos, triggers e índices.
3. Antes de escribir este documento se volvieron a comprobar los graves contra el código actual. La columna **Estado actual** dice si siguen abiertos o si ya hay una corrección en los cambios sin confirmar.

Comprobaciones automáticas al momento de la revisión: `pnpm typecheck` sin caché pasa en 10/10 paquetes, `pnpm lint` termina sin errores ni advertencias y `pnpm test` pasa **370/370** pruebas sobre PostgreSQL 17.

**Severidad**

| Nivel | Significado |
|---|---|
| Crítica | Pérdida o corrupción de dinero o datos, fuga de datos personales, escalada de privilegios, o algo que impide operar. |
| Alta | Error financiero o de seguridad probable en la operación normal. |
| Media | Defecto real con impacto acotado, o deuda que va a causar problemas pronto. |
| Baja | Menor. Casi todos los de este nivel se omiten aquí. |

Cuando la segunda revisión cambió la severidad, se indican las dos, por ejemplo "Alta → Media (verificada)".

**Estado actual**

| Estado | Significado |
|---|---|
| ABIERTO | El defecto sigue en el código actual. |
| PARCIAL | Hay una corrección sin confirmar que cubre solo una parte. |
| CORREGIDO (sin commit) | El árbol de trabajo ya lo corrige. Falta confirmarlo, probarlo y llevarlo a `main`. |

---

## 2. Resumen por área

| Área | Nota | Hallazgos graves |
|---|---:|---|
| Reglas financieras (`packages/dominio`) | 7.0 | Orden de cobro con convenios; cargo extra retroactivo |
| Modelo de datos y PostgreSQL | 7.5 | PII en `audit_log`; mínimo privilegio opcional |
| Caja y estado de cuenta | 6.5 | Pago doble; cancelar pagos con convenio |
| Pagos en línea (Quentli) | 5.5 | Integración no validada contra la API real |
| Ventas, catálogo y cotizaciones | 7.0 | Robo de cuenta del portal; cotización sin descuento |
| Posventa, reportes y crons | 6.0 | Crons solapados y truncados; reportes erróneos |
| Autenticación y permisos | 7.4 | Robo de cuenta por cambio de correo |
| Privacidad y criptografía | 6.5 | ARCO borra datos que la ley obliga a conservar; PII en logs |
| App admin | 6.5 | Idempotencia de caja; KPIs truncados |
| App portal y `packages/ui` | 7.0 | Solo medios |
| Infraestructura y respaldos | 5.5 | Sin PITR; restauración destructiva; sin alertas |
| Pruebas | 6.8 | Solo medios: sin concurrencia, webhook real ni E2E de posventa |
| Migración del sistema anterior | **3.5** | Varios bloqueantes |
| Documentación y gobernanza | 6.0 | Afirmaciones falsas (PITR) y regla de devolución mal descrita |
| **Global** | **6.5** | La autoevaluación del repo (9.8) no se sostiene |

**Lo que está bien hecho y conviene conservar:**

- Dinero en enteros (`Number.isSafeInteger`; `BigInt` en el producto del precio) y fechas de calendario ancladas en `America/Mexico_City`.
- Todos los casos de `casos-dorados.md` están implementados como pruebas exactas, además de pruebas de propiedad con fast-check.
- El patrón `Zod → autorizar → enTransaccion`, con la bitácora escrita por triggers.
- Una matriz única de permisos que falla cerrada (`packages/auth/src/capacidades.ts`).
- CURP, RFC y clave de elector cifrados con AES-256-GCM, cookies separadas por app y 2FA obligatorio para el staff.

---

## 3. Hallazgos críticos y altos

### 3.1 Cobranza y reglas financieras

#### F-01 · Las cuotas de convenio, incluso futuras, se cobran antes que la mensualidad vencida
- **Severidad:** Alta · **Estado actual:** CORREGIDO (29 nov 2026, en `main` desde `9feee26`; decisión D1; ver la bitácora del plan). Pruebas: `packages/dominio/test/orden-cobro.test.ts` y `packages/operaciones/test/orden-cobro-convenio.test.ts`.
- **Dónde (antes de la corrección):** `packages/dominio/src/finanzas/aplicacion-pagos.ts:241-255` (`PRIORIDAD_TIPO = {apartado:0, enganche:1, convenio:2, mensualidad:3}`, ordena primero por tipo y luego por fecha). Ese orden lo usan:
  - el estado de cuenta (`packages/operaciones/src/pagos/estado-cuenta.ts:158`);
  - la caja en modo "Automático (más antigua pendiente)", que reparte sin cuota objetivo (`pagos/caja.ts:234`, `apps/admin/src/app/(panel)/ventas/[id]/page.tsx:355`);
  - la pasarela, que responde `orden_cuotas` (`pagos/pasarela.ts:539`);
  - el botón de pago del portal (`portal/cliente.ts:126`, `primeraCuotaPendiente`).
- **Qué falla:** con un convenio vigente, todo pago va primero a las cuotas del convenio, aunque venzan en el futuro.
- **Escenario:** convenio de 3 cuotas de $5,512.50 y mensualidad de $7,968.75 vencida. El cliente paga $13,481.25 en caja ("mensualidad + convenio", el caso dorado de `casos-dorados.md:67`). El dinero adelanta dos cuotas del convenio, la mensualidad recibe $2,456.25 y sigue vencida, con $150 de recargo por semana. En el portal, el cliente no puede pagar su mensualidad hasta adelantar el convenio completo.
- **Cómo se corrige:** ordenar por fecha de vencimiento (y número) y usar el tipo solo para desempatar; apartado y enganche conservan su prioridad. Si negocio quiere priorizar el convenio, hacerlo solo con cuotas de convenio ya exigibles (vencimiento ≤ hoy). Agregar como prueba el caso dorado "mensualidad + convenio" para `ordenarCuotasParaCobro` y `repartirPagoEnCuotas`, y otra prueba del flujo del portal.

#### F-02 · Un cargo extra con fecha de inicio pasada reabre cuotas pagadas y les cobra recargo
- **Severidad:** Alta · **Estado actual:** CORREGIDO (29 nov 2026, en `main` desde `fb6d3c2`; decisión D2; ver la bitácora del plan). `crearCargoExtra` rechaza `fechaInicio` anterior a hoy (`fecha_inicio_pasada`) y el formulario del admin tiene `min` = hoy. Pruebas: `packages/operaciones/test/cargos-extra-fecha.test.ts`. No se corrigió el cálculo de recargo para cargos retroactivos que ya existan: con D2 ya no se pueden crear y v2 todavía no tiene datos reales. Si la migración (P9) trae cargos retroactivos, hay que revisarlo ahí.
- **Dónde (antes de la corrección):**
  - `packages/operaciones/src/pagos/cargos-extra.ts:30`: `fechaInicio: fecha`, sin límite inferior; el formulario no tiene `min`.
  - `packages/dominio/src/finanzas/aplicacion-pagos.ts:85-88`: el cargo se asigna a toda cuota que venza dentro de su rango.
  - `aplicacion-pagos.ts:164-176`: si hay un cargo pendiente, `liquidadoPrincipal=false` y el recargo se calcula desde el vencimiento original hasta hoy.
- **Escenario (reproducido con el dominio real):** una cuota que vencía el 2026-01-10 se pagó completa el 2026-01-05 (estado `pagada`, recargo 0). El 2026-11-28 se registra un cargo de $200 con inicio el 2026-01-01. La cuota pasa a `parcial`, vencida, con **$6,900 de recargo**.
- **Cómo se corrige (decisión de negocio):**
  1. Rechazar `fechaInicio` anterior a hoy, o anterior al primer vencimiento sin pagar.
  2. En `calcularSaldoCuota`, si lo único pendiente son cargos extra, contar el recargo desde la fecha de alta del cargo y no desde el vencimiento de la cuota.
  3. Agregar un caso dorado.

#### F-03 · Cancelar un pago aplicado a cuotas que un convenio ya reemplazó hace desaparecer la deuda
- **Severidad:** Alta · **Estado actual:** CORREGIDO (29 nov 2026, en `main` desde `e664839`; ver la bitácora del plan). `cancelarPago` rechaza con `pago_en_cuota_reemplazada` ("Cancela primero el convenio y después el pago") si alguna aplicación del pago apunta a una cuota no vigente. Pruebas: `packages/operaciones/test/cancelar-pago-convenio.test.ts`. Antes de la corrección, `cancelarPago` solo validaba que la venta no estuviera cancelada (`pagos/caja.ts:324-336`).
- **Qué falla:**
  - `crearConvenio` calcula la deuda con el capital y los cargos **pendientes**, es decir, ya descontando lo pagado (`posventa/convenios.ts:90`), y marca las cuotas como `reemplazada` (`convenios.ts:125`).
  - El estado de cuenta solo carga cuotas `vigente` si la venta no está cancelada (`estado-cuenta.ts:298`).
  - Al cancelar el pago, sus aplicaciones apuntan a una cuota que ya no se calcula, y ese monto no vuelve a deberse en ningún lado.
- **Cómo se corrige:** bloquear `cancelarPago` cuando alguna aplicación apunte a una cuota no vigente ("cancela primero el convenio"), o agregar la diferencia como cuota o cargo del convenio vigente. Agregar una prueba de integración.

#### F-04 · La caja puede registrar el mismo pago dos veces
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (29 nov 2026, en `main` desde `3df82f9`; ver la bitácora del plan). Además de lo de abajo: (a) la llave se revisa **después** de bloquear la venta, así que dos envíos simultáneos con la misma llave reciben el mismo pago; (b) desde la ventanilla del admin (`registrarPagoCaja(..., { ventanilla: true })`) la llave es obligatoria (`llave_requerida`), y transferencia, depósito y cheque exigen cuenta receptora y referencia (`referencia_requerida`). Pruebas: `packages/operaciones/test/caja-ventanilla.test.ts`. **Límite conocido:** dos pestañas abiertas generan llaves distintas; ese caso lo frena el índice de referencias bancarias en pagos con banco, pero no en efectivo. Historial del estado:
  - **Corregido sin commit:** `FormularioAccion` ahora acepta `idempotente`. Genera `crypto.randomUUID()`, lo conserva entre reintentos y lo descarta solo cuando el registro sale bien (`apps/admin/src/componentes/formulario-accion.tsx:46-55`). El formulario de caja lo usa (`apps/admin/src/app/(panel)/ventas/[id]/page.tsx:336`) y la operación responde con el pago previo si la llave ya existe (`pagos/caja.ts:171-172`).
  - **Sigue abierto:**
    1. La llave sigue siendo opcional en `EntradaPagoCaja` (`caja.ts:133`), así que otro cliente o formulario puede omitirla.
    2. Una pestaña duplicada genera su propia llave.
    3. El índice de referencias bancarias solo actúa si hay cuenta receptora (`caja.ts:205`).
- **Escenario original:** doble clic, dos pestañas o un reintento después de un error de red registraban dos pagos.
- **Cómo terminar la corrección:**
  1. Hacer la llave obligatoria en `EntradaPagoCaja` cuando el origen sea `caja`.
  2. Si se viola `pagos_idempotencia_unica` por concurrencia, responder con el pago original.
  3. Exigir `cuentaBancariaId` y `referenciaExterna` para transferencia, depósito y cheque.
  4. Agregar una prueba de dos envíos simultáneos con la misma llave.
  5. Confirmar los cambios en `main`.

### 3.2 Pagos en línea (Quentli)

> La integración se construyó y se probó contra un simulador propio (`packages/quentli/src/mock.ts`). Lo único real que hay como referencia es el sistema anterior, y difiere en varios puntos. **Ningún pago en línea debe salir a producción sin validarse en el sandbox real.**

#### F-05 · El cliente de Quentli se busca por `username` = id del sistema nuevo, que choca con los ids del sistema anterior
- **Severidad:** Crítica · **Estado actual:** ABIERTO
- **Dónde:**
  - `packages/quentli/src/cliente.ts:171-176`: busca por `filter[username][equals]=<externalId>` y devuelve el primer `cus_` que encuentra, sin comparar nombre ni correo.
  - Se llama con el id del cliente en el sistema nuevo (`pagos/pasarela.ts:639`, `pagos/crons-pasarela.ts:116`).
  - El sistema anterior creaba los clientes de Quentli con `username` = su propio `clienteid`. La migración asigna ids nuevos y no trae `quentli_customer_id` (`packages/migracion/src/extraer-pg.ts:38`).
- **Escenario:** el cliente nuevo #57 (antes #312) recibe su primera factura colgada del cliente de Quentli que el sistema viejo creó para su #57, que es otra persona. Los recordatorios, con lote, venta y monto, le llegan a esa otra persona.
- **Cómo se corrige:**
  1. Usar un `externalId` con espacio de nombres propio (`ruizos-cli-<id>` o un UUID).
  2. Al buscar, comparar correo o nombre y rechazar coincidencias ambiguas.
  3. En la migración, llevar `quentli_customer_id` usando la tabla de equivalencias.
  4. Agregar una prueba donde los ids viejos y nuevos se enciman.

#### F-06 · En producción el webhook exige timestamp, firma "canónica" e id de evento sin evidencia de que Quentli los envíe
- **Severidad:** Alta → Media (verificada; sigue siendo bloqueante para salir) · **Estado actual:** ABIERTO
- **Dónde:**
  - `apps/portal/src/app/api/pasarela/quentli/webhook/route.ts:39`: activa `exigirTimestamp` en producción.
  - `packages/quentli/src/webhook.ts:46-48,64-78,115-116`: rechaza si falta `x-quentli-timestamp`, firma `${ts}.${cuerpo}` y exige `id` o `eventId`.
  - El webhook del sistema anterior firmaba solo el cuerpo (`X-Quentli-Signature`), no usaba timestamp ni id de evento.
- **Escenario:** si Quentli manda la firma sobre el cuerpo y sin timestamp, se rechaza el 100 % de los eventos (401). Los pagos solo entrarían por el cron de respaldo, que además está truncado (F-15).
- **Cómo se corrige:**
  1. Obtener la documentación o el sandbox de Quentli y ajustar el header, el formato, el timestamp y el id.
  2. Mientras tanto, como el diseño ya vuelve a consultar el objeto en Quentli antes de aplicar, no perder el evento: registrarlo, reconsultarlo con límite de peticiones y usar el hash del cuerpo como id si no viene uno.
  3. Agregar una prueba con un vector de firma real.

#### F-07 · El cuerpo de `crearSesionPago` no coincide con el que usaba el sistema anterior
- **Severidad:** Alta → Media (verificada) · **Estado actual:** ABIERTO
- **Dónde:** `packages/quentli/src/cliente.ts:50-55,145-156` manda `items` con forma de factura (`{concept:{displayName,amount,currency},quantity}`), sin `customer` y con `successUrl`/`cancelUrl`. El sistema anterior mandaba `customer:{name,externalId}`, `items:[{description,amount,quantity,currency}]` y `returnUrl`. El simulador acepta las dos formas, así que no puede detectar la diferencia (`mock.ts:39-41`).
- **Impacto:** si Quentli rechaza el cuerpo, no se puede apartar ni pagar en línea (`pasarela_error`).
- **Cómo se corrige:** validar contra el sandbox. Mientras tanto, alinear el cuerpo con el del sistema que funciona y agregar pruebas de contrato con respuestas reales grabadas.

#### F-08 · Facturas de Quentli que siguen vivas cuando el cobro local se cancela
- **Severidad:** Alta · **Estado actual:** PARCIAL
  - **Corregido sin commit:** `packages/operaciones/src/pagos/soporte-pasarela.ts:23` agrega `cancelarFacturasQuentli`. Ya la llaman caja, condonación, cargos extra, convenios, traspasos y la cancelación de venta (`ventas/ventas.ts`).
  - **Sigue abierto:**
    1. Solo cancela objetos `inv_` (`soporte-pasarela.ts:28`); las sesiones `ps_` no se tocan.
    2. Es "mejor esfuerzo": si falla, solo deja un `logger.warn`, sin reintento ni alerta.
    3. Usa `POST /v1/invoices/:id/cancel` (`packages/quentli/src/cliente.ts:235`) y trata el 405 como éxito (`cliente.ts:237`). El sistema anterior cancelaba con `DELETE /v1/invoices/:id`. Si el endpoint no existe, la factura queda viva sin que nadie se entere.
- **Escenario original:** el cliente paga en caja, pero la factura con `SEND_REMINDER` sigue mandando recordatorios. Paga también en línea, y el segundo pago queda en `revisarReembolso`.
- **Cómo terminar la corrección:** guardar cada cancelación pendiente en una tabla de salida (outbox) que un job procese con reintentos y alerta; confirmar el endpoint real en el sandbox; cubrir `ps_`; agregar en mantenimiento un barrido de "cobros cancelados en BD con objeto vivo en Quentli".

#### F-09 · Las facturas abiertas del sistema anterior quedan vivas después del corte
- **Severidad:** Alta · **Estado actual:** ABIERTO
- **Dónde:** `packages/migracion/src/extraer-pg.ts:38` no lee `corridafinanciera.quentli_invoice_id`. El webhook busca el cobro por `pasarela_objeto_id`, no lo encuentra, y el reproceso deja de intentarlo después de 5 intentos (`crons-pasarela.ts:418,468`). Mientras tanto, `prepararCobrosProximos` crea facturas nuevas para las mismas cuotas.
- **Escenario:** el cliente paga la factura vieja desde el correo; el pago nunca se aplica y la factura nueva lo sigue cobrando.
- **Cómo se corrige:** antes del corte, inventariar las facturas abiertas y cancelarlas en Quentli, o importarlas como cobros pendientes ligados a su cuota nueva. Agregar este paso al runbook de salida.

### 3.3 Seguridad, permisos y privacidad

#### F-10 · Cambiar el correo de un cliente desde el admin permite quedarse con su cuenta del portal
- **Severidad:** Alta · **Estado actual:** CORREGIDO (29 nov 2026, en `main` desde `4bd9590`; ver la bitácora del plan). El correo que captura el personal ya no se copia al correo de acceso: la cuenta anterior se suspende (`sin-correo-c<cliente>-<usuario>@suspendido.invalid`), se desliga del expediente y se recupera solo con una invitación nueva. Pruebas: `packages/operaciones/test/seguridad-cuenta-portal.test.ts`.
- **Dónde (antes de la corrección):** `packages/operaciones/src/clientes/clientes.ts:176-206`. Cuando cambia el correo de un cliente con cuenta, hace `tx.update(usuarios).set({ email: emailNuevo })`, sin verificar la dirección nueva ni avisar a la anterior. Solo exige `editar_clientes`, que tienen admin, vendedor, **vendedor_externo (sus propios clientes)**, contratos y desarrollo_ri (`packages/auth/src/capacidades.ts:36`). Better Auth envía la recuperación a `user.email` (`packages/auth/src/servidor.ts:71-72`) y los clientes no tienen 2FA obligatorio.
- **Escenario:**
  1. Un vendedor externo cambia el correo de su cliente a uno que él controla.
  2. Pide "recuperar contraseña" en el portal y entra como el cliente.
  3. Ve pagos y contratos, inicia pagos, y la exportación ARCO le entrega CURP, RFC y clave de elector descifrados (`privacidad/arco.ts:475,491`), aunque él no tenga `ver_datos_sensibles`.
- **Cómo se corrige:**
  1. No propagar a `usuarios.email` el correo que edita el personal.
  2. Para cambiar el correo de acceso: desligar la cuenta y emitir una invitación nueva (con el reto telefónico que ya existe), o confirmar desde el correo nuevo y avisar al anterior.
  3. Restringir ese cambio a admin o a una capacidad propia.
  4. Agregar una prueba negativa.

#### F-11 · La anonimización (ARCO o retención) deja los datos personales intactos en `audit_log`, que es inmutable
- **Severidad:** Alta → Media (verificada) · **Estado actual:** ABIERTO
- **Dónde:**
  - `packages/db/migraciones/0006_clientes_ventas_bitacora.sql:7-8`: `clientes_auditar` excluye solo los tres campos cifrados. `auditar()` guarda `to_jsonb(OLD)` (`0004:17-18`).
  - También se auditan completos beneficiarios, tickets y mensajes de soporte, prospectos, cotizaciones e invitaciones.
  - `audit_log` rechaza UPDATE, DELETE y TRUNCATE (`0001`, `scripts/hardening-roles-db.sql:69`).
- **Escenario:** después de anonimizar, `SELECT antes FROM audit_log WHERE tabla='clientes' AND registro_id='<id>'` devuelve el nombre, el correo, los teléfonos, el domicilio, el cónyuge y el lugar de nacimiento.
- **Cómo se corrige:**
  1. Que `auditar()` reciba la lista de columnas personales y guarde solo el nombre de la columna que cambió (o un HMAC), no el valor.
  2. Alternativa: cifrar `antes`/`despues` con una llave por cliente y destruirla al anonimizar (borrado criptográfico).
  3. Definir con jurídico la retención de la bitácora.
  4. Agregar una prueba que anonimice un cliente y busque su nombre, correo y teléfono en `audit_log`.

#### F-12 · La cancelación ARCO borra de inmediato datos fiscales y de identificación que la ley puede obligar a conservar
- **Severidad:** Alta · **Estado actual:** ABIERTO
- **Dónde:** `packages/operaciones/src/privacidad/arco.ts:348` solo bloquea ventas `apartada`, `en_enganche` o `activa`; con ventas `liquidada` o `cancelada` procede. Luego anula RFC, CURP, clave de elector, domicilio y cónyuge (`arco.ts:137-151`) y borra las identificaciones del almacenamiento (`arco.ts:401`). La skill de privacidad pide "conservar lo que exige la ley fiscal", la retención está pendiente con el abogado (`preguntas-abiertas.md`) y el aviso cita la LFPIORPI como finalidad (`privacidad/aviso.ts:40`).
- **Cómo se corrige:** separar el **bloqueo** (acceso restringido, sin finalidades) de la **supresión**, que solo debe ocurrir cuando venza el plazo legal configurable. Hasta que el abogado decida, la cancelación ARCO bloquea y no suprime. Decidir también qué pasa con los contratos PDF que contienen CURP y RFC.

#### F-13 · Los errores de base de datos escriben en los logs los parámetros SQL con datos personales
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (30 nov 2026, en `main` desde `c16048d`; ver la bitácora del plan). (a) `packages/operaciones/src/infra/errores.ts`: `describirErrorSeguro` guarda de un error de base solo el tipo, el SQLSTATE, la restricción, la tabla y la columna; de los demás, el mensaje sin parámetros SQL, correos, teléfonos, CURP ni RFC. (b) Pino limpia siempre los campos `err` y `error`, así que los ~20 lugares que registraban `e.message` quedan cubiertos sin tocarlos uno por uno. (c) `job_runs.error`, que se ve en `/integridad`, guarda la descripción segura. (d) **Hallado al verificar:** Next.js imprime por su cuenta (`console.error`) el error crudo de una página, con `params`. En producción, `instrumentation.ts` envuelve `console.error` con la misma limpieza; en desarrollo se deja el detalle completo. **Además, folio de error:** cada error inesperado se registra con un folio (`E-7K3Q9P` en acciones y descargas; el `digest` de Next.js en páginas) que el usuario ve en el mensaje o en la pantalla de error, y en el portal un botón "Reportar este error" abre Soporte con el folio ya escrito. Pruebas: `packages/operaciones/test/errores-con-folio.test.ts`. Comprobado en el navegador con la base detenida: la pantalla mostró "Folio del error: 3550099710" y el log, la misma entrada con `{ tipo: DrizzleQueryError, codigo: ECONNREFUSED }` y la ruta como patrón.
- **Dónde (antes de la corrección):** `apps/admin/src/servidor/ejecutar.ts:27` y `apps/portal/src/servidor/ejecutar.ts:23` registran `${e.name}: ${e.message}`. En drizzle-orm 0.45.4, `DrizzleQueryError.message` incluye `Failed query: …\nparams: …`. La redacción de Pino (`infra/logger.ts:26-32`) funciona por nombre de clave y no revisa ese texto.
- **Cómo se corrige:**
  1. Registrar solo `e.name`, el `SQLSTATE` de `e.cause` y un id de correlación.
  2. Agregar un serializador `err` en Pino que descarte `params`.
  3. Agregar una prueba que fuerce un error de BD y verifique que el log no contiene el correo.

#### F-14 · El mínimo privilegio en PostgreSQL es opcional: por defecto la app corre como superusuario
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (7 dic 2026, P8-B1; ver la bitácora del plan). (a) `docker-compose.prod.yml`: `migrate` aborta en producción si falta `APP_DB_PASSWORD` y ejecuta siempre `scripts/hardening-roles-db.sql` (que ahora revoca además `CREATE, TEMPORARY ON DATABASE` a `PUBLIC` y `ruiz_app`); `admin` y `portal` soportan archivo separado `${APP_ENV_FILE:-.env}` y blanquean en `environment:` `POSTGRES_PASSWORD`, `DATABASE_URL_MIGRACIONES` y `APP_DB_PASSWORD`; `pgbouncer` espera a `migrate` y autentica `ruiz_app` con `APP_DB_PASSWORD`. (b) `scripts/verificar-pre-salida.mjs` (`evaluarEntornoProduccion`, `verificarPrivilegiosRolDbEnVivo`): en `--estricto` marca `FALLO` si `DATABASE_URL` no usa `ruiz_app` o si al consultar `pg_roles`/`pg_database` en vivo el rol tiene `rolsuper`, propietario de BD, `rolcreatedb`, `rolcreaterole` o `rolbypassrls`. (c) `scripts/setup-entorno.mjs` autogenera `APP_DB_PASSWORD`, y `.env.example` / `README.md` documentan `ruiz_app` como obligatorio. Pruebas reales sobre PostgreSQL 17 conectado como `ruiz_app`: `packages/operaciones/test/minimo-privilegio-e-infra-p8b1.test.ts`.
- **Dónde (antes de la corrección):**
  - `docker-compose.prod.yml:84-86`: el endurecimiento solo corre `if [ -n "$APP_DB_PASSWORD" ]`.
  - `.env.example` usa `DATABASE_URL=postgres://ruiz:…` y el README la recomienda (`README.md:110`); el `POSTGRES_USER` de la imagen oficial es SUPERUSER.
  - admin, portal y cron cargan el `.env` completo, con `POSTGRES_PASSWORD` y `DATABASE_URL_MIGRACIONES` (`docker-compose.prod.yml:97,139,182`).
  - `scripts/verificar-pre-salida.mjs:174-177` solo avisa.
  - En el perfil `scale`, PgBouncer solo conoce al usuario `ruiz` (`docker-compose.prod.yml:297-302`).
- **Impacto:** una inyección o ejecución remota en la app permite `ALTER TABLE audit_log DISABLE TRIGGER`, `TRUNCATE pagos` o `COPY … TO PROGRAM`. Las garantías de inmutabilidad dejan de existir.
- **Cómo se corrige:**
  1. Que `migrate` falle en producción si falta `APP_DB_PASSWORD`.
  2. Que `prod:check` marque FALLO si el usuario de `DATABASE_URL` es dueño o superusuario (consultando `rolsuper` en vivo).
  3. Separar `.env.app` (sin credenciales de migración) del de `migrate` y respaldo.
  4. Configurar el `userlist` de PgBouncer con `ruiz_app`.
  5. Agregar una prueba en Testcontainers que aplique `hardening-roles-db.sql` y compruebe, conectada como `ruiz_app`, que no puede alterar `audit_log`, `consentimientos` ni `pagos`.

### 3.4 Tareas programadas y reportes

#### F-15 · El planificador relanza cada minuto los jobs que pasan de 60 s, sin candado: corridas solapadas y facturas duplicadas
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (29 nov 2026, en `main` desde `8183c1f`; ver la bitácora del plan). `ejecutarJob` no deja correr la misma tarea dos veces a la vez (`ErrorJobEnCurso`, el endpoint responde 409 y el planificador lo registra como "sigue en ejecución"). Las corridas abandonadas por más de 30 min se marcan como error y dejan de bloquear. `prepararCobrosProximos` revisa si ya existe el cobro **después** de bloquear la venta. Pruebas: `packages/operaciones/test/crons-sin-encimarse.test.ts`. **No incluido:** el índice único parcial `cobros(cuota_id) WHERE estado='pendiente'`, porque una factura del cron (`inv_`) y una sesión del portal (`ps_`) pueden convivir para la misma cuota; se evaluará en P4 con el sandbox.
- **Dónde (antes de la corrección):**
  - `deploy/cron-runner.mjs:147`: `AbortSignal.timeout(60_000)`; si falla, no guarda la ejecución y lo relanza en el siguiente ciclo.
  - No hay `pg_try_advisory_lock` en `apps/admin/src/servidor/cron.ts` ni en `packages/operaciones/src/jobs.ts`.
  - En `prepararCobrosProximos`, la comprobación `yaExiste` (`crons-pasarela.ts:96-107`) ocurre **antes** de bloquear la venta con `cargarEstadoCuentaEnDb(..., { bloquear: true })` (`crons-pasarela.ts:109`), y no hay un índice único de cobro pendiente por cuota: solo `cobros_objeto_unico` (`packages/db/src/esquema/finanzas.ts:107`).
- **Escenario:** el primer día hay 200 cuotas con llamadas a Quentli de unos 0.5-1 s cada una. La corrida A pasa de 60 s, y B arranca mientras A sigue en el servidor. Las dos crean cobro y factura para la misma cuota.
- **Cómo se corrige:**
  1. Tomar `pg_try_advisory_lock(hash(job))` en `ejecutarJob` y responder 409 "en curso".
  2. Que el runner trate el 409 o el aborto como "en ejecución", con backoff.
  3. Mover `yaExiste` después del `FOR UPDATE`.
  4. Crear un índice único parcial `cobros(cuota_id) WHERE estado='pendiente'`.
  5. Sacar las llamadas HTTP de la transacción.

#### F-16 · Crons con `.limit(200)` sin cursor: siempre procesan los mismos registros
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (30 nov 2026, en `main` desde `62e9162`; ver la bitácora del plan). Los tres crons recorren su tabla por páginas con cursor (`recorrerPorPaginas` en `packages/operaciones/src/jobs.ts`) hasta el final, con un tope de 1,000 registros por corrida. Si el tope no alcanza, el resumen trae `pendientesRestantes` y `continuarDesdeId`, y la corrida siguiente sigue desde ahí (`ejecutarJob` le pasa el resumen de la anterior). `prepararCobrosProximos` descarta en la consulta (`NOT EXISTS`) las cuotas que ya tienen cobro pendiente. Pruebas: `packages/operaciones/test/crons-paginados.test.ts`; con 250 cobros pendientes, el código anterior revisaba solo 200. **Pendiente (F-26):** avisar cuando `pendientesRestantes` sea mayor que 0.
- **Dónde (antes de la corrección):** `crons-pasarela.ts:88` y `:181`, `posventa/convenios.ts:373` en `sincronizarConvenios`.
- **Qué falla:** `actualizarCobrosVencidos` toma los 200 cobros pendientes más antiguos por id, que son justo los de clientes morosos permanentes. Los demás nunca reciben la actualización del recargo ni el sondeo de pago, que es la red de seguridad si se pierde el webhook. Lo mismo pasa con `prepararCobrosProximos` y `sincronizarConvenios`.
- **Cómo se corrige:**
  1. Excluir en SQL lo que no requiere acción (`NOT EXISTS` cobro pendiente).
  2. Paginar con cursor hasta terminar, o rotar por `updated_at`.
  3. Reportar `pendientes_restantes` y alertar si es mayor que 0.

#### F-17 · La analítica de cobranza toma los 5,000 pagos más antiguos
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (7 dic 2026, P6-A; ver la bitácora del plan). `obtenerAnaliticaCobranza` (`packages/operaciones/src/reportes/reportes.ts`) ahora agrega directamente en PostgreSQL (`SUM`/`COUNT ... FILTER` y `GROUP BY` por fecha, forma de pago y cuenta receptora) sin tope de 5,000 filas en memoria, con una ventana por defecto de 90 días (`periodoAplicado: { desde, hasta, porDefecto90Dias }`) visible en el tablero `/` y en `/pagos`. Pruebas con 5,005 pagos: `packages/operaciones/test/reportes-escala-y-traspaso-p6a.test.ts`.
- **Dónde (antes de la corrección):** `obtenerAnaliticaCobranza` usaba `orderBy(asc(pagos.fechaPago)).limit(5000)` en `packages/operaciones/src/reportes/reportes.ts:470-471`.
- **Escenario:** con 30,000 pagos históricos migrados, los "últimos días" del tablero son de 2019 o 2020.
- **Cómo se corrige:** agregar en SQL (`SUM`/`COUNT ... GROUP BY` fecha, forma de pago y cuenta) con un periodo por defecto (por ejemplo, 90 días) visible en la interfaz.

#### F-18 · KPIs, cartera vencida y CSV de cobranza calculados sobre listas truncadas y presentados como totales
- **Severidad:** Alta · **Estado actual:** CORREGIDO (7 dic 2026, P6-A; ver la bitácora del plan). (a) `/ventas` usa `listarVentasPaginado` (`packages/operaciones/src/ventas/ventas.ts`) con contadores globales `COUNT ... FILTER` en SQL, búsqueda SQL y paginación visible ("Mostrando N de M"). (b) `/cotizador` usa `listarLotesDisponiblesCotizador` (`packages/operaciones/src/catalogo/lotes.ts`) y `cargarLotesDisponiblesDesarrolloAccion`, eliminando el tope global de 150 lotes. (c) `/clientes` usa `listarClientesPaginado` con totales SQL (`total`, `conCorreo`, `conTelefono`) y paginación visible, y los selectores de cliente en `/cotizador` y traspasos (`/ventas/[id]`) utilizan `SelectorClienteServidor` + `buscarClientesSelectorAccion` contra PostgreSQL. (d) `obtenerCarteraVendedor`, `listarCotizaciones` y `listarProspectos` aplican filtros de búsqueda y alcance `soloMias` en SQL y calculan los KPIs de cartera mediante agregados `COUNT`/`SUM ... FILTER` en PostgreSQL. Pruebas con > 150 lotes y > 200 ventas/clientes/cotizaciones/prospectos: `packages/operaciones/test/reportes-escala-y-traspaso-p6a.test.ts`.
- **Cómo se corrige:** calcular los agregados con `COUNT`/`SUM ... FILTER` separados del listado; paginar y mostrar "mostrando N de M"; aplicar búsqueda y filtros en SQL; usar selectores con búsqueda en el servidor; agregar pruebas con más filas que el límite.

#### F-19 · El PDF de estado de cuenta muestra al nuevo titular datos del titular anterior
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (7 dic 2026, P6-A; ver la bitácora del plan). `obtenerCorteTraspasoCliente` y `aislarEstadoCuentaParaCliente` (`packages/operaciones/src/pagos/estado-cuenta.ts`) se aplican en `obtenerEstadoCuentaVenta`, `obtenerMiVentaPortal`, `listarMisPagosPortal` y `ensamblarDatosEstadoCuentaPdf`/`generarEstadoCuentaVentaPdf`: para un actor cliente cuya venta fue traspasada, se ocultan los ajustes previos al traspaso y el `motivoDescuento` anterior (conservando el monto del descuento) y el PDF muestra únicamente el total agregado `"Pagado por titulares anteriores"` (`pagadoTitularesAnterioresCentavos`) sin revelar nombres, referencias ni motivos del titular anterior. Pruebas de traspaso + PDF descomprimido: `packages/operaciones/test/reportes-escala-y-traspaso-p6a.test.ts`.
- **Cómo terminar la corrección:** para un actor cliente, filtrar los ajustes creados antes del traspaso, mostrar del periodo anterior solo un agregado ("pagado por titulares anteriores: $X") y agregar una prueba de traspaso + PDF.

### 3.5 Ventas

#### F-20 · Convertir una cotización en apartado ignora el descuento y el precio cotizados
- **Severidad:** Alta · **Estado actual:** CORREGIDO (30 nov 2026, en `main` desde `e01d4e8`; decisión D3; ver la bitácora del plan). Al convertir, la venta toma de la cotización el precio de lista, el descuento y el precio final; el descuento queda autorizado por quien creó la cotización (crearla con descuento ya exige `autorizar_descuento`) con el motivo "Descuento autorizado en la cotización #N". Al formalizar, ese descuento se conserva si no se captura otro, aunque formalice alguien sin permiso de descuentos; cambiarlo o quitarlo exige `autorizar_descuento`. El formulario de formalización lo muestra y lo precarga. Se conserva la protección `precio_lote_modificado`: si el lote bajó hasta el enganche cotizado o menos, se pide una cotización nueva. **Pendiente de negocio:** si baja moderadamente, hoy se respeta el precio cotizado, que es más alto. Pruebas: `packages/operaciones/test/cotizacion-congela-precio.test.ts`; con el código anterior la venta quedó en $550,000 sin descuento, el escenario descrito abajo.
- **Dónde (antes de la corrección):** `packages/operaciones/src/ventas/cotizaciones.ts:582-583` crea la venta con `precioListaCentavos` y `precioCentavos` iguales a `lote.precioCentavos` (el precio actual del lote) y solo hereda enganche y plazo (`:585-586`). El formulario de formalización tampoco precarga el descuento (`apps/admin/src/app/(panel)/ventas/[id]/formalizar.tsx:30-41`).
- **Escenario:** el admin autoriza una cotización de $500,000 con $25,000 de descuento, y el PDF sellado dice $475,000. Dentro de la vigencia sube el precio por m². La venta y el contrato quedan en $550,000 sin descuento.
- **Cómo se corrige:** guardar en la venta el descuento propuesto (con su motivo y quién lo autorizó) y precargarlo al formalizar. Decidir con negocio si una cotización vigente congela el precio; si es así, usar `cot.precioListaCentavos` o bloquear la conversión cuando el precio cambió.

#### F-21 · El límite anti-acaparamiento solo existe en el portal; el personal puede apartar sin límite
- **Severidad:** Alta → Media (verificada) · **Estado actual:** ABIERTO
- **Dónde:** `apartarLote`, `crearYApartarLote` (`ventas/ventas.ts:53-176`) y la conversión de cotizaciones no tienen tope ni enfriamiento. El enfriamiento de 72 h y el máximo de un apartado solo están en `apartarLoteEnLinea` (`pagos/pasarela.ts:405-425`). Además, el enfriamiento filtra por el **mismo lote** (`eq(ventas.loteId, datos.loteId)`, `pasarela.ts:413`), así que no impide apartar otro. `vencerApartados` solo escribe un log, por la política "solo el personal libera terrenos".
- **Escenario:** un vendedor externo da de alta 40 "prospectos" solo con nombre y aparta 40 lotes. Ninguno se libera solo.
- **Cómo se corrige (decisión de negocio):** un tope de apartados sin pago por vendedor y por cliente, aplicado con bloqueo en la operación; enfriamiento por cliente; y una bandeja con aviso de apartados vencidos.

### 3.6 Infraestructura y respaldos

#### F-22 · Si la exportación del respaldo falla, el planificador genera un respaldo completo por minuto hasta llenar el disco
- **Severidad:** Crítica (cuando está activa la exportación automática, que es lo que recomienda F-23) · **Estado actual:** CORREGIDO (7 dic 2026, P8-A; ver la bitácora del plan). (a) `scripts/respaldo-sistema.mjs` exporta e importa `.ruizbackup.enc` en *streaming* (`exportarCarpetaPortatilStreaming` / `desempaquetarArchivoPortatilStreaming`) sin cargar archivos completos en memoria, verifica espacio libre con `statfs`, escribe en temporales `.respaldo-tmp-*` con renombrado atómico y limpia temporales ante `SIGTERM`/`SIGINT`. (b) `deploy/cron-runner.mjs` (`ejecutarRespaldoYExportacionCiclo` y `evaluarTareaDiariaConBackoff`) registra por separado el éxito de `respaldo_diario` y `respaldo_export_diario` y aplica *backoff* exponencial (15 min / 30 min) con tope de 3 intentos por día UTC. Pruebas: `packages/operaciones/test/respaldos-seguros-p8.test.ts`.
- **Dónde (antes de la corrección):**
  - `deploy/cron-runner.mjs:162-210`: con `BACKUP_AUTO_ENABLED=true` hace el respaldo completo (`--verificar`). Si `BACKUP_AUTO_EXPORT=true`, después exporta y aplica la retención, y solo al final guarda la marca de éxito (`:204-205`). Si cualquiera de esos pasos falla, el `catch` (`:207-208`) solo escribe `console.error`. Sin marca, el respaldo diario vuelve a lanzarse en el siguiente ciclo del planificador, que revisa cada minuto, y cada intento deja otra carpeta de respaldo completa.
  - La exportación lee cada archivo completo en memoria (`readFile`, `scripts/respaldo-sistema.mjs:691`), lo comprime con `gzipSync` (`:621`) y cifra con `Buffer.concat` (`:486-488`). El contenedor `cron` tiene `mem_limit: 384m` (`docker-compose.prod.yml:177`), así que con un `.storage` de cierto tamaño la exportación muere por falta de memoria todos los días.
- **Cómo se corrige:**
  1. Exportar en streaming (`createReadStream → gzip → cipher`).
  2. Registrar por separado el éxito del respaldo base y el de la exportación.
  3. Backoff con un máximo de intentos por día.
  4. Limpiar las carpetas parciales con SIGTERM y revisar el espacio libre antes de empezar.

#### F-23 · No hay recuperación a un punto en el tiempo (PITR) aunque la documentación dice que sí
- **Severidad:** Alta · **Estado actual:** CORREGIDO (7 dic 2026, P8-A; decisión D9; ver la bitácora del plan). Por D9 no se implementa PITR local: se acepta un RPO máximo de 24 h con exportación cifrada diaria obligatoria (`BACKUP_AUTO_EXPORT=true` por defecto en `docker-compose.prod.yml`, `deploy/cron-runner.mjs` y `.env.example`; `scripts/setup-entorno.mjs` genera `BACKUP_EXPORT_PASSPHRASE`; `scripts/verificar-pre-salida.mjs --estricto` marca `FALLO` si la exportación está desactivada o sin frase de paso). Se corrigieron las afirmaciones de PITR en `docs/infraestructura-y-operacion.md`, `docs/auditoria-estado-actual.md`, `docs/arquitectura-y-avances.md` y `docs/guia-despliegue-autonomo-y-escalabilidad.md`, y se agregó la casilla de aceptación formal de D9 (más riesgos aceptados D4/D5) en `docs/checklist-aprobacion-direccion.md`. Pruebas: `packages/operaciones/test/respaldos-seguros-p8.test.ts`.
- **Dónde (antes de la corrección):**
  - El servicio `db` (`docker-compose.prod.yml:27-51`) no tiene `archive_mode`, `archive_command` ni `wal_level`, y no hay pgBackRest ni WAL-G en el repo.
  - El único respaldo es un `pg_dump` diario (`BACKUP_HORA_UTC=9`) en el mismo host, y la exportación externa viene desactivada (`BACKUP_AUTO_EXPORT=false`).
  - Aun así, `docs/infraestructura-y-operacion.md:16` dice "respaldos lógicos + PITR". La decisión original (`docs/proyecto-nuevo/00-decisiones-stack.md`) pedía Postgres administrado con PITR.
- **Impacto:** se puede perder hasta un día de pagos, y todo depende de un solo servidor.
- **Cómo se corrige:** volver a Postgres administrado con PITR, o configurar pgBackRest o WAL-G con archivado continuo fuera del host (retención ≥ 14 días). Activar la copia externa por defecto. Acordar por escrito con dirección el RPO y el RTO. Corregir la documentación.

#### F-24 · `pnpm backup:restore` borra la base sin confirmación y en un paso separado del `pg_restore`
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (7 dic 2026, P8-A; ver la bitácora del plan). `scripts/respaldo-sistema.mjs` (`validarConfirmacionRestauracion` y `ejecutarRestauracion`) exige `--confirmar-restauracion --confirmar-bd <nombre_bd>` (y `--confirmar-produccion` en `NODE_ENV=production`), rechaza si existen conexiones activas en la BD salvo `--forzar-desconexion`, genera un respaldo de seguridad automático previo en `.backups/pre-restore/` antes de tocar la base y restaura sobre una BD temporal con intercambio atómico (`ALTER DATABASE ... RENAME TO`, dejando intacta la base original si `pg_restore` falla). Pruebas: `packages/operaciones/test/respaldos-seguros-p8.test.ts`.
- **Dónde (antes de la corrección):** `scripts/respaldo-sistema.mjs:362` ejecuta `DROP SCHEMA IF EXISTS public CASCADE; …` en una llamada aparte, que se confirma sola, y solo después corre `pg_restore --single-transaction`. No pide confirmación, no revisa si es producción y no toma un respaldo previo.
- **Cómo se corrige:**
  1. Exigir `--confirmar-restauracion` y teclear el nombre de la base.
  2. Negarse en producción sin una bandera adicional.
  3. Hacer un `pg_dump` de seguridad automático antes del DROP.
  4. Restaurar en una base temporal y renombrarla.
  5. Detener admin, portal y cron antes de empezar.

#### F-25 · La restauración nunca se prueba de punta a punta y la importación rechaza paquetes de más de 512 MB
- **Severidad:** Alta → Media (verificada) · **Estado actual:** CORREGIDO (7 dic 2026, P8-A; ver la bitácora del plan). `exportarRespaldoCifrado` e `importarRespaldoCifrado` operan en *streaming* sin límite de 512 MiB en memoria (`BACKUP_MAX_UNCOMPRESSED_BYTES`, por defecto 64 GiB) conservando compatibilidad con `RUIZBK1\0`. La prueba de integración `packages/operaciones/test/respaldos-seguros-p8.test.ts` (que corre en `pnpm test` local y en CI) ejecuta de punta a punta `respaldar → exportar → importar → restaurar → auditarIntegridadSistema` sobre una base temporal real en PostgreSQL 17.
- **Dónde (antes de la corrección):** `MAX_BYTES_DESCOMPRIMIDO = 512 MiB` con `gunzipSync` (`scripts/respaldo-sistema.mjs:33,630`), mientras que la exportación no tiene tope. La "verificación" solo compara hashes y revisa `pg_restore --list`.
- **Cómo se corrige:** importar y exportar en streaming; agregar al CI una prueba de respaldar → exportar → importar → restaurar → `auditarIntegridadSistema`; programar un simulacro mensual que mida el tiempo de recuperación.

#### F-26 · Ninguna falla avisa a nadie
- **Severidad:** Alta · **Estado actual:** CORREGIDO (7 dic 2026, P8-B2; ver la bitácora del plan). (a) `packages/operaciones/src/infra/alertas.ts`: `evaluarYEnviarAlertasOperativas` envía alertas consolidadas y deduplicadas por correo SMTP/Resend (`ALERTA_EMAIL` / `EMAIL_SOPORTE` / `admin` activo, enfriamiento en `limites_peticiones`) ante errores de cron o del runner de respaldos (`.ultimo-error-respaldo.json`), respaldo > 26 h, diferencias en conciliación Quentli, eventos sin procesar > 15 min, cobros `en_revision` y disco ≥ 80 %. (b) `apps/admin/src/servidor/cron.ts` audita rechazos `401` (`auth_cron_rechazada` en `job_runs` con throttle) y alerta fallos `500` con folio. (c) `GET /api/salud?profundo=1` (en Admin y Portal, con `HEARTBEAT_SECRET` opcional) expone estado profundo de respaldo, jobs, disco, webhooks y cobros en revisión, y `/integridad` muestra antigüedad del respaldo y uso de disco. Pruebas: `packages/operaciones/test/alertas-salud-y-s3-p8b2.test.ts`.
- **Dónde (antes de la corrección):**
  - El planificador solo hace `console.error` (`deploy/cron-runner.mjs:151,158,208`).
  - Un 401 por `CRON_SECRET` mal configurado no deja fila en `job_runs` (`apps/admin/src/servidor/cron.ts:19-21`).
  - `ejecutarJob` marca `ok` aunque el resumen traiga errores (`packages/operaciones/src/jobs.ts:19-24`).
  - `/integridad` no revisa la antigüedad del respaldo, y `/api/salud` solo mide la base.
  - No hay Sentry ni otro aviso; la autoevaluación da por cerrada la observabilidad (P2-3).
- **Cómo se corrige:**
  1. Enviar alertas por el SMTP ya configurado ante: error del runner, respaldo con más de 26 h, diferencias de conciliación, eventos sin procesar por más de 15 min, cobros en revisión y disco por encima del 80 %.
  2. Agregar un estado `parcial` en `job_runs`.
  3. Agregar un heartbeat (`/api/salud?profundo` con la antigüedad del último respaldo y del último job) vigilado desde fuera del servidor.

### 3.7 Migración del sistema anterior (`packages/migracion`)

> Es el área más débil. En el estado actual **no debe ejecutarse contra datos reales.**

#### F-27 · Los pagos se aplican sin respetar la semántica del sistema anterior
- **Severidad:** Crítica · **Estado actual:** ABIERTO
- **Dónde:**
  - `packages/migracion/src/migrar.ts:810-811`: `recApp = min(recargo, monto); capApp = monto - recApp`, todo como capital.
  - `migrar.ts:815-816`: si eso supera la cuota, el pago va a cuarentena ("sobrepago heredado").
  - `migrar.ts:900`: `servicios_extra` positivo se registra como concepto "servicios" sin cuota, y uno negativo manda el pago a cuarentena (`:773`).
  - En el legado, `montopagado` incluye los cargos extra (`PagoForm.tsx:304-314`) y `servicios_extra` es saldo a favor, con valores negativos al consumirlo (`PagoForm.tsx:367-399`).
- **Impacto:** cuarentenas masivas y saldos distintos a los del legado.
- **Cómo se corrige:** volver a aplicar cada pago con `repartirPagoEnCuotas` del dominio (recargo → cargo_extra → capital → siguiente cuota, decisión #2), modelar `servicios_extra` como saldo a favor o su consumo, y validar el saldo por cuota contra el legado.

#### F-28 · El extractor consulta columnas que no existen en el esquema del sistema anterior
- **Severidad:** Alta → Media (verificada; bloquea la ejecución) · **Estado actual:** ABIERTO
- **Dónde:**
  - `extraer-pg.ts:33` pide `desarrollo.ubicacion`, que no existe.
  - `extraer-pg.ts:36` pide `numeroexterior`, `cp` y `municipio`; el legado usa `numeroext`, `codigopostal` y `municipio_ciudad`.
  - `extraer-pg.ts:37` aplica `.catch(() => [])` a `auth.users` dentro de la transacción, que en PostgreSQL la deja abortada (25P02).
- **Cómo se corrige:** alinear los nombres de columna con `src/types/database.ts` y con un dump real; leer `auth.users` fuera de la transacción o con SAVEPOINT; agregar una prueba de integración con el esquema reconstruido de `local-dev`.

#### F-29 · La "validación al centavo" no puede fallar
- **Severidad:** Alta → Media (verificada) · **Estado actual:** ABIERTO
- **Dónde:**
  - `migrar.ts:1098` excluye del total esperado los pagos en cuarentena.
  - `cuadraAlCentavo` (`migrar.ts:1143`) solo mira las diferencias por venta y los pagos descuadrados, y no reporta el monto en cuarentena.
  - En modo `--ejecutar`, la transacción se confirma sin importar el resultado de la validación.
  - Los pagos con `estatus` NULL, que el legado cuenta como pagados, van a cuarentena (`mapeo.ts:69-73`).
- **Cómo se corrige:** exigir Σ legado = Σ migrado + Σ cuarentena, por venta y global, con los montos visibles; hacer rollback en `--ejecutar` si hay diferencias o si la cuarentena supera un umbral; comparar saldos con `@ruiz/dominio`.

#### F-30 · Apartados y enganches pagados aparecen como impagos
- **Severidad:** Alta · **Estado actual:** ABIERTO
- **Dónde:** `migrar.ts:791-808`: un pago sin corrida se liga a la venta solo por la sesión de Quentli y deja `cuotaNuevaId = null`, así que su aplicación queda como `capital` sin cuota (`migrar.ts:852-856`). El dominio solo cuenta las aplicaciones que tienen `cuotaId` (`aplicacion-pagos.ts:112`).
- **Cómo se corrige:** ligarlos a la cuota de enganche (o a una cuota de apartado), restar el apartado como hace `formalizar` (`ventas.ts:265`) y validar el saldo del enganche contra el legado.

#### F-31 · Las devoluciones "C" (Completada) se migran como canceladas y sus parcialidades no se migran
- **Severidad:** Alta → Media (verificada) · **Estado actual:** ABIERTO
- **Dónde:** `packages/migracion/src/mapeo.ts:112` (`'C' → 'cancelada'`). El legado define `P` Pendiente, `E` En proceso y `C` Completada. Los códigos `A` y `G` no existen en el legado. `devolucion_parcialidades` no se extrae.
- **Cómo se corrige:** mapear `C → pagada` y `E → parcial` (o pendiente con revisión); migrar las parcialidades (`R → pagada`, con su fecha); validar que Σ parcialidades = pagado.

#### F-32 · Los convenios vigentes se cargan sin efecto y los recargos históricos se recalculan con la regla nueva
- **Severidad:** Alta · **Estado actual:** ABIERTO
- **Dónde:** `migrar.ts:912-955` solo inserta la fila del convenio (no hay ninguna referencia a `reemplazada` en `migrar.ts`): no marca cuotas `reemplazada`, no crea las cuotas de convenio ni el ajuste de condonación, a diferencia de `posventa/convenios.ts:117-140`. El legado congelaba el recargo en el máximo guardado; el dominio nuevo lo recalcula.
- **Cómo se corrige:** al migrar un convenio vigente, repetir lo que hace `crearConvenio`. Para cuotas históricas, congelar el recargo que el legado dio por liquidado, con la decisión de negocio documentada.

#### F-33 · No se migran documentos, contratos ni archivos
- **Severidad:** Alta · **Estado actual:** ABIERTO
- **Dónde:** `FuenteSistemaViejo` (`packages/migracion/src/tipos.ts:148-162`) no incluye contratos, plantillas, documentos ni buckets, aunque la skill `migracion-datos-ruiz` lo exige en el paso 7.
- **Cómo se corrige:** implementar la etapa de archivos: listar, copiar con nombre aleatorio, registrar SHA-256 y conciliar conteos. Guardar el HTML histórico de contratos como archivo no ejecutable.

### 3.8 Documentación

#### F-34 · El cuestionario para la dirección describe la regla de devolución distinto de como la calcula el código
- **Severidad:** Alta → Media (verificada) · **Estado actual:** PARCIAL (7 dic 2026). El documento `docs/checklist-aprobacion-direccion.md` ya fue reescrito con la regla aprobada `D7/D7b`, los 4 ejemplos numéricos (`15 %`, `21 %`, `50 %`, `80 %` sobre `$500,000`), aviso explícito de que el código aún calcula 20 % fijo y la sub-pregunta abierta de traspasos. Falta implementar la nueva fórmula en `@ruiz/dominio` (P1).
- **Dónde:** `docs/checklist-aprobacion-direccion.md:59` habla de "devolución del excedente". El código devuelve **20 % del precio** cuando lo pagado supera el 20 % (`packages/dominio/src/finanzas/politicas.ts:51-58`, `devoluciones.ts:42-46`).
- **Impacto:** quien pagó el 21 % recupera casi todo lo que pagó y quien pagó el 80 % recupera una cuarta parte, como ya advertía `02-revision-decisiones.md:81`. Dirección firmaría algo que no es lo programado.
- **Cómo se corrige:** reescribir la fila con la regla exacta, ejemplos con 21 %, 50 % y 80 %, y las alternativas parametrizables (base "pagado", porcentaje). Pedir la firma de nuevo.

---

## 4. Hallazgos medios

Están confirmados por la revisión de su área, pero no tuvieron una segunda revisión independiente. Antes de corregirlos, verifica contra el código actual.

### Reglas financieras
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-01 | El límite de 3 convenios en 12 meses se evade con una fecha de inicio futura | `dominio/src/finanzas/convenios.ts:82-86`; `operaciones/src/posventa/convenios.ts:62-76` | Contar por fecha de creación en (hoy − 12 m, hoy] y limitar `fechaInicio` (por ejemplo, ≤ hoy + 31 días) |
| M-02 | La última mensualidad queda **mayor** en ~47 % de los planes (hasta +$1.79), aunque se decidió que quedara menor | `dominio/src/dinero.ts:34-35` (`Math.round`) | Base = techo(total/partes); agregar la propiedad "última ≤ base" en fast-check |
| M-03 | El monto en letras del contrato dice "UN MILLÓN PESOS" en lugar de "UN MILLÓN DE PESOS", sin acentos en VEINTIÚN, VEINTIDÓS…, y falla desde mil millones. La prueba fija la forma incorrecta | `dominio/src/texto/numero-a-letras.ts:21,40-41,58`; `test/numero-a-letras.test.ts:10` | Insertar "DE" cuando miles y unidades valen 0; agregar acentos; probar 21, 1 M, 2 M y 21 M. **CORREGIDO** (30 nov 2026, en `main` desde `e01d4e8`): "DE" con millones exactos, acentos del 21 al 29, mil millones o más bien escritos y rechazo desde un billón; la línea 10 de la prueba se corrigió por la excepción de R4. Solo afecta contratos nuevos: los emitidos son PDF guardados con SHA-256 y la descarga lee el archivo |
| M-04 | Operaciones regresa el estado de la venta sin pasar por la máquina de estados (`liquidada` es final en el dominio) | `dominio/src/estados/venta.ts:12-18`; `operaciones/src/pagos/caja.ts:70-91` | Modelar las reversiones explícitas en el dominio y validarlas |
| M-05 | Faltan pruebas de orden con convenio, frontera de 12 meses, `hoyMx` en abril y julio, y redondeo | `dominio/test/*` | Agregar los casos |

### Caja y estado de cuenta
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-06 | Orden de bloqueos invertido (caja: venta→cobros; pasarela y cron: cobro→venta). Posible deadlock | `pagos/caja.ts:260`; `pagos/pasarela.ts` | Orden global venta → cuotas → cobros → cargos |
| M-07 | La fecha de pago retroactiva no tiene límite inferior y reescribe cortes ya cerrados | `pagos/caja.ts:148` | Límite (por ejemplo, el último corte cerrado) y motivo obligatorio |
| M-08 | El índice de referencias duplicadas se evade registrando sin cuenta receptora | `pagos/caja.ts:196` | Exigir cuenta y referencia en transferencia, depósito y cheque |
| M-09 | La verificación del sello del estado de cuenta da falso negativo después de un pago posterior | `pagos/caja.ts:576` | Guardar cada estado de cuenta emitido y verificar contra ese registro |
| M-10 | Un cargo extra recurrente pagado no se puede detener, y los cargos por lote se heredan al siguiente comprador | `pagos/cargos-extra.ts:140` | `finalizarCargoExtra`; ligar el cargo a la venta vigente |
| M-11 | Ninguna restricción garantiza que la cuota de una aplicación pertenezca a la venta del pago | `db/src/esquema/finanzas.ts:181` | FK compuesta `(cuota_id, venta_id)` o comprobación en el trigger diferido |
| M-12 | El cron de pasarela actualiza cobros fuera de transacción y sin condición de estado (puede pisar `pagado`) | `pagos/crons-pasarela.ts:185,226,241` | `enTransaccion` + `FOR UPDATE` + `WHERE estado='pendiente'` |

### Quentli
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-13 | Queda una factura huérfana en Quentli si la transacción falla después de crearla | `crons-pasarela.ts:139`; `pasarela.ts:529-576` | Estado "creando", llamada fuera de la transacción, limpieza al conciliar |
| M-14 | La conciliación solo reporta, usa listados sin paginación ni respaldo documental y no considera pagos migrados | `crons-pasarela.ts:311` | Ventana de fechas, paginación y aplicación automática de lo pagado |
| M-15 | Las sesiones EXPIRED se tratan como vigentes y se devuelve la URL caducada | `pasarela.ts:108,506-509,668-672` | Normalizar los estados terminales en un solo lugar |
| M-16 | El webhook cierra en definitiva `no_pagado` y `objeto_no_encontrado` y responde 200 | `pasarela.ts:803-824` | Dejarlos pendientes con reintentos espaciados y alerta |
| M-17 | Un cobro `en_revision` no tiene forma de aplicar el pago | `pasarela.ts:917-942` | Resolución `aplicar_pago_verificado` con su propia capacidad y bitácora |
| M-18 | Llamadas HTTP a Quentli (15 s de timeout) dentro de transacciones con `FOR UPDATE` sobre la venta y todas sus cuotas | `pasarela.ts:447,731` | Dos fases: reservar → llamar fuera → confirmar; `lock_timeout` |

### Ventas y catálogo
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-19 | Formalizar reinicia la fecha límite del enganche y borra las prórrogas | `ventas/ventas.ts:233,243` | Conservar `engancheVenceFecha` existente |
| M-20 | Nombre, correo y teléfono de prospectos viajan en la URL y Caddy los registra | `apps/admin/src/app/(panel)/prospectos/page.tsx:167`; `soporte/page.tsx:129` | Pasar solo `prospectoId` o `ticketId`. **CORREGIDO** (7 dic 2026, P6-B): `/prospectos` y `/soporte` pasan únicamente `prospectoId` o `ticketId` en la URL y `/clientes` precarga nombre, correo y teléfono del lado servidor con `obtenerDatosPrecargaCliente` bajo alcance RBAC, sin PII en *query params* |
| M-21 | El descuento quedó en "solo admin", sin tope y con autoautorización, sin decisión de negocio | `ventas/ventas.ts:205-209` | Política versionada con tope por desarrollo; confirmar con negocio |
| M-22 | El flujo de apartado está copiado en cuatro funciones | `ventas/ventas.ts:56` y otras | Extraer `crearApartadoEnTx` |

### Datos y permisos
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-23 | Las funciones de trigger no fijan `search_path` y `ruiz_app` conserva TEMPORARY: se puede evadir la bitácora con tablas temporales | `db/migraciones/0004:23`, `0008:91`, `0012:49` | `SET search_path = pg_catalog, public, pg_temp`; calificar las tablas; `REVOKE TEMPORARY` |
| M-24 | La recuperación de contraseña revela qué correos existen (por tiempo de respuesta y errores) | `auth/src/servidor.ts:71` | Enviar el correo en segundo plano y atrapar los errores |
| M-25 | El límite de intentos de login es solo por IP, sin bloqueo por cuenta | `auth/src/servidor.ts:91` | Contador por correo con retardo progresivo |
| M-26 | La contraseña inicial del staff no caduca | `operaciones/src/staff/alta-staff.ts:39` | Enlace de activación de un solo uso |
| M-27 | Rotar el TOTP propio no revoca las demás sesiones | `staff/gestionar-staff.ts:218` | Revocarlas en la misma transacción |
| M-28 | Qué documento es "sensible" depende de un `tipo` de texto libre | `documentos/documentos.ts:183` | Enum en BD; restringido por defecto |

### Privacidad
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-29 | Después de anonimizar siguen disponibles los contratos PDF con CURP y RFC | `privacidad/arco.ts:62` | Decidir con el abogado; bloquear o borrar |
| M-30 | Si falla el borrado de archivos tras ARCO o retención, se ignora | `privacidad/arco.ts:165` | Cola de borrado con reintento |
| M-31 | El recifrado de documentos locales no es atómico | `privacidad/recifrado.ts:95` | Archivo temporal + fsync + rename; try/catch por elemento |
| M-32 | Contratos y documentos sensibles quedan fuera de la antifiltración y del pie de custodia | `contratos/contratos.ts:143` | Aplicar `controlarAccesoSensibleStaff` y estampar al servir |
| M-33 | Una sola `LLAVE_HMAC` sin versión para índices, sellos y manifiestos | `privacidad/cifrado.ts:71` | HKDF por propósito y versionado |

### Posventa
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-34 | Al cancelar o incumplir un convenio, el excedente se registra como "recargo" de la primera cuota | `posventa/convenios.ts:249` | Volver a repartir con `repartirPagoEnCuotas` |
| M-35 | `sincronizarConvenios` no aísla errores: un convenio que falla detiene a los demás | `posventa/convenios.ts:358` | try/catch por convenio. **CORREGIDO** (30 nov 2026, con F-16, en `main` desde `62e9162`): el convenio que falla se cuenta en `errores`, se registra en el log y los demás siguen |

### Apps
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-36 | `/integridad` descifra toda la PII y lee todo el almacenamiento en cada visita | `apps/admin/src/app/(panel)/integridad/page.tsx:116`; `infra/respaldo.ts:343` | Job programado que guarde el último reporte. **CORREGIDO** (7 dic 2026, P6-B): `obtenerUltimoReporteIntegridad` y `ejecutarYGuardarAuditoriaIntegridad` persisten y leen el último reporte sin PII en `job_runs` (`JOB_AUDITORIA_INTEGRIDAD`), refrescado en el cron `/api/cron/mantenimiento` y bajo demanda desde `/integridad` |
| M-37 | Los mensajes de Zod en español se descartan y siempre sale "Revisa los datos capturados." | `apps/admin/src/servidor/ejecutar.ts:26` | Devolver los issues por campo. **CORREGIDO** (7 dic 2026, P6-B): `extraerErroresZodPorCampo` adjunta `erroresCampo` en `apps/admin` y `apps/portal`, y `FormularioAccion` los despliega en lista dedicada marcando `aria-invalid="true"` sin romper la alerta principal |
| M-38 | Formalizar no exige que lo confirmado sea lo previsualizado | `ventas/[id]/formalizar.tsx:59` | Hash de los términos previsualizados. **CORREGIDO** (7 dic 2026, P6-B): `calcularHashTerminosFormalizacion` (`@ruiz/dominio`) y `formalizarVenta` (`exigirHashVistaPrevia: true` en la acción) rechazan formalizar sin hash vigente o si los términos cambian tras marcar confirmación |
| M-39 | `FormularioAccion` no maneja rechazos de red | `apps/admin/src/componentes/formulario-accion.tsx:41` | Atrapar el rechazo y mostrar una alerta. **CORREGIDO** (7 dic 2026, P6-B): `capturarRechazoRedAccion` / `FormularioAccion` capturan errores de red mostrando alerta recuperable mientras relanzan intactos `NEXT_REDIRECT` y `NEXT_HTTP_ERROR_FALLBACK` |
| M-40 | Acciones de personal de un clic que descartan su resultado | `apps/admin/src/acciones/staff.ts:41` | Confirmación, motivo y mensaje del resultado. **CORREGIDO** (7 dic 2026, P6-B): `asignarRolStaff`, `desactivarStaff` y `restablecer2faStaff` exigen `motivo` (≥ 5 caracteres) cuando `exigirMotivo: true` y lo registran en `audit_log`; las Server Actions devuelven `EstadoForm` y `/usuarios` envuelve cada acción en confirmación con motivo y `<FormularioAccion>` |
| M-41 | Las calculadoras públicas simulan intereses (opciones de 0, 6, 9 y 12 % y un campo libre de hasta 36 %) que el negocio no maneja, con una fórmula paralela al dominio. La parte del enganche mínimo ya aparece atendida en cambios sin commit (`:98`) | `apps/portal/src/componentes/simulador-financiamiento.tsx:14,43,306` | Usar `calcularPlanDeVenta`; preguntar a dirección. **CORREGIDO** (7 dic 2026, P6-B, decisión D8): `simularPlanDirectoPortal` (`@ruiz/dominio`) delega en `calcularPlanDeVenta` con `tasaInteres: 0` y el simulador del portal elimina tasas de interés y fórmulas paralelas |
| M-42 | La versión del aviso de privacidad no está ligada a su contenido | `apps/portal/src/app/aviso-de-privacidad/page.tsx:13` | Hash del contenido guardado en `consentimientos` |
| M-43 | El PDF público del aviso se genera en cada petición, sin caché ni límite | `aviso-de-privacidad/pdf/route.ts:7` | Generarlo una vez por versión y servirlo con caché |
| M-44 | Formularios públicos sin anti-spam real | `operaciones/src/portal/soporte.ts:96` | Honeypot, tiempo mínimo y tope por IP y correo |
| M-45 | Accesibilidad: el mapa (`role="img"` con botones dentro), el carrusel sin pausa persistente y los bordes de formulario con contraste de 1.23:1 | `packages/ui/src/mapa-lotes.tsx:670`, `galeria.tsx:126`, `campo.tsx:10` | Roving tabindex, `pausaManual` y un token de borde ≥ 3:1 |

### Infraestructura
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-46 | Imágenes sin fijar (`postgres:17`, `caddy:2-alpine`, `minio:latest`, `node:24`) | `docker-compose.prod.yml:262` | Versión + digest; Dependabot para compose. **CORREGIDO** (7 dic 2026, P8-B1): `Dockerfile` y `docker-compose.prod.yml` fijan digests `@sha256:` reales en `node:24-bookworm-slim`, `postgres:17`, `caddy:2-alpine`, `cgr.dev/chainguard/minio:latest` y `edoburu/pgbouncer:v1.23.1-p3`, y `.github/dependabot.yml` incluye `docker-compose` |
| M-47 | Se compila en el VPS, sin artefacto versionado ni rollback | `docker-compose.scale.yml:28` | Construir en CI y desplegar por digest. **CORREGIDO** (7 dic 2026, P8-B1): `.github/workflows/release.yml` publica imágenes versionadas en `ghcr.io` y adjunta sus `@sha256:` `RepoDigests` al GitHub Release; `docker-compose.prod.yml` acepta `RUIZ_MIGRATOR_IMAGE` y `RUIZ_APP_IMAGE` para despliegue reproducible sin compilar y rollback inmediato |
| M-48 | El drop-in de SSH `99-*` pierde contra `50-cloud-init`, y cambiar el puerto puede dejar fuera al operador | `deploy/endurecer-servidor-linux.sh:79` | `01-ruiz-hardening.conf`; validar con `sshd -T`. **CORREGIDO** (7 dic 2026, P8-B1): `deploy/endurecer-servidor-linux.sh` abre UFW para `${SSH_PORT}/tcp` antes de recargar SSH, escribe `/etc/ssh/sshd_config.d/01-ruiz-hardening.conf` (limpiando el `99-*` legado) y valida configuración efectiva con `sshd -T` |
| M-49 | Con `STORAGE_PROVIDER=s3` (MinIO) los archivos quedan fuera del respaldo | `scripts/respaldo-sistema.mjs:168` | `mc mirror` o replicación; `prod:check` falla si no hay. **CORREGIDO** (7 dic 2026, P8-B2): `scripts/respaldo-sistema.mjs` respalda y restaura nativamente los objetos del bucket S3/MinIO vía SigV4 (`listarObjetosS3`, `descargarObjetoS3`, `subirObjetoS3`) y `scripts/verificar-pre-salida.mjs` falla (`storage_s3_incompleto`) si faltan credenciales S3 |
| M-50 | Respaldos locales completos diarios sin deduplicación ni monitoreo de disco | `scripts/respaldo-sistema.mjs:189` | restic o `rsync --link-dest`; alerta al 80 %. **CORREGIDO** (7 dic 2026, P8-B2): `scripts/respaldo-sistema.mjs` deduplica archivos inmutables mediante *hardlinks* contra el respaldo previo y reporta `discoUsadoPct`; `alertas.ts`, `/api/salud?profundo=1` y `/integridad` alertan al alcanzar 80 % |

### Migración
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-51 | Se descartan en silencio columnas con valor legal (linderos, vendedor, cuenta bancaria) | `migracion/src/extraer-pg.ts:35` | Mapearlas o registrar una advertencia |
| M-52 | Cualquier referencia repetida, aunque sea texto libre de caja, manda sus pagos a cuarentena | `migrar.ts:754` | Aplicar C-01 solo a ids de pasarela |
| M-53 | Formalizaciones, convenios y traspasos quedan atribuidos a un admin cualquiera | `migracion/src/cli.ts:125` | Usuario técnico `migracion` y autor legado en notas |
| M-54 | La cuarentena no tiene flujo de resolución y reejecutar no propaga cambios | `infra/operacion.ts:139` | Resoluciones tipadas y hash de la fila origen |
| M-55 | La división del nombre completo en nombre y apellidos rompe nombres compuestos sin avisar | `migrar.ts:379` | Advertencia y conservar el nombre original |
| M-56 | Las pruebas no usan datos realistas ni ejercitan el extractor | `migracion/test/migracion.test.ts:23` | Integración con el esquema y seed del legado |

### Pruebas, arquitectura y gobernanza
| ID | Hallazgo | Dónde | Cómo se corrige |
|---|---|---|---|
| M-57 | No hay pruebas de concurrencia en operaciones de dinero | `operaciones/test/*` | `Promise.allSettled` con N pagos simultáneos |
| M-58 | La ruta HTTP real del webhook nunca se prueba; las pruebas firman con el simulador | `apps/portal/.../webhook/route.ts:39` | Vector de firma real y E2E con `exigirTimestamp` |
| M-59 | La prueba de la matriz compara el documento con el código, pero no verifica que las operaciones apliquen los permisos | `auth/test/matriz.test.ts:38` | Recorrer las 36 capacidades × roles con `ErrorDePermiso` |
| M-60 | Pruebas organizadas por "oleada" de remediación, con aserciones vacías en algunos casos | `operaciones/test/oleada*.test.ts`; `posventa-privacidad-contratos.test.ts:151` | Reorganizar por funcionalidad, una regla por `it()` |
| M-61 | Las reglas de lint de arquitectura no impiden lo que dicen (las apps pueden usar `drizzle-orm` y `infra().db`) | `eslint.config.mjs:46` | Prohibir `drizzle-orm`/`postgres` en `apps/**` |
| M-62 | El E2E no cubre convenio, devolución, cancelación de pago, traspaso ni webhook | `e2e/*` | Agregar esos flujos |
| M-63 | El barrel de operaciones exporta funciones internas sin autorización | `operaciones/src/index.ts:8` | Superficie pública separada |
| M-64 | Se cambiaron decisiones de fondo del stack (Vercel/PITR/Sentry → autoalojado) sin registro de decisión | `docs/proyecto-nuevo/02-revision-decisiones.md:54` | `docs/decisiones/` con motivo, aprobador y riesgos aceptados. **CORREGIDO** (7 dic 2026): creados `docs/decisiones/README.md`, `0001-arquitectura-autoalojada-y-rpo-24h.md` y `0002-decisiones-negocio-revision-2026-11.md` |
| M-65 | Autoevaluación de 9.8/10 contradictoria y sin evidencia verificable | `docs/auditoria-estado-actual.md` | Quitar las notas o respaldarlas con commit y CI; reabrir P2-3. **CORREGIDO** (7 dic 2026): retirada la calificación `9.8/10`, reemplazando `docs/auditoria-estado-actual.md` por métricas verificables y enlaces a la revisión independiente y plan maestro |
| M-66 | Historia de git imposible de revisar (4 commits para ~52 mil líneas, 91 archivos sin commit). CODEOWNERS no cubre `packages/dominio` ni `operaciones/src/{pagos,ventas,posventa}`, y su único responsable es el mismo autor, así que no garantiza una segunda revisión | `.github/CODEOWNERS` | Commits temáticos; CODEOWNERS en `dominio`, `pagos`, `ventas` y `posventa`; protección de rama |
| M-67 | El repositorio está en una cuenta personal | `README.md:3` | Transferirlo a una organización de la empresa con dos dueños |

---

## 5. Decisiones de negocio que este documento no resuelve

> **Actualización 29 nov 2026:** todas estas decisiones ya fueron respondidas. Las respuestas y su efecto están en la sección 3 de [`plan-correccion-hallazgos-2026-11.md`](./plan-correccion-hallazgos-2026-11.md) y en `preguntas-abiertas.md`. Resumen:
> - Orden de pago: lo más antiguo primero.
> - Cargos extra: sin fecha pasada.
> - Cotización vigente: congela precio y descuento.
> - Apartados: sin tope (riesgo aceptado).
> - Descuentos: solo admin, sin tope (riesgo aceptado).
> - ARCO: bloquear, no borrar.
> - Devolución: excedente sobre el 20 % del precio, contando solo apartado, enganche y capital.
> - Simulador del portal: sin interés.
> - Respaldos: se acepta hasta 24 h de pérdida, con copia externa obligatoria.
> - Redondeo: la última mensualidad siempre menor.

Según `CLAUDE.md`, estas decisiones se le preguntan al responsable de negocio y no se resuelven en el código:

1. **F-01:** ¿un pago con convenio cubre primero lo más antiguo o el convenio?
2. **F-02:** ¿un cargo extra puede tener fecha de inicio pasada? ¿Desde cuándo genera recargo?
3. **F-20:** ¿una cotización vigente congela el precio y el descuento?
4. **F-21:** tope de apartados sin pago por vendedor y por cliente.
5. **M-21:** quién autoriza descuentos y con qué tope (hoy es "solo admin" sin tope, decidido en el código).
6. **F-12 / M-29:** con el abogado: qué se conserva tras una cancelación ARCO y por cuánto tiempo (`RETENCION_MESES_INACTIVIDAD`).
7. **F-34:** confirmar la regla real de devolución con ejemplos numéricos.
8. **M-41:** ¿el portal público puede mostrar escenarios con interés?
9. **F-23:** RPO y RTO aceptados por escrito (o volver a Postgres administrado con PITR).

---

## 6. Orden recomendado de atención

> El plan detallado (paquetes, dependencias, pruebas, reglas para no romper nada y bitácora) está en [`plan-correccion-hallazgos-2026-11.md`](./plan-correccion-hallazgos-2026-11.md).

1. **Antes de cualquier operación real:**
   - Validar Quentli en el sandbox (F-05 a F-09).
   - Corregir F-10 (robo de cuenta) y F-01, F-02 y F-03 (dinero mal aplicado), y terminar F-04 (pago doble).
   - Hacer obligatorio el mínimo privilegio (F-14).
2. **Antes de migrar datos reales:** rehacer la migración (F-27 a F-33) contra una copia real del legado, con una conciliación que sí pueda fallar.
3. **Antes de salir a producción:** PITR o un RPO aceptado (F-23), alertas (F-26), un respaldo que no llene el disco (F-22), una restauración segura y probada (F-24, F-25), y crons con candado y cursor (F-15, F-16).
4. **Privacidad:** F-11, F-12 y F-13 con el abogado.
5. **Calidad de información:** reportes y KPIs (F-17, F-18), PDF tras traspaso (F-19) y documentación (F-34, M-64, M-65).
6. **Después:** los hallazgos medios por área, empezando por las pruebas de concurrencia (M-57) y del webhook real (M-58).

---

## 7. Hallazgos descartados por la segunda revisión

La segunda revisión descartó tres hallazgos porque el árbol de trabajo ya los corrige:

- **Cancelación de facturas de Quentli desde caja, cargos extra y condonación.** El resto sigue en F-08 como PARCIAL.
- **Cancelación de facturas de Quentli desde convenios y traspasos.** El resto sigue en F-08 como PARCIAL.
- **Cifras de dinero de `/pagos` calculadas sobre listas truncadas.** Lo que queda sigue en F-18.

En la segunda verificación se agregaron como corregidos sin commit: el envío de la llave de idempotencia en caja (F-04, sigue PARCIAL), la cancelación en Quentli al cancelar una venta (F-08) y los límites de la cartera de `/pagos` y del tablero (F-18).

Esas correcciones todavía no están confirmadas en `main`.
