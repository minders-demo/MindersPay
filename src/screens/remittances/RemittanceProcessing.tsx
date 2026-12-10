import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import { COUNTRIES } from '../../remittances/config';
import { closeDraft, confirmDraft, prepareRetry } from '../../remittances/flow';
import * as analytics from '../../remittances/analytics';
import {
  clearDraft,
  finalizeRemittance,
  getDraft,
  getRecord,
  saveDraft,
  touchBeneficiary,
  type RemittanceRecord,
} from '../../remittances/store';
import { Card, primaryButtonClass } from './shared';

type Navigate = (s: Screen, d?: TransferData) => void;

/**
 * Procesamiento simulado. El resultado se decide al confirmar (queda en el
 * registro) para que una recarga o un regreso no cambien el desenlace ni
 * repitan eventos. remittance_completed solo se registra aquí, cuando el
 * procesamiento confirmó el éxito.
 */
export function RemittanceProcessingScreen({ navigate, data }: { navigate: Navigate; data?: TransferData }) {
  const [remittanceId, setRemittanceId] = useState<string | undefined>(() => data?.remittanceId ?? getDraft()?.remittanceId);
  const [record, setRecord] = useState<RemittanceRecord | undefined>(() => (remittanceId ? getRecord(remittanceId) : undefined));
  const [phase, setPhase] = useState(0);

  const goToResult = (r: RemittanceRecord) => {
    navigate('operation_success', { amount: String(r.quote.totalPayable), recipient: r.beneficiary.displayName, successType: 'remittance', remittanceId: r.remittanceId });
  };

  useEffect(() => {
    if (!remittanceId || !record) {
      navigate('remittance_calculator');
      return;
    }
    if (record.status === 'completed' || record.status === 'pending') {
      goToResult(record);
      return;
    }
    if (record.status === 'failed') return;

    // Idempotente (clave persistente): una recarga no repite el evento.
    analytics.trackProcessingStarted(record);
    const timers = [
      setTimeout(() => setPhase(1), 700),
      setTimeout(() => setPhase(2), 1600),
      setTimeout(() => {
        const draft = getDraft();
        const sameFlow = draft && draft.flowId === record.flowId ? draft : null;
        const { record: finished, transitioned } = finalizeRemittance(record.remittanceId, record.plannedOutcome);
        if (!finished) return;
        if (finished.status === 'completed') {
          if (transitioned) {
            touchBeneficiary(finished.beneficiary.id);
            analytics.trackCompleted(finished, sameFlow?.counters);
          }
          closeDraft(finished.flowId);
          goToResult(finished);
        } else if (finished.status === 'pending') {
          if (transitioned) analytics.trackPending(finished);
          closeDraft(finished.flowId);
          goToResult(finished);
        } else {
          if (transitioned) analytics.trackFailed(finished, sameFlow?.counters.retries ?? 0);
          setRecord(finished);
        }
      }, Math.max(300, record.processingEndsAt - Date.now())),
    ];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remittanceId, record]);

  if (!record) return null;
  const destination = COUNTRIES[record.quote.destination];

  if (record.status === 'failed') {
    const retry = () => {
      const draft = getDraft();
      if (!draft || draft.flowId !== record.flowId) {
        navigate('remittance_calculator');
        return;
      }
      const prepared = prepareRetry(draft, record);
      const result = confirmDraft(prepared);
      if (!result) return;
      setRemittanceId(result.record.remittanceId);
      setRecord(result.record);
      setPhase(0);
    };
    const changePayment = () => {
      const draft = getDraft();
      if (draft && draft.flowId === record.flowId) {
        saveDraft({ ...draft, remittanceId: undefined, returnToReview: true });
        navigate('remittance_payment');
      } else navigate('remittance_calculator');
    };
    const cancel = () => {
      const draft = getDraft();
      if (draft && draft.flowId === record.flowId) analytics.trackCancelled({ ...draft, stage: 'processing' }, 'user_cancelled');
      clearDraft();
      navigate('dashboard');
    };
    return (
      <div className="max-w-[520px] mx-auto pb-24 md:pb-0">
        <Card className="text-center">
          <div className="w-20 h-20 rounded-full bg-red-400/10 flex items-center justify-center mx-auto mb-6 text-red-400"><AlertTriangle className="w-10 h-10" /></div>
          <h1 className="text-2xl font-bold text-white mb-2">No pudimos completar tu envío</h1>
          <p className="text-sm text-brand-gray mb-2">
            {record.failure?.error_code === 'payment_declined'
              ? 'El emisor de tu tarjeta rechazó el pago.'
              : `El servicio de pagos en ${destination.name} no respondió a tiempo.`}
          </p>
          <p className="text-xs text-brand-gray mb-8">No se realizó ningún cargo. Referencia {record.operationNumber}.</p>
          <div className="space-y-3">
            <button onClick={retry} className={primaryButtonClass}>Reintentar</button>
            <button onClick={changePayment} className="w-full h-11 bg-brand-card border border-brand-border text-white rounded-xl text-sm font-semibold">Cambiar método de pago</button>
            <button onClick={cancel} className="w-full h-10 text-sm text-brand-gray hover:text-white">Cancelar envío</button>
          </div>
        </Card>
      </div>
    );
  }

  const steps = ['Validando el pago', `Enviando a ${destination.name}`, 'Acreditando al beneficiario'];
  return (
    <div className="max-w-[520px] mx-auto pb-24 md:pb-0">
      <Card className="text-center">
        <div className="w-24 h-24 bg-brand-orange/10 rounded-full flex items-center justify-center mx-auto mb-6">
          <div className="w-16 h-16 bg-brand-orange rounded-full flex items-center justify-center text-white shadow-lg shadow-brand-orange/30">
            <svg className="w-8 h-8 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-white mb-2">Procesando tu envío</h1>
        <p className="text-sm text-brand-gray mb-8">No cierres esta pantalla. Tomará solo unos segundos.</p>
        <div className="space-y-4 text-left max-w-[280px] mx-auto">
          {steps.map((label, i) => (
            <div key={label} className={`flex items-center gap-3 ${i <= phase ? 'text-white' : 'text-brand-gray'}`}>
              {i < phase ? <Check className="w-5 h-5 text-green-400" /> : i === phase ? <div className="w-5 h-5 border-2 border-brand-gray border-t-brand-orange rounded-full animate-spin" /> : <div className="w-5 h-5 rounded-full border-2 border-brand-border" />}
              <span className="text-sm font-medium">{label}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
