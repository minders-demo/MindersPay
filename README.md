<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Minders Pay

Billetera digital ficticia que sirve como ambiente de demostración de **Amplitude** (Analytics, Session Replay, Experiment y Guides & Surveys) y **Braze** (In-App Messages, Content Cards, Banners, Web Push y Email). Todos los datos son ficticios.

- Producción: https://minders-demo.github.io/MindersPay/
- AI Studio: https://ai.studio/apps/017b78fc-6768-4df4-a487-461f06626754

## Ejecutar localmente

**Requisitos:** Node.js 20+

1. Instala las dependencias: `npm install`
2. Copia `.env.example` a `.env.local` y completa:
   - `GEMINI_API_KEY` (Soporte IA)
   - `VITE_BRAZE_API_KEY`, `VITE_BRAZE_SDK_ENDPOINT` y `VITE_BRAZE_ENABLED=true` (opcional; sin ellos la app funciona sin Braze)
3. Levanta la app: `npm run dev`
4. Verificación de tipos: `npm run lint` · Pruebas: `npm test` · Build: `npm run build`

Opcional: `VITE_APP_VERSION=1.4.0 npm run build` fija el `app_version` que reciben Amplitude y Braze (por defecto, `version` de `package.json`).

## Despliegue

Cada push a `main` ejecuta `.github/workflows/deploy.yml` y publica `dist/` en GitHub Pages. Las variables de Braze se leen desde las **Actions Variables** del repositorio (ver `BRAZE_DEMO_GUIDE.md`).

## Integración Braze

| Documento | Contenido |
|---|---|
| [BRAZE_INTEGRATION.md](BRAZE_INTEGRATION.md) | Arquitectura, configuración, identidad, canales y riesgos. |
| [BRAZE_TRACKING_PLAN.md](BRAZE_TRACKING_PLAN.md) | 14 eventos, propiedades, 9 custom attributes y reglas. |
| [BRAZE_DEEP_LINKS.md](BRAZE_DEEP_LINKS.md) | URL funcionales por pantalla. |
| [BRAZE_DEMO_GUIDE.md](BRAZE_DEMO_GUIDE.md) | Configuración en Braze, Canvas *DEMO 101 - First Transaction Recovery*, guion de demo y pruebas. |

La consola técnica está en **Perfil → Configuración → Minders Pay | Integration Console**.

## Envíos internacionales (remesas)

Acceso: Dashboard → **Enviar al exterior**, menú lateral → **Envíos al exterior**, Productos → **Envíos al exterior** o `#/remittance_calculator` (pública, sin sesión). Todo es simulado (tipos de cambio, comisiones, procesamiento y KYC).

| Documento | Contenido |
|---|---|
| [REMITTANCES_MODULE.md](REMITTANCES_MODULE.md) | Journey, arquitectura, configuración, lógica monetaria, estados, idempotencia, KYC, experimento, privacidad y cómo revertir. |
| [AMPLITUDE_TRACKING_PLAN.md](AMPLITUDE_TRACKING_PLAN.md) | Tracking plan consolidado (existente + remesas). Generado con `npm run tracking-plan:export`; versiones JSON/CSV en `tracking-plan/`. |
| [REMITTANCES_ANALYTICS_PLAYBOOK.md](REMITTANCES_ANALYTICS_PLAYBOOK.md) | Funnels, Conversion Drivers, Lifecycle, Retention, cohortes, revenue, experimento y causa raíz en Amplitude. |
| [REMITTANCES_DEMO_GUIDE.md](REMITTANCES_DEMO_GUIDE.md) | Guion comercial reproducible. |
| [REMITTANCES_QA.md](REMITTANCES_QA.md) | Matriz de pruebas y verificaciones pendientes en Amplitude/Braze. |

Herramientas:

- Escenarios QA/demo: Integration Console → *Envíos internacionales · Escenarios QA*, o por URL (`?rmt_kyc=selfie_blurry`, `?rmt_processing=fail_once`, `?rmt_payment=card_declined`, `?rmt_quote_ttl=30`, `?rmt_variant=treatment`, `?rmt_qa=reset`).
- Datos sintéticos (dry-run por defecto; envío solo a un proyecto sandbox): `npm run synthetic:generate -- --config scripts/remittance-synthetic/config.example.json`.
- Prueba E2E opcional (Playwright, sin enviar datos a Amplitude/Braze): `python scripts/qa/remittances_e2e.py`.
