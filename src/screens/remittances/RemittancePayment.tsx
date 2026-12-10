import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CreditCard, Landmark, Wallet } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import { COUNTRIES, CURRENCIES, enabledPaymentMethods, type PaymentMethod } from '../../remittances/config';
import { commitQuote, goBack, nextStage, quoteFor, refreshIfExpired, STAGE_SCREENS } from '../../remittances/flow';
import { formatMoney } from '../../remittances/money';
import { getQaConfig } from '../../remittances/qa';
import * as analytics from '../../remittances/analytics';
import { bumpCounter, saveDraft } from '../../remittances/store';
import { useMovements } from '../../context/MovementsContext';
import { formatUSD } from '../../utils/format';
import {
  ArrowRight,
  BackLink,
  Card,
  FlowFooterActions,
  HelpButton,
  PageHeader,
  RemittanceStepper,
  primaryButtonClass,
} from './shared';
import { useRemittanceDraft } from './useRemittanceDraft';

type Navigate = (s: Screen, d?: TransferData) => void;

const ICONS: Record<PaymentMethod, React.ReactNode> = {
  minders_balance: <Wallet className="w-5 h-5" />,
  card: <CreditCard className="w-5 h-5" />,
  bank_transfer: <Landmark className="w-5 h-5" />,
};

export function RemittancePaymentScreen({ navigate }: { navigate: Navigate }) {
  const { draft, draftRef, setDraft, go, continueLater, cancel } = useRemittanceDraft('payment', navigate);
  const { balance } = useMovements();
  const methods = enabledPaymentMethods();
  const [selected, setSelected] = useState<PaymentMethod>(() => draft?.paymentMethod ?? draft?.quote?.paymentMethod ?? 'minders_balance');
  const [error, setError] = useState<string | null>(null);
  const previousSelection = useRef<PaymentMethod>(selected);

  const previews = useMemo(() => {
    if (!draft) return {} as Record<PaymentMethod, ReturnType<typeof quoteFor>>;
    return Object.fromEntries(methods.map((m) => [m.id, quoteFor(draft, { paymentMethod: m.id })])) as Record<PaymentMethod, ReturnType<typeof quoteFor>>;
  }, [draft]);

  const preview = previews[selected]?.quote;
  const insufficient = selected === 'minders_balance' && preview ? preview.balanceDebitUsd > balance : false;

  useEffect(() => {
    if (insufficient && preview && draftRef.current) analytics.trackInsufficientBalanceShown(draftRef.current, preview);
  }, [insufficient, preview?.quoteId]);

  if (!draft) return null;
  const currency = COUNTRIES[draft.origin].currency;

  const choose = (method: PaymentMethod) => {
    setError(null);
    if (method === selected) return;
    const previous = previousSelection.current;
    previousSelection.current = method;
    setSelected(method);
    const bumped = bumpCounter('paymentChanges');
    if (bumped) {
      setDraft(bumped);
      analytics.trackPaymentMethodChanged(bumped, method, previous);
    }
  };

  const onContinue = () => {
    let current = draftRef.current;
    if (!current || insufficient) return;

    // Validación simulada del medio de pago (escenario QA: tarjeta rechazada).
    if (selected === 'card' && getQaConfig().paymentScenario === 'card_declined') {
      setError('Tu tarjeta fue rechazada por el emisor. Prueba con otro método de pago.');
      analytics.trackPaymentValidationFailed(current, 'card', 'card_declined', preview?.amountBand);
      return;
    }

    const result = quoteFor(current, { paymentMethod: selected });
    if (!result.ok) return;
    current = saveDraft({ ...current, paymentMethod: selected });
    if (!current.quote || current.quote.paymentMethod !== selected) {
      current = commitQuote(current, result.quote, 'payment_method_changed', 'payment', Boolean(result.quote.incentive));
    } else {
      current = refreshIfExpired(current, 'payment').draft;
    }
    setDraft(current);
    analytics.trackPaymentMethodSelected(current, current.quote!);
    go(STAGE_SCREENS[nextStage(current, 'review')]);
  };

  return (
    <div className="max-w-[600px] mx-auto pb-24 md:pb-0">
      <BackLink label="Volver" onClick={() => goBack(navigate, 'delivery')} />
      <PageHeader title="¿Cómo quieres pagar?" subtitle="Siempre verás el total antes de confirmar." />
      <Card>
        <RemittanceStepper stage="payment" />
        <div className="space-y-3">
          {methods.map((m) => {
            const q = previews[m.id]?.quote;
            const active = selected === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => choose(m.id)}
                className={`w-full p-4 rounded-xl border text-left transition-colors ${active ? 'border-brand-orange bg-brand-orange/10' : 'border-brand-border bg-brand-card hover:border-brand-orange/50'}`}
                aria-pressed={active}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-brand-orange/10 text-brand-orange flex items-center justify-center">{ICONS[m.id]}</div>
                    <div>
                      <p className="text-sm font-semibold text-white">{m.label}</p>
                      <p className="text-[11px] text-brand-gray">{m.description}</p>
                    </div>
                  </div>
                  {active ? <Check className="w-5 h-5 text-brand-orange" /> : null}
                </div>
                {q && (
                  <div className="mt-3 pt-3 border-t border-brand-border/40 text-xs space-y-1">
                    <div className="flex justify-between"><span className="text-brand-gray">Total a pagar</span><span className="text-white font-semibold">{formatMoney(q.totalPayable, currency)}</span></div>
                    {m.id === 'minders_balance' && (
                      <>
                        <div className="flex justify-between"><span className="text-brand-gray">Se debitan de tu saldo</span><span className="text-white font-semibold">{formatUSD(q.balanceDebitUsd)}</span></div>
                        <p className="text-[11px] text-brand-gray">Conversión: {formatMoney(q.totalPayable, currency)} ÷ {CURRENCIES[currency].unitsPerUsd} {currency}/USD (tipo de referencia, redondeado al centavo). Disponible: {formatUSD(balance)}.</p>
                      </>
                    )}
                    {m.surchargePct > 0 && <p className="text-[11px] text-brand-gray">Incluye recargo de {m.surchargePct}% por pago con tarjeta.</p>}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {insufficient && (
          <div className="mt-4 p-4 rounded-xl bg-red-400/10 border border-red-400/20 text-xs text-red-400" role="alert">
            Tu saldo no alcanza para este envío. <button onClick={() => navigate('topup_channel')} className="font-bold underline">Cargar saldo</button> o elige otro método de pago.
          </div>
        )}
        {error && <p className="mt-4 text-xs text-red-400" role="alert">{error}</p>}

        <button type="button" onClick={onContinue} disabled={insufficient} className={`${primaryButtonClass} mt-8`}>
          Continuar
          <ArrowRight />
        </button>
        <div className="flex justify-end mt-4">
          <HelpButton topics={['payment_methods', 'fees']} onOpen={(t) => analytics.trackHelpOpened(draftRef.current ?? draft, t)} />
        </div>
      </Card>
      <FlowFooterActions onContinueLater={continueLater} onCancel={cancel} />
    </div>
  );
}
