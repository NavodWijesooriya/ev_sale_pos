/** Branding and legal details printed on invoices. Pure: shared by the server page and the print components. */

export const FALLBACK_BRAND_COLOR = "#123a7a"
export const FALLBACK_SECONDARY_COLOR = "#d4a72c"

export const DEFAULT_INVOICE_TERMS =
  "Goods once sold are not returnable or refundable. Warranty applies to manufacturing defects only, as stated on the warranty card, and is void for misuse, accidents or unauthorised repairs. Please check the vehicle and accessories before taking delivery."

/** Bullets printed on the bike sale invoice when the dealership has not written its own terms. */
export function defaultInvoiceTermLines(dealerName: string): string[] {
  return [
    `All Purchase Orders and pertinent Cheques from banks and approved leasing/finance companies shall be drawn in favour of ${dealerName} and crossed "Account Payee only".`,
    "Customer's signature on this \"INVOICE\" shall be placed at the time of delivery of the Scooter.",
    "The Company shall not be liable for any failure or delay to perform any obligation under this instrument due to force majeure or Act of God beyond its control.",
  ]
}

/** The dealership's own terms (one bullet per line, leading bullet characters ignored), or the defaults. */
export function invoiceTermLines(custom: string | null | undefined, dealerName: string): string[] {
  const lines = (custom ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-*\u2022]\s*/, "").trim())
    .filter(Boolean)
  return lines.length > 0 ? lines : defaultInvoiceTermLines(dealerName)
}

/** A #rrggbb colour, or the fallback. */
export function safeBrandColor(value: string | null | undefined, fallback: string = FALLBACK_BRAND_COLOR): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : fallback
}

/** rgba() string of a #rrggbb colour (a soft tint for fills). */
export function brandTint(hex: string, alpha: number): string {
  const color = safeBrandColor(hex, hex)
  const r = parseInt(color.slice(1, 3), 16)
  const g = parseInt(color.slice(3, 5), 16)
  const b = parseInt(color.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Mix a #rrggbb colour with white (t > 0) or black (t < 0): t in [-1, 1]. */
export function shadeHex(hex: string, t: number): string {
  const color = safeBrandColor(hex, hex)
  const target = t >= 0 ? 255 : 0
  const k = Math.abs(t)
  const ch = (i: number) => {
    const v = parseInt(color.slice(i, i + 2), 16)
    return Math.round(v + (target - v) * k)
      .toString(16)
      .padStart(2, "0")
  }
  return `#${ch(1)}${ch(3)}${ch(5)}`
}

function cleanHost(value: string | null | undefined): string | null {
  const host = (value ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "")
  return host || null
}

/**
 * The website printed on an invoice: the one typed in Settings, else the dealership's own custom domain, else its
 * storefront address (<subdomain>.<platform root domain>). Nothing when none exists, so the line is hidden.
 * The internal placeholder `domain` column (e.g. "dealer.local") is never used.
 */
export function resolveInvoiceWebsite(org: {
  website?: string | null
  customDomain?: string | null
  subdomain?: string | null
  platformRootDomain?: string | null
}): string | null {
  const explicit = cleanHost(org.website)
  if (explicit) return explicit
  const custom = cleanHost(org.customDomain)
  if (custom) return custom
  const root = cleanHost(org.platformRootDomain?.split(",")[0])
  const sub = (org.subdomain ?? "").trim()
  if (sub && root && !root.endsWith(".local")) return `${sub}.${root}`
  return null
}

export interface InvoiceOrganization {
  id: string
  businessName: string
  phone?: string | null
  logoUrl?: string | null
  legalName?: string | null
  brNumber?: string | null
  vatNumber?: string | null
  email?: string | null
  /** Resolved on the server with resolveInvoiceWebsite. */
  websiteDisplay?: string | null
  invoiceTerms?: string | null
  address?: string | null
  phone2?: string | null
  tagline?: string | null
  /** Letterhead colours (#rrggbb); the defaults are used when empty or invalid. */
  primaryColor?: string | null
  secondaryColor?: string | null
}
