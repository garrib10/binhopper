import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isNotLooking, NOT_LOOKING } from '../lastAlbum';

/** How long a timed message stays (SPEC › Messages): green 8 s, red 10 s. */
export const FLASH_MS = { ok: 8_000, error: 10_000 };
const FADE_MS = 250;  // app.css › .flash

/**
 * A message about something that just happened (SPEC › Messages, AC-41). It leaves by itself,
 * waits while it's pointed at or has keyboard focus, and has a close button. A red one also
 * leaves at the next tap elsewhere. For messages that must stay (a form's errors, what the page
 * is like right now) use a plain `.notice`.
 */
export function FlashNotice({ tone, onClose, small = false, children }: {
  tone: 'ok' | 'error'; onClose?: () => void; small?: boolean; children: ReactNode;
}) {
  const [phase, setPhase] = useState<'shown' | 'leaving' | 'gone'>('shown');
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const left = useRef(FLASH_MS[tone]);
  const closed = useRef(onClose);
  closed.current = onClose;
  const finish = () => { setPhase('gone'); closed.current?.(); };

  const waiting = phase === 'shown' && !hovered && !focused;
  useEffect(() => {
    if (!waiting) return;
    const from = Date.now();
    const timer = setTimeout(() => setPhase('leaving'), left.current);
    // Paused: carry on afterwards with the time that was left, but never vanish at once.
    return () => { clearTimeout(timer); left.current = Math.max(2_000, left.current - (Date.now() - from)); };
  }, [waiting]);

  useEffect(() => {
    if (phase !== 'leaving') return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(finish, still ? 0 : FADE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (tone !== 'error' || phase !== 'shown') return;
    // "click", not "pointerdown": if the message left first, the button being tapped would move away.
    const tapped = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) finish(); };
    const start = setTimeout(() => document.addEventListener('click', tapped));  // not the tap that caused it
    return () => { clearTimeout(start); document.removeEventListener('click', tapped); };
  }, [tone, phase]);

  if (phase === 'gone') return null;
  return <div ref={box} className={`flash${phase === 'leaving' ? ' flash--leaving' : ''}`}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
    <div className="flash__clip"><div className={small ? 'flash__body flash__body--small' : `flash__body notice notice--${tone === 'ok' ? 'ok' : 'danger'}`}>
      <p role={tone === 'ok' ? 'status' : 'alert'}>{children}</p>
      <button type="button" className="flash__close" aria-label="Close message" onClick={finish}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div></div>
  </div>;
}

/**
 * What the previous page handed over for a message ("Hold saved"), once. The browser keeps
 * navigation state on the history entry, so it's cleared as soon as it's read: reload, Back
 * and Forward don't bring the message back.
 */
export function useFlashState<T>(read: (state: Record<string, unknown>) => T | null | undefined): T | null {
  const location = useLocation();
  const navigate = useNavigate();
  const [value, setValue] = useState<T | null>(() => read(location.state ?? {}) ?? null);
  useEffect(() => {
    const next = read(location.state ?? {}) ?? null;
    if (next === null) return;
    setValue(next);
    navigate(location.pathname + location.search + location.hash, { replace: true, state: isNotLooking(location.state) ? NOT_LOOKING : null });
  }, [location.key]);
  return value;
}
