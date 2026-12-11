/**
 * Profit & Loss: shared (client + server) types and month helpers. Pure: no database access.
 */

export const PNL_MAX_MONTHS = 24
export const PNL_DEFAULT_MONTHS = 12

export type PnlBasis = "expected" | "received"

export interface PnlMonth {
  /** "YYYY-MM" */
  key: string
  label: string
}

export interface PnlFilters {
  /** "YYYY-MM"; default: 11 months before `to`. */
  from?: string
  /** "YYYY-MM"; default: the current month. */
  to?: string
  branchId?: string
  basis?: PnlBasis
}

export interface PnlLine {
  /** "supplier", "finance", ..., or "cat:<categoryId>" for an expense category. */
  key: string
  label: string
  section: "INCOME" | "EXPENSE"
  /** One value per month, in the order of `months`. */
  values: number[]
  total: number
  average: number
  /** Short explanation shown under the label (where the figure comes from). */
  note?: string
}

export interface PnlSeries {
  values: number[]
  total: number
  average: number
}

export interface PnlReport {
  from: string
  to: string
  branchId: string
  basis: PnlBasis
  branches: Array<{ id: string; name: string }>
  months: PnlMonth[]
  income: PnlLine[]
  expenses: PnlLine[]
  totalIncome: PnlSeries
  totalExpenses: PnlSeries
  net: PnlSeries
  /** Expenses entered for "All branches" are left out when one branch is chosen: how many and how much. */
  sharedExpensesLeftOut: { count: number; amount: number } | null
}

export interface PnlDrillRow {
  date: string
  reference: string
  description: string
  amount: number
  /** Where the record opens (null when it has no page of its own). */
  href: string | null
}

export interface PnlDrilldown {
  title: string
  month: string
  rows: PnlDrillRow[]
  total: number
  /** True when the list was cut at the display limit. */
  truncated: boolean
}

export function monthLabelOf(key: string): string {
  const [year, month] = key.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

const MONTH_KEY = /^(\d{4})-(\d{2})$/

function parseKey(key: string | undefined): { year: number; month: number } | null {
  const match = MONTH_KEY.exec(key ?? "")
  if (!match) return null
  const month = Number(match[2])
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null
}

/** The months of the report, oldest first. Defaults to the last 12 months; never more than PNL_MAX_MONTHS. */
export function resolvePnlMonths(from: string | undefined, to: string | undefined, currentMonth: string): PnlMonth[] {
  const end = parseKey(to) ?? parseKey(currentMonth)!
  const endIndex = end.year * 12 + (end.month - 1)
  const fromParsed = parseKey(from)
  let startIndex = fromParsed ? fromParsed.year * 12 + (fromParsed.month - 1) : endIndex - (PNL_DEFAULT_MONTHS - 1)
  if (startIndex > endIndex) startIndex = endIndex
  if (endIndex - startIndex + 1 > PNL_MAX_MONTHS) startIndex = endIndex - PNL_MAX_MONTHS + 1
  const months: PnlMonth[] = []
  for (let i = startIndex; i <= endIndex; i++) {
    const key = `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`
    months.push({ key, label: monthLabelOf(key) })
  }
  return months
}

export function seriesOf(values: number[]): PnlSeries {
  const total = Math.round((values.reduce((sum, v) => sum + v, 0) + Number.EPSILON) * 100) / 100
  return { values, total, average: values.length > 0 ? Math.round((total / values.length + Number.EPSILON) * 100) / 100 : 0 }
}
