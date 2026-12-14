import React, { useState } from 'react';
import { HelpCircle, X, ChevronDown } from 'lucide-react';
import { COUNTRIES, type CountryCode } from '../../remittances/config';
import type { RemittanceStage } from '../../remittances/store';

// Componentes compartidos del módulo de envíos internacionales. Reutilizan las
// clases del design system existente (brand-*), sin tokens nuevos.

const STEPS: { stage: RemittanceStage; label: string }[] = [
  { stage: 'calculator', label: 'Monto' },
  { stage: 'beneficiary', label: 'Beneficiario' },
  { stage: 'delivery', label: 'Entrega' },
  { stage: 'payment', label: 'Pago' },
  { stage: 'review', label: 'Confirmar' },
];

export function RemittanceStepper({ stage }: { stage: RemittanceStage }) {
  const index = STEPS.findIndex((s) => s.stage === stage);
  return (
    <div className="mb-6" aria-label={`Paso ${index + 1} de ${STEPS.length}`}>
      <div className="flex gap-1.5">
        {STEPS.map((s, i) => (
          <div key={s.stage} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-brand-orange' : 'bg-brand-border'}`} />
        ))}
      </div>
      <div className="flex justify-between mt-2">
        <span className="text-[11px] font-bold text-brand-gray uppercase tracking-widest">
          Paso {index + 1} de {STEPS.length}
        </span>
        <span className="text-[11px] font-semibold text-white">{STEPS[index]?.label}</span>
      </div>
    </div>
  );
}

export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <nav className="mb-8">
      <button onClick={onClick} className="inline-flex items-center text-brand-gray hover:text-white transition-colors gap-2 text-sm font-medium">
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
        {label}
      </button>
    </nav>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-[32px] font-bold text-white tracking-[-1px] leading-tight mb-2">{title}</h1>
      {subtitle && <p className="text-brand-gray">{subtitle}</p>}
    </header>
  );
}

export function Card({ children, className = '', ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`bg-brand-sidebar border border-brand-border rounded-[20px] p-6 md:p-8 shadow-xl ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function FieldLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="text-[11px] font-bold text-brand-gray uppercase tracking-widest block mb-3">
      {children}
    </label>
  );
}

export const inputClass =
  'w-full h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all';

export const primaryButtonClass =
  'w-full h-14 bg-brand-orange hover:bg-orange-600 disabled:bg-brand-card disabled:text-brand-gray disabled:cursor-not-allowed text-white rounded-xl font-bold text-base transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand-orange/20 disabled:shadow-none';

export const secondaryButtonClass =
  'w-full h-10 text-sm font-medium text-brand-gray hover:text-white disabled:opacity-40 transition-colors';

export function ArrowRight() {
  return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>;
}

export function GlobeIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0zM3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 014 9 15 15 0 01-4 9 15 15 0 01-4-9 15 15 0 014-9z" />
    </svg>
  );
}

export function SummaryRow({ label, value, strong = false, accent, mask = false, children }: { label: string; value?: React.ReactNode; strong?: boolean; accent?: 'green' | 'orange'; mask?: boolean; children?: React.ReactNode }) {
  const color = accent === 'green' ? 'text-green-400' : accent === 'orange' ? 'text-brand-orange' : 'text-white';
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-brand-border/40 last:border-0">
      <span className="text-sm text-brand-gray">{label}</span>
      <div className="text-right">
        <span {...(mask ? { 'data-amp-mask': '' } : {})} className={`text-sm ${strong ? 'font-bold text-base' : 'font-semibold'} ${color}`}>{value}</span>
        {children}
      </div>
    </div>
  );
}

export function CountryFlag({ code }: { code: CountryCode }) {
  return <span aria-hidden="true">{COUNTRIES[code].flag}</span>;
}

// ─── Ayuda contextual ───────────────────────────────────────────────────────
export const HELP_TOPICS: Record<string, { question: string; answer: string }> = {
  fees: {
    question: '¿Qué incluye la comisión?',
    answer: 'Una tarifa fija por envío más un porcentaje del monto. Algunos métodos de entrega o de pago tienen un recargo que verás antes de confirmar. Nunca hay costos ocultos.',
  },
  exchange_rate: {
    question: '¿Cómo se calcula el tipo de cambio?',
    answer: 'Partimos del tipo de cambio de referencia del mercado y aplicamos un margen por corredor. El tipo de cambio queda fijo mientras la cotización esté vigente.',
  },
  delivery_times: {
    question: '¿Cuándo llega el dinero?',
    answer: 'Depende del método de entrega y del país. Las billeteras digitales suelen ser lo más rápido; los depósitos bancarios dependen del horario del banco de destino.',
  },
  limits: {
    question: '¿Hay montos mínimos o máximos?',
    answer: 'Sí. Cada corredor tiene un mínimo y un máximo por envío, y algunos métodos de entrega tienen un tope menor.',
  },
  beneficiary_data: {
    question: '¿Qué datos necesito del beneficiario?',
    answer: 'Nombre y apellido tal como figuran en su cuenta, la institución y el número de cuenta o celular. Revisa los dígitos: un dato incorrecto puede demorar la entrega.',
  },
  payment_methods: {
    question: '¿Con qué puedo pagar?',
    answer: 'Con tu saldo Minders Pay (se convierte desde USD), con tu tarjeta (tiene un recargo) o con una transferencia bancaria (el envío sale cuando recibimos tus fondos).',
  },
};

export function HelpButton({ topics, onOpen }: { topics: string[]; onOpen: (topic: string) => void }) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-gray hover:text-white transition-colors" data-guide-anchor="remittance-help">
        <HelpCircle className="w-4 h-4" />
        ¿Tienes dudas?
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div className="bg-brand-sidebar border border-brand-border w-full max-w-md rounded-2xl p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Ayuda">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">Ayuda</h2>
              <button onClick={() => setOpen(false)} className="p-1 text-brand-gray hover:text-white" aria-label="Cerrar"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-2">
              {topics.map((topic) => (
                <div key={topic} className="bg-brand-card border border-brand-border rounded-xl">
                  <button
                    type="button"
                    className="w-full flex items-center justify-between p-4 text-left text-sm font-semibold text-white"
                    onClick={() => {
                      if (expanded !== topic) onOpen(topic);
                      setExpanded(expanded === topic ? null : topic);
                    }}
                  >
                    {HELP_TOPICS[topic].question}
                    <ChevronDown className={`w-4 h-4 text-brand-gray transition-transform ${expanded === topic ? 'rotate-180' : ''}`} />
                  </button>
                  {expanded === topic && <p className="px-4 pb-4 text-sm text-brand-gray leading-relaxed">{HELP_TOPICS[topic].answer}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, cancelLabel, onConfirm, onCancel }: { title: string; body: string; confirmLabel: string; cancelLabel: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-brand-sidebar border border-brand-border w-full max-w-md rounded-2xl p-6 shadow-2xl" role="dialog" aria-label={title}>
        <h2 className="text-xl font-semibold text-white mb-2">{title}</h2>
        <p className="text-sm text-brand-gray mb-6">{body}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 h-11 bg-brand-card border border-brand-border text-white rounded-xl text-sm font-semibold">{cancelLabel}</button>
          <button onClick={onConfirm} className="flex-1 h-11 bg-brand-orange hover:bg-orange-600 text-white rounded-xl text-sm font-semibold">{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function statusMeta(status: string): { label: string; className: string } {
  switch (status) {
    case 'completed':
      return { label: 'Completado', className: 'bg-green-400/10 text-green-400' };
    case 'pending':
      return { label: 'Pendiente', className: 'bg-yellow-400/10 text-yellow-400' };
    case 'processing':
      return { label: 'En proceso', className: 'bg-sky-400/10 text-sky-400' };
    case 'failed':
      return { label: 'Fallido', className: 'bg-red-400/10 text-red-400' };
    default:
      return { label: status, className: 'bg-brand-card text-brand-gray' };
  }
}

/** Acciones de pausa y abandono explícito, comunes a los pasos 2–5. */
export function FlowFooterActions({ onContinueLater, onCancel }: { onContinueLater: () => void; onCancel: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <div className="flex items-center justify-center gap-6 mt-4">
        <button type="button" onClick={onContinueLater} className="h-10 text-sm font-medium text-brand-gray hover:text-white transition-colors">
          Continuar más tarde
        </button>
        <button type="button" onClick={() => setConfirming(true)} className="h-10 text-sm font-medium text-brand-gray hover:text-red-400 transition-colors">
          Cancelar envío
        </button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="¿Cancelar este envío?"
          body="Se descartará la cotización y los datos de este envío. Tus beneficiarios guardados no se borran."
          confirmLabel="Sí, cancelar"
          cancelLabel="Seguir con el envío"
          onConfirm={() => {
            setConfirming(false);
            onCancel();
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
