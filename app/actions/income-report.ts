"use server"

/**
 * Income report (owner only). The dealership sells every bike at the supplier's price, so there is no margin on the bike.
 * Its income is three commissions, each shown with what is EXPECTED and what has actually been RECEIVED:
 *   1. supplier target commission (monthly, from the slabs; received = the supplier's receipts),
 *   2. finance commission (per finance sale; received = settled),
 *   3. insurance commission (per sale; received = settled).
 * Free items are supplied by the supplier at no cost, so nothing is deducted for them.
 */

import { requireOwner } from "@/lib/authorize"
import { colomboDayRange, colomboMonthKey, parseDateKey } from "@/lib/dates"
import { prisma } from "@/lib/prisma"
import { activeSale } from "@/lib/sale-status"
import { getSupplierCommissionByMonth } from "@/app/actions/supplier-commission"

export interface IncomeFilters {
  /** "YYYY-MM-DD" (Colombo). Default: the first of this month. */
  from?: string
  /** "YYYY-MM-DD". Default: today. */
  to?: string
  branchId?: string
}

export interface IncomeAmounts {
  expected: number
  received: number
}

export interface IncomeMonthRow {
  month: string
  monthLabel: string
  supplier: IncomeAmounts | null
  finance: IncomeAmounts
  insurance: IncomeAmounts
  total: IncomeAmounts
}

export interface IncomeSaleRow {
  saleId: string
  invoiceNumber: string
  saleDate: string
  customerName: string
  branchName: string
  finance: IncomeAmounts
  insurance: IncomeAmounts
}

export interface IncomeReport {
  from: string
  to: string
  branchId: string
  branches: Array<{ id: string; name: string }>
  /** Supplier commission is worked out for the whole dealership, so it is left out when one branch is chosen. */
  supplierIncluded: boolean
  totals: { supplier: IncomeAmounts | null; finance: IncomeAmounts; insurance: IncomeAmounts; total: IncomeAmounts }
  months: IncomeMonthRow[]
  sales: IncomeSaleRow[]
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const add = (a: IncomeAmounts, b: IncomeAmounts): IncomeAmounts => ({ expected: round2(a.expected + b.expected), received: round2(a.received + b.received) })
const ZERO: IncomeAmounts = { expected: 0, received: 0 }

function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

/** The finance commission of a sale: the explicit amount, else the stored one, else the finance record's. */
function financeCommissionOf(sale: { commissionAmount: number; financeCommission: number | null; financeDetail: { dealerCommission: number | null } | null }) {
  return sale.commissionAmount > 0 ? sale.commissionAmount : (sale.financeCommission || sale.financeDetail?.dealerCommission || 0)
}

export async function getIncomeReport(filters: IncomeFilters = {}): Promise<IncomeReport> {
  const owner = await requireOwner()
  const organizationId = owner.organizationId
  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })
  const fromKey = filters.from && parseDateKey(filters.from) ? filters.from : `${todayKey.slice(0, 8)}01`
  const toKey = filters.to && parseDateKey(filters.to) ? filters.to : todayKey
  const [fromKeyOrdered, toKeyOrdered] = fromKey <= toKey ? [fromKey, toKey] : [toKey, fromKey]
  const f = parseDateKey(fromKeyOrdered)!
  const t = parseDateKey(toKeyOrdered)!
  const start = colomboDayRange(f.year, f.month, f.day).start
  const end = colomboDayRange(t.year, t.month, t.day).end

  const branches = await prisma.branch.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } })
  const branchId = branches.some((b) => b.id === filters.branchId) ? (filters.branchId as string) : ""
  const supplierIncluded = !branchId

  const [sales, supplierMonths] = await Promise.all([
    prisma.sale.findMany({
      where: {
        organizationId,
        ...activeSale,
        saleDate: { gte: start, lte: end },
        ...(branchId ? { branchId } : {}),
        OR: [{ commissionAmount: { gt: 0 } }, { financeCommission: { gt: 0 } }, { insuranceCommission: { gt: 0 } }, { financeDetail: { dealerCommission: { gt: 0 } } }],
      },
      select: {
        id: true,
        invoiceNumber: true,
        saleDate: true,
        commissionAmount: true,
        financeCommission: true,
        insuranceCommission: true,
        financeDetail: { select: { dealerCommission: true } },
        customer: { select: { name: true } },
        branch: { select: { name: true } },
        commissionSettlements: { where: { status: "SETTLED", type: { in: ["FINANCE", "INSURANCE"] } }, select: { type: true, amount: true } },
      },
      orderBy: { saleDate: "desc" },
    }),
    supplierIncluded ? getSupplierCommissionByMonth(colomboMonthKey(start), colomboMonthKey(end)) : Promise.resolve([]),
  ])

  const monthMap = new Map<string, IncomeMonthRow>()
  const ensureMonth = (key: string) => {
    let row = monthMap.get(key)
    if (!row) {
      row = { month: key, monthLabel: monthLabel(key), supplier: supplierIncluded ? { ...ZERO } : null, finance: { ...ZERO }, insurance: { ...ZERO }, total: { ...ZERO } }
      monthMap.set(key, row)
    }
    return row
  }

  const saleRows: IncomeSaleRow[] = []
  let finance = { ...ZERO }
  let insurance = { ...ZERO }
  for (const sale of sales) {
    const settled = (type: "FINANCE" | "INSURANCE") => sale.commissionSettlements.filter((s) => s.type === type).reduce((sum, s) => sum + s.amount, 0)
    const financeLine: IncomeAmounts = { expected: round2(financeCommissionOf(sale)), received: round2(settled("FINANCE")) }
    const insuranceLine: IncomeAmounts = { expected: round2(sale.insuranceCommission ?? 0), received: round2(settled("INSURANCE")) }
    const month = ensureMonth(colomboMonthKey(sale.saleDate))
    month.finance = add(month.finance, financeLine)
    month.insurance = add(month.insurance, insuranceLine)
    finance = add(finance, financeLine)
    insurance = add(insurance, insuranceLine)
    saleRows.push({
      saleId: sale.id,
      invoiceNumber: sale.invoiceNumber,
      saleDate: sale.saleDate.toISOString(),
      customerName: sale.customer?.name ?? "-",
      branchName: sale.branch?.name ?? "-",
      finance: financeLine,
      insurance: insuranceLine,
    })
  }

  let supplier: IncomeAmounts | null = null
  if (supplierIncluded) {
    supplier = { ...ZERO }
    for (const m of supplierMonths) {
      if (m.expected === 0 && m.received === 0) continue
      const row = ensureMonth(m.month)
      row.supplier = { expected: m.expected, received: m.received }
      supplier = add(supplier, row.supplier)
    }
  }

  const months = [...monthMap.values()]
    .map((row) => ({ ...row, total: add(add(row.supplier ?? ZERO, row.finance), row.insurance) }))
    .sort((a, b) => b.month.localeCompare(a.month))

  return {
    from: fromKeyOrdered,
    to: toKeyOrdered,
    branchId,
    branches,
    supplierIncluded,
    totals: { supplier, finance, insurance, total: add(add(supplier ?? ZERO, finance), insurance) },
    months,
    sales: saleRows,
  }
}
