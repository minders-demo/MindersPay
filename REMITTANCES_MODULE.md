# Minders Pay · Envíos internacionales (módulo de remesas)

Documentación funcional y técnica. Todo es **simulado**: tipos de cambio, comisiones, tiempos, procesamiento y KYC. No hay integración con servicios financieros reales.

Documentos relacionados: [AMPLITUDE_TRACKING_PLAN.md](AMPLITUDE_TRACKING_PLAN.md) · [REMITTANCES_ANALYTICS_PLAYBOOK.md](REMITTANCES_ANALYTICS_PLAYBOOK.md) · [REMITTANCES_DEMO_GUIDE.md](REMITTANCES_DEMO_GUIDE.md) · [REMITTANCES_QA.md](REMITTANCES_QA.md) · [BRAZE_TRACKING_PLAN.md](BRAZE_TRACKING_PLAN.md).

## 1. Journey

```
Dashboard ("Enviar al exterior") · menú lateral ("Envíos al exterior") · Productos · deep link · cotización pública
        │
        ▼
1 Calculadora ──► (sin sesión: registro / login + KYC, el intento se conserva)
        │
        ▼
2 Beneficiario ──► (KYC no aprobado: verificación; aprobado: nunca se repite)
        ▼
3 Método de entrega ──► 4 Método de pago ──► 5 Confirmación
        ▼
6 Procesamiento simulado ──► completada · pendiente (transferencia bancaria) · fallida (reintentar / cambiar pago)
        ▼
7 Operación exitosa ──► Detalle · Historial · Repetir envío (intento y cotización nuevos)
```

- Se puede retroceder ("Volver"), editar desde la confirmación (vuelve a la confirmación al terminar), pausar ("Continuar más tarde", el intento se guarda 24 h) y cancelar ("Cancelar envío").
- Al volver a la calculadora con un intento iniciado sin terminar se ofrece **Retomar envío** o **Empezar de nuevo**.
- Un intento inactivo más de 24 h se descarta en silencio (abandono inferido: no se emite ningún evento).

## 2. Pantallas y rutas (hash routing existente)

| Ruta | Pantalla | Archivo | Layout |
|---|---|---|---|
| `#/remittance_calculator` | Calculadora / cotización | `src/screens/remittances/RemittanceCalculator.tsx` | Con sesión: `DashboardLayout`. Sin sesión: página pública con el mismo estilo. |
| `#/remittance_beneficiary` | Beneficiario + KYC gate | `RemittanceBeneficiary.tsx` | `DashboardLayout` |
| `#/remittance_delivery` | Método de entrega | `RemittanceDelivery.tsx` | `DashboardLayout` |
| `#/remittance_payment` | Método de pago | `RemittancePayment.tsx` | `DashboardLayout` |
| `#/remittance_review` | Confirmación | `RemittanceReview.tsx` | `DashboardLayout` |
| `#/remittance_processing` | Procesamiento / falla | `RemittanceProcessing.tsx` | `DashboardLayout` |
| `#/remittance_history` | Historial, beneficiarios y corredores frecuentes | `RemittanceHistory.tsx` | `DashboardLayout` |
| `#/operation_success` (`successType: 'remittance'`) | Operación exitosa | `RemittanceSuccessView` dentro de `OperationSuccess.tsx` | existente |
| `#/transaction_detail` (`remittanceId`) | Detalle de la remesa | `RemittanceDetailView` dentro de `TransactionDetail.tsx` | existente |

Deep link con parámetros: `#/remittance_calculator?corridor=CL_PE&amount=150000` abre la calculadora con ese corredor y monto (`entry_point = deep_link`). Ver [BRAZE_DEEP_LINKS.md](BRAZE_DEEP_LINKS.md).

## 3. Arquitectura

```
src/remittances/            ← lógica (sin JSX)
  config.ts                 países, monedas, corredores, FX, comisiones, límites, métodos, incentivos, escenarios, variantes
  money.ts                  precisión, redondeos, parseo y formato
  pricing.ts                motor de cotización (puro; lo reutiliza el generador sintético)
  store.ts                  intento activo, ledger, beneficiarios, idempotencia (localStorage por user_id)
  flow.ts                   orquestación: crear intento, cotizar/recotizar, pasos, confirmar, reintentar
  kycStatus.ts              estado KYC por usuario + retorno al envío
  qa.ts                     escenarios QA / demo
  analytics.ts              instrumentación de Amplitude (sobre la Tracking Layer existente)
  trackingPlan.ts           matriz evento × propiedad (fuente única)
  pricingExperiment.ts      remittance_pricing_transparency (instancia propia de Experiment)
src/screens/remittances/    ← UI (reutiliza clases brand-* y patrones de Transfer/OperationSuccess)
scripts/remittance-synthetic/  generador sintético (aislado del build)
scripts/tracking-plan/         exportador del tracking plan
scripts/qa/remittances_e2e.py  prueba E2E opcional (Playwright)
tests/remittances.test.ts      pruebas unitarias (npm test)
```

### Integración con lo existente (cambios aditivos)

| Archivo | Cambio |
|---|---|
| `App.tsx` | Rutas nuevas en `VALID_SCREENS` y `renderScreen`. La calculadora sin sesión se muestra sin layout. |
| `types.ts` | `Screen` amplía rutas; `TransferData.successType` admite `'remittance'` y `remittanceId`; `Movement` admite `remittance_out`, estados `processing`/`failed` y `affectsBalance`. |
| `Dashboard.tsx` | Acción rápida **Enviar al exterior** (al final, sin reordenar). "Transferir" intacto. |
| `Products.tsx` | Tarjeta **Envíos al exterior** en el catálogo de productos. |
| `Layout.tsx` | Menú lateral (Principal): **Envíos al exterior** debajo de "Mover dinero", activo en todas las pantallas de remesas (`entry_point = sidebar`). En mobile, "Mover" se marca activo en esas pantallas. |
| `MovementsContext.tsx` | Proyecta el ledger de remesas como movimientos y deriva el débito del saldo. |
| `Movements.tsx`, `TransactionDetail.tsx`, `OperationSuccess.tsx` | Soporte de remesas (detalle, estados, comprobante). Sin cambios para el resto de operaciones. |
| `Registration.tsx` | Escenarios KYC controlados (solo con QA), "cuenta creada", retorno al envío. Sin QA el comportamiento es idéntico. |
| `Login.tsx` | Retoma un envío iniciado sin sesión. |
| `session.ts` | `remittance_calculator` es pública. |
| `amplitude.ts` | Catálogo ampliado, `trackGovernedEvent`, `updateUserProperties` (set/setOnce/add), parámetros opcionales de KYC, `kyc_help_opened`, `app_version` por build. |
| `braze.ts` | Allowlist y atributos de remesas, banner `minders_remittances`. |
| `IntegrationConsole.tsx` | Panel "Envíos internacionales · Escenarios QA". |
| `vite.config.ts` | `__APP_VERSION__` = `VITE_APP_VERSION` o `package.json` (por defecto `0.0.0`, igual que antes). |

Sin dependencias nuevas. Sin cambios en credenciales, ambientes, Autocapture, Session Replay ni en el experimento Quick Transfer.

## 4. Configuración (`src/remittances/config.ts`)

| Bloque | Qué controla |
|---|---|
| `CURRENCIES` | Decimales operativos (CLP y COP = 0; resto = 2) y tipo de referencia `unitsPerUsd`. |
| `COUNTRIES` | `canSend` / `canReceive`, bancos, billeteras y redes de retiro (ficticios), reglas de cuenta (etiqueta, tipos, dígitos). |
| `CORRIDORS` | `enabled`, `market`, `fxMarkupPct`, `feeFixed`, `feePct`, `minSend`, `maxSend`, montos sugeridos y por método de entrega: `enabled`, `extraFeeFixed`, `etaMinutes`, `maxSend`. Hay corredores **deshabilitados** de ejemplo (AR→CL, MX→VE). |
| `PAYMENT_METHODS` | `surchargePct` (al cliente), `processingCostPct` (costo interno), `settlement` instant/deferred. |
| `INCENTIVES` | Primer envío sin comisión (tope USD 10, mínimo USD 20) y código `MINDERS50` (50 %, corredores desde Chile). |
| `PRICING_VERSION`, `EXPERIENCE_VERSION` | Versionado de precios y de experiencia. |
| `DEFAULT_QUOTE_TTL_SECONDS` | Vigencia de la cotización (600 s). |
| `PRICING_EXPERIMENT`, `FUTURE_INCENTIVE_EXPERIMENT` | Flags de experimentación. |
| `KYC_SCENARIOS`, `PROCESSING_FAILURES` | Escenarios simulados. |

Agregar un mercado: sumar país y moneda, crear el corredor con sus métodos y `enabled: true`. Las pantallas no tienen valores de negocio.

## 5. Lógica monetaria

- Monto, comisión y total en **moneda de origen**; monto recibido en **moneda de destino** (redondeo hacia abajo).
- Comisión = fija del corredor + fija del método de entrega + `send × (fee% + recargo% del método de pago)`, half-up.
- Incentivo: % de la comisión con tope en USD.
- **Saldo Minders Pay (USD):** `débito_usd = ceil_centavo(total_a_pagar / unitsPerUsd(origen))`. Nunca se descuenta un importe en CLP/COP/MXN del saldo en USD.
- El saldo se **deriva** del ledger: holds de operaciones en curso + liquidadas; las fallidas no descuentan. Recargar no vuelve a debitar.
- Tarjeta y transferencia bancaria no tocan el saldo; los movimientos lo muestran en moneda de origen.
- Revenue: `gross = comisión + margen FX`; `net = gross − incentivo − costo de procesamiento`. El principal **nunca** es revenue.

## 6. Estados

| Objeto | Estados |
|---|---|
| Intento (`RemittanceDraft`) | `calculator → beneficiary → delivery → payment → review → processing`; `started` tras "Continuar"; cerrado al completar/pendiente; eliminado al cancelar o tras 24 h. |
| Remesa (`RemittanceRecord`) | `processing → completed` · `processing → pending → processing → completed` (transferencia) · `processing → failed`. El resultado se decide al confirmar (reproducible ante recargas). |
| KYC (`kycStatus.ts`) | `not_started → pending → approved` · `manual_review` · `rejected`. Sin registro local = cliente existente aprobado. |

## 7. Idempotencia y anti-duplicados

| Riesgo | Protección |
|---|---|
| Doble clic en "Confirmar" | Botón bloqueado + `idempotencyKey = flow_id:intento` en el ledger + `draft.remittanceId`. |
| Recargar procesamiento/éxito | Transición del ledger una sola vez + claves persistentes `processing:` / `completed:` / `failed:` / `pending:`. |
| Doble débito | Saldo derivado del ledger. |
| Re-render / StrictMode | Guardas de ventana corta (1 s) por evento + refs de montaje. |
| Tecleo | `amount_changed` con debounce 800 ms / blur / Enter. |
| Repetir envío | Intento, cotización y `remittance_id` nuevos; nunca reutiliza identificadores. |

## 8. KYC

- Clientes existentes (sin registro local de KYC) **no** repiten registro ni KYC.
- Cuenta nueva desde la cotización pública: registro existente → KYC existente → PIN → bienvenida → **retoma el envío** en el paso de beneficiario con el mismo `remittance_flow_id`.
- KYC no aprobado al llegar al beneficiario: pantalla de verificación (iniciar, reintentar si fue rechazado, "Actualizar estado" si está en revisión manual). Tras aprobar, vuelve al envío sin pasar por el PIN.
- Escenarios QA: documento inválido, número de documento, documento ilegible, selfie borrosa, error de validación, revisión manual, rechazado, reintento exitoso. Cada error falla solo el primer intento de su etapa. Sin escenario, el KYC es idéntico al actual.

## 9. Experimentación

- `remittance_pricing_transparency` (control: comisión y total en formato convencional; treatment: desglose destacado de tipo de cambio, comisión, descuento, total y monto recibido). Ambas muestran el total antes de confirmar.
- Instancia propia del SDK (`instanceName: minders-pay-remittances`), `automaticExposureTracking: false`, `fetchTimeoutMillis: 3000`, misma identidad que Analytics (`userProvider`).
- `$exposure` cuando la calculadora muestra la variante, una vez por intento. Fallback (sin red/flag) → control sin exposición. QA override → sin exposición.
- **Futuro experimento de incentivos** (`FUTURE_INCENTIVE_EXPERIMENT`, inactivo): flag `remittance_first_send_incentive` con variantes `control` / `fee_waiver` / `fx_boost`. Recomendación de arquitectura: otra instancia del SDK, la variante decide qué `INCENTIVES` se ofrecen (`autoIncentiveFor`), exposición al mostrarse el incentivo (`remittance_incentive_viewed`), propiedades `incentive_experiment_variant` y `incentive_variant_source`; métrica primaria `remittance_completed` con `is_first_remittance = true`; guardrails `incentive_cost_usd` y `net_revenue_usd`. Debe ser **mutuamente excluyente** con pricing transparency (Mutual Exclusion Group) para no mezclar efectos.

## 10. Privacidad y Session Replay

- A Amplitude no se envían nombres, celulares, documentos, números de cuenta ni códigos tecleados.
- Session Replay sigue con su configuración (nivel por defecto: enmascara todos los inputs). Además: `data-amp-mask` en nombres de beneficiarios y cuentas enmascaradas; `data-amp-block` en las zonas de captura de documento y selfie; `data-amp-unmask` solo en el campo de monto (no es dato personal).
- Anclas estables para Guides & Surveys: `data-guide-anchor` + `id` en `remittance-calculator`, `remittance-pricing`, `remittance-fee-details`, `remittance-country-selector`, `remittance-beneficiary`, `remittance-kyc-error` / `kyc-error`, `remittance-review`, `remittance-confirm`, `remittance-repeat`, `remittance-help`.

## 11. Persistencia (simulación)

`localStorage` por `user_id` (o `anon` antes de identificarse, que se transfiere al usuario): `minders_rmt_draft_*`, `minders_rmt_ledger_*`, `minders_rmt_beneficiaries_*`, `minders_rmt_tracked_*`, `minders_kyc_status_*`, `minders_rmt_qa`. **Es una simulación de demo y no una fuente de verdad transaccional**: en otro navegador o tras borrar datos, la secuencia y el "primer envío" vuelven a empezar. En producción lo gobierna el backend.

## 12. Generador de datos sintéticos

`npm run synthetic:generate -- --config scripts/remittance-synthetic/config.example.json [--out synthetic-output]`

- Reproducible (semilla, `endDate` fija). Personas: exitoso, sensible al precio, explorador, fricción KYC, KYC abandonado, beneficiario frecuente, error de pago, incentivado, recurrente, inactivo, reactivado, multiproducto; activados (primer envío ≤ 7 días) y problema de release (`2.4.0`) emergen de la simulación.
- Configurable: usuarios, periodo (60–90 días o más), geografía, conversión, errores, frecuencia, recurrencia, pricing, incentivos, variantes, release.
- Dry-run por defecto: lotes JSON (formato Batch API) + `summary.json`. Envío **solo a un proyecto sandbox** con `--send --confirm-sandbox` y `AMPLITUDE_SANDBOX_API_KEY`; rechaza la API key del proyecto de Minders Pay; `insert_id` determinístico; `--max-events`; reanudable.
- Marcado: `data_source = synthetic_generator`, `synthetic_data = true`, ids `syn_*`. No genera Session Replays.
- Historial más antiguo que el que Amplitude acepte para el proyecto: verificar la política de ingesta histórica del proyecto sandbox antes de enviar.

## 13. Revertir

- Revertir la rama: `git revert <commits de feature/international-remittances>` (o no mergearla). No hay migraciones.
- Desactivar por configuración: `enabled: false` en un corredor lo oculta; en todos, la calculadora queda sin destinos. Para ocultar el acceso, quitar la acción rápida en `Dashboard.tsx` y la tarjeta en `Products.tsx`.
- Limpiar datos locales: Integration Console → "Borrar datos de envíos".
