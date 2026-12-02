import type { Prisma } from "@prisma/client"
import { colomboDayRange, parseDateKey } from "@/lib/dates"
import { CANCELLED_SALE_STATUS } from "@/lib/sale-status"
import { prisma } from "@/lib/prisma"

type Client = typeof prisma | Prisma.TransactionClient

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Inclusive Colombo-day range from two "YYYY-MM-DD" keys (defaults: first of this month .. today). */
export function colomboRangeFromKeys(from?: string, to?: string) {
  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })
  const fromKey = from && parseDateKey(from) ? from : `${todayKey.slice(0, 8)}01`
  const toKey = to && parseDateKey(to) ? to : todayKey
  const [a, b] = fromKey <= toKey ? [fromKey, toKey] : [toKey, fromKey]
  const f = parseDateKey(a)!
  const t = parseDateKey(b)!
  return { from: a, to: b, start: colomboDayRange(f.year, f.month, f.day).start, end: colomboDayRange(t.year, t.month, t.day).end }
}

/** Sold lines that still count: not on a cancelled bike sale and not on a cancelled parts sale. */
export const countedLineWhere: Prisma.PartSaleLineWhereInput = {
  OR: [{ sale: { status: { not: CANCELLED_SALE_STATUS } } }, { partsSale: { status: { not: CANCELLED_SALE_STATUS } } }],
}

export interface SoldLineFilters {
  start: Date
  end: Date
  branchId?: string
  type?: "SPARE_PART" | "ACCESSORY"
  categoryName?: string
  itemId?: string
}

export async function loadSoldLines(client: Client, organizationId: string, f: SoldLineFilters) {
  return client.partSaleLine.findMany({
    where: {
      organizationId,
      createdAt: { gte: f.start, lte: f.end },
      ...(f.branchId ? { branchId: f.branchId } : {}),
      ...(f.type ? { itemType: f.type } : {}),
      ...(f.categoryName ? { categoryName: f.categoryName } : {}),
      ...(f.itemId ? { itemId: f.itemId } : {}),
      AND: [countedLineWhere],
    },
    select: {
      id: true,
      createdAt: true,
      branchId: true,
      itemId: true,
      itemName: true,
      sku: true,
      itemType: true,
      categoryName: true,
      quantity: true,
      unitCost: true,
      unitPrice: true,
      discount: true,
      lineTotal: true,
      saleId: true,
      partsSaleId: true,
      sale: { select: { invoiceNumber: true, customer: { select: { name: true } } } },
      partsSale: { select: { invoiceNumber: true, customerName: true } },
      branch: { select: { name: true } },
      // Which GRN lot each unit came from (cancelled sales are already left out above).
      allocations: { where: { active: true }, select: { quantity: true, unitCost: true, soldValue: true, supplierId: true, commissionPercent: true, commissionBasis: true } },
    },
    orderBy: { createdAt: "desc" },
  })
}

export type SoldLine = Awaited<ReturnType<typeof loadSoldLines>>[number]

export interface LineSplit {
  /** Units bought from a supplier on the commission rule: sold at list = cost, so no sale margin. */
  commissionQty: number
  /** What those units sold for. */
  commissionValue: number
  /** Commission expected on this sale (supplier lots whose commission is on the SOLD value; PURCHASED lots earn on the GRN instead). */
  commission: number
  /** Revenue and cost of everything else (outside vendors, markup suppliers, stock with no GRN): the sale margin. */
  marginRevenue: number
  marginCost: number
  margin: number
}

/**
 * Splits a sold line in two: units from a commission supplier (income = the supplier commission) and the rest (income = price - cost).
 * Units with no lot left (stock that never came through a GRN) are costed at the line's average-cost snapshot.
 */
export function splitLine(line: Pick<SoldLine, "quantity" | "lineTotal" | "unitCost" | "allocations">): LineSplit {
  let commissionQty = 0
  let commissionValue = 0
  let commission = 0
  let otherQty = 0
  let otherCost = 0
  for (const a of line.allocations) {
    if (a.supplierId) {
      commissionQty += a.quantity
      commissionValue += a.soldValue
      if (a.commissionBasis === "SOLD") commission += (a.soldValue * (a.commissionPercent ?? 0)) / 100
    } else {
      otherQty += a.quantity
      otherCost += a.quantity * a.unitCost
    }
  }
  const unallocated = Math.max(0, line.quantity - commissionQty - otherQty)
  const marginCost = otherCost + unallocated * line.unitCost
  const marginRevenue = line.lineTotal - commissionValue
  return {
    commissionQty,
    commissionValue: round2(commissionValue),
    commission: round2(commission),
    marginRevenue: round2(marginRevenue),
    marginCost: round2(marginCost),
    margin: round2(marginRevenue - marginCost),
  }
}

export interface PartsTotals {
  quantity: number
  revenue: number
  /** Cost of the units that earn a sale margin (not the commission supplier's). */
  cost: number
  /** Sale margin: vendor parts only. */
  profit: number
  /** Revenue those margin units sold for (the denominator of the margin %). */
  marginRevenue: number
  /** Supplier commission expected on the parts sold. */
  commission: number
}

export const emptyTotals = (): PartsTotals => ({ quantity: 0, revenue: 0, cost: 0, profit: 0, marginRevenue: 0, commission: 0 })

export function addLine(totals: PartsTotals, line: Pick<SoldLine, "quantity" | "lineTotal" | "unitCost" | "allocations">) {
  const s = splitLine(line)
  totals.quantity += line.quantity
  totals.revenue = round2(totals.revenue + line.lineTotal)
  totals.cost = round2(totals.cost + s.marginCost)
  totals.marginRevenue = round2(totals.marginRevenue + s.marginRevenue)
  totals.profit = round2(totals.profit + s.margin)
  totals.commission = round2(totals.commission + s.commission)
}

/** Parts & accessories sold in a period, for the daily / monthly sales reports and the dashboard. */
export interface PartsSalesSummary {
  total: number
  sparePartsTotal: number
  accessoriesTotal: number
  /** Money taken from customers for parts: parts-only sales in full, plus the part of a bike sale's parts they pay themselves. */
  collected: number
  invoices: number
  /** Profit (owner only, else null). */
  profit: number | null
}

export async function summarizePartsSales(
  client: Client,
  organizationId: string,
  range: { start: Date; end: Date },
  options: { branchId?: string | null; includeProfit?: boolean } = {},
): Promise<PartsSalesSummary> {
  const lines = await loadSoldLines(client, organizationId, { start: range.start, end: range.end, branchId: options.branchId ?? undefined })
  let sparePartsTotal = 0
  let accessoriesTotal = 0
  let profit = 0
  const invoices = new Set<string>()
  for (const l of lines) {
    if (l.itemType === "SPARE_PART") sparePartsTotal += l.lineTotal
    else accessoriesTotal += l.lineTotal
    profit += splitLine(l).margin
    invoices.add(l.saleId ?? l.partsSaleId ?? l.id)
  }
  const [partsOnly, bikeSales] = await Promise.all([
    client.partsSale.aggregate({
      where: { organizationId, status: { not: CANCELLED_SALE_STATUS }, saleDate: { gte: range.start, lte: range.end }, ...(options.branchId ? { branchId: options.branchId } : {}) },
      _sum: { totalAmount: true },
    }),
    client.sale.aggregate({
      where: { organizationId, status: { not: CANCELLED_SALE_STATUS }, saleDate: { gte: range.start, lte: range.end }, partsTotal: { gt: 0 }, ...(options.branchId ? { branchId: options.branchId } : {}) },
      _sum: { partsTotal: true },
    }),
  ])
  const collected = (partsOnly._sum.totalAmount ?? 0) + (bikeSales._sum.partsTotal ?? 0)
  return {
    total: round2(sparePartsTotal + accessoriesTotal),
    sparePartsTotal: round2(sparePartsTotal),
    accessoriesTotal: round2(accessoriesTotal),
    collected: round2(collected),
    invoices: invoices.size,
    profit: options.includeProfit ? round2(profit) : null,
  }
}

export interface ServiceIncomeTotals {
  jobs: number
  labour: number
  partsIncome: number
  partsCost: number
  partsProfit: number
  total: number
}

export const emptyServiceTotals = (): ServiceIncomeTotals => ({ jobs: 0, labour: 0, partsIncome: 0, partsCost: 0, partsProfit: 0, total: 0 })

/** Completed service jobs in a period: labour income, parts income (what the customer paid), and parts cost. */
export async function loadServiceIncome(client: Client, organizationId: string, range: { start: Date; end: Date }, branchId?: string | null) {
  const records = await client.serviceRecord.findMany({
    where: {
      organizationId,
      status: "COMPLETED",
      serviceDate: { gte: range.start, lte: range.end },
      ...(branchId ? { branchId } : {}),
      serviceJob: { is: { status: "COMPLETED" } },
    },
    select: {
      id: true,
      serviceDate: true,
      serviceType: true,
      totalCost: true,
      branchId: true,
      branch: { select: { name: true } },
      customer: { select: { name: true } },
      vehicle: { select: { chassisNumber: true } },
      serviceJob: {
        select: {
          totalCost: true,
          parts: { select: { quantity: true, unitPrice: true, unitCost: true, totalPrice: true, sparePart: { select: { avgCost: true } } } },
        },
      },
    },
    orderBy: { serviceDate: "desc" },
  })
  return records.map((r) => {
    const parts = r.serviceJob?.parts ?? []
    const total = r.serviceJob?.totalCost ?? r.totalCost
    const partsIncome = parts.reduce((s, p) => s + p.totalPrice, 0)
    // Jobs saved before the cost snapshot existed have unitCost 0: fall back to the item's current average cost.
    const partsCost = parts.reduce((s, p) => s + (p.unitCost > 0 ? p.unitCost : p.sparePart.avgCost) * p.quantity, 0)
    return {
      id: r.id,
      serviceDate: r.serviceDate,
      serviceType: r.serviceType,
      branchName: r.branch.name,
      customerName: r.customer.name,
      chassisNumber: r.vehicle.chassisNumber,
      labour: round2(Math.max(0, total - partsIncome)),
      partsIncome: round2(partsIncome),
      partsCost: round2(partsCost),
      total: round2(total),
    }
  })
}

export function totalServiceIncome(rows: Awaited<ReturnType<typeof loadServiceIncome>>): ServiceIncomeTotals {
  const t = emptyServiceTotals()
  for (const r of rows) {
    t.jobs += 1
    t.labour = round2(t.labour + r.labour)
    t.partsIncome = round2(t.partsIncome + r.partsIncome)
    t.partsCost = round2(t.partsCost + r.partsCost)
    t.total = round2(t.total + r.total)
  }
  t.partsProfit = round2(t.partsIncome - t.partsCost)
  return t
}
