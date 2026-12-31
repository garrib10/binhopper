/** A shop's number in a list beside a map, the same as on its pin. With `onShow` it's a button that chooses
 *  that pin (SPEC.md › Nearby stock rule 11, #337); without, the shop has no pin to choose. */
export function ShopNumber({ n, name, chosen, onShow }: {
  n: number; name: string; chosen: boolean; onShow?: (button: HTMLElement) => void;
}) {
  if (!onShow) return <span className="store-card__pin" aria-hidden="true">{n}</span>;
  return <button type="button" className="shop-number" aria-label={`${n}. Show ${name} on the map`} aria-expanded={chosen}
    onClick={(e) => onShow(e.currentTarget)}><span className="store-card__pin">{n}</span></button>;
}
