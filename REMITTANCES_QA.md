# Minders Pay · QA de envíos internacionales

Matriz de pruebas funcionales, visuales, de instrumentación, regresión y privacidad. Columna **Auto** = cubierto por `npm test` (U), `scripts/qa/remittances_e2e.py` (E2E) o `scripts/qa/remittances_e2e_extra.py` (E2E+). Resultado de la última ejecución: ver el resumen de entrega del PR.

## Cómo ejecutar

```bash
npm run lint        # TypeScript
npm test            # unitarias (pricing, redondeos, idempotencia, tracking plan)
npm run build       # build de GitHub Pages
npm run dev         # en otra terminal
pip install playwright && python -m playwright install chromium
python scripts/qa/remittances_e2e.py --base http://localhost:3000 --screens qa-screens
python scripts/qa/remittances_e2e_extra.py --base http://localhost:3000 --screens qa-screens
# Build de producción: npm run build && npx vite preview → --base http://localhost:4173/MindersPay
```

La prueba E2E **bloquea** Amplitude, Experiment y Braze y reemplaza `window.amplitude` por un doble que registra cada llamada: nada se envía a proyectos reales y los payloads se validan localmente.

## 1. Funcionales

| # | Caso | Esperado | Auto |
|---|---|---|---|
| F1 | Dashboard → "Enviar al exterior" | Abre la calculadora con `entry_point = dashboard_quick_action` | E2E |
| F1b | Menú lateral → "Envíos al exterior" (debajo de "Mover dinero") | Abre la calculadora (`sidebar`); queda activo en todo el journey | E2E |
| F2 | Productos → "Enviar al exterior" | Tarjeta visible; abre la calculadora (`products_catalog`) | E2E+ |
| F3 | Cambiar origen/destino | Solo destinos habilitados; AR→CL y MX→VE no aparecen | U + E2E |
| F4 | Monto bajo el mínimo / sobre el máximo | Mensaje de límite y botón deshabilitado | U + E2E |
| F5 | Retiro en efectivo sobre su tope | Método deshabilitado con "Máximo …" | U |
| F6 | Cotización vence (QA 30 s) | Se renueva; `remittance_quote_expired` + recálculo `quote_expired` | E2E+ |
| F7 | Incentivo de primer envío | Descuento con tope USD 10; no disponible en la 2.ª remesa | U + E2E |
| F8 | Código `MINDERS50` desde Chile / desde Colombia | Aplica / rechazado (corredor) | U |
| F9 | Cliente existente | No ve KYC; ve beneficiarios frecuentes de ejemplo | E2E |
| F10 | Sin sesión → Continuar → Crear cuenta → KYC → PIN → bienvenida | Retoma el envío en Beneficiario con el mismo intento | E2E |
| F11 | Sin sesión → Ya tengo cuenta → login | Retoma el envío | manual (mismo mecanismo que F10) |
| F12 | KYC en revisión manual (QA) | Gate "en revisión" → "Actualizar estado" → continúa | E2E+ |
| F13 | KYC rechazado (QA) | Rechazo → reintento → aprobado → vuelve al envío | manual |
| F14 | Beneficiario nuevo inválido | Errores por campo; no avanza | E2E |
| F15 | Método de entrega sin datos del beneficiario | Pide institución/cuenta inline | manual |
| F16 | Saldo insuficiente | Aviso, "Cargar saldo", botón deshabilitado | manual |
| F17 | Tarjeta rechazada (QA) | Error, cambio de método | E2E+ |
| F18 | Editar desde la confirmación | Vuelve a la confirmación al continuar | manual |
| F19 | Doble clic en Confirmar | Una sola remesa y un solo débito | E2E |
| F20 | Falla de procesamiento (QA fail_once) → Reintentar | Nueva remesa en el mismo intento, completa | E2E |
| F21 | Transferencia bancaria | Queda pendiente (sin `completed`); "Ya hice la transferencia" la completa una vez | E2E+ |
| F22 | Continuar más tarde → volver a la calculadora | "Tienes un envío sin terminar" → Retomar | E2E |
| F23 | Cancelar envío | Confirmación → descarta el intento | E2E |
| F24 | Repetir envío | Intento y cotización nuevos, datos precargados | E2E |
| F25 | Historial | Lista, estados, beneficiarios y corredores frecuentes | E2E+ |
| F26 | Movimientos y detalle | La remesa aparece una vez con su detalle | E2E |

## 2. Monetarios

| # | Caso | Esperado | Auto |
|---|---|---|---|
| M1 | Fórmulas de comisión, total y recibido | Coinciden con REMITTANCES_MODULE.md §5 | U |
| M2 | Redondeos por moneda (CLP/COP 0 dec., resto 2) | Correctos; recibido hacia abajo | U |
| M3 | Débito en USD | `ceil(total/unitsPerUsd)`; nunca moneda local | U + E2E |
| M4 | Revenue | gross = fee + FX; net < gross; principal excluido | U + E2E |
| M5 | Falla no debita | Saldo sin cambios tras `failed` | U |
| M6 | Recargar | El saldo no se duplica | E2E |

## 3. Instrumentación

| # | Caso | Esperado | Auto |
|---|---|---|---|
| I1 | Orden del funnel | viewed → generated → started → … → confirmed → processing → completed | E2E |
| I2 | `remittance_flow_id` estable | Un único valor por intento, también a través de registro y KYC | E2E |
| I3 | Nuevo intento / repetir | Nuevo `remittance_flow_id` y `quote_id` | E2E |
| I4 | Debounce | Escribir un monto = 1 `remittance_amount_changed` | E2E |
| I5 | Re-render / StrictMode | Sin duplicados de vistas | E2E (modo dev) |
| I6 | `remittance_completed` solo tras éxito | Nunca en fallas ni pendientes | E2E |
| I7 | Primer envío vs. posteriores | `is_first_remittance` / `remittance_sequence` | E2E |
| I8 | Abandono explícito vs. inferido | `remittance_cancelled` / `continue_later`; sin eventos por inactividad | E2E |
| I9 | Matriz evento × propiedad | Toda propiedad declarada en el catálogo; requeridas presentes | U + E2E |
| I10 | Lifecycle | Identify con `$setOnce`/`$set`/`$add` una sola vez por remesa | E2E |
| I11 | Experimento | Variante real → un solo `$exposure` por intento (también al volver a la calculadora); fallback y QA override sin `$exposure` | E2E + E2E+ |
| I12 | Braze | Solo eventos de la allowlist; propiedades ⊂ evento de Amplitude | U |

## 4. Privacidad

| # | Caso | Esperado | Auto |
|---|---|---|---|
| P1 | Payloads sin PII | Sin nombres, celulares, documentos, cuentas ni códigos tecleados | U + E2E |
| P2 | Session Replay | Nombres/cuentas con `data-amp-mask`; documento y selfie con `data-amp-block` | revisión de código |
| P3 | Braze | No recibe datos de beneficiarios | U |

## 5. Regresión

| # | Caso | Esperado | Auto |
|---|---|---|---|
| R1 | Dashboard | Estructura e identidad intactas; acciones existentes en el mismo orden | E2E + capturas |
| R2 | Transferir (nacional) | Mismos eventos (`transfer_recipient_filled`, `transfer_confirmed`, `first_transaction_completed`) y pantalla de éxito | E2E |
| R3 | KYC sin escenario | Igual que antes ("Simular validación exitosa") | E2E (flujo QA) + revisión |
| R4 | Deep links existentes | Rutas hash y `guardDeepLink` sin cambios | revisión |
| R5 | Quick Transfer | Sin cambios | revisión |
| R6 | Build GitHub Pages | `npm run build` OK con `base: /MindersPay/` | CI local |
| R7 | Consola | Sin errores nuevos (excluye errores de red esperables con los SDK bloqueados) | E2E |

## 6. Verificaciones pendientes en plataformas remotas

No hay acceso a los proyectos de Amplitude/Braze desde este entorno. Completar en el dashboard:

1. Amplitude → *Ingestion Debugger / User Look-Up*: eventos `remittance_*` con sus propiedades al recorrer la demo publicada.
2. Amplitude → Experiment: crear `remittance_pricing_transparency` y comprobar `$exposure` con `flag_key` correcto.
3. Amplitude → Session Replay: confirmar enmascaramiento en beneficiario y bloqueo en KYC.
4. Braze → *User Search* / *Event User Log*: `remittance_started`, `remittance_completed`, `kyc_validation_result` y los atributos `lifetime_remittance_count`, `last_remittance_at` (fecha), `preferred_corridor`.
5. Braze → Banner `minders_remittances` (opcional) en la calculadora.
