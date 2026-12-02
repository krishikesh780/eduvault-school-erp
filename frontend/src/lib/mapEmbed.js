/**
 * Turn any Google Maps share/place link into an embeddable iframe URL.
 * Returns '' when no usable location is configured.
 */
export function mapEmbedUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return '';

  // Already an iframe src.
  if (/google\.com\/maps\/embed/i.test(url)) return url;

  // Coordinates: @12.9716,77.5946, or ?q= / ?ll= / ?center= pairs.
  const at = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (at) return `https://maps.google.com/maps?q=${at[1]},${at[2]}&z=15&output=embed`;

  const q = url.match(/[?&](?:q|ll|center|destination)=([^&]+)/);
  if (q) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(q[1]))}&z=15&output=embed`;

  // /maps/place/Some+School+Name/... or a raw address / free text query.
  const place = url.match(/\/maps\/place\/([^/@?]+)/);
  const text = place ? decodeURIComponent(place[1].replace(/\+/g, ' ')) : url;
  if (/^https?:\/\//i.test(text)) return '';
  return `https://maps.google.com/maps?q=${encodeURIComponent(text)}&z=15&output=embed`;
}

/** True when the school has a location that can be embedded on the contact page. */
export function hasMap(raw) {
  return Boolean(mapEmbedUrl(raw));
}
