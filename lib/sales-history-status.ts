/**
 * Sales History status columns: the Delivery Order (finance sales) and RMV badges, derived from data the history
 * query already loads. Pure helpers, shared by the server action and the table.
 */

import { effectiveDoStage, rmvStatusKey, type DoStage, type RmvStatusKey } from "@/lib/documents"
import { documentsCollectedCount, RMV_DOCUMENT_COUNT } from "@/lib/dmt"

export type BadgeTone = "orange" | "blue" | "purple" | "green" | "grey"

export const BADGE_TONE_CLASSES: Record<BadgeTone, string> = {
  orange: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-400",
  blue: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400",
  purple: "border-purple-500/40 bg-purple-500/10 text-purple-700 dark:text-purple-400",
  green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  grey: "border-border bg-muted text-muted-foreground",
}

export const DO_BADGE: Record<DoStage, { label: string; tone: BadgeTone }> = {
  AWAITING_DO: { label: "Awaiting DO", tone: "orange" },
  DO_RECEIVED: { label: "DO recorded", tone: "blue" },
  DELIVERED: { label: "Delivered", tone: "purple" },
  CLAIM_SUBMITTED: { label: "Claim submitted", tone: "purple" },
  PAID: { label: "Received/Paid", tone: "green" },
}

export interface RmvBadgeInfo {
  key: RmvStatusKey
  /** Required documents collected so far (shown as "Docs x/4" while collecting). */
  docsDone: number
}

export function rmvBadge(info: RmvBadgeInfo | null | undefined, cancelled: boolean): { label: string; tone: BadgeTone } {
  if (cancelled) return { label: "Cancelled", tone: "grey" }
  const key = info?.key ?? "PENDING"
  switch (key) {
    case "HANDED_OVER":
      return { label: "Handed over", tone: "green" }
    case "CR_RECEIVED":
    case "PLATE_RECEIVED":
      return { label: "Plate/CR received", tone: "purple" }
    case "SUBMITTED":
      return { label: "At RMV", tone: "blue" }
    default:
      return { label: `Docs ${info?.docsDone ?? 0}/${RMV_DOCUMENT_COUNT}`, tone: "orange" }
  }
}

interface StatusSaleInput {
  status?: string | null
  paymentType?: string | null
  paymentMethod?: string | null
  deliveryOrder?: { status: string } | null
  financeDetail?: { status?: string | null } | null
  dmtRegistration?: (Parameters<typeof rmvStatusKey>[0] &
    Parameters<typeof documentsCollectedCount>[0]) | null
}

export const isFinanceSale = (sale: { paymentType?: string | null; paymentMethod?: string | null }) =>
  sale.paymentType === "FINANCE" || sale.paymentMethod === "Finance" || sale.paymentMethod === "Leasing"

/** DO stage for a finance sale, null for cash and cancelled sales. */
export function saleDoStage(sale: StatusSaleInput): DoStage | null {
  if (sale.status === "CANCELLED" || !isFinanceSale(sale)) return null
  return effectiveDoStage(sale.deliveryOrder?.status, sale.financeDetail?.status === "Received")
}

export function saleRmvInfo(sale: StatusSaleInput): RmvBadgeInfo {
  const dmt = sale.dmtRegistration ?? null
  return { key: rmvStatusKey(dmt), docsDone: dmt ? documentsCollectedCount(dmt) : 0 }
}

/** Payment method as shown: old "Leasing" sales read "Finance", and finance sales name their company. */
export function paymentMethodLabel(sale: {
  paymentType?: string | null
  paymentMethod?: string | null
  financeCompany?: { name: string } | null
  financeDetail?: { financeCompany: string } | null
}): string {
  const method = sale.paymentMethod === "Leasing" ? "Finance" : sale.paymentMethod
  if (!isFinanceSale(sale)) return method || "—"
  const company = sale.financeCompany?.name ?? sale.financeDetail?.financeCompany ?? null
  const base = !method || method === "Finance" ? "Finance" : method
  return company ? `${base} · ${company}` : base
}
