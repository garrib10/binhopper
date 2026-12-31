/** Attribution accepts text and HTTPS links; discard all other markup/attributes. */
export function safeAttribution(value: string) {
  const template = document.createElement('template');
  template.innerHTML = value;
  const output = document.createElement('span');
  for (const node of template.content.childNodes) {
    if (node instanceof HTMLAnchorElement && node.protocol === 'https:') {
      const link = document.createElement('a');
      link.href = node.href; link.textContent = node.textContent; output.append(link);
    } else output.append(document.createTextNode(node.textContent ?? ''));
  }
  return output.innerHTML;
}

/** Where map tiles come from. Staging and production use Geoapify, set in Vercel (DEPLOY.md, #259). */
export function mapTiles() {
  const tileUrl: string = import.meta.env.VITE_MAP_TILE_URL || (import.meta.env.DEV ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' : '');
  const attribution: string = import.meta.env.VITE_MAP_ATTRIBUTION || (import.meta.env.DEV ? '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' : '');
  return { tileUrl, attribution, configured: Boolean(tileUrl && attribution) };
}

/** Whether a map centered here shows, and has this shop's pin on it. */
export function hasPin(center: [number, number], shop: { lat: number; lng: number }) {
  return mapTiles().configured && [...center, shop.lat, shop.lng].every(Number.isFinite);
}
