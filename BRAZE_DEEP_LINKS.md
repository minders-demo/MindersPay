# Minders Pay · Deep links para Braze

URL base: **`https://minders-demo.github.io/MindersPay/`** (respeta las mayúsculas de `MindersPay`: el service worker de push tiene scope `/MindersPay/`).

Las rutas son las rutas hash existentes. Agrega `utm_source=braze` (y opcionalmente `utm_medium` y `utm_campaign`) **antes** del `#`. Así:

- Amplitude atribuye los eventos siguientes a la campaña: `captureUtmContext()` ya lee la query string.
- Si no hay sesión, la app pide login y después abre la pantalla solicitada.

## Mínimos requeridos

| Pantalla | URL funcional |
|---|---|
| Dashboard | `https://minders-demo.github.io/MindersPay/?utm_source=braze&utm_medium=push&utm_campaign=demo_101#/dashboard` |
| Transferencias | `https://minders-demo.github.io/MindersPay/?utm_source=braze&utm_medium=push&utm_campaign=demo_101#/transfer` |
| Beneficios | `https://minders-demo.github.io/MindersPay/?utm_source=braze#/benefits` |
| Notificaciones | `https://minders-demo.github.io/MindersPay/?utm_source=braze#/notifications` |
| Productos | `https://minders-demo.github.io/MindersPay/?utm_source=braze#/products` |
| Créditos | `https://minders-demo.github.io/MindersPay/?utm_source=braze#/credit_offer` |
| Inversiones | `https://minders-demo.github.io/MindersPay/?utm_source=braze#/investment_hub` |

## Otras rutas disponibles

`#/movements`, `#/finance`, `#/cards`, `#/pay_services`, `#/mobile_topup`, `#/savings_hub`, `#/insurance_hub`, `#/market_hub`, `#/cdt_digital`, `#/daily_yield`, `#/referrals`, `#/catalog`, `#/profile`, `#/security`, `#/ai_support`, `#/integration_console`.

Rutas públicas (sin sesión): `#/login`, `#/register_phone`.

## Comportamiento

| Canal | Cómo se abre |
|---|---|
| Content Cards | Si la URL es de esta app, navega por hash **sin recargar**. Otra URL se delega a `braze.handleBrazeAction()`. |
| In-App Messages | Acción de clic "Redirect to Web URL": el SDK abre la URL. Con la misma página solo cambia el hash. |
| Banners | Enlaces dentro del HTML del Banner (`brazeBridge.logClick()` + `<a href>`). |
| Web Push | "On click behavior → Redirect to Web URL": el service worker abre la URL. **Sin URL** (o con `/` o la raíz del dominio), abre `…/MindersPay/?utm_source=braze&utm_medium=push#/dashboard`. Un hash solo (`#/transfer`) se resuelve dentro de la app. |
| Email | Enlace normal a la URL. |

## Entrada sin ruta

`https://minders-demo.github.io/MindersPay/` (sin `#/…`), por ejemplo desde la landing de entornos: con sesión activa abre el **dashboard**; sin sesión, el **login**.

## Seguridad

- **Sin sesión** (sin `user_id` persistido, o tras "Cerrar sesión"), un enlace con `utm_source=braze` hacia una pantalla privada muestra **login**. Después del login se abre el destino.
- Las URL no llevan ni aceptan datos financieros, montos, destinatarios ni identificadores de usuario.
- La transferencia pendiente solo se recupera del `localStorage` del propio usuario en su navegador.

## Ejemplo para el Canvas *DEMO 101 - First Transaction Recovery*

`https://minders-demo.github.io/MindersPay/?utm_source=braze&utm_medium=canvas&utm_campaign=demo_101_first_transaction_recovery#/transfer`

Al abrirlo, *Transferir dinero* muestra **"Tienes una transferencia pendiente · Retomar"**.
