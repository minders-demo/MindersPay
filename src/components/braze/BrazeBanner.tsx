import React, { useEffect, useRef } from 'react';
import { insertBrazeBanner, type BrazeBannerPlacement } from '../../utils/braze';
import { useBrazeState } from './useBrazeState';

/**
 * Placement de Braze Banners. El contenido se administra 100 % desde Braze.
 * Si no hay Banner para el placement (o es de control), no ocupa altura.
 *
 * Altura: el HTML del Banner puede fijarla con brazeBridge.setBannerHeight(px)
 * o con la propiedad numérica "height" configurada en el Banner.
 */
export function BrazeBanner({
  placementId,
  className = '',
}: {
  placementId: BrazeBannerPlacement;
  className?: string;
}) {
  const { banners, status, allowUserJs } = useBrazeState();
  const banner = banners[placementId];
  const containerRef = useRef<HTMLDivElement>(null);
  const insertedId = useRef<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !banner) {
      insertedId.current = null;
      return;
    }
    if (insertedId.current === banner.id) return;
    insertedId.current = banner.id;
    insertBrazeBanner(banner, container);
  }, [banner]);

  // El SDK detecta impresiones con el scroll de window; la app hace scroll en
  // un contenedor interno, así que se notifica al SDK cuando el placement es visible.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !banner || banner.isControl || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          window.dispatchEvent(new Event('scroll'));
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [banner]);

  if (status !== 'initialized' || !allowUserJs || !banner) return null;

  const height = banner.getNumberProperty('height');

  return (
    <div
      ref={containerRef}
      data-braze-placement={placementId}
      className={banner.isControl ? 'h-0 overflow-hidden' : `w-full overflow-hidden rounded-[14px] ${className}`}
      style={!banner.isControl && height && height > 0 ? { height: `${height}px` } : undefined}
    />
  );
}
