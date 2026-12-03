import { useSyncExternalStore } from 'react';
import { getBrazeSnapshot, subscribeBraze, type BrazeSnapshot } from '../../utils/braze';
import {
  getIntegrationEntries,
  subscribeIntegrationLog,
  type IntegrationEntry,
} from '../../utils/integrationLog';

/** Estado reactivo de Braze (canales, identidad, push). */
export function useBrazeState(): BrazeSnapshot {
  return useSyncExternalStore(subscribeBraze, getBrazeSnapshot, getBrazeSnapshot);
}

/** Bitácora técnica de Amplitude + Braze. */
export function useIntegrationLog(): IntegrationEntry[] {
  return useSyncExternalStore(subscribeIntegrationLog, getIntegrationEntries, getIntegrationEntries);
}
