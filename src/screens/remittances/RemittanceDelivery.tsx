import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import {
  COUNTRIES,
  DELIVERY_METHOD_LABELS,
  enabledDeliveryMethods,
  getCorridor,
  institutionsFor,
  type DeliveryMethod,
} from '../../remittances/config';
import { commitQuote, goBack, nextStage, quoteFor, refreshIfExpired, STAGE_SCREENS } from '../../remittances/flow';
import { effectiveMaxSend } from '../../remittances/pricing';
import { formatEta, formatMoney } from '../../remittances/money';
import * as analytics from '../../remittances/analytics';
import { getBeneficiary, saveBeneficiary, saveDraft } from '../../remittances/store';
import {
  ArrowRight,
  BackLink,
  Card,
  FieldLabel,
  FlowFooterActions,
  HelpButton,
  PageHeader,
  RemittanceStepper,
  inputClass,
  primaryButtonClass,
} from './shared';
import { useRemittanceDraft } from './useRemittanceDraft';

type Navigate = (s: Screen, d?: TransferData) => void;

export function RemittanceDeliveryScreen({ navigate }: { navigate: Navigate }) {
  const { draft, draftRef, setDraft, go, continueLater, cancel } = useRemittanceDraft('delivery', navigate);
  const corridor = draft ? getCorridor(draft.origin, draft.destination) : undefined;
  const methods = corridor ? enabledDeliveryMethods(corridor) : [];
  const [selected, setSelected] = useState<DeliveryMethod | null>(() => draft?.deliveryMethod ?? draft?.quote?.deliveryMethod ?? methods[0] ?? null);
  const [institutionId, setInstitutionId] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Vista previa por método (sin eventos: el recálculo se registra al continuar).
  const previews = useMemo(() => {
    if (!draft) return {};
    return Object.fromEntries(methods.map((m) => [m, quoteFor(draft, { deliveryMethod: m })]));
  }, [draft, methods.join(',')]);

  if (!draft || !corridor) return null;

  const currency = COUNTRIES[draft.origin].currency;
  const beneficiary = getBeneficiary(draft.beneficiaryId);
  const needsDetails = selected && selected !== 'cash_pickup' && beneficiary && !beneficiary.payout[selected];
  const needsCashNetwork = selected === 'cash_pickup' && beneficiary && !beneficiary.payout.cash_pickup;

  const onContinue = () => {
    if (!selected || !draftRef.current) return;
    let current = draftRef.current;

    // Datos de recepción faltantes para el método elegido.
    if ((needsDetails || needsCashNetwork) && beneficiary) {
      const digits = accountNumber.replace(/\D/g, '');
      const rule = selected === 'wallet' ? COUNTRIES[draft.destination].walletDigits : { min: COUNTRIES[draft.destination].bankAccount.minDigits, max: COUNTRIES[draft.destination].bankAccount.maxDigits };
      const field = selected === 'cash_pickup' ? 'cash_network' : 'institution';
      if (!institutionId) {
        setError('Selecciona una opción.');
        analytics.trackBeneficiaryValidationFailed(current, field, 'required', selected);
        return;
      }
      if (selected !== 'cash_pickup' && (digits.length < rule.min || digits.length > rule.max)) {
        setError(rule.min === rule.max ? `Debe tener ${rule.min} dígitos.` : `Debe tener entre ${rule.min} y ${rule.max} dígitos.`);
        analytics.trackBeneficiaryValidationFailed(current, selected === 'wallet' ? 'wallet_number' : 'account_number', 'invalid_length', selected);
        return;
      }
      saveBeneficiary({ ...beneficiary, payout: { ...beneficiary.payout, [selected]: { institutionId, accountNumber: selected === 'cash_pickup' ? undefined : digits } } });
    }

    const result = quoteFor(current, { deliveryMethod: selected });
    if (!result.ok) {
      setError('El monto supera el máximo para este método de entrega.');
      return;
    }
    current = saveDraft({ ...current, deliveryMethod: selected });
    if (!current.quote || current.quote.deliveryMethod !== selected) {
      current = commitQuote(current, result.quote, 'delivery_method_changed', 'delivery', Boolean(result.quote.incentive));
    } else {
      current = refreshIfExpired(current, 'delivery').draft;
    }
    setDraft(current);
    analytics.trackDeliveryMethodSelected(current, current.quote!, methods.length);
    go(STAGE_SCREENS[nextStage(current, 'payment')]);
  };

  return (
    <div className="max-w-[600px] mx-auto pb-24 md:pb-0">
      <BackLink label="Volver" onClick={() => goBack(navigate, 'beneficiary')} />
      <PageHeader title="¿Cómo lo recibe?" subtitle={`Opciones disponibles en ${COUNTRIES[draft.destination].flag} ${COUNTRIES[draft.destination].name}`} />
      <Card>
        <RemittanceStepper stage="delivery" />
        <div className="space-y-3">
          {methods.map((m) => {
            const pricing = corridor.deliveryMethods[m]!;
            const preview = previews[m];
            const max = effectiveMaxSend(corridor, m);
            const available = preview?.ok;
            const active = selected === m;
            return (
              <button
                key={m}
                type="button"
                disabled={!available}
                onClick={() => { setSelected(m); setError(null); setInstitutionId(''); setAccountNumber(''); }}
                className={`w-full p-4 rounded-xl border text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${active ? 'border-brand-orange bg-brand-orange/10' : 'border-brand-border bg-brand-card hover:border-brand-orange/50'}`}
                aria-pressed={active}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-white">{DELIVERY_METHOD_LABELS[m].label}</p>
                    <p className="text-[11px] text-brand-gray">{DELIVERY_METHOD_LABELS[m].description} · llega en ~{formatEta(pricing.etaMinutes)}</p>
                  </div>
                  {active ? <Check className="w-5 h-5 text-brand-orange" /> : null}
                </div>
                <div className="flex justify-between mt-3 text-xs">
                  <span className="text-brand-gray">{available ? `Comisión ${formatMoney(preview.quote!.feeAmount, currency)}` : `Máximo ${formatMoney(max, currency)} por envío`}</span>
                  {available && <span className="text-white font-semibold">Recibe {formatMoney(preview.quote!.receiveAmount, preview.quote!.destinationCurrency)}</span>}
                </div>
              </button>
            );
          })}
        </div>

        {(needsDetails || needsCashNetwork) && selected && (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-white font-semibold">Completa los datos para {DELIVERY_METHOD_LABELS[selected].label.toLowerCase()}</p>
            <div>
              <FieldLabel htmlFor="dlv-inst">{selected === 'wallet' ? 'Billetera' : selected === 'cash_pickup' ? 'Red de retiro' : 'Banco'}</FieldLabel>
              <select id="dlv-inst" value={institutionId} onChange={(e) => setInstitutionId(e.target.value)} className={inputClass}>
                <option value="">Selecciona</option>
                {institutionsFor(draft.destination, selected).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>
            {selected !== 'cash_pickup' && (
              <div>
                <FieldLabel htmlFor="dlv-acc">{selected === 'wallet' ? 'Celular asociado a la billetera' : COUNTRIES[draft.destination].bankAccount.label}</FieldLabel>
                <input id="dlv-acc" inputMode="numeric" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className={inputClass} autoComplete="off" />
              </div>
            )}
          </div>
        )}
        {error && <p className="text-xs text-red-400 mt-3" role="alert">{error}</p>}

        <button type="button" onClick={onContinue} disabled={!selected} className={`${primaryButtonClass} mt-8`}>
          Continuar
          <ArrowRight />
        </button>
        <div className="flex justify-end mt-4">
          <HelpButton topics={['delivery_times', 'fees']} onOpen={(t) => analytics.trackHelpOpened(draftRef.current ?? draft, t)} />
        </div>
      </Card>
      <FlowFooterActions onContinueLater={continueLater} onCancel={cancel} />
    </div>
  );
}
