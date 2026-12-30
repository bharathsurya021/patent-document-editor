import { useEffect } from 'react';

/** The Back button can show a page as it was left. Reloads it, so that it shows what is stored now. */
export function useFreshPage() {
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
}
