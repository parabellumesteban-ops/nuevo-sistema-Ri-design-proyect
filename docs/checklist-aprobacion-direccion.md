# Cuestionario Ejecutivo de Aprobación Pre-Salida a Producción (`ruiz-v2`)

**Empresa:** OTRU ASOCIADOS S.A. DE C.V. (Ruiz Inmobiliaria)  
**Propósito:** Confirmar en un solo documento las decisiones de negocio, seguridad interna y cumplimiento legal que **no corresponden al equipo técnico**, sin frenar el desarrollo ni el despliegue en infraestructura 100 % propia.  
**Regla operativa:** Mientras una casilla permanezca sin firma, rige la configuración conservadora vigente indicada en la columna *Configuración actual en el sistema*.

---

## 1. Matriz de Permisos del Personal (21 celdas pendientes en `docs/matriz-permisos.md`)

> **Ya confirmado y bloqueado por diseño:**
> - Ningún lote se libera automáticamente al vencer apartados, enganches o bloqueos manuales.
> - Únicamente **`admin`** puede quitar bloqueos (`desbloquear_lote`) y aprobar extensiones o vigencias (`aprobar_extension_vigencia`).
> - Los vendedores externos solo ven y capturan sus propios clientes/apartados (`P`); nunca acceden a expedientes ajenos ni a datos internos de otros lotes.

Marca **Mantener** o indica el cambio deseado para cada grupo de permisos:

### A. Acceso a datos sensibles y exportación masiva (Prevención de filtración de cartera y PII)

| # | Permiso | Rol consultado | Configuración actual | Recomendación anti-filtración | Decisión Dirección |
|---|---|---|---|---|---|
| 1 | Ver CURP, RFC y clave de elector descifrados (`ver_datos_sensibles`) | `finanzas` | Sin acceso (`—`) | **Mantener sin acceso** (solo `admin`, `contratos` y `vendedor_externo` sobre sus propios clientes; toda lectura deja registro en bitácora) | [ ] Mantener &nbsp; [ ] Dar acceso |
| 2 | Ver CURP, RFC y clave de elector descifrados (`ver_datos_sensibles`) | `vendedor` (interno) | Sin acceso (`—`) | **Mantener sin acceso** tras capturar (evita extracción masiva de identificaciones; puede capturarlas al dar de alta al cliente) | [ ] Mantener &nbsp; [ ] Dar acceso |
| 3 | Exportar reportes masivos en CSV (`exportar_datos`) | `finanzas` | Todos (`T`) | Evaluar si `finanzas` requiere CSV masivo (los CSV no incluyen CURP/RFC/INE) o dejarlo exclusivo de `admin` | [ ] Mantener `T` &nbsp; [ ] Solo `admin` |

### B. Segregación de funciones en Finanzas y Tesorería

| # | Permiso | Rol consultado | Configuración actual | Recomendación de control interno | Decisión Dirección |
|---|---|---|---|---|---|
| 4 | Crear venta directa (`crear_venta`) | `finanzas` | Sin acceso (`—`) | **Mantener sin acceso** (separa ventas de tesorería) | [ ] Mantener &nbsp; [ ] Dar acceso |
| 5 | Formalizar venta (`formalizar_venta`) | `finanzas` | Sin acceso (`—`) | **Mantener sin acceso** (separa formalización de cobranza) | [ ] Mantener &nbsp; [ ] Dar acceso |
| 6 | Autorizar descuentos (`autorizar_descuento`) | `finanzas` | Sin acceso (`—`) | **Mantener solo `admin`** (evita descuentos sin autorización directiva) | [ ] Mantener &nbsp; [ ] Dar a `finanzas` |
| 7 | Cancelar venta formalizada (`cancelar_venta`) | `finanzas` | Todos (`T`) | Confirmar si `finanzas` puede cancelar ventas (y detonar devoluciones) o reservarlo solo a `admin` | [ ] Mantener `T` &nbsp; [ ] Solo `admin` |
| 8 | Cancelar pagos registrados (`cancelar_pago`) | `finanzas` | Todos (`T`) | Confirmar si `finanzas` cancela pagos / resuelve revisiones Quentli (`cobranza_caja` ya está bloqueada para cancelar) | [ ] Mantener `T` &nbsp; [ ] Solo `admin` |
| 9 | Condonar recargos moratorios (`condonar_recargo`) | `finanzas` | Sin acceso (`—`) | **Mantener solo `admin`** o confirmar si `finanzas` puede condonar con motivo en bitácora | [ ] Mantener &nbsp; [ ] Dar a `finanzas` |
| 10 | Crear convenios de reestructura (`crear_convenio`) | `finanzas` | Sin acceso (`—`) | Confirmar si convenios de reestructura quedan solo en `admin` o también en `finanzas` | [ ] Mantener &nbsp; [ ] Dar a `finanzas` |

### C. Operación de Contratos, Ventas, Catálogo y Portal

| # | Permiso | Rol(es) consultado(s) | Configuración actual | Contexto operativo | Decisión Dirección |
|---|---|---|---|---|---|
| 11 | Ver listado de desarrollos (`ver_desarrollos`) | `vendedor`, `vendedor_externo`, `contratos`, `cobranza_caja` *(4 celdas)* | Todos (`T`) | Necesario para consultar catálogo y mapas internos en el panel | [ ] Mantener `T` &nbsp; [ ] Restringir: ______ |
| 12 | Traspasar titularidad de venta (`traspasar_venta`) | `contratos` | Sin acceso (`—`) | **Mantener solo `admin`** (acto patrimonial de alto impacto) | [ ] Mantener &nbsp; [ ] Dar a `contratos` |
| 13 | Invitar clientes al Portal (`invitar_cliente_portal`) | `vendedor` (interno) | Sin acceso (`—`) | **Mantener sin acceso** para centralizar altas del portal | [ ] Mantener &nbsp; [ ] Dar acceso |
| 14 | Invitar clientes al Portal (`invitar_cliente_portal`) | `contratos` | Todos (`T`) | Permite enviar invitación tras formalizar contrato | [ ] Mantener `T` &nbsp; [ ] Solo `admin` |
| 15 | Ver y editar clientes (`ver_clientes`, `editar_clientes`) *(2 celdas)* | `desarrollo_ri` | Todos (`T`) | Confirmar si `desarrollo_ri` necesita ver/editar clientes o solo gestionar catálogo/lotes | [ ] Mantener `T` &nbsp; [ ] Restringir: ______ |
| 16 | Ver ventas (`ver_ventas`) | `desarrollo_ri` | Sin acceso (`—`) | **Mantener sin acceso** si su rol es estrictamente catastral/técnico | [ ] Mantener &nbsp; [ ] Dar acceso |
| 17 | Carga masiva de lotes por CSV (`importar_lotes`) | `desarrollo_ri` | Todos (`T`) | Permite alta masiva todo-o-nada de planos y precios del desarrollo | [ ] Mantener `T` &nbsp; [ ] Solo `admin` |

---

## 2. Cumplimiento Legal (LFPDPPP) y Reglas Financieras

| Punto | Estado actual en el sistema | Confirmación requerida |
|---|---|---|
| **Plazo de retención de expedientes inactivos** (`RETENCION_MESES_INACTIVIDAD`) | **Vacío (modo seguro: no anonimiza nada)** hasta confirmación legal | Plazo aprobado (ej. `60`, `84` o `120` meses tras cierre/cancelación): `_____ meses` (o `[ ] Mantener sin automatizar`) |
| **Versión del Aviso de Privacidad Integral** (`AVISO_PRIVACIDAD_VERSION`) | `JU-FO-001 REV 1` | [ ] Texto y razón social validados por legal &nbsp; [ ] Requiere ajuste (adjuntar texto) |
| **Fórmula de precio de lista** | `superficie × precio_m2` en centavos enteros | [ ] Confirmado |
| **Regla de devolución por cancelación (`F-34`, decisión `D7`/`D7b` del 29 nov 2026)** | **Regla aprobada:** se retiene el **20 % del precio pactado** y se devuelve el **excedente** de lo pagado contando solo **apartado + enganche + capital** (recargos y cargos extra no cuentan). Ejemplos sobre lote de `$500,000` (retención `$100,000`): pagado 15 % (`$75,000`) → `$0`; 21 % (`$105,000`) → `$5,000`; 50 % (`$250,000`) → `$150,000`; 80 % (`$400,000`) → `$300,000`. *(Nota técnica: el código actual aún calcula 20 % fijo y se migra a esta fórmula en P1.)* | [ ] Ratificada con ejemplos &nbsp; · **Duda pendiente `D7b`:** tras un traspaso, ¿cuentan pagos del titular anterior? [ ] Sí &nbsp; [ ] No |
| **Redondeo de mensualidades** | Ajuste de centavos residuales en la última mensualidad para cuadrar al centavo | [ ] Confirmado |
| **Secciones informativas del Portal** (`/noticias` y etapas consolidadas) | Editables desde `/configuracion` y ficha de desarrollos (migración `0015`) | [ ] Confirmado |
| **Riesgos operativos aceptados (29 nov 2026 — D4 y D5)** | **D4:** sin tope automático de apartados sin pago por cliente/vendedor. **D5:** descuentos autorizados únicamente por `admin` sin tope porcentual, con motivo obligatorio en bitácora | [ ] Ratificado por Dirección |

---

## 3. Custodia Autónoma de Infraestructura, Dominios y Secretos (Cero Terceros)

Para garantizar propiedad total de datos y evitar dependencia de terceros, confirmar quién custodia cada activo:

- [ ] **Dominios y DNS:** definir subdominios separados (`admin.<dominio>` y `portal.<dominio>`) y acceso para registros `A`/`AAAA`, `CAA`, `SPF`, `DKIM` y `DMARC`.
- [ ] **Servidor(es) propio(s) y réplica física:** confirmar ubicación del servidor principal (dedicado *bare-metal* o *on-premise*) y del equipo/NAS en oficina que extraerá las copias cifradas `.ruizbackup.enc` en modo *pull*.
- [ ] **Correo corporativo (`SMTP_HOST`):** confirmar si se conectará el servidor SMTP propio de la empresa (recomendado para cero terceros).
- [ ] **Cuenta productiva de Quentli:** alta de `QUENTLI_API_URL`, `QUENTLI_API_KEY` y `QUENTLI_WEBHOOK_SECRET` de producción bajo titularidad de la empresa.
- [ ] **Protocolo "Doble Sobre" de llaves criptográficas:** designar a los 2 custodios directivos que guardarán en bóveda cifrada + medio físico fuera del servidor las llaves `LLAVES_CIFRADO`, `LLAVE_HMAC`, `BETTER_AUTH_SECRET` y `BACKUP_EXPORT_PASSPHRASE` *(sin `LLAVES_CIFRADO`, CURP/RFC/clave de elector no pueden descifrarse si se pierde el servidor)*.
- [ ] **Aceptación de RPO máximo de 24 horas sin PITR (decisión D9 — 29 nov 2026):** Dirección acepta expresamente que el despliegue autoalojado en Docker no cuenta con recuperación a un punto en el tiempo (PITR/WAL continuo), lo que implica una pérdida máxima de hasta **24 horas** de operación en caso de catástrofe total del servidor principal, mitigada mediante exportación diaria cifrada obligatoria (`BACKUP_AUTO_EXPORT=true` en `.ruizbackup.enc`) y extracción diaria en modo *pull* hacia el equipo/NAS de oficina.

---

**Aprobado por (Dirección / Legal):** ______________________________ &nbsp;&nbsp; **Fecha:** ____ / ____ / 2026
