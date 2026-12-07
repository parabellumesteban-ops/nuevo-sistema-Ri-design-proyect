# ADR-0002 · Decisiones de Negocio y Riesgos Aceptados de la Revisión Independiente (`D1`–`D10`)

- **Fecha:** 29 de noviembre de 2026 (actualizado 7 de diciembre de 2026)
- **Estado:** Aceptada (implementación progresiva por paquetes en [`docs/plan-correccion-hallazgos-2026-11.md`](../plan-correccion-hallazgos-2026-11.md))
- **Aprobador:** Responsable de negocio / Dirección (`OTRU ASOCIADOS S.A. DE C.V.`)

## Decisiones registradas

| ID | Tema | Decisión aprobada | Estado de implementación |
|---|---|---|---|
| **D1** | Orden de aplicación de pagos con convenio vigente (`F-01`) | **Lo más antiguo primero** (por fecha de vencimiento entre mensualidad y convenio; apartado y enganche conservan prioridad). | Implementado en `main` (`9feee26`, P1) |
| **D2** | Fecha de inicio de cargos extra (`F-02`) | **No se permiten fechas pasadas**; solo de hoy en adelante (`hoyMx`). | Implementado en `main` (`fb6d3c2`, P2) |
| **D3** | Vigencia de cotizaciones (`F-20`) | Una cotización vigente **congela precio de lista y descuento** hasta formalizar. *(Sub-pregunta abierta: comportamiento si el precio de lista baja moderadamente.)* | Implementado en `main` (`e01d4e8`, P10) |
| **D4** | Tope de apartados sin pago por cliente/vendedor (`F-21`) | **Sin tope automático** en el panel interno (riesgo aceptado por negocio; solo personal libera terrenos). | Riesgo aceptado y documentado en checklist |
| **D5** | Autorización y tope de descuentos (`M-21`) | **Solo `admin`, sin tope porcentual**, con motivo obligatorio registrado en bitácora (incluida autoautorización). | Riesgo aceptado y documentado en checklist |
| **D6** | Cancelación ARCO mientras jurídico define retención (`F-12`) | **Bloquear expediente, no suprimir de inmediato**; la supresión definitiva ocurre al vencer el plazo legal configurado en `RETENCION_MESES_INACTIVIDAD`. | Pendiente en código (P7); `RETENCION_MESES_INACTIVIDAD` desactivada mientras define jurídico |
| **D7 / D7b** | Regla de devolución por cancelación de venta formalizada (`F-34`) | Se **retiene el 20 % del precio pactado** y se devuelve el **excedente** de lo pagado contando únicamente **apartado + enganche + capital** (recargos y cargos extra no cuentan ni se devuelven). *(Sub-pregunta abierta en D7b: confirmar si cuentan pagos de un titular anterior tras un traspaso.)* | Documentado con ejemplos numéricos en `docs/checklist-aprobacion-direccion.md`; ajuste de fórmula en dominio programado en P1 |
| **D8** | Simulador público de financiamiento (`M-41`) | **Sin tasas de interés** (solo 0 %, igual que lo que realmente se vende, calculado con `calcularPlanDeVenta`). | Programado en P6 |
| **D9** | Estrategia de respaldos (`F-23`) | **Sin PITR local**; se acepta RPO ≤ 24 h con exportación cifrada diaria obligatoria (`BACKUP_AUTO_EXPORT=true`) y extracción *pull* fuera del servidor. | Implementado en `main` (`dfab20c`, P8-A / ADR-0001) |
| **D10** | Redondeo de mensualidades (`M-02`) | La **última mensualidad siempre menor o igual** a la cuota base (techo de división para planes nuevos). | Programado en P1 |

## Decisión operativa sobre visibilidad del repositorio GitHub

- El 29 de noviembre de 2026 se detectó que `Pandepoder/RuizOS` en GitHub estaba configurado como público. El responsable decidió mantenerlo público temporalmente mientras concluye el plan de remediación y volverlo privado (y transferirlo a una organización de la empresa, `M-67`) al cierre antes de operar con datos reales.
