import { useCallback, useEffect, useRef, useState } from 'react';
import type { Screen, TransferData } from '../../types';
import { enterStage, markInFlowNavigation } from '../../remittances/flow';
import { clearDraft, getDraft, type RemittanceDraft, type RemittanceStage } from '../../remittances/store';
import * as analytics from '../../remittances/analytics';

type Navigate = (s: Screen, d?: TransferData) => void;

/**
 * Carga el intento activo para un paso del journey. Si no hay intento iniciado
 * (p. ej. se abrió el deep link de un paso intermedio), vuelve a la calculadora.
 */
export function useRemittanceDraft(stage: RemittanceStage, navigate: Navigate) {
  const [draft, setDraftState] = useState<RemittanceDraft | null>(() => {
    const d = getDraft();
    return d && d.started ? d : null;
  });
  const ref = useRef<RemittanceDraft | null>(draft);
  const entered = useRef(false);

  const setDraft = useCallback((next: RemittanceDraft | null) => {
    ref.current = next;
    setDraftState(next);
  }, []);

  useEffect(() => {
    if (entered.current) return;
    entered.current = true;
    if (!ref.current) {
      navigate('remittance_calculator');
      return;
    }
    setDraft(enterStage(stage));
  }, [navigate, setDraft, stage]);

  /** Navega dentro del journey (sin reingreso). */
  const go = useCallback((screen: Screen, data?: TransferData) => {
    markInFlowNavigation();
    navigate(screen, data);
  }, [navigate]);

  const continueLater = useCallback(() => {
    const current = getDraft();
    if (current) analytics.trackContinueLater(current);
    navigate('dashboard');
  }, [navigate]);

  const cancel = useCallback(() => {
    const current = getDraft();
    if (current) analytics.trackCancelled(current, 'user_cancelled');
    clearDraft();
    navigate('dashboard');
  }, [navigate]);

  return { draft, draftRef: ref, setDraft, go, continueLater, cancel };
}
