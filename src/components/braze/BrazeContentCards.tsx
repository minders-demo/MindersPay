import React, { useEffect, useRef, useState } from 'react';
import type { Card } from '@braze/web-sdk';
import { X, ArrowRight, Sparkles } from 'lucide-react';
import {
  dismissCard,
  getCardKind,
  logCardClick,
  logCardImpression,
  openBrazeUrl,
  selectCardsForPlacement,
  type ContentCardPlacement,
} from '../../utils/braze';
import { useBrazeState } from './useBrazeState';

type DisplayCard = Card & {
  title?: string;
  description?: string;
  imageUrl?: string;
  url?: string;
  linkText?: string;
  dismissible?: boolean;
  altImageText?: string;
  aspectRatio?: number | null;
};

function formatExpiry(date: Date | null): string | null {
  if (!date) return null;
  return date.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
}

/** Impresión cuando la tarjeta es efectivamente visible (≥50 % en pantalla). */
function useImpression(card: Card, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      logCardImpression(card);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          logCardImpression(card);
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [card, ref]);
}

function ContentCardItem({ card, compact }: { card: DisplayCard; compact: boolean }) {
  const ref = useRef<HTMLElement>(null);
  // Estado de lectura tal como llegó (antes de registrar la impresión de esta visita).
  const [wasUnread] = useState(() => !card.viewed);
  useImpression(card, ref);

  const kind = getCardKind(card);
  const expiry = formatExpiry(card.expiresAt);
  const hasUrl = Boolean(card.url);

  const handleClick = () => {
    logCardClick(card);
    if (card.url) openBrazeUrl(card.url);
  };

  const handleDismiss = (event: React.MouseEvent) => {
    event.stopPropagation();
    dismissCard(card);
  };

  const image = card.imageUrl ? (
    <img
      src={card.imageUrl}
      alt={card.altImageText || card.title || 'Imagen de la comunicación'}
      className={
        kind === 'classic'
          ? 'w-14 h-14 rounded-xl object-cover shrink-0 border border-brand-border'
          : 'w-full object-cover max-h-56'
      }
      style={kind !== 'classic' && card.aspectRatio ? { aspectRatio: String(card.aspectRatio) } : undefined}
      loading="lazy"
    />
  ) : null;

  return (
    <article
      ref={ref}
      onClick={hasUrl ? handleClick : undefined}
      className={`relative bg-brand-sidebar border rounded-[16px] overflow-hidden shadow-lg transition-colors ${
        wasUnread ? 'border-brand-orange/40' : 'border-brand-border'
      } ${hasUrl ? 'cursor-pointer hover:border-brand-orange/60' : ''}`}
    >
      {kind !== 'classic' && image}

      {kind !== 'image_only' && (
        <div className={`flex gap-4 ${compact ? 'p-4' : 'p-5'}`}>
          {kind === 'classic' && image}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-brand-orange">
                <Sparkles className="w-3 h-3" /> Para ti
              </span>
              {card.pinned && <span className="text-[10px] text-brand-gray uppercase tracking-widest">· Destacado</span>}
              {wasUnread && <span className="w-2 h-2 rounded-full bg-brand-orange" aria-label="No leída" />}
            </div>
            {card.title && <h4 className="text-sm font-semibold text-white leading-snug">{card.title}</h4>}
            {card.description && (
              <p className="text-sm text-brand-gray leading-relaxed mt-1 whitespace-pre-line">{card.description}</p>
            )}
            <div className="flex items-center justify-between mt-3 gap-3">
              {hasUrl ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-orange">
                  {card.linkText || 'Ver más'} <ArrowRight className="w-3.5 h-3.5" />
                </span>
              ) : (
                <span />
              )}
              {expiry && <span className="text-[11px] text-brand-gray">Vence el {expiry}</span>}
            </div>
          </div>
        </div>
      )}

      {card.dismissible && (
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Descartar"
          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-brand-bg/70 text-brand-gray hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </article>
  );
}

/** Tarjetas de control: nunca se muestran, solo registran su impresión. */
function ControlCardTracker({ card }: { card: Card }) {
  useEffect(() => {
    logCardImpression(card);
  }, [card]);
  return null;
}

/**
 * Content Cards reales de Braze para un placement de Minders Pay.
 * El destino se define en Braze con el key-value pair `placement`
 * (dashboard | notifications | benefits). Sin key-value → dashboard + notifications.
 */
export function BrazeContentCards({
  placement,
  title,
  subtitle,
  compact = false,
  className = '',
}: {
  placement: ContentCardPlacement;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  className?: string;
}) {
  const { cards, status } = useBrazeState();
  if (status !== 'initialized') return null;

  const { visible, control } = selectCardsForPlacement(cards, placement);
  if (visible.length === 0 && control.length === 0) return null;

  return (
    <section className={className} data-braze-cards={placement}>
      {control.map((card) => (
        <React.Fragment key={card.id}>
          <ControlCardTracker card={card} />
        </React.Fragment>
      ))}
      {visible.length > 0 && (
        <>
          {title && (
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-white">{title}</h3>
              {subtitle && <p className="text-xs text-brand-gray mt-0.5">{subtitle}</p>}
            </div>
          )}
          <div className={compact ? 'grid grid-cols-1 md:grid-cols-2 gap-4' : 'space-y-4'}>
            {visible.map((card) => (
              <React.Fragment key={card.id}>
                <ContentCardItem card={card as DisplayCard} compact={compact} />
              </React.Fragment>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
