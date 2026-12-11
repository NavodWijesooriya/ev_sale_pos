/**
 * Sales by model report: shared (client + server) types and date presets. Pure: no database access.
 */

export const DATE_PRESETS = ["today", "this-week", "this-month", "last-month", "this-year", "custom"] as const
export type DatePreset = (typeof DATE_PRESETS)[number]

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  today: "Today",
  "this-week": "This week",
  "this-month": "This month",
  "last-month": "Last month",
  "this-year": "This year",
  custom: "Custom",
}

export const PAYMENT_FILTERS = ["all", "cash", "finance"] as const
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number]

const pad = (n: number) => String(n).padStart(2, "0")
const key = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

/** Resolves a preset to an inclusive "YYYY-MM-DD" range, given today's Colombo date key. The week starts on Monday. */
export function resolvePreset(preset: Exclude<DatePreset, "custom">, todayKey: string): { from: string; to: string } {
  const [y, m, d] = todayKey.split("-").map(Number)
  const today = new Date(Date.UTC(y, m - 1, d))
  switch (preset) {
    case "today":
      return { from: todayKey, to: todayKey }
    case "this-week": {
      const sinceMonday = (today.getUTCDay() + 6) % 7
      return { from: key(new Date(Date.UTC(y, m - 1, d - sinceMonday))), to: todayKey }
    }
    case "this-month":
      return { from: key(new Date(Date.UTC(y, m - 1, 1))), to: todayKey }
    case "last-month":
      return { from: key(new Date(Date.UTC(y, m - 2, 1))), to: key(new Date(Date.UTC(y, m - 1, 0))) }
    case "this-year":
      return { from: `${y}-01-01`, to: todayKey }
  }
}

export interface ModelSalesFilters {
  from: string
  to: string
  /** "" = all branches */
  branchId: string
  payment: PaymentFilter
}

export interface ModelSalesRow {
  modelId: string
  modelName: string
  units: number
  cashUnits: number
  financeUnits: number
  /** Bike price only (no charges, no commission). */
  revenue: number
  averagePrice: number
  /** Bikes of this model currently AVAILABLE in stock (all branches, or the chosen branch). */
  stock: number
  /** Share of the units sold in the period, in percent. */
  sharePercent: number
}

export interface ModelSalesTotals {
  units: number
  cashUnits: number
  financeUnits: number
  revenue: number
  averagePrice: number
  stock: number
}

export interface ModelSalesReportData {
  filters: ModelSalesFilters
  branches: Array<{ id: string; name: string }>
  /** False when the user is tied to one branch (the branch filter is fixed). */
  canPickBranch: boolean
  rows: ModelSalesRow[]
  totals: ModelSalesTotals
}

export interface ModelDrilldownData {
  modelId: string
  modelName: string
  colours: Array<{ colour: string; units: number }>
  sales: Array<{
    saleId: string
    saleDate: string
    invoiceNumber: string
    customerName: string
    chassisNumber: string
    colour: string
    branchName: string
    paymentType: "Cash" | "Finance"
  }>
  /** True when the list was cut at the display limit. */
  truncated: boolean
}

export interface ModelMonthlyData {
  /** Last 12 months, oldest first: "YYYY-MM". */
  months: Array<{ key: string; label: string }>
  /** One entry per model that sold in the window. */
  series: Array<{ modelId: string; modelName: string; units: number[] }>
}
