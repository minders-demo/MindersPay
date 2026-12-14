import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initAmplitude, fetchFeatureVariants, restoreIdentity } from './utils/amplitude';
import { initBraze } from './utils/braze';
import { applyQaFromUrl } from './remittances/qa';
import { installIdentityListener } from './remittances/store';

// Envíos internacionales: escenarios QA recibidos por URL (no-op si no hay) y
// transferencia del intento anónimo al usuario cuando se identifica.
applyQaFromUrl();
installIdentityListener();

// Inicializar Amplitude
initAmplitude();

// Inicializar Braze de forma independiente (no depende de Amplitude ni lo afecta).
// Restaura internamente el mismo user_id persistido como external_id antes de
// abrir la sesión. Si está deshabilitado o sin configuración, es un no-op.
try {
  initBraze();
} catch (error) {
  console.error('[MindersBraze] No se pudo inicializar Braze', error);
}

// Si en este dispositivo ya hubo una identificación previa por teléfono,
// la restauramos antes de mandar eventos. Así, si el usuario vuelve a abrir
// la app en el mismo navegador, sigue siendo el mismo user_id que en su
// primera sesión (y también el mismo user_id que tendrá en mobile con ese
// número de celular).
restoreIdentity();

// Cargar los feature flags ANTES de montar la app
fetchFeatureVariants().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
