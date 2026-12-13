import { hasAnyPermission, isOwner, type Permission, type PermissionSubject } from "@/lib/permissions"

/**
 * The Reports hub: every report in one list, grouped by category. The hub page, the sidebar and the old-URL
 * redirects all read this file, so adding a report means adding one entry here.
 *
 * `access` only decides which cards a user SEES. Every report page and server action still enforces its own
 * permission check, so hiding a card is never the security control.
 */

export const REPORT_CATEGORIES = ["Sales", "Inventory", "Money in", "Money out", "Documents", "Commission", "Service", "Accounts", "Audit"] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

export type ReportIcon =
  | "overview" | "calendar" | "bike" | "staff" | "parts" | "stock" | "aging" | "grn" | "low" | "receivable" | "advance"
  | "bank" | "payable" | "cheque" | "vendor" | "document" | "rmv" | "handover" | "commission" | "service" | "tool"
  | "income" | "expense" | "profit" | "audit"

export interface ReportAccess {
  /** Dealership owner only. */
  owner?: boolean
  /** Owner, or a user holding at least one of these permissions. Omit (with owner unset) and the card needs VIEW_REPORTS. */
  anyPermission?: readonly Permission[]
}

export interface ReportCard {
  id: string
  category: ReportCategory
  title: string
  description: string
  href: string
  icon: ReportIcon
  access: ReportAccess
  /** Owner-only categories are marked on the hub so the owner knows what staff never see. */
  ownerOnly?: boolean
}

const VR: readonly Permission[] = ["VIEW_REPORTS"]

export const REPORT_CARDS: readonly ReportCard[] = [
  // Sales
  { id: "sales-overview", category: "Sales", title: "Sales overview", description: "Revenue, units and the cash vs finance split over any period.", href: "/dashboard/reports/sales-overview", icon: "overview", access: { anyPermission: VR } },
  { id: "daily-monthly", category: "Sales", title: "Daily & monthly sales", description: "Every sale of one day or one month, with payment and parts totals.", href: "/dashboard/reports/daily-monthly", icon: "calendar", access: { anyPermission: VR } },
  { id: "sales-by-model", category: "Sales", title: "Sales by model", description: "Units and revenue per bike model, with the stock still left.", href: "/dashboard/reports/sales-by-model", icon: "bike", access: { anyPermission: VR } },
  { id: "sales-by-staff", category: "Sales", title: "Sales by staff member", description: "Units, revenue and cash vs finance for each salesperson.", href: "/dashboard/reports/sales-by-staff", icon: "staff", access: { anyPermission: VR } },
  { id: "parts-sales", category: "Sales", title: "Parts & accessories sales", description: "Spare parts and accessories sold, by item and category.", href: "/dashboard/reports/parts-sales", icon: "parts", access: { anyPermission: VR } },
  // Inventory
  { id: "bike-stock", category: "Inventory", title: "Bike stock", description: "Bikes in stock by model, colour and branch.", href: "/dashboard/grn/stock", icon: "stock", access: {} },
  { id: "stock-aging", category: "Inventory", title: "Stock aging", description: "How long bikes have been in stock: 0–30, 31–60, 61–90 and 90+ days.", href: "/dashboard/reports/stock-aging", icon: "aging", access: { anyPermission: VR } },
  { id: "grn-report", category: "Inventory", title: "GRN report", description: "Goods received notes and the bikes on each one.", href: "/dashboard/grn/report", icon: "grn", access: { anyPermission: ["CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST", "VIEW_REPORTS"] } },
  { id: "parts-stock", category: "Inventory", title: "Parts & accessories stock", description: "Stock, valuation and slow-moving spare parts and accessories.", href: "/dashboard/reports/parts-stock", icon: "parts", access: { anyPermission: ["VIEW_REPORTS", "MANAGE_PARTS_STOCK", "MANAGE_PARTS_CATALOGUE"] } },
  { id: "low-stock", category: "Inventory", title: "Low stock", description: "Parts and accessories at or below their reorder level.", href: "/dashboard/reports/parts-stock?view=LOW", icon: "low", access: { anyPermission: ["VIEW_REPORTS", "MANAGE_PARTS_STOCK", "MANAGE_PARTS_CATALOGUE"] } },
  // Money in
  { id: "finance-receivables", category: "Money in", title: "Finance receivables", description: "Amounts finance companies still owe, with ageing.", href: "/dashboard/finance/receivables", icon: "receivable", access: { anyPermission: ["MANAGE_FINANCE_RECEIVABLES"] } },
  { id: "advances", category: "Money in", title: "Advances", description: "Customer advances, what is pending and the refund history.", href: "/dashboard/sales/advances/reports", icon: "advance", access: { anyPermission: ["CREATE_SALE"] } },
  { id: "bank-deposits", category: "Money in", title: "Bank deposits", description: "Cash banked and what is still to be deposited.", href: "/dashboard/finance/bank-deposits", icon: "bank", access: { anyPermission: ["MANAGE_BANK_DEPOSITS"] } },
  // Money out (owner only)
  { id: "bike-payables", category: "Money out", title: "Supplier bike payables", description: "What is still owed to bike suppliers.", href: "/dashboard/suppliers/bike-payments", icon: "payable", access: { owner: true }, ownerOnly: true },
  { id: "parts-payables", category: "Money out", title: "Parts supplier payables", description: "Open parts GRNs still to be paid.", href: "/dashboard/suppliers/parts-payments", icon: "payable", access: { owner: true }, ownerOnly: true },
  { id: "cheques", category: "Money out", title: "Cheques", description: "Cheques given to suppliers that are still open.", href: "/dashboard/suppliers/cheques?status=OPEN", icon: "cheque", access: { owner: true }, ownerOnly: true },
  { id: "vendor-purchases", category: "Money out", title: "Vendor purchases", description: "Parts bought from outside vendors.", href: "/dashboard/suppliers/vendor-purchases", icon: "vendor", access: { owner: true }, ownerOnly: true },
  { id: "supplier-ledger", category: "Money out", title: "Supplier ledger", description: "Bikes bought and payments made, per supplier.", href: "/dashboard/suppliers/reports", icon: "payable", access: { owner: true }, ownerOnly: true },
  // Documents
  { id: "do-pending", category: "Documents", title: "Delivery orders pending", description: "Finance sales still waiting for their Delivery Order.", href: "/dashboard/documents/delivery-orders?tab=AWAITING_DO", icon: "document", access: {} },
  { id: "rmv-pending", category: "Documents", title: "RMV pending", description: "Registrations still pending at the RMV.", href: "/dashboard/documents/rmv?tab=PENDING_AT_RMV", icon: "rmv", access: {} },
  { id: "handover-pending", category: "Documents", title: "Handover pending", description: "RMV documents received but not yet handed over.", href: "/dashboard/documents/rmv?tab=RECEIVED_NOT_HANDED", icon: "handover", access: {} },
  // Commission (owner only)
  { id: "supplier-commission", category: "Commission", title: "Supplier commission", description: "Bike target commission and parts commission from suppliers.", href: "/dashboard/suppliers/commission", icon: "commission", access: { owner: true }, ownerOnly: true },
  { id: "finance-commission", category: "Commission", title: "Finance & insurance commission", description: "Commission earned on each finance and insurance sale.", href: "/dashboard/finance/commissions", icon: "commission", access: { owner: true }, ownerOnly: true },
  { id: "staff-commission", category: "Commission", title: "Staff commission", description: "Sales and finance commission earned by each staff member, per month.", href: "/dashboard/settings/payroll", icon: "staff", access: { owner: true }, ownerOnly: true },
  // Service
  { id: "service-income", category: "Service", title: "Service income", description: "Labour and parts income from completed service jobs.", href: "/dashboard/reports/service-income", icon: "service", access: { anyPermission: VR } },
  { id: "free-services", category: "Service", title: "Free services", description: "Free services issued, used, remaining and expiring in 30 days, by branch and model.", href: "/dashboard/reports/free-services", icon: "service", access: { anyPermission: VR } },
  { id: "parts-used", category: "Service", title: "Parts used", description: "Spare parts used on service jobs, by item.", href: "/dashboard/reports/parts-used", icon: "tool", access: { anyPermission: VR } },
  // Accounts (owner only). Expenses and P&L stay under Settings > Business; the cards link there.
  { id: "income-report", category: "Accounts", title: "Income report", description: "Supplier, finance and insurance commission: expected and received, by month.", href: "/dashboard/reports/income", icon: "income", access: { owner: true }, ownerOnly: true },
  { id: "expenses", category: "Accounts", title: "Expenses", description: "Business expenses by category (Settings → Business).", href: "/dashboard/settings/expenses", icon: "expense", access: { owner: true }, ownerOnly: true },
  { id: "profit-loss", category: "Accounts", title: "Profit & Loss", description: "Income less cost and expenses (Settings → Business).", href: "/dashboard/settings/profit-loss", icon: "profit", access: { owner: true }, ownerOnly: true },
  // Audit (owner only)
  { id: "audit-log", category: "Audit", title: "Audit log", description: "Who changed what, and when.", href: "/dashboard/settings/audit-logs", icon: "audit", access: { owner: true }, ownerOnly: true },
]

export function canSeeReport(user: PermissionSubject, card: ReportCard): boolean {
  if (card.access.owner) return isOwner(user)
  if (card.access.anyPermission) return hasAnyPermission(user, card.access.anyPermission)
  // Pages that are open to every signed-in user (bike stock, received documents) are listed for report viewers only,
  // so a user with a single narrow permission sees just their own report cards.
  return hasAnyPermission(user, ["VIEW_REPORTS"])
}

/** True when the Reports hub has at least one card for this user (decides the sidebar entry and hub access). */
export function canOpenReportsHub(user: PermissionSubject): boolean {
  return REPORT_CARDS.some((card) => canSeeReport(user, card))
}

/** The cards `user` may open, grouped in category order (empty categories left out). */
export function visibleReportGroups(user: PermissionSubject): Array<{ category: ReportCategory; cards: ReportCard[] }> {
  return REPORT_CATEGORIES.map((category) => ({
    category,
    cards: REPORT_CARDS.filter((c) => c.category === category && canSeeReport(user, c)),
  })).filter((g) => g.cards.length > 0)
}

/** Old `/dashboard/reports?tab=…` values and where each one moved. */
export const LEGACY_REPORT_TABS: Record<string, string> = {
  overview: "/dashboard/reports/sales-overview",
  sales: "/dashboard/reports/daily-monthly",
  commissions: "/dashboard/finance/commissions",
  advances: "/dashboard/sales/advances/reports",
  services: "/dashboard/reports/service-income",
  grn: "/dashboard/grn/report",
  models: "/dashboard/reports/sales-by-model",
}
