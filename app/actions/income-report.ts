"use server"

/**
 * Income report (owner only). The dealership sells every bike at the supplier's price, so there is no margin on the bike.
 * Its income is three commissions, each shown with what is EXPECTED and what has actually been RECEIVED:
 *   1. supplier target commission (monthly, from the slabs; received = the supplier's receipts),
 *   2. finance commission (per finance sale; received = settled),
 *   3. insurance commission (per sale; received = settled).
 * Free items are supplied by the supplier at no cost, so nothing is deducted for them.
 * Spare parts and accessories bought from a commission supplier (full list price, sold at it) earn a fourth commission:
 * "parts commission from suppliers" (monthly; expected from the parts sold / purchased, received = the supplier's receipts).
 * Selling spare parts and accessories from outside vendors and doing service jobs add three more lines that are earned the
 * moment they are sold (expected = received): spare parts sale profit, accessories sale profit (price - cost, vendor parts
 * only: supplier parts have no margin) and service labour income.
 */

import { allLimited } from "@/lib/db-concurrency"
import { requireOwner } from "@/lib/authorize"
import { colomboDayRange, colomboMonthKey, parseDateKey } from "@/lib/dates"
import { prisma } from "@/lib/prisma"
import { activeSale } from "@/lib/sale-status"
import { getSupplierCommissionByMonth } from "@/app/actions/supplier-commission"
import { getPartsCommissionByMonth } from "@/app/actions/parts-commission"
import { loadServiceIncome, loadSoldLines, splitLine } from "@/lib/parts-report-server"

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
  /** Commission the suppliers pay on spare parts / accessories (null when one branch is chosen). */
  partsCommission: IncomeAmounts | null
  finance: IncomeAmounts
  insurance: IncomeAmounts
  sparePartsProfit: IncomeAmounts
  accessoriesProfit: IncomeAmounts
  serviceLabour: IncomeAmounts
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

/** Sales turnover of one month (carried over from the old Reports overview table): bikes sold and turnover. */
export interface IncomeTurnoverRow {
  month: string
  monthLabel: string
  sales: number
  bikes: number
  turnover: number
}

export interface IncomeReport {
  from: string
  to: string
  branchId: string
  branches: Array<{ id: string; name: string }>
  /** Supplier commission is worked out for the whole dealership, so it is left out when one branch is chosen. */
  supplierIncluded: boolean
  totals: {
    supplier: IncomeAmounts | null
    partsCommission: IncomeAmounts | null
    finance: IncomeAmounts
    insurance: IncomeAmounts
    sparePartsProfit: IncomeAmounts
    accessoriesProfit: IncomeAmounts
    serviceLabour: IncomeAmounts
    total: IncomeAmounts
  }
  months: IncomeMonthRow[]
  /** Newest month first. Turnover = invoiced + advance paid, without the RMV charge and insurance collected for others. */
  turnover: IncomeTurnoverRow[]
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

  const [sales, supplierMonths, partsCommissionMonths, soldLines, serviceRows, turnoverSales] = await allLimited([
    () => prisma.sale.findMany({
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
    () => supplierIncluded ? getSupplierCommissionByMonth(colomboMonthKey(start), colomboMonthKey(end)) : Promise.resolve([]),
    () => supplierIncluded ? getPartsCommissionByMonth(colomboMonthKey(start), colomboMonthKey(end)) : Promise.resolve([]),
    () => loadSoldLines(prisma, organizationId, { start, end, branchId: branchId || undefined }),
    () => loadServiceIncome(prisma, organizationId, { start, end }, branchId || null),
    () => prisma.sale.findMany({
      where: { organizationId, ...activeSale, saleDate: { gte: start, lte: end }, ...(branchId ? { branchId } : {}) },
      select: { saleDate: true, totalAmount: true, advanceDeducted: true, rmvCharge: true, thirdPartyInsurance: true, insurancePremium: true, _count: { select: { items: true } } },
    }),
  ])

  const monthMap = new Map<string, IncomeMonthRow>()
  const ensureMonth = (key: string) => {
    let row = monthMap.get(key)
    if (!row) {
      row = { month: key, monthLabel: monthLabel(key), supplier: supplierIncluded ? { ...ZERO } : null, partsCommission: supplierIncluded ? { ...ZERO } : null, finance: { ...ZERO }, insurance: { ...ZERO }, sparePartsProfit: { ...ZERO }, accessoriesProfit: { ...ZERO }, serviceLabour: { ...ZERO }, total: { ...ZERO } }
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

  // Spare parts / accessories profit (price - cost on each sold line) and service labour: earned when sold / done.
  let sparePartsProfit = { ...ZERO }
  let accessoriesProfit = { ...ZERO }
  let serviceLabour = { ...ZERO }
  const earned = (value: number): IncomeAmounts => ({ expected: round2(value), received: round2(value) })
  for (const line of soldLines) {
    // Sale margin of the vendor parts only: parts from a commission supplier earn the supplier commission instead.
    const profit = earned(splitLine(line).margin)
    const month = ensureMonth(colomboMonthKey(line.createdAt))
    if (line.itemType === "SPARE_PART") {
      month.sparePartsProfit = add(month.sparePartsProfit, profit)
      sparePartsProfit = add(sparePartsProfit, profit)
    } else {
      month.accessoriesProfit = add(month.accessoriesProfit, profit)
      accessoriesProfit = add(accessoriesProfit, profit)
    }
  }
  for (const job of serviceRows) {
    const labour = earned(job.labour)
    const month = ensureMonth(colomboMonthKey(job.serviceDate))
    month.serviceLabour = add(month.serviceLabour, labour)
    serviceLabour = add(serviceLabour, labour)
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

  let partsCommission: IncomeAmounts | null = null
  if (supplierIncluded) {
    partsCommission = { ...ZERO }
    for (const m of partsCommissionMonths) {
      if (m.expected === 0 && m.received === 0) continue
      const row = ensureMonth(m.month)
      row.partsCommission = { expected: m.expected, received: m.received }
      partsCommission = add(partsCommission, row.partsCommission)
    }
  }

  const months = [...monthMap.values()]
    .map((row) => ({ ...row, total: [row.partsCommission ?? ZERO, row.finance, row.insurance, row.sparePartsProfit, row.accessoriesProfit, row.serviceLabour].reduce(add, row.supplier ?? ZERO) }))
    .sort((a, b) => b.month.localeCompare(a.month))

  const turnoverMap = new Map<string, IncomeTurnoverRow>()
  for (const s of turnoverSales) {
    const key = colomboMonthKey(s.saleDate)
    const row = turnoverMap.get(key) ?? { month: key, monthLabel: monthLabel(key), sales: 0, bikes: 0, turnover: 0 }
    row.sales += 1
    row.bikes += s._count.items
    row.turnover = round2(row.turnover + s.totalAmount + (s.advanceDeducted || 0) - (s.rmvCharge || 0) - (s.thirdPartyInsurance || 0) - (s.insurancePremium || 0))
    turnoverMap.set(key, row)
  }
  const turnover = [...turnoverMap.values()].sort((a, b) => b.month.localeCompare(a.month))

  return {
    from: fromKeyOrdered,
    to: toKeyOrdered,
    branchId,
    branches,
    supplierIncluded,
    totals: {
      supplier,
      partsCommission,
      finance,
      insurance,
      sparePartsProfit,
      accessoriesProfit,
      serviceLabour,
      total: [partsCommission ?? ZERO, finance, insurance, sparePartsProfit, accessoriesProfit, serviceLabour].reduce(add, supplier ?? ZERO),
    },
    months,
    turnover,
    sales: saleRows,
  }
}
