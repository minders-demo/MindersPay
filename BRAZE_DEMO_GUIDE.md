# Minders Pay · Guía de demo y configuración en Braze

## 1. Configuración pendiente en Braze

### 1.1 App Web y credenciales (configuradas)
- SDK Endpoint: `sdk.iad-06.braze.com`
- SDK API Key de la app Web: `0dc17891-c8b6-4ae2-8a94-9cec71b70a98`

Ambos valores son identificadores públicos del SDK. Ya están como valores por defecto en `.github/workflows/deploy.yml` y en `.env.example`, con Braze habilitado.

1. Verifica en *Settings → App Settings* que esa API Key corresponde a la app **Web** del workspace de **demostración** (no a iOS, Android ni a otro workspace).
2. Para cambiar los valores sin tocar el código, crea en GitHub (*Settings → Secrets and variables → Actions → Variables*) `VITE_BRAZE_API_KEY`, `VITE_BRAZE_SDK_ENDPOINT` o `VITE_BRAZE_ENABLED`. Tienen prioridad sobre los valores por defecto. Para apagar Braze en producción: `VITE_BRAZE_ENABLED=false`.
3. En la app Web, agrega `https://minders-demo.github.io` como sitio permitido si el workspace restringe dominios.

### 1.2 Custom events y atributos
Los eventos y atributos aparecen en Braze cuando llega el primer dato. Para usarlos en segmentos antes de eso, créalos en *Data Settings → Custom Events / Custom Attributes*, con estos tipos:
`registration_step` (String), `is_onboarded` (Boolean), `is_activated` (Boolean), `activation_phase` (String), `activation_transaction_type` (String), `account_type` (String).

### 1.3 In-App Messages
- Crea campañas IAM (Modal, Slide-up, Full screen o HTML) con trigger **Custom Event** (por ejemplo `transfer_cancelled`, `cancel_reason = continue_later`), o con *Start Session*.
- HTML IAM requiere `VITE_BRAZE_ALLOW_USER_JS=true`.
- Para la URL de clic, usa los deep links de `BRAZE_DEEP_LINKS.md`.
- El SDK espera al menos 10 s entre disparos de trigger (configurado para la demo).

### 1.4 Content Cards
- Crea campañas o pasos de Canvas de tipo *Content Card* (Classic, Captioned Image o Image Only).
- En **Key-Value Pairs** agrega `placement` = `dashboard`, `notifications` o `benefits` (varios separados por coma). Sin key-value, la tarjeta se muestra en el dashboard y en Notificaciones.
- Configura el texto del enlace (CTA), la URL, el vencimiento y si se permite descartar.
- El grupo de control de experimentos funciona sin configuración adicional: la app registra la impresión y no muestra la tarjeta.

### 1.5 Banners
1. *Settings → Banners Placements*: crea `minders_home`, `minders_transfer` y `minders_benefits`.
2. Crea campañas de Banner por placement. Ancho: 100 % del contenedor.
3. Altura: dentro del HTML usa `brazeBridge.setBannerHeight(140)`, o crea la propiedad numérica `height` en el Banner (en px). Si no defines ninguna, el iframe usa su altura por defecto.
4. Requiere `VITE_BRAZE_ALLOW_USER_JS=true` (`insertBanner` no renderiza sin esa opción).
5. Límite del SDK para refrescos manuales: 5 por sesión, más 1 cada 3 minutos. El refresco al iniciar sesión o al cambiar de usuario no consume cupo.

### 1.6 Web Push
1. *Settings → App Settings → app Web → Push*: verifica que las claves VAPID estén generadas.
2. Para Safari en macOS no se necesita configuración adicional (Web Push estándar). En iPhone/iPad se requiere iOS/iPadOS 16.4+ y **agregar la app a la pantalla de inicio** (PWA). La app no incluye manifest, así que iOS queda fuera de alcance por ahora.
3. Abre siempre `https://minders-demo.github.io/MindersPay/` con esas mayúsculas: el scope del service worker es `/MindersPay/`.
4. En el mensaje push usa *On click behavior → Redirect to Web URL* con un deep link.

### 1.7 Email y datos de perfil
- Configura el dominio de envío o IP del workspace y la suscripción (*Subscribed / Opted-in*).
- El email, el nombre, el apellido y el celular llegan a Braze al registrarse y cada vez que se guardan cambios en *Perfil → Datos personales*. Para recibir correos de la demo, registra o edita el email con un buzón propio.

### 1.8 Canvas `DEMO 101 - First Transaction Recovery`
- **Entrada:** acción `transfer_cancelled` con la propiedad `cancel_reason` = `continue_later`.
- **Audiencia:** `is_activated` = `false` (opcional: `is_onboarded` = `true`).
- **Pasos sugeridos:** Delay corto → mensaje (Push, IAM con trigger de sesión, Content Card `placement=dashboard` y/o Email) con deep link a `#/transfer`.
- **Conversión:** `first_transaction_completed`.
- **Salida:** *Exit criteria*: realiza `first_transaction_completed` o `transfer_confirmed`, o `is_activated` = `true`.
- **Reentrada:** desactivada (o con ventana larga) para no reingresar en cada abandono.

## 2. Guion de demo (First Transaction Recovery)

1. Abre *Perfil* (avatar arriba a la derecha) → **Minders Pay | Integration Console**. Verifica *Braze · Inicializado*.
2. **Iniciar onboarding con usuario nuevo**: se prellena un celular ficticio.
3. Completa registro, KYC simulado y PIN, y luego **Ir a mi cuenta** (dashboard).
4. **Mover dinero**: monto, elige un contacto y pulsa **Continuar más tarde**.
5. En la consola verás `transfer_cancelled` como *Enviado*, y en Braze el usuario entra al Canvas.
6. Llega la comunicación (push, IAM, Content Card o email).
7. Ábrela: va a *Transferir dinero*, donde pulsas **Retomar** → **Continuar** → **Confirmar y enviar**.
8. La consola muestra `transfer_confirmed`, `first_transaction_completed` e `is_activated = true`.
9. En Braze: *User Search* con el External ID (botón *Copiar External ID*) → *Event User Log* y conversión del Canvas.

Para repetir la demo, vuelve al paso 2 (usuario nuevo). Usa **Cerrar sesión** antes de mostrar otro usuario.

## 3. Pruebas realizadas

### Automatizadas (locales, navegador Chrome headless)
SDK reales de Braze y Amplitude. Las respuestas de red de Braze y Amplitude se **simulan**: no hubo conexión a un workspace real.

| Verificación | Resultado |
|---|---|
| `tsc --noEmit` y `vite build` (base `/MindersPay/`) | ✓ |
| App funciona con Braze apagado (build sin variables), sin llamadas al endpoint | ✓ |
| Amplitude no disponible: Braze sigue recibiendo eventos | ✓ |
| **Regresión Amplitude** vs `main` (registro → transferencia → login): eventos, propiedades, valores, Identify y setUserId idénticos, con Braze encendido y apagado | ✓ |
| Los 8 eventos llegan al endpoint; ninguno fuera de la allowlist | ✓ |
| Mismo identificador: los eventos post-identificación llevan `external_id = user_id` | ✓ |
| `onboarding_started` anónimo antes del `changeUser` (fusión de Braze) | ✓ |
| Continuar más tarde → `transfer_cancelled` `continue_later` con el `transfer_id` del intento | ✓ |
| Volver a editar no cancela ni duplica `transfer_started`; conserva los datos | ✓ |
| Volver al inicio → `exit_navigation` | ✓ |
| Retomar restaura el borrador | ✓ |
| `first_transaction_completed` una sola vez en Braze (2 transferencias) | ✓ |
| `activation_started` no se repite en Braze en cada visita al dashboard | ✓ |
| 6 atributos con valores finales correctos | ✓ |
| Sin teléfono, documento ni destinatarios en los payloads de Braze | ✓ |
| Content Card simulada visible en Notificaciones, separada de las estáticas; clic → deep link interno | ✓ |
| Banners sin contenido no ocupan espacio | ✓ |
| Deep link de Braze sin sesión → login → destino | ✓ |
| Integration Console: mismo identificador y estados diferenciados | ✓ |
| Sin errores de página ni errores críticos de consola | ✓ |

### Validación en producción (3 dic 2026, Chrome macOS, https://minders-demo.github.io/MindersPay/)
- Bundle nuevo publicado; Braze inicializado contra `sdk.iad-06.braze.com`. `/data`, `/content_cards/sync` y `/dust/config` responden **201**: la API Key Web es válida.
- Recorrido real con usuario ficticio (`user_0b156556ef20acde`): registro → dashboard → transferencia → *Continuar más tarde* → *Retomar* → confirmación.
  - `onboarding_started`, `onboarding_completed`, `activation_started`, `transfer_started`, `transfer_recipient_filled`, `transfer_cancelled` (`continue_later`), `transfer_confirmed` y `first_transaction_completed`: **Enviado (respuesta OK del endpoint)**.
  - Los 6 atributos quedaron en su valor final (`is_activated = true`, `activation_phase = activated`, …).
  - External ID de Braze = User ID de Amplitude.
  - Sin errores en consola.
- Falta confirmarlo en el dashboard de Braze: *User Search* → `user_0b156556ef20acde` → *Event User Log*.

### Pendientes end-to-end (requieren el workspace real de Braze)
El entorno de desarrollo no tiene salida de red hacia `sdk.iad-06.braze.com`, así que la API Key no se pudo validar contra el servidor. La primera validación real es el despliegue: *Integration Console → Data flush* debe responder "Flush exitoso".

- Recepción real de eventos y atributos en el perfil (*User Search / Event User Log*).
- IAM real (modal, slide-up, full screen, HTML) sobre las pantallas.
- Content Cards reales con imagen, vencimiento, dismiss y grupo de control.
- Banners reales en los 3 placements (render, altura e impresiones).
- Web Push real en Chrome, Edge, Firefox y Safari macOS (registro del service worker en GitHub Pages, recepción y clic).
- Email real.
- Entrada, conversión y salida del Canvas.
- Cambio de usuario sin mezclar comunicaciones con contenido real.
- Build y despliegue en GitHub Pages con las variables de Actions.
