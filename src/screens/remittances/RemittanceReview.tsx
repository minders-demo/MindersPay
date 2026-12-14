import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import { COUNTRIES, DELIVERY_METHOD_LABELS, PAYMENT_METHODS, institutionsFor } from '../../remittances/config';
import { confirmDraft, goBack, refreshIfExpired, STAGE_SCREENS } from '../../remittances/flow';
import { formatEta, formatMoney, formatRate } from '../../remittances/money';
import * as analytics from '../../remittances/analytics';
import { bumpCounter, getBeneficiary, maskAccount, saveDraft, type RemittanceStage } from '../../remittances/store';
import { useMovements } from '../../context/MovementsContext';
import { formatUSD } from '../../utils/format';
import { BackLink, Card, FlowFooterActions, PageHeader, RemittanceStepper, SummaryRow, primaryButtonClass } from './shared';
import { useRemittanceDraft } from './useRemittanceDraft';

type Navigate = (s: Screen, d?: TransferData) => void;

type Section = 'amount' | 'beneficiary' | 'delivery_method' | 'payment_method';
const SECTION_STAGE: Record<Section, RemittanceStage> = {
  amount: 'calculator',
  beneficiary: 'beneficiary',
  delivery_method: 'delivery',
  payment_method: 'payment',
};

export function RemittanceReviewScreen({ navigate }: { navigate: Navigate }) {
  const { draft, draftRef, setDraft, go, continueLater, cancel } = useRemittanceDraft('review', navigate);
  const { balance } = useMovements();
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [now, setNow] = useState(Date.now());
  const viewed = useRef(false);

  useEffect(() => {
    if (viewed.current || !draftRef.current?.quote) return;
    viewed.current = true;
    const { draft: fresh, refreshed } = refreshIfExpired(draftRef.current, 'review');
    if (refreshed) {
      setDraft(fresh);
      setNotice('Actualizamos tu cotización con los precios vigentes.');
    }
    analytics.trackReviewViewed(fresh, fresh.quote!, fresh.beneficiaryType ?? 'saved_beneficiary');
  }, [draftRef, setDraft]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!draft || !draft.quote) return null;
  if (!draft.beneficiaryId || !draft.deliveryMethod || !draft.paymentMethod) {
    // Paso intermedio incompleto (p. ej. deep link): se retoma donde falta.
    const missing: RemittanceStage = !draft.beneficiaryId ? 'beneficiary' : !draft.deliveryMethod ? 'delivery' : 'payment';
    setTimeout(() => go(STAGE_SCREENS[missing]), 0);
    return null;
  }

  const q = draft.quote;
  const beneficiary = getBeneficiary(draft.beneficiaryId);
  const payout = beneficiary?.payout[draft.deliveryMethod];
  const institution = payout ? institutionsFor(draft.destination, draft.deliveryMethod).find((i) => i.id === payout.institutionId) : undefined;
  const insufficient = draft.paymentMethod === 'minders_balance' && q.balanceDebitUsd > balance;
  const secondsLeft = Math.max(0, Math.ceil((q.expiresAt - now) / 1000));

  const edit = (section: Section) => {
    const bumped = bumpCounter('reviewEdits');
    if (bumped) analytics.trackReviewEdited(bumped, section);
    const next = saveDraft({ ...(bumped ?? draft), returnToReview: true });
    setDraft(next);
    go(STAGE_SCREENS[SECTION_STAGE[section]]);
  };

  const onConfirm = () => {
    if (confirming || insufficient) return;
    setConfirming(true);
    let current = draftRef.current!;
    // Cotización vencida justo antes de confirmar: se renueva y se pide revisar.
    const { draft: fresh, refreshed } = refreshIfExpired(current, 'review');
    if (refreshed) {
      setDraft(fresh);
      setNotice('La cotización venció y la actualizamos. Revisa el nuevo total antes de confirmar.');
      setConfirming(false);
      return;
    }
    current = fresh;
    const result = confirmDraft(current);
    if (!result) {
      setConfirming(false);
      return;
    }
    go('remittance_processing');
  };

  const EditLink = ({ section }: { section: Section }) => (
    <button onClick={() => edit(section)} className="text-xs font-semibold text-brand-orange hover:underline ml-2">Editar</button>
  );

  return (
    <div className="max-w-[560px] mx-auto pb-24 md:pb-0">
      <BackLink label="Volver" onClick={() => goBack(navigate, 'payment')} />
      <PageHeader title="Confirma tu envío" subtitle="Revisa los datos antes de confirmar." />
      {notice && <div className="mb-4 p-3 rounded-xl bg-yellow-400/10 border border-yellow-400/20 text-xs text-yellow-400" role="status">{notice}</div>}

      <Card data-guide-anchor="remittance-review" id="remittance-review">
        <RemittanceStepper stage="review" />
        <div className="text-center pb-6 mb-2 border-b border-brand-border/50">
          <p className="text-sm text-brand-gray mb-1">Recibe</p>
          <p className="text-4xl font-bold text-white tracking-tighter">{formatMoney(q.receiveAmount, q.destinationCurrency)}</p>
          <p className="text-xs text-brand-gray mt-2">{COUNTRIES[q.origin].flag} {COUNTRIES[q.origin].name} → {COUNTRIES[q.destination].flag} {COUNTRIES[q.destination].name}</p>
        </div>

        <SummaryRow label="Beneficiario" value={beneficiary ? `${beneficiary.firstName} ${beneficiary.lastName}` : '—'} mask>
          <EditLink section="beneficiary" />
          <p className="text-[11px] text-brand-gray">{institution?.name}{payout?.accountNumber ? <span data-amp-mask=""> {maskAccount(payout.accountNumber)}</span> : null}</p>
        </SummaryRow>
        <SummaryRow label="Método de entrega" value={DELIVERY_METHOD_LABELS[q.deliveryMethod].label}>
          <EditLink section="delivery_method" />
          <p className="text-[11px] text-brand-gray">Llega en ~{formatEta(q.etaMinutes)}</p>
        </SummaryRow>
        <SummaryRow label="Método de pago" value={PAYMENT_METHODS[q.paymentMethod].label}>
          <EditLink section="payment_method" />
          {q.paymentMethod === 'minders_balance' && <p className="text-[11px] text-brand-gray">Se debitan {formatUSD(q.balanceDebitUsd)} de tu saldo</p>}
        </SummaryRow>
        <SummaryRow label={`Monto enviado (${q.sourceCurrency})`} value={formatMoney(q.sendAmount, q.sourceCurrency)}>
          <EditLink section="amount" />
        </SummaryRow>
        <SummaryRow label="Tipo de cambio" value={formatRate(q.exchangeRate, q.sourceCurrency, q.destinationCurrency)} />
        <SummaryRow label="Comisión" value={formatMoney(q.feeAmount, q.sourceCurrency)} />
        {q.discountAmount > 0 && <SummaryRow label={q.incentive?.label ?? 'Descuento'} value={`− ${formatMoney(q.discountAmount, q.sourceCurrency)}`} accent="green" />}
        <SummaryRow label="Total a pagar" value={formatMoney(q.totalPayable, q.sourceCurrency)} strong />
        <SummaryRow label="Recibe" value={formatMoney(q.receiveAmount, q.destinationCurrency)} strong accent="orange" />
        <SummaryRow label="Entrega estimada" value={`~${formatEta(q.etaMinutes)}`} />
      </Card>

      {insufficient && (
        <p className="mt-4 text-xs text-red-400" role="alert">Tu saldo ya no alcanza para este envío. Cambia el método de pago.</p>
      )}

      <button onClick={onConfirm} disabled={confirming || insufficient} className={`${primaryButtonClass} mt-8`} data-guide-anchor="remittance-confirm" id="remittance-confirm">
        {confirming ? 'Confirmando…' : 'Confirmar y enviar'}
        {!confirming && <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>}
      </button>
      <p className="text-[11px] text-brand-gray text-center mt-3 flex items-center justify-center gap-1">
        <ShieldCheck className="w-3.5 h-3.5" />Cotización válida por {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
      </p>
      <FlowFooterActions onContinueLater={continueLater} onCancel={cancel} />
    </div>
  );
}
