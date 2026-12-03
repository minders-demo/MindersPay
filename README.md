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
4. Verificación de tipos: `npm run lint` · Build: `npm run build`

## Despliegue

Cada push a `main` ejecuta `.github/workflows/deploy.yml` y publica `dist/` en GitHub Pages. Las variables de Braze se leen desde las **Actions Variables** del repositorio (ver `BRAZE_DEMO_GUIDE.md`).

## Integración Braze

| Documento | Contenido |
|---|---|
| [BRAZE_INTEGRATION.md](BRAZE_INTEGRATION.md) | Arquitectura, configuración, identidad, canales y riesgos. |
| [BRAZE_TRACKING_PLAN.md](BRAZE_TRACKING_PLAN.md) | 8 eventos, propiedades, 6 custom attributes y reglas. |
| [BRAZE_DEEP_LINKS.md](BRAZE_DEEP_LINKS.md) | URL funcionales por pantalla. |
| [BRAZE_DEMO_GUIDE.md](BRAZE_DEMO_GUIDE.md) | Configuración en Braze, Canvas *DEMO 101 - First Transaction Recovery*, guion de demo y pruebas. |

La consola técnica está en **Perfil → Configuración → Minders Pay | Integration Console**.
