// =============================================================================
// Minders Pay — Experimento remittance_pricing_transparency
// -----------------------------------------------------------------------------
// Amplitude Analytics ── user_id / device_id ──► Amplitude Experiment
//                                                   │ remittance_pricing_transparency
//                                          ┌────────┴────────┐
//                                          │ control │ treatment
//
// - Instancia propia del SDK (instanceName): no comparte estado ni asignaciones
//   con Quick Transfer (feature_quick-transfer), que no se modifica.
// - Identidad: el mismo user_id / device_id de Analytics (userProvider).
// - Exposición: automaticExposureTracking=false. Se registra $exposure SOLO
//   cuando la calculadora muestra realmente la variante, una vez por intento
//   (remittance_flow_id) en la sesión del navegador.
// - Fallback: si no hay variante (sin red, flag inexistente, timeout), se usa
//   control y NO se registra exposición (pricing_variant_source = fallback).
// - QA: una variante forzada desde la Integration Console nunca registra
//   exposición (pricing_variant_source = qa_override).
// =============================================================================

import { Experiment } from '@amplitude/experiment-js-client';
import { logIntegration } from '../utils/integrationLog';
import { PRICING_EXPERIMENT } from './config';
import { getQaConfig } from './qa';
import type { PricingVariantSource } from './store';

const DEPLOYMENT_KEY = 'client-e5i3wQyD63cEbl6DpKNbGDhq4sg3Xmfh';
const EXPOSED_KEY = 'minders_rmt_exposed_flows';

export type PricingVariant = 'control' | 'treatment';

export interface PricingAssignment {
  variant: PricingVariant;
  source: PricingVariantSource;
}

const userProvider = {
  getUser() {
    const amplitude = window.amplitude;
    return {
      user_id: amplitude?.getUserId?.(),
      device_id: amplitude?.getDeviceId?.(),
    };
  },
};

const exposureTrackingProvider = {
  track(exposure: { flag_key: string; variant?: string }) {
    const amplitude = window.amplitude;
    const props = { flag_key: exposure.flag_key, variant: exposure.variant ?? 'off' };
    if (!amplitude) {
      logIntegration({ system: 'amplitude', kind: 'event', name: '$exposure', props, status: 'not_sent', detail: 'Amplitude no disponible.' });
      return;
    }
    amplitude.track('$exposure', props);
    logIntegration({ system: 'amplitude', kind: 'event', name: '$exposure', props, status: 'sdk_queued', detail: 'Exposición registrada al mostrar la calculadora.' });
  },
};

let client: ReturnType<typeof Experiment.initialize> | null = null;
let cache: { identity: string; assignment: PricingAssignment } | null = null;
let inflight: Promise<PricingAssignment> | null = null;

function getClient() {
  if (!client) {
    client = Experiment.initialize(DEPLOYMENT_KEY, {
      instanceName: PRICING_EXPERIMENT.instanceName,
      userProvider,
      exposureTrackingProvider,
      automaticExposureTracking: false,
      fetchTimeoutMillis: PRICING_EXPERIMENT.fetchTimeoutMillis,
    });
  }
  return client;
}

function identityKey(): string {
  const amplitude = window.amplitude;
  return `${amplitude?.getUserId?.() ?? ''}|${amplitude?.getDeviceId?.() ?? ''}`;
}

/** Variante para la sesión actual (cacheada por identidad). */
export async function loadPricingVariant(): Promise<PricingAssignment> {
  const override = getQaConfig().pricingVariantOverride;
  if (override) return { variant: override, source: 'qa_override' };

  const identity = identityKey();
  if (cache && cache.identity === identity) return cache.assignment;
  if (inflight) return inflight;

  inflight = (async () => {
    const fallback: PricingAssignment = { variant: PRICING_EXPERIMENT.fallbackVariant, source: 'fallback' };
    if (identity === '|') return fallback;
    try {
      const c = getClient();
      await c.fetch();
      // all() no registra exposición.
      const value = c.all()[PRICING_EXPERIMENT.flagKey]?.value;
      const assignment: PricingAssignment =
        value === 'control' || value === 'treatment' ? { variant: value, source: 'experiment' } : fallback;
      cache = { identity, assignment };
      return assignment;
    } catch {
      return fallback;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * Registra la exposición cuando la variante se mostró. Una vez por intento.
 * No registra nada para fallback ni para QA override.
 */
export function trackPricingExposure(flowId: string, assignment: PricingAssignment): void {
  if (assignment.source !== 'experiment') return;
  try {
    const exposed = JSON.parse(sessionStorage.getItem(EXPOSED_KEY) ?? '[]') as string[];
    if (exposed.includes(flowId)) return;
    sessionStorage.setItem(EXPOSED_KEY, JSON.stringify([flowId, ...exposed].slice(0, 50)));
  } catch {
    // Sin storage: se registra igualmente (la guarda de React evita repeticiones).
  }
  try {
    getClient().exposure(PRICING_EXPERIMENT.flagKey);
  } catch (error) {
    console.error('[MindersAmp] Error registrando exposición de pricing', error);
  }
}

/** Invalida la asignación cacheada (cambio de identidad o de configuración QA). */
export function resetPricingAssignment(): void {
  cache = null;
}
