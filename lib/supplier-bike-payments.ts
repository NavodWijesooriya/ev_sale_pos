/**
 * Supplier payments per bike (pure, shared by the server and the UI).
 *
 * The dealership pays the supplier for each bike only after that bike is sold. The Delivery Order amount and the
 * supplier target commission are shown beside each bike for information only: they are NEVER part of the balance.
 */

export const EPSILON = 0.005

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export const PAY_METHODS = ["Cash", "BankTransfer", "CHEQUE"] as const
export type PayMethod = (typeof PAY_METHODS)[number]

export const PAY_METHOD_LABELS: Record<PayMethod, string> = {
  Cash: "Cash",
  BankTransfer: "Bank transfer",
  CHEQUE: "Cheque",
}

export function payMethodLabel(method: string): string {
  return method in PAY_METHOD_LABELS ? PAY_METHOD_LABELS[method as PayMethod] : method
}

export type BikePayStatus = "NOT_DUE" | "DUE" | "PARTLY_PAID" | "PAID" | "OVERPAID" | "PRICE_NOT_SET"

export const BIKE_PAY_STATUS_LABELS: Record<BikePayStatus, string> = {
  NOT_DUE: "Not due",
  DUE: "Due",
  PARTLY_PAID: "Partly paid",
  PAID: "Paid",
  OVERPAID: "Overpaid",
  PRICE_NOT_SET: "Price not set",
}

/**
 * Payment status of one bike.
 * - in stock: always "Not due" (a payment taken now is an advance to the supplier)
 * - sold with nothing priced and nothing paid: "Price not set" (the amount owed is still 0)
 */
export function deriveBikePayStatus(input: { sold: boolean; total: number; paid: number }): BikePayStatus {
  const { sold, total, paid } = input
  if (!sold) return "NOT_DUE"
  const balance = round2(total - paid)
  if (total <= EPSILON && paid <= EPSILON) return "PRICE_NOT_SET"
  if (balance < -EPSILON) return "OVERPAID"
  if (balance <= EPSILON) return "PAID"
  return paid > EPSILON ? "PARTLY_PAID" : "DUE"
}

/** Statuses the "Due" view (the default) shows: sold bikes that still have something to pay. */
export const OUTSTANDING_STATUSES: BikePayStatus[] = ["DUE", "PARTLY_PAID"]

export type StatusFilter = "OUTSTANDING" | "ALL" | BikePayStatus

export const STATUS_FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "OUTSTANDING", label: "Due (sold, unpaid or part paid)" },
  { value: "ALL", label: "All" },
  { value: "NOT_DUE", label: "Not due (in stock)" },
  { value: "DUE", label: "Due, nothing paid" },
  { value: "PARTLY_PAID", label: "Partly paid" },
  { value: "PAID", label: "Paid" },
  { value: "OVERPAID", label: "Overpaid" },
  { value: "PRICE_NOT_SET", label: "Price not set" },
]

export function statusMatches(filter: StatusFilter, status: BikePayStatus): boolean {
  if (filter === "ALL") return true
  if (filter === "OUTSTANDING") return OUTSTANDING_STATUSES.includes(status)
  return filter === status
}

export interface BikePaymentLine {
  id: string
  amount: number
  method: string
  paymentDate: string // ISO
  referenceNo: string | null
  note: string | null
  status: "ACTIVE" | "VOIDED"
  wasAdvance: boolean
  wasOverpay: boolean
  createdByName: string
  createdAt: string
  voidedAt: string | null
  voidedByName: string | null
  voidReason: string | null
  editReason: string | null
  batchId: string | null
  /** Set when the payment was made by a cheque issued in Cheque Management: it can only be undone through the cheque. */
  chequeId: string | null
  chequeNumber: string | null
  chequeStatus: "ISSUED" | "PRESENTED" | "CLEARED" | "BOUNCED" | "CANCELLED" | null
}

export interface SupplierBikeRow {
  payableId: string
  version: number
  supplierId: string | null
  supplierName: string | null
  grnId: string
  grnNumber: string
  grnDate: string // ISO
  vehicleId: string
  modelName: string
  chassisNumber: string
  engineNumber: string | null
  unitPrice: number
  rmvCharge: number
  total: number
  paid: number
  balance: number
  /** Delivery Order amount for the bike's sale. Information only. Null: no DO / cash sale / not allowed to see. */
  doAmount: number | null
  /** "Awaiting DO" | "DO received" | ... | "Paid" (the finance money came in). Null when there is no DO. */
  doStatus: string | null
  /** Supplier target commission for this bike. OWNER ONLY (null for everyone else). Information only. */
  commission: number | null
  sale: { invoiceNumber: string; saleDate: string } | null
  /** What the customer was invoiced for this bike (the sale price). Null while in stock. */
  soldPrice: number | null
  daysSinceSale: number | null
  status: BikePayStatus
  /** Money paid while the bike is in stock (advance to the supplier). */
  advancePaid: number
  /** Set when a sale was cancelled and payments exist: someone should look at them. */
  reviewNote: string | null
  /** A cheque for this bike bounced or was cancelled (its payments were voided automatically). */
  chequeFlag: "BOUNCED" | "CANCELLED" | null
  payments: BikePaymentLine[]
}

export interface SupplierBikeFilters {
  supplierId?: string
  /** Vehicle model (catalogue) id. */
  modelId?: string
  /** Scope of the summary cards when the page is fixed to one supplier (the cards ignore every other filter). */
  scopeSupplierId?: string
  status?: StatusFilter
  /** "ALL" | "SOLD" | "IN_STOCK" */
  stock?: "ALL" | "SOLD" | "IN_STOCK"
  saleFrom?: string // YYYY-MM-DD
  saleTo?: string
  grnFrom?: string
  grnTo?: string
  search?: string
  /** 0-based page of 50 rows. */
  page?: number
}

export interface SupplierBikeSummary {
  dueNow: number
  dueNowCount: number
  notYetDue: number
  notYetDueCount: number
  paidThisMonth: number
  totalBalance: number
}

export interface SupplierBikeTotals {
  supplierId: string | null
  supplierName: string
  bikes: number
  bikesSold: number
  due: number
  paid: number
  balance: number
}

export interface SupplierBikeOverview {
  rows: SupplierBikeRow[]
  summary: SupplierBikeSummary
  supplierTotals: SupplierBikeTotals[]
  suppliers: Array<{ id: string; name: string }>
  /** Catalogue models for the Model filter. */
  models: Array<{ id: string; name: string }>
  /** Balance of every bike matching the filters (all pages). */
  filteredBalance: number
  defaultRmvCharge: number
  canSeeCommission: boolean
  /** Only the owner may change the unit price of a bike that is already sold. */
  canEditSoldPrice: boolean
  canSeeDoAmount: boolean
  /** Rows matching the filters (all pages). */
  total: number
  page: number
  pageSize: number
}
