/** Pure free-service rules (no database). Used by the server helpers, the service form and the profile cards. */

export interface EntitlementLike {
  status?: string | null
  total: number
  used: number
  expiresAt: Date | string | null
  expiryKm: number | null
}

export type FreeServiceBlock = "NONE_LEFT" | "EXPIRED" | "KM_EXCEEDED" | "CANCELLED" | null

export interface FreeServiceState {
  total: number
  used: number
  remaining: number
  /** The sequence number the next free service would be (used + 1). */
  nextNumber: number
  expiresAt: string | null
  expiryKm: number | null
  canUse: boolean
  blocked: FreeServiceBlock
  /** Short text for the UI when it cannot be used ("No free services left" / "Expired"). */
  blockedLabel: string | null
}

/** "12,500 km" / "12500" -> 12500. Anything that is not a number -> null. */
export function parseKm(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const n = typeof value === "number" ? value : Number(String(value).replace(/[^\d.]/g, ""))
  return Number.isFinite(n) && n >= 0 && String(value).trim() !== "" ? Math.floor(n) : null
}

/** Issue date + N months (end of that day kept simple: same day-of-month, clamped). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime())
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return d
}

export function freeServiceState(e: EntitlementLike, opts: { now?: Date; mileage?: string | number | null } = {}): FreeServiceState {
  const now = opts.now ?? new Date()
  const remaining = Math.max(0, e.total - e.used)
  const expires = e.expiresAt ? new Date(e.expiresAt) : null
  const km = parseKm(opts.mileage)
  let blocked: FreeServiceBlock = null
  if (e.status && e.status !== "ACTIVE") blocked = "CANCELLED"
  else if (expires && now.getTime() > expires.getTime()) blocked = "EXPIRED"
  else if (e.expiryKm !== null && km !== null && km > e.expiryKm) blocked = "KM_EXCEEDED"
  else if (remaining <= 0) blocked = "NONE_LEFT"
  const labels: Record<Exclude<FreeServiceBlock, null>, string> = {
    NONE_LEFT: "No free services left",
    EXPIRED: "Expired",
    KM_EXCEEDED: `Expired (over ${e.expiryKm?.toLocaleString("en-LK")} km)`,
    CANCELLED: "Sale cancelled",
  }
  return {
    total: e.total,
    used: e.used,
    remaining,
    nextNumber: e.used + 1,
    expiresAt: expires ? expires.toISOString() : null,
    expiryKm: e.expiryKm,
    canUse: blocked === null,
    blocked,
    blockedLabel: blocked ? labels[blocked] : null,
  }
}

export const FREE_SERVICE_MAX = 10
