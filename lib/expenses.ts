/**
 * Expenses: shared (client + server) constants and types. Pure: no database access.
 */

export const EXPENSE_PAYMENT_METHODS = ["CASH", "BANK", "CHEQUE"] as const
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number]

export const EXPENSE_PAYMENT_LABELS: Record<ExpensePaymentMethod, string> = {
  CASH: "Cash",
  BANK: "Bank transfer",
  CHEQUE: "Cheque",
}

/** Categories every dealership starts with. The owner can rename, add and switch them off in Settings. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Water",
  "Telephone & Internet",
  "Salaries (manual)",
  "Transport",
  "Repairs & Maintenance",
  "Advertising & Marketing",
  "Stationery",
  "Bank charges",
  "Taxes & licences",
  "Other",
] as const

export interface ExpenseRow {
  id: string
  expenseDate: string
  branchId: string | null
  branchName: string
  categoryId: string
  categoryName: string
  description: string
  amount: number
  paymentMethod: ExpensePaymentMethod
  reference: string | null
  paidTo: string | null
  hasReceipt: boolean
  recurringId: string | null
  recurringMonth: string | null
  status: "ACTIVE" | "VOIDED"
  voidReason: string | null
  editReason: string | null
  recordedByName: string | null
}

export interface ExpenseCategoryRow {
  id: string
  name: string
  isActive: boolean
}

export interface RecurringExpenseRow {
  id: string
  branchId: string | null
  branchName: string
  categoryId: string
  categoryName: string
  description: string
  amount: number
  paymentMethod: ExpensePaymentMethod
  paidTo: string | null
  isActive: boolean
  /** The month it is due in ("YYYY-MM"). */
  month: string
  /** True once an active payment for `month` has been recorded. */
  paidThisMonth: boolean
  paidAmount: number | null
}

export interface OtherIncomeRow {
  id: string
  incomeDate: string
  branchId: string | null
  branchName: string
  description: string
  amount: number
  reference: string | null
  status: "ACTIVE" | "VOIDED"
  voidReason: string | null
}

export interface ExpensesData {
  month: string
  monthLabel: string
  branches: Array<{ id: string; name: string }>
  categories: ExpenseCategoryRow[]
  rows: ExpenseRow[]
  /** Total of the ACTIVE rows shown. */
  total: number
  byCategory: Array<{ categoryId: string; categoryName: string; total: number; count: number }>
  recurring: RecurringExpenseRow[]
  /** The calendar month "Due this month" refers to (always the current month). */
  dueMonth: string
  otherIncome: OtherIncomeRow[]
  otherIncomeTotal: number
}

export interface ExpensesFilters {
  /** "YYYY-MM"; default this month. */
  month?: string
  /** "" = all, "shared" = only the all-branches expenses, else a branch id. */
  branch?: string
  categoryId?: string
  includeVoided?: boolean
}
