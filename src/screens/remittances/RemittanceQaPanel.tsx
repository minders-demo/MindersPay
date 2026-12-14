import React, { useEffect, useState } from 'react';
import { KYC_SCENARIOS, type KycScenario, type PaymentScenario, type ProcessingScenario } from '../../remittances/config';
import { QA_CHANGED_EVENT, getQaConfig, isQaActive, resetQaConfig, setQaConfig, type RemittanceQaConfig } from '../../remittances/qa';
import { resetRemittanceData } from '../../remittances/store';
import { resetPricingAssignment } from '../../remittances/pricingExperiment';

const selectClass = 'w-full h-10 bg-brand-card border border-brand-border rounded-lg px-3 text-xs text-white outline-none focus:border-brand-orange';

/**
 * Escenarios QA / demo de envíos internacionales (Integration Console).
 * Solo afectan a este navegador. Una variante forzada nunca registra $exposure.
 */
export function RemittanceQaPanel() {
  const [cfg, setCfg] = useState<RemittanceQaConfig>(getQaConfig);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setCfg(getQaConfig());
    window.addEventListener(QA_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(QA_CHANGED_EVENT, refresh);
  }, []);

  const update = (patch: Partial<RemittanceQaConfig>) => {
    setCfg(setQaConfig(patch));
    if ('pricingVariantOverride' in patch) resetPricingAssignment();
  };

  return (
    <section className="bg-brand-sidebar border border-brand-border rounded-[16px] p-5 shadow-lg" id="remittance-qa-panel">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-sm font-semibold text-white">Envíos internacionales · Escenarios QA</h2>
        <span className={`text-[11px] font-semibold ${isQaActive(cfg) ? 'text-amber-400' : 'text-brand-gray'}`}>{isQaActive(cfg) ? 'Escenarios activos' : 'Comportamiento por defecto'}</span>
      </div>
      <p className="text-[11px] text-brand-gray mb-4">Solo en este navegador. También por URL: <span className="font-mono">?rmt_kyc=selfie_blurry&amp;rmt_processing=fail_once</span>.</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="text-[11px] text-brand-gray space-y-1">
          <span>KYC</span>
          <select className={selectClass} value={cfg.kycScenario} onChange={(e) => update({ kycScenario: e.target.value as KycScenario })}>
            {(Object.keys(KYC_SCENARIOS) as KycScenario[]).map((k) => <option key={k} value={k}>{KYC_SCENARIOS[k].label}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-brand-gray space-y-1">
          <span>Validación del pago</span>
          <select className={selectClass} value={cfg.paymentScenario} onChange={(e) => update({ paymentScenario: e.target.value as PaymentScenario })}>
            <option value="none">Sin errores</option>
            <option value="card_declined">Tarjeta rechazada</option>
          </select>
        </label>
        <label className="text-[11px] text-brand-gray space-y-1">
          <span>Procesamiento</span>
          <select className={selectClass} value={cfg.processingScenario} onChange={(e) => update({ processingScenario: e.target.value as ProcessingScenario })}>
            <option value="success">Exitoso</option>
            <option value="fail_once">Falla el primer intento (reintento exitoso)</option>
            <option value="fail_always">Falla siempre</option>
            <option value="pending">Queda pendiente</option>
          </select>
        </label>
        <label className="text-[11px] text-brand-gray space-y-1">
          <span>Vigencia de la cotización</span>
          <select className={selectClass} value={cfg.quoteTtlSeconds ?? ''} onChange={(e) => update({ quoteTtlSeconds: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Por defecto (10 min)</option>
            <option value="30">30 segundos</option>
            <option value="60">60 segundos</option>
          </select>
        </label>
        <label className="text-[11px] text-brand-gray space-y-1 md:col-span-2">
          <span>Variante de pricing (remittance_pricing_transparency)</span>
          <select className={selectClass} value={cfg.pricingVariantOverride ?? ''} onChange={(e) => update({ pricingVariantOverride: (e.target.value || null) as RemittanceQaConfig['pricingVariantOverride'] })}>
            <option value="">Asignada por Amplitude Experiment</option>
            <option value="control">Forzar control (sin $exposure)</option>
            <option value="treatment">Forzar treatment (sin $exposure)</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        <button type="button" onClick={() => { resetQaConfig(); resetPricingAssignment(); setMessage('Escenarios restablecidos.'); }} className="h-9 px-3 rounded-lg bg-brand-card border border-brand-border text-xs font-semibold text-white hover:border-brand-orange/50">Restablecer escenarios</button>
        <button type="button" onClick={() => { resetRemittanceData(); setMessage('Datos de envíos borrados en este navegador (intentos, historial, beneficiarios).'); }} className="h-9 px-3 rounded-lg bg-brand-card border border-brand-border text-xs font-semibold text-white hover:border-red-400/50">Borrar datos de envíos</button>
      </div>
      {message && <p className="text-[11px] text-emerald-400 mt-2">{message}</p>}
    </section>
  );
}
