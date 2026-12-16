import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ApiError } from '../api';
import { cropFor, keepCovering, MIN_PHOTO_SIDE, uploadPhoto } from '../photo';
import { FormMessage } from './AuthForm';

/** The crop frame's width in px (the circle inside it is what's kept). Matches .photo-crop__frame. */
export const FRAME = 240;
const MAX_ZOOM = 4;
const STEP = 8;  // px per arrow key press

/** Move and zoom a chosen photo inside a circle, then save it (#145; SPEC.md › Account settings rule 3). */
export function PhotoEditor({ file, onCancel, onSaved }: {
  file: File; onCancel: () => void; onSaved: (version: number) => void;
}) {
  // Decoded once and drawn on a canvas; freed in the same effect, so a remount (React's dev
  // mode does one) decodes afresh. Turned upright the way the server will turn it.
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    let made: ImageBitmap | null = null;
    createImageBitmap(file, { imageOrientation: 'from-image' }).then((decoded) => {
      if (!active) { decoded.close(); return; }
      made = decoded;
      if (loaded(decoded.width, decoded.height)) setBitmap(decoded);
    }).catch(() => { if (active) setError("We can't open that file. Choose a JPEG, PNG or WebP photo."); });
    return () => { active = false; made?.close(); };
    // `loaded` only sets state; the file is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const headingId = useId();
  const hintId = useId();
  const zoomId = useId();
  const frameRef = useRef<HTMLDivElement>(null);

  const scale = size ? (FRAME / Math.min(size.width, size.height)) * zoom : 1;
  const place = (left: number, top: number, z = zoom) => {
    if (size) setPos(keepCovering(size.width, size.height, FRAME, z, left, top));
  };

  function loaded(width: number, height: number) {
    if (Math.min(width, height) < MIN_PHOTO_SIDE) {
      setError(`That photo is too small. Choose one at least ${MIN_PHOTO_SIDE} × ${MIN_PHOTO_SIDE} pixels.`);
      return false;
    }
    const s = FRAME / Math.min(width, height);
    setSize({ width, height });
    setPos({ left: (FRAME - width * s) / 2, top: (FRAME - height * s) / 2 });  // start centered
    frameRef.current?.focus();  // ready to move with the arrow keys
    return true;
  }

  // Redraw whenever the photo moves or zooms; sharp on high-density screens.
  const ratio = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 3);
  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context || !bitmap || !size) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, FRAME, FRAME);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, pos.left, pos.top, size.width * scale, size.height * scale);
  }, [bitmap, size, pos, scale, ratio]);

  function zoomTo(next: number) {
    if (!size) return;
    // Zoom around the middle of the circle, so what's in the middle stays there.
    const ratio = next / zoom;
    const middle = FRAME / 2;
    setZoom(next);
    place(middle - (middle - pos.left) * ratio, middle - (middle - pos.top) * ratio, next);
  }

  function keys(event: KeyboardEvent) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    place(pos.left + move[0], pos.top + move[1]);
  }

  const down = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ...pos };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start) place(start.left + event.clientX - start.x, start.top + event.clientY - start.y);
  };
  const up = () => { drag.current = null; };

  async function save() {
    if (!size) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await uploadPhoto(file, cropFor(size.width, size.height, FRAME, zoom, pos.left, pos.top)));
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save your photo. Try again.");
      setSaving(false);
    }
  }

  return <section className="photo-crop" aria-labelledby={headingId}>
    <h3 id={headingId} className="photo-crop__title">Position your photo</h3>
    {/* Dragging and arrow keys move the photo; the slider below zooms. Not a click target. */}
    <div ref={frameRef} className="photo-crop__frame" tabIndex={bitmap ? 0 : -1} role="group" aria-label="Photo position"
      aria-describedby={hintId} onKeyDown={keys} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <canvas ref={canvasRef} role="img" aria-label="Your new photo" width={FRAME * ratio} height={FRAME * ratio} />
      <span className="photo-crop__circle" aria-hidden="true" />
    </div>
    <p id={hintId} className="muted photo-crop__hint">Drag the photo, or use the arrow keys, to fit it in the circle.</p>
    <div className="photo-crop__zoom">
      <label htmlFor={zoomId}>Zoom</label>
      <input id={zoomId} type="range" min={1} max={MAX_ZOOM} step={0.05} value={zoom} disabled={!bitmap}
        onChange={(e) => zoomTo(Number(e.target.value))} />
    </div>
    {error && <FormMessage tone="error">{error}</FormMessage>}
    <div className="photo-crop__buttons">
      <button type="button" className="button button--secondary" onClick={onCancel}>Cancel</button>
      <button type="button" className="button button--primary" disabled={!bitmap || saving} onClick={save}>
        {saving ? 'Saving…' : 'Save photo'}</button>
    </div>
  </section>;
}
