"use server"

/**
 * Reports on selling spare parts & accessories and on service income.
 * Cost and profit figures are owner only: for everyone else those fields come back null and are never sent.
 * Cancelled sales never count.
 */

import { requireAnyPermission, requireUser } from "@/lib/authorize"
import { CANCELLED_SALE_STATUS } from "@/lib/sale-status"
import {
  addLine,
  colomboRangeFromKeys,
  splitLine,
  emptyTotals,
  loadServiceIncome,
  loadSoldLines,
  round2,
  totalServiceIncome,
  type PartsTotals,
  type ServiceIncomeTotals,
} from "@/lib/parts-report-server"
import { isBranchRestricted, isOwner } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

const reportViewer = () => requireAnyPermission("VIEW_REPORTS")

export interface ReportFilters {
  from?: string
  to?: string
  branchId?: string
}

async function scope(user: Awaited<ReturnType<typeof reportViewer>>, requested?: string) {
  const restricted = isBranchRestricted(user)
  const branches = await prisma.branch.findMany({
    where: { organizationId: user.organizationId, ...(restricted ? { id: user.branchId as string } : {}) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  })
  const branchId = restricted ? (user.branchId as string) : branches.some((b) => b.id === requested) ? (requested as string) : ""
  return { branches, branchId }
}

// ---------------------------------------------------------------------------------------------
// Parts & Accessories Sales report
// ---------------------------------------------------------------------------------------------

export interface PartsSalesFilters extends ReportFilters {
  type?: "SPARE_PART" | "ACCESSORY" | ""
  category?: string
  itemId?: string
}

export interface PartsSalesItemRow {
  itemId: string
  sku: string
  name: string
  type: "SPARE_PART" | "ACCESSORY"
  categoryName: string | null
  quantity: number
  revenue: number
  /** Owner only. cost / profit are the sale margin of vendor parts; commission is the supplier commission expected. */
  cost: number | null
  profit: number | null
  marginPercent: number | null
  commission: number | null
}

export interface PartsSalesInvoiceRow {
  lineId: string
  date: string
  invoiceNumber: string
  /** Where the invoice opens. */
  href: string
  customerName: string
  branchName: string
  sku: string
  itemName: string
  type: "SPARE_PART" | "ACCESSORY"
  quantity: number
  unitPrice: number
  lineTotal: number
  cost: number | null
  /** Sale margin (vendor parts). */
  profit: number | null
  /** Supplier commission expected on this line. */
  commission: number | null
}

export interface PartsSalesReport {
  from: string
  to: string
  branchId: string
  type: string
  category: string
  itemId: string
  branches: Array<{ id: string; name: string }>
  categories: string[]
  items: Array<{ id: string; sku: string; name: string }>
  isOwner: boolean
  totals: { all: PartsTotalsView; spareParts: PartsTotalsView; accessories: PartsTotalsView }
  rows: PartsSalesItemRow[]
  invoices: PartsSalesInvoiceRow[]
}

export interface PartsTotalsView {
  quantity: number
  revenue: number
  cost: number | null
  profit: number | null
  marginPercent: number | null
  commission: number | null
}

const margin = (t: PartsTotals) => (t.marginRevenue > 0 ? round2((t.profit / t.marginRevenue) * 100) : 0)

export async function getPartsSalesReport(filters: PartsSalesFilters = {}): Promise<PartsSalesReport> {
  const user = await reportViewer()
  const owner = isOwner(user)
  const organizationId = user.organizationId
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const { branches, branchId } = await scope(user, filters.branchId)
  const type = filters.type === "SPARE_PART" || filters.type === "ACCESSORY" ? filters.type : undefined

  const [lines, categories, items] = await Promise.all([
    loadSoldLines(prisma, organizationId, { start: range.start, end: range.end, branchId: branchId || undefined, type, categoryName: filters.category || undefined, itemId: filters.itemId || undefined }),
    prisma.partSaleLine.findMany({ where: { organizationId, categoryName: { not: null } }, distinct: ["categoryName"], select: { categoryName: true }, orderBy: { categoryName: "asc" } }),
    prisma.sparePart.findMany({ where: { organizationId }, select: { id: true, sku: true, name: true }, orderBy: { name: "asc" }, take: 3000 }),
  ])

  const byItem = new Map<string, { sku: string; name: string; type: "SPARE_PART" | "ACCESSORY"; categoryName: string | null; totals: PartsTotals }>()
  const all = emptyTotals()
  const spare = emptyTotals()
  const acc = emptyTotals()
  for (const l of lines) {
    let row = byItem.get(l.itemId)
    if (!row) {
      row = { sku: l.sku, name: l.itemName, type: l.itemType, categoryName: l.categoryName, totals: emptyTotals() }
      byItem.set(l.itemId, row)
    }
    addLine(row.totals, l)
    addLine(all, l)
    addLine(l.itemType === "SPARE_PART" ? spare : acc, l)
  }
  const view = (t: PartsTotals): PartsTotalsView => ({ quantity: t.quantity, revenue: t.revenue, cost: owner ? t.cost : null, profit: owner ? t.profit : null, marginPercent: owner ? margin(t) : null, commission: owner ? t.commission : null })

  return {
    from: range.from,
    to: range.to,
    branchId,
    type: type ?? "",
    category: filters.category ?? "",
    itemId: filters.itemId ?? "",
    branches,
    categories: categories.map((c) => c.categoryName as string),
    items,
    isOwner: owner,
    totals: { all: view(all), spareParts: view(spare), accessories: view(acc) },
    rows: [...byItem.entries()]
      .map(([itemId, r]) => ({
        itemId,
        sku: r.sku,
        name: r.name,
        type: r.type,
        categoryName: r.categoryName,
        quantity: r.totals.quantity,
        revenue: r.totals.revenue,
        cost: owner ? r.totals.cost : null,
        profit: owner ? r.totals.profit : null,
        marginPercent: owner ? margin(r.totals) : null,
        commission: owner ? r.totals.commission : null,
      }))
      .sort((a, b) => b.revenue - a.revenue),
    invoices: lines.map((l) => {
      const split = splitLine(l)
      return {
        lineId: l.id,
        date: l.createdAt.toISOString(),
        invoiceNumber: l.sale?.invoiceNumber ?? l.partsSale?.invoiceNumber ?? "-",
        href: l.saleId ? `/dashboard/sales/${l.saleId}/invoice` : `/dashboard/sales/parts/${l.partsSaleId}/invoice`,
        customerName: l.sale?.customer.name ?? l.partsSale?.customerName ?? "-",
        branchName: l.branch.name,
        sku: l.sku,
        itemName: l.itemName,
        type: l.itemType,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
        cost: owner ? split.marginCost : null,
        profit: owner ? split.margin : null,
        commission: owner ? split.commission : null,
      }
    }),
  }
}

// ---------------------------------------------------------------------------------------------
// Service Income report
// ---------------------------------------------------------------------------------------------

export interface ServiceIncomeReport {
  from: string
  to: string
  branchId: string
  branches: Array<{ id: string; name: string }>
  isOwner: boolean
  /** partsCost / partsProfit are null unless the viewer is the owner. */
  totals: Omit<ServiceIncomeTotals, "partsCost" | "partsProfit"> & { partsCost: number | null; partsProfit: number | null }
  jobs: Array<{
    id: string
    date: string
    serviceType: string
    branchName: string
    customerName: string
    chassisNumber: string
    labour: number
    partsIncome: number
    partsCost: number | null
    total: number
  }>
}

export async function getServiceIncomeReport(filters: ReportFilters = {}): Promise<ServiceIncomeReport> {
  const user = await reportViewer()
  const owner = isOwner(user)
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const { branches, branchId } = await scope(user, filters.branchId)
  const rows = await loadServiceIncome(prisma, user.organizationId, range, branchId || null)
  const totals = totalServiceIncome(rows)
  return {
    from: range.from,
    to: range.to,
    branchId,
    branches,
    isOwner: owner,
    totals: { ...totals, partsCost: owner ? totals.partsCost : null, partsProfit: owner ? totals.partsProfit : null },
    jobs: rows.map((r) => ({
      id: r.id,
      date: r.serviceDate.toISOString(),
      serviceType: r.serviceType,
      branchName: r.branchName,
      customerName: r.customerName,
      chassisNumber: r.chassisNumber,
      labour: r.labour,
      partsIncome: r.partsIncome,
      partsCost: owner ? r.partsCost : null,
      total: r.total,
    })),
  }
}

// ---------------------------------------------------------------------------------------------
// Stock report (spare parts + accessories): stock, valuation, low stock, slow moving, movement history
// ---------------------------------------------------------------------------------------------

const SLOW_MOVING_DAYS = 60

export interface PartsStockReportRow {
  itemId: string
  sku: string
  name: string
  type: "SPARE_PART" | "ACCESSORY"
  categoryName: string | null
  unit: string
  quantity: number
  reorderLevel: number
  price: number
  /** Owner only. */
  avgCost: number | null
  value: number | null
  low: boolean
  /** In stock, but nothing sold or used on a service in the last 60 days. */
  slowMoving: boolean
  lastSoldAt: string | null
}

export interface PartsStockReport {
  branchId: string
  branches: Array<{ id: string; name: string }>
  /** Catalogue bike models for the Model filter. */
  models: Array<{ id: string; name: string }>
  modelId: string
  isOwner: boolean
  rows: PartsStockReportRow[]
  totals: { items: number; quantity: number; valuation: number | null; low: number; slowMoving: number }
}

export async function getPartsStockReport(filters: { branchId?: string; type?: "SPARE_PART" | "ACCESSORY" | ""; modelId?: string } = {}): Promise<PartsStockReport> {
  const user = await requireAnyPermission("VIEW_REPORTS", "MANAGE_PARTS_STOCK", "MANAGE_PARTS_CATALOGUE")
  const owner = isOwner(user)
  const organizationId = user.organizationId
  const restricted = isBranchRestricted(user)
  const branches = await prisma.branch.findMany({ where: { organizationId, ...(restricted ? { id: user.branchId as string } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } })
  const branchId = restricted ? (user.branchId as string) : branches.some((b) => b.id === filters.branchId) ? (filters.branchId as string) : ""
  const type = filters.type === "SPARE_PART" || filters.type === "ACCESSORY" ? filters.type : undefined

  const models = (await prisma.vehicleModel.findMany({ where: { organizationId }, select: { id: true, brand: true, modelName: true }, orderBy: [{ brand: "asc" }, { modelName: "asc" }] })).map((m) => ({ id: m.id, name: `${m.brand} ${m.modelName}` }))
  const modelId = models.some((m) => m.id === filters.modelId) ? (filters.modelId as string) : ""
  const items = await prisma.sparePart.findMany({
    where: {
      organizationId,
      isActive: true,
      ...(type ? { type } : {}),
      // Parts that fit the model, plus universal ones.
      ...(modelId ? { AND: [{ OR: [{ compatibleModelIds: { has: modelId } }, { compatibleModelIds: { isEmpty: true }, compatibleModels: null }] }] } : {}),
    },
    select: { id: true, sku: true, name: true, type: true, unit: true, reorderLevel: true, price: true, avgCost: true, category: { select: { name: true } }, stocks: { select: { branchId: true, quantity: true } } },
    orderBy: { name: "asc" },
    take: 3000,
  })
  const since = new Date(Date.now() - SLOW_MOVING_DAYS * 86_400_000)
  const lastOut = await prisma.partStockMovement.groupBy({
    by: ["itemId"],
    where: { organizationId, type: { in: ["SALE_OUT", "SERVICE_USE"] }, ...(branchId ? { branchId } : {}) },
    _max: { createdAt: true },
  })
  const lastById = new Map(lastOut.map((r) => [r.itemId, r._max.createdAt]))
  const allowed = new Set(branches.map((b) => b.id))

  const rows: PartsStockReportRow[] = items.map((i) => {
    const quantity = i.stocks.filter((s) => (branchId ? s.branchId === branchId : allowed.has(s.branchId))).reduce((a, s) => a + s.quantity, 0)
    const last = lastById.get(i.id) ?? null
    return {
      itemId: i.id,
      sku: i.sku,
      name: i.name,
      type: i.type,
      categoryName: i.category?.name ?? null,
      unit: i.unit,
      quantity,
      reorderLevel: i.reorderLevel,
      price: i.price,
      avgCost: owner ? i.avgCost : null,
      value: owner ? round2(quantity * i.avgCost) : null,
      low: i.reorderLevel > 0 && quantity <= i.reorderLevel,
      slowMoving: quantity > 0 && (!last || last < since),
      lastSoldAt: last ? last.toISOString() : null,
    }
  })
  return {
    branchId,
    branches,
    models,
    modelId,
    isOwner: owner,
    rows,
    totals: {
      items: rows.length,
      quantity: rows.reduce((a, r) => a + r.quantity, 0),
      valuation: owner ? round2(rows.reduce((a, r) => a + (r.value ?? 0), 0)) : null,
      low: rows.filter((r) => r.low).length,
      slowMoving: rows.filter((r) => r.slowMoving).length,
    },
  }
}

export interface ItemMovementRow {
  id: string
  createdAt: string
  branchName: string
  type: string
  quantity: number
  balanceAfter: number
  reason: string | null
  userName: string
}

/** Stock movement history of one item (newest first). */
export async function getItemMovementHistory(itemId: string): Promise<ItemMovementRow[]> {
  const user = await requireAnyPermission("VIEW_REPORTS", "MANAGE_PARTS_STOCK", "MANAGE_PARTS_CATALOGUE")
  const rows = await prisma.partStockMovement.findMany({
    where: { organizationId: user.organizationId, itemId, ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : {}) },
    include: { branch: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  })
  return rows.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), branchName: r.branch.name, type: r.type, quantity: r.quantity, balanceAfter: r.balanceAfter, reason: r.reason, userName: r.createdByName }))
}

// ---------------------------------------------------------------------------------------------
// Parts-only sales list (the screen beside Sales History)
// ---------------------------------------------------------------------------------------------

export interface PartsSaleListRow {
  id: string
  invoiceNumber: string
  saleDate: string
  customerName: string
  branchName: string
  soldByName: string
  paymentMethod: string
  itemsSummary: string
  totalAmount: number
  status: string
}

export async function getPartsSalesList(filters: ReportFilters = {}): Promise<{ from: string; to: string; rows: PartsSaleListRow[]; total: number }> {
  const user = await requireAnyPermission("CREATE_SALE")
  const range = colomboRangeFromKeys(filters.from, filters.to)
  const sales = await prisma.partsSale.findMany({
    where: { organizationId: user.organizationId, saleDate: { gte: range.start, lte: range.end }, ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : {}) },
    include: { branch: { select: { name: true } }, lines: { select: { sku: true, itemName: true, quantity: true } } },
    orderBy: { saleDate: "desc" },
    take: 500,
  })
  const rows = sales.map((s) => ({
    id: s.id,
    invoiceNumber: s.invoiceNumber,
    saleDate: s.saleDate.toISOString(),
    customerName: s.customerName,
    branchName: s.branch.name,
    soldByName: s.soldByName,
    paymentMethod: s.paymentMethod,
    itemsSummary: s.lines.map((l) => `${l.quantity} x ${l.itemName}`).join(", "),
    totalAmount: s.totalAmount,
    status: s.status,
  }))
  return { from: range.from, to: range.to, rows, total: round2(rows.filter((r) => r.status !== CANCELLED_SALE_STATUS).reduce((a, r) => a + r.totalAmount, 0)) }
}

// ---------------------------------------------------------------------------------------------
// Owner dashboard cards
// ---------------------------------------------------------------------------------------------

export interface PartsDashboardStats {
  todayTotal: number
  todayInvoices: number
  monthProfit: number
  monthSparePartsProfit: number
  monthAccessoriesProfit: number
  serviceLabour: number
  serviceTotal: number
  serviceJobs: number
}

/** Owner only (null for everyone else, and null when anything fails: a card must never take the dashboard down). */
export async function getPartsDashboardStats(): Promise<PartsDashboardStats | null> {
  try {
    const user = await requireUser()
    // Owner only: skip the query for everyone else instead of throwing and logging a PermissionError.
    if (!isOwner(user)) return null
    const organizationId = user.organizationId
    const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })
    const today = colomboRangeFromKeys(todayKey, todayKey)
    const month = colomboRangeFromKeys(`${todayKey.slice(0, 8)}01`, todayKey)
    const [todayLines, monthLines, serviceRows] = await Promise.all([
      loadSoldLines(prisma, organizationId, { start: today.start, end: today.end }),
      loadSoldLines(prisma, organizationId, { start: month.start, end: month.end }),
      loadServiceIncome(prisma, organizationId, { start: month.start, end: month.end }, null),
    ])
    const profitOf = (type: "SPARE_PART" | "ACCESSORY") => round2(monthLines.filter((l) => l.itemType === type).reduce((s, l) => s + splitLine(l).margin, 0))
    const service = totalServiceIncome(serviceRows)
    const monthSparePartsProfit = profitOf("SPARE_PART")
    const monthAccessoriesProfit = profitOf("ACCESSORY")
    return {
      todayTotal: round2(todayLines.reduce((s, l) => s + l.lineTotal, 0)),
      todayInvoices: new Set(todayLines.map((l) => l.saleId ?? l.partsSaleId)).size,
      monthProfit: round2(monthSparePartsProfit + monthAccessoriesProfit),
      monthSparePartsProfit,
      monthAccessoriesProfit,
      serviceLabour: service.labour,
      serviceTotal: service.total,
      serviceJobs: service.jobs,
    }
  } catch (error) {
    console.error("getPartsDashboardStats error:", error)
    return null
  }
}
