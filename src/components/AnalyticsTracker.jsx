import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const GA_MEASUREMENT_ID = 'G-7KPB6NG742';

/**
 * Componente que rastrea de forma automática el cambio de rutas (páginas y propiedades)
 * en aplicaciones Single Page Application (SPA) para Google Analytics 4.
 */
export default function AnalyticsTracker() {
  const location = useLocation();
  const isFirstRender = useRef(true);

  useEffect(() => {
    // El primer page_view ya lo envía gtag('config') en index.html
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('config', GA_MEASUREMENT_ID, {
        page_path: location.pathname + location.search,
        page_title: document.title
      });
    }
  }, [location]);

  return null;
}
