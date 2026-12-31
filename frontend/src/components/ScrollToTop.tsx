import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** The sections of You are one page: its jump links do their own scrolling (YouPage). */
const pageOf = (pathname: string) => pathname.startsWith('/you/') ? '/you' : pathname;

/** A new page opens at the top (SPEC › Navigation rule 5). Back, Forward and reload keep the
    browser's own scroll position, and so does a change to the same page, like a filter. */
export function ScrollToTop() {
  const page = pageOf(useLocation().pathname);
  const how = useNavigationType();
  const shown = useRef(page);
  useLayoutEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    if (how !== 'POP') window.scrollTo(0, 0);
  }, [page, how]);
  return null;
}
