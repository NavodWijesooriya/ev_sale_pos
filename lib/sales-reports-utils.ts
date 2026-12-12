import { round2 } from "@/lib/report-scope"

/** Plain helpers shared by the sales reports. Server actions files may only export async functions, so these helpers live here. */

export interface PaymentSplit {
  cash: { sales: number; units: number; revenue: number }
  finance: { sales: number; units: number; revenue: number }
}

export interface SaleSplitRow {
  paymentType: string
  units: number
  revenue: number
}

export const emptySplit = (): PaymentSplit => ({ cash: { sales: 0, units: 0, revenue: 0 }, finance: { sales: 0, units: 0, revenue: 0 } })

/** Cash vs finance totals of a list of sales. */
export function splitPayments(rows: SaleSplitRow[]): PaymentSplit {
  const split = emptySplit()
  for (const r of rows) {
    const side = r.paymentType === "FINANCE" ? split.finance : split.cash
    side.sales += 1
    side.units += r.units
    side.revenue = round2(side.revenue + r.revenue)
  }
  return split
}
