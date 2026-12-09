/**
 * Builds a Google Maps search URL from dispatch location fields.
 * Requires a non-empty dispatch address (or fallback location parts when viewing saved records).
 */
export function buildGoogleMapLink({
  address,
  city,
  state,
  pincode,
  requireAddress = true,
}: {
  address?: string | null
  city?: string | null
  state?: string | null
  pincode?: string | null
  requireAddress?: boolean
}): string {
  const cleanAddress = address ? String(address).trim() : ''
  if (requireAddress && (!cleanAddress || cleanAddress === '-' || cleanAddress.toLowerCase() === 'n/a')) {
    return ''
  }

  const parts = [cleanAddress, city, state, pincode]
    .map((part) => (part ? String(part).trim() : ''))
    .filter((part) => part && part !== '-' && part.toLowerCase() !== 'n/a')

  if (parts.length === 0) return ''

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}`
}

/**
 * Normalizes a custom map URL entered by the user so clickable anchors have a valid protocol.
 */
export function normalizeExternalMapUrl(url?: string | null): string {
  const trimmed = url ? String(url).trim() : ''
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://${trimmed}`
}
