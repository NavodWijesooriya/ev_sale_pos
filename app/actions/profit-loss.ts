"use server"

/**
 * Profit & Loss (owner only), by month.
 *
 * INCOME reuses the Income Report (getIncomeReport): supplier commission, parts commission from suppliers, finance and
 * insurance commission, vendor parts sale profit and service labour, plus manual "other income". EXPENSES are the payroll
 * (basic salaries and staff commission), GRN transport costs and the recorded expenses by category.
 *
 * Basis:
 *  - Expected: income when it is earned (sale / month it belongs to), expenses in the month they fall in.
 *  - Received: the four commission lines count in the month the money was actually received (settlement date / receipt
 *    date). Everything else is earned and paid at once, so both bases agree. Payroll has no payment records, so salaries
 *    and staff commission count in the month they are earned on both bases.
 * Everything is grouped in SQL; no per-month or per-row queries.
 */

import { Prisma } from "@prisma/client"
import { requireOwner } from "@/lib/authorize"
import { allLimited } from "@/lib/db-concurrency"
import { colomboDateKey, colomboDayRange, colomboMonthKey, daysInMonth, parseMonthKey } from "@/lib/dates"
import { prisma } from "@/lib/prisma"
import { activeSale } from "@/lib/sale-status"
import { getIncomeReport } from "@/app/actions/income-report"
import { getCommissionStatement } from "@/app/actions/supplier-commission"
import { getPartsCommissionStatement } from "@/app/actions/parts-commission"
import { loadServiceIncome, loadSoldLines, splitLine } from "@/lib/parts-report-server"
import {
  monthLabelOf,
  resolvePnlMonths,
  seriesOf,
  type PnlBasis,
  type PnlDrillRow,
  type PnlDrilldown,
  type PnlFilters,
  type PnlLine,
  type PnlReport,
} from "@/lib/profit-loss"

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const DRILL_LIMIT = 500

interface MonthMoney { month: string; amount: number }

function monthBounds(key: string) {
  const parsed = parseMonthKey(key)!
  return {
    start: colomboDayRange(parsed.year, parsed.month, 1).start,
    end: colomboDayRange(parsed.year, parsed.month, daysInMonth(parsed.year, parsed.month)).end,
  }
}

async function resolveScope(filters: Pick<PnlFilters, "branchId">, organizationId: string) {
  const branches = await prisma.branch.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } })
  const branchId = branches.some((b) => b.id === filters.branchId) ? (filters.branchId as string) : ""
  return { branches, branchId }
}

/** Basic salary of each staff member for each month: the pay in force at month end (same rule as the payroll page). */
function salaryPerMonth(
  users: Array<{ id: string; isActive: boolean; branchId: string | null }>,
  compensations: Array<{ userId: string; effectiveFrom: Date; basicSalary: number }>,
  months: Array<{ key: string; end: Date }>,
  earners: Map<string, Set<string>>,
  branchId: string,
) {
  const byUser = new Map<string, Array<{ effectiveFrom: Date; basicSalary: number }>>()
  for (const c of compensations) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c])
  return months.map((m) => {
    const rows: Array<{ userId: string; amount: number }> = []
    for (const user of users) {
      // Blocked staff only count in months they earned commission (like the payroll page).
      if (!user.isActive && !earners.get(m.key)?.has(user.id)) continue
      if (branchId && user.branchId !== branchId) continue
      const comp = (byUser.get(user.id) ?? []).filter((c) => c.effectiveFrom <= m.end).sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0]
      if (comp && comp.basicSalary > 0) rows.push({ userId: user.id, amount: comp.basicSalary })
    }
    return rows
  })
}

export async function getProfitLoss(filters: PnlFilters = {}): Promise<PnlReport> {
  const owner = await requireOwner()
  const organizationId = owner.organizationId
  const months = resolvePnlMonths(filters.from, filters.to, colomboMonthKey(new Date()))
  const basis: PnlBasis = filters.basis === "received" ? "received" : "expected"
  const { branches, branchId } = await resolveScope(filters, organizationId)
  const first = parseMonthKey(months[0].key)!
  const last = parseMonthKey(months[months.length - 1].key)!
  const start = colomboDayRange(first.year, first.month, 1).start
  const end = colomboDayRange(last.year, last.month, daysInMonth(last.year, last.month)).end
  const monthIndex = new Map(months.map((m, i) => [m.key, i]))
  const blank = () => new Array<number>(months.length).fill(0)
  const received = basis === "received"
  const saleBranch = branchId ? Prisma.sql`AND s."branchId" = ${branchId}` : Prisma.empty
  const expenseBranch = branchId ? Prisma.sql`AND e."branchId" = ${branchId}` : Prisma.empty
  const incomeBranch = branchId ? Prisma.sql`AND o."branchId" = ${branchId}` : Prisma.empty
  const grnBranch = branchId ? Prisma.sql`AND g."branchId" = ${branchId}` : Prisma.empty

  // The Income Report's own logic for everything that is earned (it runs its queries in a small limiter of its own).
  const income = await getIncomeReport({ from: `${months[0].key}-01`, to: `${months[months.length - 1].key}-${String(daysInMonth(last.year, last.month)).padStart(2, "0")}`, branchId })
  const incomeByMonth = new Map(income.months.map((m) => [m.month, m]))

  const [settled, supplierReceipts, partsReceipts, expenseRows, otherIncomeRows, grnRows, commissionRows, users, compensations, categories, sharedLeftOut] = await allLimited([
    () => received
      ? prisma.$queryRaw<Array<{ type: string; month: string; amount: number }>>`
          SELECT cs."type"::text AS "type", to_char(cs."settledAt" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month", COALESCE(SUM(cs."amount"), 0)::float8 AS "amount"
          FROM "CommissionSettlement" cs
          JOIN "Sale" s ON s."id" = cs."saleId"
          WHERE cs."organizationId" = ${organizationId} AND cs."status" = 'SETTLED' AND cs."type" IN ('FINANCE', 'INSURANCE')
            AND cs."settledAt" >= ${start} AND cs."settledAt" <= ${end} AND s."status" <> 'CANCELLED' ${saleBranch}
          GROUP BY 1, 2`
      : Promise.resolve<Array<{ type: string; month: string; amount: number }>>([]),
    () => received && !branchId
      ? prisma.$queryRaw<Array<MonthMoney>>`
          SELECT to_char("receivedAt" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month", COALESCE(SUM("amount"), 0)::float8 AS "amount"
          FROM "SupplierCommissionReceipt"
          WHERE "organizationId" = ${organizationId} AND "status" = 'ACTIVE' AND "receivedAt" >= ${start} AND "receivedAt" <= ${end}
          GROUP BY 1`
      : Promise.resolve<Array<MonthMoney>>([]),
    () => received && !branchId
      ? prisma.$queryRaw<Array<MonthMoney>>`
          SELECT to_char("receivedAt" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month", COALESCE(SUM("amount"), 0)::float8 AS "amount"
          FROM "PartsCommissionReceipt"
          WHERE "organizationId" = ${organizationId} AND "status" = 'ACTIVE' AND "receivedAt" >= ${start} AND "receivedAt" <= ${end}
          GROUP BY 1`
      : Promise.resolve<Array<MonthMoney>>([]),
    () => prisma.$queryRaw<Array<{ categoryId: string; month: string; amount: number }>>`
        SELECT e."categoryId", to_char(e."expenseDate" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month", COALESCE(SUM(e."amount"), 0)::float8 AS "amount"
        FROM "Expense" e
        WHERE e."organizationId" = ${organizationId} AND e."status" = 'ACTIVE' AND e."expenseDate" >= ${start} AND e."expenseDate" <= ${end} ${expenseBranch}
        GROUP BY 1, 2`,
    () => prisma.$queryRaw<Array<MonthMoney>>`
        SELECT to_char(o."incomeDate" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month", COALESCE(SUM(o."amount"), 0)::float8 AS "amount"
        FROM "OtherIncome" o
        WHERE o."organizationId" = ${organizationId} AND o."status" = 'ACTIVE' AND o."incomeDate" >= ${start} AND o."incomeDate" <= ${end} ${incomeBranch}
        GROUP BY 1`,
    () => prisma.$queryRaw<Array<MonthMoney>>`
        SELECT to_char(g."date" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month", COALESCE(SUM(g."transportCost"), 0)::float8 AS "amount"
        FROM "GRN" g
        WHERE g."organizationId" = ${organizationId} AND g."transportCost" > 0 AND g."date" >= ${start} AND g."date" <= ${end} ${grnBranch}
        GROUP BY 1`,
    () => prisma.$queryRaw<Array<{ userId: string; month: string; sale: number; finance: number }>>`
        SELECT c."userId", to_char(c."saleDate" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month",
               COALESCE(SUM(c."saleCommission"), 0)::float8 AS "sale", COALESCE(SUM(c."financeCommission"), 0)::float8 AS "finance"
        FROM "StaffSaleCommission" c
        JOIN "Sale" s ON s."id" = c."saleId"
        WHERE c."organizationId" = ${organizationId} AND c."status" = 'ACTIVE' AND s."status" <> 'CANCELLED'
          AND c."saleDate" >= ${start} AND c."saleDate" <= ${end} ${saleBranch}
        GROUP BY 1, 2`,
    () => prisma.user.findMany({ where: { organizationId }, select: { id: true, isActive: true, branchId: true } }),
    () => prisma.staffCompensation.findMany({ where: { organizationId, effectiveFrom: { lte: end } }, select: { userId: true, effectiveFrom: true, basicSalary: true } }),
    () => prisma.expenseCategory.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    () => branchId
      ? prisma.expense.aggregate({ where: { organizationId, status: "ACTIVE", branchId: null, expenseDate: { gte: start, lte: end } }, _count: { _all: true }, _sum: { amount: true } })
      : Promise.resolve(null),
  ])

  const place = (values: number[], month: string, amount: number) => {
    const i = monthIndex.get(month)
    if (i !== undefined) values[i] = round2(values[i] + amount)
  }

  // ----- income -----
  const supplier = blank(), partsCommission = blank(), finance = blank(), insurance = blank(), vendorParts = blank(), serviceLabour = blank(), otherIncome = blank()
  for (const m of months) {
    const row = incomeByMonth.get(m.key)
    const i = monthIndex.get(m.key)!
    if (!received) {
      supplier[i] = row?.supplier?.expected ?? 0
      partsCommission[i] = row?.partsCommission?.expected ?? 0
      finance[i] = row?.finance.expected ?? 0
      insurance[i] = row?.insurance.expected ?? 0
    }
    vendorParts[i] = round2((row?.sparePartsProfit.expected ?? 0) + (row?.accessoriesProfit.expected ?? 0))
    serviceLabour[i] = row?.serviceLabour.expected ?? 0
  }
  if (received) {
    for (const s of settled) place(s.type === "FINANCE" ? finance : insurance, s.month, s.amount)
    for (const r of supplierReceipts) place(supplier, r.month, r.amount)
    for (const r of partsReceipts) place(partsCommission, r.month, r.amount)
  }
  for (const o of otherIncomeRows) place(otherIncome, o.month, o.amount)

  const incomeLine = (key: string, label: string, values: number[], note?: string): PnlLine => ({ key, label, section: "INCOME", ...seriesOf(values), note })
  const splitNote = branchId ? "Not split by branch: left out while one branch is chosen" : undefined
  const incomeLines: PnlLine[] = [
    incomeLine("supplier", "Supplier commission (bikes)", supplier, splitNote ?? (received ? "Supplier receipts, by date received" : "Monthly target commission")),
    incomeLine("partsCommission", "Parts commission from suppliers", partsCommission, splitNote ?? (received ? "Supplier receipts, by date received" : "On parts and accessories bought from suppliers")),
    incomeLine("finance", "Finance commission", finance, received ? "Settled, by date received" : "By sale date"),
    incomeLine("insurance", "Insurance commission", insurance, received ? "Settled, by date received" : "By sale date"),
    incomeLine("vendorParts", "Vendor parts sale profit", vendorParts, "Price minus cost on parts and accessories from outside vendors"),
    incomeLine("serviceLabour", "Service labour income", serviceLabour, "Labour on completed service jobs"),
    incomeLine("otherIncome", "Other income", otherIncome, "Entered by hand (Expenses page)"),
  ]

  // ----- expenses -----
  const earners = new Map<string, Set<string>>()
  const commissionTotals = blank()
  for (const c of commissionRows) {
    place(commissionTotals, c.month, c.sale + c.finance)
    const set = earners.get(c.month) ?? new Set<string>()
    set.add(c.userId)
    earners.set(c.month, set)
  }
  const salaryValues = salaryPerMonth(users, compensations, months.map((m) => ({ key: m.key, end: monthBounds(m.key).end })), earners, branchId).map((rows) => round2(rows.reduce((s, r) => s + r.amount, 0)))
  const transport = blank()
  for (const g of grnRows) place(transport, g.month, g.amount)

  const expenseLine = (key: string, label: string, values: number[], note?: string): PnlLine => ({ key, label, section: "EXPENSE", ...seriesOf(values), note })
  const expenseLines: PnlLine[] = [
    expenseLine("salaries", "Staff basic salaries", salaryValues, "From each staff member's pay settings (payroll)"),
    expenseLine("staffCommission", "Staff sale commissions", commissionTotals, "Sale and finance commission earned by staff (payroll)"),
    expenseLine("grnTransport", "GRN transport costs", transport, "Transport cost entered on bike GRNs"),
  ]
  const byCategory = new Map<string, number[]>()
  for (const e of expenseRows) {
    const values = byCategory.get(e.categoryId) ?? blank()
    place(values, e.month, e.amount)
    byCategory.set(e.categoryId, values)
  }
  for (const category of categories) {
    const values = byCategory.get(category.id)
    if (values && values.some((v) => v !== 0)) expenseLines.push(expenseLine(`cat:${category.id}`, category.name, values))
  }

  const sum = (lines: PnlLine[]) => months.map((_, i) => round2(lines.reduce((s, l) => s + l.values[i], 0)))
  const totalIncome = seriesOf(sum(incomeLines))
  const totalExpenses = seriesOf(sum(expenseLines))
  const net = seriesOf(months.map((_, i) => round2(totalIncome.values[i] - totalExpenses.values[i])))

  return {
    from: months[0].key,
    to: months[months.length - 1].key,
    branchId,
    basis,
    branches,
    months,
    income: incomeLines,
    expenses: expenseLines,
    totalIncome,
    totalExpenses,
    net,
    sharedExpensesLeftOut: sharedLeftOut && sharedLeftOut._count._all > 0 ? { count: sharedLeftOut._count._all, amount: round2(sharedLeftOut._sum.amount ?? 0) } : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Drill-down: the records behind one cell
// ---------------------------------------------------------------------------------------------

const financeCommissionOf = (sale: { commissionAmount: number; financeCommission: number | null; financeDetail: { dealerCommission: number | null } | null }) =>
  sale.commissionAmount > 0 ? sale.commissionAmount : (sale.financeCommission || sale.financeDetail?.dealerCommission || 0)

export async function getPnlDrilldown(input: { line: string; month: string; branchId?: string; basis?: PnlBasis }): Promise<PnlDrilldown> {
  const owner = await requireOwner()
  const organizationId = owner.organizationId
  if (!parseMonthKey(input.month)) throw new Error("Choose a month.")
  const month = input.month
  const { start, end } = monthBounds(month)
  const { branchId } = await resolveScope(input, organizationId)
  const received = input.basis === "received"
  const day = (d: Date) => colomboDateKey(d)
  const title = (label: string) => `${label} - ${monthLabelOf(month)}${received ? " (received)" : ""}`
  const finish = (label: string, rows: PnlDrillRow[]): PnlDrilldown => ({
    title: title(label),
    month,
    rows: rows.slice(0, DRILL_LIMIT),
    total: round2(rows.reduce((s, r) => s + r.amount, 0)),
    truncated: rows.length > DRILL_LIMIT,
  })
  const saleLink = (id: string) => `/dashboard/sales/${id}`
  const branchWhere = branchId ? { branchId } : {}

  switch (input.line) {
    case "finance":
    case "insurance": {
      const type = input.line === "finance" ? "FINANCE" : "INSURANCE"
      const label = input.line === "finance" ? "Finance commission" : "Insurance commission"
      if (received) {
        const settlements = await prisma.commissionSettlement.findMany({
          where: { organizationId, type, status: "SETTLED", settledAt: { gte: start, lte: end }, sale: { ...activeSale, ...branchWhere } },
          select: { amount: true, settledAt: true, reference: true, sale: { select: { id: true, invoiceNumber: true, customer: { select: { name: true } } } } },
          orderBy: { settledAt: "desc" },
        })
        return finish(label, settlements.map((s) => ({ date: s.settledAt ? day(s.settledAt) : "", reference: s.sale.invoiceNumber, description: `${s.sale.customer?.name ?? "-"}${s.reference ? ` (ref ${s.reference})` : ""}`, amount: s.amount, href: saleLink(s.sale.id) })))
      }
      const sales = await prisma.sale.findMany({
        where: {
          organizationId, ...activeSale, ...branchWhere, saleDate: { gte: start, lte: end },
          OR: [{ commissionAmount: { gt: 0 } }, { financeCommission: { gt: 0 } }, { insuranceCommission: { gt: 0 } }, { financeDetail: { dealerCommission: { gt: 0 } } }],
        },
        select: { id: true, invoiceNumber: true, saleDate: true, commissionAmount: true, financeCommission: true, insuranceCommission: true, financeDetail: { select: { dealerCommission: true } }, customer: { select: { name: true } } },
        orderBy: { saleDate: "desc" },
      })
      return finish(label, sales
        .map((s) => ({ date: day(s.saleDate), reference: s.invoiceNumber, description: s.customer?.name ?? "-", amount: round2(input.line === "finance" ? financeCommissionOf(s) : (s.insuranceCommission ?? 0)), href: saleLink(s.id) }))
        .filter((r) => r.amount > 0))
    }
    case "supplier": {
      if (branchId) return finish("Supplier commission", [])
      if (received) {
        const receipts = await prisma.supplierCommissionReceipt.findMany({ where: { organizationId, status: "ACTIVE", receivedAt: { gte: start, lte: end } }, orderBy: { receivedAt: "desc" } })
        return finish("Supplier commission", receipts.map((r) => ({ date: day(r.receivedAt), reference: r.reference ?? "", description: `${r.supplierName} - commission for ${monthLabelOf(r.month)}`, amount: r.amount, href: "/dashboard/suppliers/commission" })))
      }
      const statement = await getCommissionStatement({ from: month, to: month })
      return finish("Supplier commission", statement.rows.filter((r) => r.expected > 0).map((r) => ({ date: month, reference: r.supplierName, description: `${r.unitsSold} bikes sold, target ${r.targetUnits} (${r.slabText})`, amount: r.expected, href: "/dashboard/suppliers/commission" })))
    }
    case "partsCommission": {
      if (branchId) return finish("Parts commission from suppliers", [])
      if (received) {
        const receipts = await prisma.partsCommissionReceipt.findMany({ where: { organizationId, status: "ACTIVE", receivedAt: { gte: start, lte: end } }, orderBy: { receivedAt: "desc" } })
        return finish("Parts commission from suppliers", receipts.map((r) => ({ date: day(r.receivedAt), reference: r.reference ?? "", description: `${r.supplierName} - commission for ${monthLabelOf(r.month)}`, amount: r.amount, href: "/dashboard/suppliers/commission" })))
      }
      const statement = await getPartsCommissionStatement({ from: month, to: month })
      return finish("Parts commission from suppliers", statement.rows.filter((r) => r.expected > 0).map((r) => ({ date: month, reference: r.supplierName, description: `Worked out on Rs. ${round2(r.base)}`, amount: r.expected, href: "/dashboard/suppliers/commission" })))
    }
    case "vendorParts": {
      const lines = await loadSoldLines(prisma, organizationId, { start, end, branchId: branchId || undefined })
      return finish("Vendor parts sale profit", lines
        .map((l) => ({
          date: day(l.createdAt),
          reference: l.sale?.invoiceNumber ?? l.partsSale?.invoiceNumber ?? "",
          description: `${l.itemName} x ${l.quantity} (${l.sale?.customer?.name ?? l.partsSale?.customerName ?? "-"})`,
          amount: splitLine(l).margin,
          href: l.saleId ? saleLink(l.saleId) : null,
        }))
        .filter((r) => r.amount !== 0))
    }
    case "serviceLabour": {
      const jobs = await loadServiceIncome(prisma, organizationId, { start, end }, branchId || null)
      return finish("Service labour income", jobs.filter((j) => j.labour > 0).map((j) => ({ date: day(j.serviceDate), reference: j.chassisNumber, description: `${j.serviceType} - ${j.customerName}`, amount: j.labour, href: null })))
    }
    case "otherIncome": {
      const rows = await prisma.otherIncome.findMany({ where: { organizationId, status: "ACTIVE", incomeDate: { gte: start, lte: end }, ...branchWhere }, orderBy: { incomeDate: "desc" } })
      return finish("Other income", rows.map((r) => ({ date: day(r.incomeDate), reference: r.reference ?? "", description: `${r.description} (${r.branchName ?? "All branches"})`, amount: r.amount, href: "/dashboard/settings/expenses" })))
    }
    case "salaries":
    case "staffCommission": {
      const [users, compensations, commissions] = await allLimited([
        () => prisma.user.findMany({ where: { organizationId }, select: { id: true, name: true, isActive: true, branchId: true } }),
        () => prisma.staffCompensation.findMany({ where: { organizationId, effectiveFrom: { lte: end } }, select: { userId: true, effectiveFrom: true, basicSalary: true } }),
        () => prisma.$queryRaw<Array<{ userId: string; sale: number; finance: number }>>`
            SELECT c."userId", COALESCE(SUM(c."saleCommission"), 0)::float8 AS "sale", COALESCE(SUM(c."financeCommission"), 0)::float8 AS "finance"
            FROM "StaffSaleCommission" c
            JOIN "Sale" s ON s."id" = c."saleId"
            WHERE c."organizationId" = ${organizationId} AND c."status" = 'ACTIVE' AND s."status" <> 'CANCELLED'
              AND c."saleDate" >= ${start} AND c."saleDate" <= ${end} ${branchId ? Prisma.sql`AND s."branchId" = ${branchId}` : Prisma.empty}
            GROUP BY 1`,
      ])
      const names = new Map(users.map((u) => [u.id, u.name]))
      if (input.line === "staffCommission") {
        return finish("Staff sale commissions", commissions
          .map((c) => ({ date: month, reference: names.get(c.userId) ?? "Staff", description: `Sale commission Rs. ${round2(c.sale)}, finance commission Rs. ${round2(c.finance)}`, amount: round2(c.sale + c.finance), href: null }))
          .filter((r) => r.amount > 0))
      }
      const earners = new Map([[month, new Set(commissions.map((c) => c.userId))]])
      const [rows] = salaryPerMonth(users, compensations, [{ key: month, end }], earners, branchId)
      return finish("Staff basic salaries", rows.map((r) => ({ date: month, reference: names.get(r.userId) ?? "Staff", description: "Basic salary for the month", amount: r.amount, href: null })))
    }
    case "grnTransport": {
      const grns = await prisma.gRN.findMany({
        where: { organizationId, transportCost: { gt: 0 }, date: { gte: start, lte: end }, ...branchWhere },
        select: { grnNumber: true, date: true, transportCost: true, transportRefNumber: true, supplier: { select: { name: true } } },
        orderBy: { date: "desc" },
      })
      return finish("GRN transport costs", grns.map((g) => ({ date: day(g.date), reference: g.grnNumber, description: `${g.supplier?.name ?? "No supplier"}${g.transportRefNumber ? `, transport ref ${g.transportRefNumber}` : ""}`, amount: g.transportCost ?? 0, href: "/dashboard/grn/report" })))
    }
    default: {
      if (!input.line.startsWith("cat:")) throw new Error("Unknown line.")
      const categoryId = input.line.slice(4)
      const category = await prisma.expenseCategory.findFirst({ where: { id: categoryId, organizationId }, select: { name: true } })
      if (!category) throw new Error("Unknown line.")
      const rows = await prisma.expense.findMany({ where: { organizationId, categoryId, status: "ACTIVE", expenseDate: { gte: start, lte: end }, ...branchWhere }, orderBy: { expenseDate: "desc" } })
      return finish(category.name, rows.map((r) => ({ date: day(r.expenseDate), reference: r.reference ?? "", description: `${r.description}${r.paidTo ? ` - ${r.paidTo}` : ""} (${r.branchName ?? "All branches"})`, amount: r.amount, href: `/dashboard/settings/expenses?month=${month}` })))
    }
  }
}

/** This month's income, expenses and profit for the owner's dashboard card (expected basis, all branches). */
export async function getThisMonthProfit(): Promise<{ monthLabel: string; income: number; expenses: number; net: number }> {
  const month = colomboMonthKey(new Date())
  const report = await getProfitLoss({ from: month, to: month, basis: "expected" })
  return { monthLabel: report.months[0].label, income: report.totalIncome.total, expenses: report.totalExpenses.total, net: report.net.total }
}
