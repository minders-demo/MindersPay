# Minders Pay · Guion de demo: envíos internacionales + Amplitude

Guion comercial reproducible (≈ 20 min). Cada bloque indica **qué hacer en Minders Pay**, **qué eventos se generan** y **qué mostrar después en Amplitude**. Análisis detallados: [REMITTANCES_ANALYTICS_PLAYBOOK.md](REMITTANCES_ANALYTICS_PLAYBOOK.md).

## Preparación (5 min antes)

1. Abrir https://minders-demo.github.io/MindersPay/ en una ventana de incógnito (o Integration Console → **Borrar datos de envíos**).
2. Para mostrar ambas variantes del experimento sin contaminarlo: Integration Console → *Variante de pricing* → forzar `control` o `treatment` (no registra `$exposure`). Volver a "Asignada por Amplitude Experiment" al terminar.
3. Escenarios útiles (Integration Console o URL):
   - `?rmt_kyc=selfie_blurry` · `?rmt_processing=fail_once` · `?rmt_payment=card_declined` · `?rmt_quote_ttl=30`
   - Restablecer: `?rmt_qa=reset`.
4. En Amplitude: tener abiertos *User Look-Up* (Event stream), el Funnel de calculadora, Conversion Drivers, Lifecycle, Retention y Experiment Results (ver playbook). Para gráficos con volumen, usar el proyecto **sandbox** con datos sintéticos (`npm run synthetic:generate`).

## Bloque 1 · Adquisición: cotización pública (3 min)

**En la app:** abrir `…/MindersPay/#/remittance_calculator` sin sesión. Cambiar de Colombia a Perú y volver, ajustar el monto, abrir "Ver detalle de comisiones" y "Ver opciones de entrega". Pulsar **Continuar** → **Crear cuenta**.

**Eventos:** `remittance_calculator_viewed` (`customer_type = anonymous`, `entry_point = public_link`) · `remittance_quote_generated` · `remittance_corridor_changed` ×2 · `remittance_amount_changed` · `remittance_quote_recalculated` · `remittance_fee_details_viewed` · `remittance_delivery_options_viewed` · `remittance_started` · `onboarding_started`.

**En Amplitude:** User Look-Up por device: la intención de envío existe antes de la cuenta y se une al usuario al registrarse (mismo `remittance_flow_id`).

## Bloque 2 · Onboarding y KYC con fricción (4 min)

**En la app:** con `?rmt_kyc=selfie_blurry`: un celular ficticio nuevo (p. ej. +57 300 000 0000 con otros dígitos), datos, documento, **selfie → error** → "Ayuda" → reintentar → validar → PIN → "Ir a mi cuenta". La app **retoma el envío** en el paso de beneficiario.

**Eventos:** `phone_submitted` (cuenta creada, `account_created_at`) · `kyc_document_viewed` (`kyc_status = pending`) · `kyc_error_shown` (`kyc_stage = selfie`, `error_code = selfie_blurry`) · `kyc_help_opened` · `kyc_selfie_uploaded` (`retry_count = 1`) · `kyc_validation_result` (`approved`, `kyc_approved_at`).

**En Amplitude:** Funnel de onboarding (playbook §2.1) segmentado por `kyc_stage`; Session Replay del paso de selfie (la imagen está bloqueada).

## Bloque 3 · Primer envío (4 min)

**En la app:** beneficiario nuevo (escribir un número de cuenta corto para ver la validación, cambiar de banco, corregir) → entrega → pago con saldo (muestra la conversión a USD) → confirmación → aplicar "primer envío sin comisión" si no se aplicó → **Confirmar y enviar**.

**Eventos:** `remittance_new_beneficiary_started` · `remittance_beneficiary_validation_failed` (`error_field = account_number`) · `remittance_bank_changed` · `remittance_beneficiary_saved` · `remittance_beneficiary_completed` · `remittance_delivery_method_selected` · `remittance_payment_method_selected` · `remittance_review_viewed` · `remittance_confirmed` · `remittance_processing_started` · `remittance_completed` (`is_first_remittance = true`, `remittance_sequence = 1`, revenue) + Identify de lifecycle (`first_remittance_at`, `lifetime_*`).

**En Amplitude:** User Look-Up → user properties `lifetime_remittance_count`, `preferred_corridor`. Funnel de calculadora por intento (*hold constant* `remittance_flow_id`).

## Bloque 4 · Conversion Drivers (3 min)

**En Amplitude (sandbox con datos sintéticos):** Funnel `remittance_started` → `remittance_completed` → Microscope → *Explore Conversion Drivers*. Mostrar que `remittance_saved_beneficiary_selected` y `remittance_incentive_applied` se asocian con conversión; `remittance_limit_error_shown`, `remittance_payment_validation_failed` y `remittance_insufficient_balance_shown` con abandono. Abrir un driver → Session Replay (sesiones reales de la demo).

**Mensaje:** correlación, no causalidad; el experimento valida.

## Bloque 5 · Experimento de transparencia de precios (2 min)

**En la app:** forzar `treatment` (QA) para mostrar el desglose destacado; volver a `control`.

**En Amplitude:** Experiment Results de `remittance_pricing_transparency`: métrica primaria quote/exposición → `remittance_completed`, guardrails `remittance_failed`, `fee_percentage`, `incentive_cost_usd`. Explicar que los overrides de QA no generan exposición.

## Bloque 6 · Falla, recuperación y segunda remesa (3 min)

**En la app:** con `?rmt_processing=fail_once`: repetir el envío desde la pantalla de éxito (**Enviar de nuevo**) → la falla aparece → **Reintentar** → completa. Abrir **Movimientos** (saldo debitado una sola vez; recargar la página no lo duplica).

**Eventos:** `remittance_repeat_selected` (nuevo `remittance_flow_id`, nueva cotización) · `remittance_failed` · `remittance_step_retried` · segundo `remittance_confirmed` (otro `remittance_id`) · `remittance_completed` (`remittance_sequence = 2`).

**En Amplitude:** Retention `remittance_completed` → `remittance_completed` (30 días); Lifecycle con `remittance_completed` (recordar: *new* = nuevo en Amplitude, no "primera remesa").

## Bloque 7 · Revenue y causa raíz (1 min)

**En Amplitude (sandbox):** Event Segmentation de `remittance_completed` → Σ `gross_revenue_usd` / `net_revenue_usd` por `corridor`; caída de conversión en `app_version = 2.4.0` y recuperación en `2.4.1`.

## Cierre

- Integration Console → *Restablecer escenarios* y *Borrar datos de envíos*.
- Recordar: todo es simulado (precios, procesamiento, KYC, revenue).
