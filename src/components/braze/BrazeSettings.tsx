import React, { useEffect, useState } from 'react';
import { Bell, Mail, TerminalSquare, ChevronRight } from 'lucide-react';
import { Screen } from '../../types';
import { enableWebPush, refreshPushState } from '../../utils/braze';
import { useBrazeState } from './useBrazeState';

/**
 * Configuración de usuario para Customer Engagement:
 *  - «Activar notificaciones» (Web Push, solo tras un click explícito).
 *  - Aviso de sincronización del perfil (nombre, apellido, celular, email).
 *  - Acceso a «Minders Pay | Integration Console».
 */
export function BrazeSettings({ navigate }: { navigate: (s: Screen) => void }) {
  const { status, push, loggedOut } = useBrazeState();
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const ready = status === 'initialized' && !loggedOut;

  useEffect(() => {
    void refreshPushState();
  }, []);

  const handleEnablePush = async () => {
    setPushBusy(true);
    const result = await enableWebPush();
    setPushMessage(result.message);
    setPushBusy(false);
  };

  const pushActive = push.granted && push.serviceWorker === 'registered';
  const pushLabel = !push.supported
    ? 'No soportado en este navegador'
    : pushActive
      ? 'Activadas en este navegador'
      : push.blocked
        ? 'Bloqueadas en el navegador'
        : 'Desactivadas';

  return (
    <section className="bg-brand-sidebar border border-brand-border rounded-[14px] p-6 shadow-xl">
      <h3 className="text-lg font-semibold text-white mb-1">Configuración</h3>
      <p className="text-xs text-brand-gray mb-6">Comunicaciones y herramientas de la demo.</p>

      <div className="space-y-4">
        {/* Web Push */}
        <div className="p-4 rounded-xl bg-brand-card border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-brand-bg flex items-center justify-center text-brand-orange border border-brand-border">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Activar notificaciones</p>
              <p className={`text-[11px] ${pushActive ? 'text-emerald-500' : 'text-brand-gray'}`}>{pushLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleEnablePush}
            disabled={!ready || pushBusy || pushActive || !push.supported}
            className="h-9 px-4 rounded-lg text-xs font-bold text-white bg-brand-orange hover:bg-orange-600 disabled:bg-brand-bg disabled:text-brand-gray disabled:cursor-not-allowed transition-all"
          >
            {pushActive ? 'Activadas' : pushBusy ? 'Solicitando…' : 'Activar'}
          </button>
        </div>
        {pushMessage && <p className="text-xs text-brand-gray -mt-2 px-1">{pushMessage}</p>}
        {!ready && (
          <p className="text-xs text-brand-gray -mt-2 px-1">Braze no está activo en este build o la sesión está cerrada.</p>
        )}

        {/* Sincronización del perfil */}
        <div className="p-4 rounded-xl bg-brand-card border border-brand-border flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-brand-bg flex items-center justify-center text-brand-orange border border-brand-border shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Perfil sincronizado con Braze</p>
            <p className="text-[11px] text-brand-gray">
              {ready
                ? 'Nombre, apellido, celular y email se envían al guardar cambios en Datos personales.'
                : 'Braze no está activo en este build o la sesión está cerrada.'}
            </p>
          </div>
        </div>

        {/* Integration Console */}
        <button
          type="button"
          onClick={() => navigate('integration_console')}
          className="w-full p-4 rounded-xl bg-brand-card border border-brand-border hover:border-brand-orange/40 flex items-center justify-between transition-all text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-brand-bg flex items-center justify-center text-brand-gray border border-brand-border">
              <TerminalSquare className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Minders Pay | Integration Console</p>
              <p className="text-[11px] text-brand-gray">Estado técnico de Amplitude y Braze</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-brand-gray" />
        </button>
      </div>
    </section>
  );
}
