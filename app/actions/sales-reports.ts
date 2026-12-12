"use server"

import { VehicleStatus } from "@prisma/client"
import { requireAnyPermission } from "@/lib/authorize"
import { allLimited } from "@/lib/db-concurrency"
import { colomboDateKey } from "@/lib/dates"
import { hasPermission, isOwner } from "@/lib/permissions"
import { colomboRangeFromKeys } from "@/lib/parts-report-server"
import { prisma } from "@/lib/prisma"
import { reportBranchScope, round2, saleTurnover } from "@/lib/report-scope"
import { activeSale } from "@/lib/sale-status"
import { agingBucketOf, type AgingBucketKey } from "@/lib/stock-aging"

/**
 * Hub reports that read their own data (no shared loader): Sales overview, Sales by staff member, Stock aging and
 * Parts used. Each one runs a small, fixed number of queries and aggregates in the database or in one pass.
 */

const viewer = () => requireAnyPermission("VIEW_REPORTS")

export interface ReportFilters {
  from?: string
  to?: string
  branchId?: string
}

interface SaleRow {
  id: string
  saleDate: Date
  userId: string
  paymentType: string
  units: number
  revenue: number
}

/** One query for the sales of the period; everything else is summed in memory from this narrow select. */
async function loadSales(organizationId: string, range: { start: Date; end: Date }, branchId: string, userId?: string): Promise<SaleRow[]> {
  const rows = await prisma.sale.findMany({
    where: {
      organizationId,
      ...activeSale,
      saleDate: { gte: range.start, lte: range.end },
      ...(branchId ? { branchId } : {}),
      ...(userId ? { userId } : {}),
    },
    select: {
      id: true,
      saleDate: true,
      userId: true,
      paymentType: true,
      totalAmount: true,
      advanceDeducted: true,
      rmvCharge: true,
      thirdPartyInsurance: true,
      insurancePremium: true,
      _count: { select: { items: true } },
    },
    orderBy: { saleDate: "asc" },
  })
  return rows.map((r) => ({
    id: r.id,
    saleDate: r.saleDate,
    userId: r.userId,
    paymentType: r.paymentType === "FINANCE" ? "FINANCE" : "CASH",
    units: r._count.items,
    revenue: saleTurnover(r),
  }))
}

// ---------------------------------------------------------------------------------------------
// Sales overview
// ---------------------------------------------------------------------------------------------

export interface PaymentSplit {
  cash: { sales: number; units: number; revenue: number }
  finance: { sales: number; units: number; revenue: number }
}

export interface SalesOverviewReport {
  from: string
  to: string
  branchId: string
  branches: Array<{ id: string; name: string }>
  totals: { sales: number; units: number; revenue: number; averagePerUnit: number }
  split: PaymentSplit
  /** Daily points for a period up to 62 days, monthly points beyond that. */
  granularity: "day" | "month"
  trend: Array<{ key: string; label: string; revenue: number; units: number }>
}

const emptySplit = (): PaymentSplit => ({ cash: { sales: 0, units: 0, revenue: 0 }, finance: { sales: 0, units: 0, revenue: 0 } })

export function splitPayments(rows: Array<Pick<SaleRow, "paymentType" | "units" | "revenue">>): PaymentSplit {
  const split = emptySplit()
  for (const r of rows) {
    const side = r.paymentType === "FINANCE" ? split.finance : split.cash
    side.sales += 1
    side.units += r.units
    side.revenue = round2(side.revenue + r.revenue)
  }
  return split
}

export async function getSalesOverview(filters: ReportFilters = {}): Promise<SalesOverviewReport> {
  const user = await viewer()
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const { branches, branchId } = await reportBranchScope(user, filters.branchId)
  const rows = await loadSales(user.organizationId, range, branchId)

  const split = splitPayments(rows)
  const units = split.cash.units + split.finance.units
  const revenue = round2(split.cash.revenue + split.finance.revenue)

  const days = Math.round((range.end.getTime() - range.start.getTime()) / 86_400_000) + 1
  const granularity = days <= 62 ? "day" : "month"
  const buckets = new Map<string, { revenue: number; units: number }>()
  for (const r of rows) {
    const day = colomboDateKey(r.saleDate)
    const key = granularity === "day" ? day : day.slice(0, 7)
    const b = buckets.get(key) ?? { revenue: 0, units: 0 }
    b.revenue += r.revenue
    b.units += r.units
    buckets.set(key, b)
  }
  const trend = [...buckets.entries()].map(([key, b]) => ({ key, label: granularity === "day" ? key.slice(5) : key, revenue: round2(b.revenue), units: b.units }))

  return {
    from: range.from,
    to: range.to,
    branchId,
    branches,
    totals: { sales: rows.length, units, revenue, averagePerUnit: units > 0 ? round2(revenue / units) : 0 },
    split,
    granularity,
    trend,
  }
}

// ---------------------------------------------------------------------------------------------
// Sales by staff member
// ---------------------------------------------------------------------------------------------

export interface StaffSalesRow {
  userId: string
  name: string
  sales: number
  units: number
  revenue: number
  cash: { units: number; revenue: number }
  finance: { units: number; revenue: number }
  /** Owner only: sale + finance commission earned on these sales. null for everyone else. */
  commission: number | null
}

export interface SalesByStaffReport {
  from: string
  to: string
  branchId: string
  branches: Array<{ id: string; name: string }>
  isOwner: boolean
  rows: StaffSalesRow[]
  totals: { sales: number; units: number; revenue: number; commission: number | null }
  split: PaymentSplit
}

export async function getSalesByStaff(filters: ReportFilters = {}): Promise<SalesByStaffReport> {
  const user = await viewer()
  const owner = isOwner(user)
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const { branches, branchId } = await reportBranchScope(user, filters.branchId)
  const rows = await loadSales(user.organizationId, range, branchId)

  const byUser = new Map<string, StaffSalesRow>()
  for (const r of rows) {
    const row = byUser.get(r.userId) ?? { userId: r.userId, name: "", sales: 0, units: 0, revenue: 0, cash: { units: 0, revenue: 0 }, finance: { units: 0, revenue: 0 }, commission: owner ? 0 : null }
    const side = r.paymentType === "FINANCE" ? row.finance : row.cash
    row.sales += 1
    row.units += r.units
    row.revenue = round2(row.revenue + r.revenue)
    side.units += r.units
    side.revenue = round2(side.revenue + r.revenue)
    byUser.set(r.userId, row)
  }

  // Names and (owner only) earned commission: two small queries for all staff, not one per person.
  const ids = [...byUser.keys()]
  const [users, commissions] = await allLimited([
    () => (ids.length ? prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : Promise.resolve([])),
    () =>
      owner && ids.length
        ? prisma.staffSaleCommission.groupBy({
            by: ["userId"],
            where: { organizationId: user.organizationId, status: "ACTIVE", userId: { in: ids }, sale: { is: { ...activeSale, saleDate: { gte: range.start, lte: range.end }, ...(branchId ? { branchId } : {}) } } },
            _sum: { saleCommission: true, financeCommission: true },
          })
        : Promise.resolve([]),
  ])
  const names = new Map(users.map((u) => [u.id, u.name]))
  const earned = new Map(commissions.map((c) => [c.userId, round2((c._sum.saleCommission ?? 0) + (c._sum.financeCommission ?? 0))]))
  const result = [...byUser.values()]
    .map((r) => ({ ...r, name: names.get(r.userId) ?? "Former staff member", commission: owner ? (earned.get(r.userId) ?? 0) : null }))
    .sort((a, b) => b.revenue - a.revenue)

  return {
    from: range.from,
    to: range.to,
    branchId,
    branches,
    isOwner: owner,
    rows: result,
    totals: {
      sales: rows.length,
      units: result.reduce((s, r) => s + r.units, 0),
      revenue: round2(result.reduce((s, r) => s + r.revenue, 0)),
      commission: owner ? round2(result.reduce((s, r) => s + (r.commission ?? 0), 0)) : null,
    },
    split: splitPayments(rows),
  }
}

export interface StaffSaleLine {
  saleId: string
  invoiceNumber: string
  saleDate: string
  customerName: string
  vehicle: string
  paymentType: string
  revenue: number
}

/** Drill-down: the sales behind one salesperson's row (opened on click, one query). */
export async function getStaffSales(userId: string, filters: ReportFilters = {}): Promise<StaffSaleLine[]> {
  const user = await viewer()
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const { branchId } = await reportBranchScope(user, filters.branchId)
  const sales = await prisma.sale.findMany({
    where: { organizationId: user.organizationId, ...activeSale, userId, saleDate: { gte: range.start, lte: range.end }, ...(branchId ? { branchId } : {}) },
    select: {
      id: true,
      invoiceNumber: true,
      saleDate: true,
      paymentType: true,
      totalAmount: true,
      advanceDeducted: true,
      rmvCharge: true,
      thirdPartyInsurance: true,
      insurancePremium: true,
      customer: { select: { name: true } },
      items: { select: { vehicle: { select: { vehicleModel: { select: { brand: true, modelName: true } } } } }, take: 1 },
    },
    orderBy: { saleDate: "desc" },
    take: 500,
  })
  return sales.map((s) => ({
    saleId: s.id,
    invoiceNumber: s.invoiceNumber,
    saleDate: s.saleDate.toISOString(),
    customerName: s.customer.name,
    vehicle: s.items[0] ? `${s.items[0].vehicle.vehicleModel.brand} ${s.items[0].vehicle.vehicleModel.modelName}` : "",
    paymentType: s.paymentType === "FINANCE" ? "Finance" : "Cash",
    revenue: round2(saleTurnover(s)),
  }))
}

// ---------------------------------------------------------------------------------------------
// Stock aging
// ---------------------------------------------------------------------------------------------

export interface AgingBike {
  id: string
  chassisNumber: string
  modelId: string
  modelName: string
  colour: string
  branchId: string
  branchName: string
  inStockSince: string
  days: number
  bucket: AgingBucketKey
  /** null without the view-inventory-cost permission. */
  purchasePrice: number | null
}

export interface AgingGroupRow {
  key: string
  name: string
  counts: Record<AgingBucketKey, number>
  total: number
  /** Capital tied up; null without the view-inventory-cost permission. */
  capital: number | null
}

export interface StockAgingReport {
  branchId: string
  branches: Array<{ id: string; name: string }>
  showCost: boolean
  totals: { bikes: number; averageDays: number; counts: Record<AgingBucketKey, number>; capital: number | null }
  byModel: AgingGroupRow[]
  byBranch: AgingGroupRow[]
  bikes: AgingBike[]
}

const emptyCounts = (): Record<AgingBucketKey, number> => ({ "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 })

export async function getStockAging(filters: { branchId?: string } = {}): Promise<StockAgingReport> {
  const user = await viewer()
  const showCost = hasPermission(user, "VIEW_INVENTORY_COST")
  const { branches, branchId } = await reportBranchScope(user, filters.branchId)
  const now = Date.now()

  const vehicles = await prisma.vehicle.findMany({
    where: { organizationId: user.organizationId, status: VehicleStatus.AVAILABLE, ...(branchId ? { branchId } : {}) },
    select: {
      id: true,
      chassisNumber: true,
      color: true,
      purchasePrice: true,
      createdAt: true,
      branchId: true,
      branch: { select: { name: true } },
      vehicleModel: { select: { id: true, brand: true, modelName: true } },
      grnItems: { select: { grn: { select: { receivedDate: true } } }, take: 1 },
    },
  })

  const bikes: AgingBike[] = vehicles
    .map((v) => {
      const since = v.grnItems[0]?.grn?.receivedDate ?? v.createdAt
      const days = Math.max(0, Math.floor((now - new Date(since).getTime()) / 86_400_000))
      return {
        id: v.id,
        chassisNumber: v.chassisNumber,
        modelId: v.vehicleModel.id,
        modelName: `${v.vehicleModel.brand} ${v.vehicleModel.modelName}`,
        colour: v.color || "-",
        branchId: v.branchId,
        branchName: v.branch.name,
        inStockSince: new Date(since).toISOString(),
        days,
        bucket: agingBucketOf(days),
        purchasePrice: showCost ? v.purchasePrice : null,
      }
    })
    .sort((a, b) => b.days - a.days)

  const group = (keyOf: (b: AgingBike) => [string, string]): AgingGroupRow[] => {
    const map = new Map<string, AgingGroupRow>()
    for (const b of bikes) {
      const [key, name] = keyOf(b)
      const row = map.get(key) ?? { key, name, counts: emptyCounts(), total: 0, capital: showCost ? 0 : null }
      row.counts[b.bucket] += 1
      row.total += 1
      if (showCost) row.capital = round2((row.capital ?? 0) + (b.purchasePrice ?? 0))
      map.set(key, row)
    }
    return [...map.values()].sort((a, b) => b.counts["90+"] - a.counts["90+"] || b.total - a.total)
  }

  const counts = emptyCounts()
  let sumDays = 0
  for (const b of bikes) {
    counts[b.bucket] += 1
    sumDays += b.days
  }

  return {
    branchId,
    branches,
    showCost,
    totals: {
      bikes: bikes.length,
      averageDays: bikes.length ? Math.round(sumDays / bikes.length) : 0,
      counts,
      capital: showCost ? round2(bikes.reduce((s, b) => s + (b.purchasePrice ?? 0), 0)) : null,
    },
    byModel: group((b) => [b.modelId, b.modelName]),
    byBranch: group((b) => [b.branchId, b.branchName]),
    bikes,
  }
}

// ---------------------------------------------------------------------------------------------
// Parts used on service jobs
// ---------------------------------------------------------------------------------------------

export interface PartsUsedRow {
  sparePartId: string
  sku: string
  name: string
  quantity: number
  jobs: number
  /** What the customer was billed for these parts. */
  billed: number
  /** Owner only. */
  cost: number | null
}

export interface PartsUsedReport {
  from: string
  to: string
  branchId: string
  branches: Array<{ id: string; name: string }>
  isOwner: boolean
  rows: PartsUsedRow[]
  totals: { quantity: number; billed: number; cost: number | null }
}

export async function getPartsUsed(filters: ReportFilters = {}): Promise<PartsUsedReport> {
  const user = await viewer()
  const owner = isOwner(user)
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const { branches, branchId } = await reportBranchScope(user, filters.branchId)

  // Same job filter as the Service income report so the two reports agree.
  const jobWhere = {
    organizationId: user.organizationId,
    status: "COMPLETED",
    serviceDate: { gte: range.start, lte: range.end },
    ...(branchId ? { branchId } : {}),
    serviceJob: { is: { status: "COMPLETED" } },
  }
  const lines = await prisma.servicePart.findMany({
    where: { serviceJob: { is: { serviceRecord: { is: jobWhere } } } },
    select: {
      sparePartId: true,
      serviceJobId: true,
      quantity: true,
      totalPrice: true,
      unitCost: true,
      sparePart: { select: { sku: true, name: true, avgCost: true } },
    },
  })

  const map = new Map<string, PartsUsedRow & { jobSet: Set<string> }>()
  for (const l of lines) {
    const row = map.get(l.sparePartId) ?? { sparePartId: l.sparePartId, sku: l.sparePart.sku, name: l.sparePart.name, quantity: 0, jobs: 0, billed: 0, cost: owner ? 0 : null, jobSet: new Set<string>() }
    row.quantity += l.quantity
    row.billed = round2(row.billed + l.totalPrice)
    // Jobs saved before the cost snapshot existed have unitCost 0: fall back to the item's current average cost.
    if (owner) row.cost = round2((row.cost ?? 0) + (l.unitCost > 0 ? l.unitCost : l.sparePart.avgCost) * l.quantity)
    row.jobSet.add(l.serviceJobId)
    map.set(l.sparePartId, row)
  }
  const rows = [...map.values()]
    .map(({ jobSet, ...r }) => ({ ...r, jobs: jobSet.size }))
    .sort((a, b) => b.quantity - a.quantity)

  return {
    from: range.from,
    to: range.to,
    branchId,
    branches,
    isOwner: owner,
    rows,
    totals: {
      quantity: rows.reduce((s, r) => s + r.quantity, 0),
      billed: round2(rows.reduce((s, r) => s + r.billed, 0)),
      cost: owner ? round2(rows.reduce((s, r) => s + (r.cost ?? 0), 0)) : null,
    },
  }
}

