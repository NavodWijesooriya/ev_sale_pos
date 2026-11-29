import type { Prisma } from "@prisma/client"
import { colomboDayRange, colomboMonthKey, parseDateKey } from "@/lib/dates"
import { DO_STAGE_SHORT, effectiveDoStage } from "@/lib/documents"
import { branchFilter, hasPermission, isOwner, type PermissionSubject } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { activeSale, CANCELLED_SALE_STATUS } from "@/lib/sale-status"
import { computeSupplierCommission, DEFAULT_SUPPLIER_SLABS, type CommissionSlab } from "@/lib/supplier-commission"
import {
  deriveBikePayStatus,
  round2,
  statusMatches,
  type BikePaymentLine,
  type SupplierBikeFilters,
  type SupplierBikeOverview,
  type SupplierBikeRow,
  type SupplierBikeSummary,
  type SupplierBikeTotals,
} from "@/lib/supplier-bike-payments"

type Client = Prisma.TransactionClient | typeof prisma

export async function loadDefaultRmvCharge(client: Client, organizationId: string): Promise<number> {
  const settings = await client.commissionSettings.findUnique({
    where: { organizationId },
    select: { supplierRmvCharge: true },
  })
  return settings?.supplierRmvCharge ?? 0
}

/**
 * Creates the payable row for every bike received on a GRN that has none yet (new GRNs, and any bike that pre-dates
 * the feature). Unit price = the GRN line cost (or the bike's recorded purchase price), RMV = the organization default.
 */
export async function ensureBikePayables(client: Client, organizationId: string) {
  const missing = await client.gRNItem.findMany({
    where: { grn: { organizationId }, vehicle: { supplierPayable: null } },
    select: {
      grnId: true,
      vehicleId: true,
      unitPrice: true,
      grn: { select: { supplierId: true } },
      vehicle: { select: { purchasePrice: true } },
    },
  })
  if (missing.length === 0) return 0
  const rmvCharge = await loadDefaultRmvCharge(client, organizationId)
  const seen = new Set<string>()
  const data: Prisma.SupplierBikePayableCreateManyInput[] = []
  for (const item of missing) {
    if (seen.has(item.vehicleId)) continue
    seen.add(item.vehicleId)
    data.push({
      organizationId,
      grnId: item.grnId,
      vehicleId: item.vehicleId,
      supplierId: item.grn.supplierId,
      unitPrice: item.unitPrice > 0 ? item.unitPrice : item.vehicle.purchasePrice,
      rmvCharge,
    })
  }
  const result = await client.supplierBikePayable.createMany({ data, skipDuplicates: true })
  return result.count
}

function dayStart(key: string | undefined) {
  const parts = parseDateKey(key)
  return parts ? colomboDayRange(parts.year, parts.month, parts.day).start : null
}
function dayEnd(key: string | undefined) {
  const parts = parseDateKey(key)
  return parts ? colomboDayRange(parts.year, parts.month, parts.day).end : null
}

/**
 * Supplier commission per bike sold, by (supplier, sale month): the per-unit amount the supplier target slabs give for
 * that month (the snapshot when the month is closed). OWNER ONLY, so callers must check before using it.
 */
async function commissionPerUnit(client: Client, organizationId: string, pairs: Array<{ supplierId: string; month: string }>) {
  const result = new Map<string, number>()
  if (pairs.length === 0) return result
  const months = Array.from(new Set(pairs.map((p) => p.month)))

  const [closed, targets, slabRows] = await Promise.all([
    client.supplierCommissionMonth.findMany({
      where: { organizationId, month: { in: months } },
      include: { lines: true },
    }),
    client.supplierMonthlyTarget.findMany({ where: { organizationId, month: { in: months } } }),
    client.supplierCommissionSlab.findMany({ where: { organizationId }, orderBy: { fromPercent: "asc" } }),
  ])
  const liveSlabs: CommissionSlab[] = slabRows.length
    ? slabRows.map((s) => ({ fromPercent: s.fromPercent, amountPerUnit: s.amountPerUnit }))
    : DEFAULT_SUPPLIER_SLABS
  const closedByMonth = new Map(closed.map((m) => [m.month, m]))

  await Promise.all(months.map(async (month) => {
    const closedMonth = closedByMonth.get(month)
    const supplierIds = pairs.filter((p) => p.month === month).map((p) => p.supplierId)
    if (closedMonth) {
      for (const supplierId of supplierIds) {
        const line = closedMonth.lines.find((l) => l.supplierId === supplierId)
        result.set(`${supplierId}|${month}`, line?.amountPerUnit ?? 0)
      }
      return
    }
    const [year, mon] = month.split("-").map(Number)
    const first = colomboDayRange(year, mon - 1, 1).start
    const last = colomboDayRange(year, mon, 0).end
    // Same count the monthly commission report uses: completed sales of bikes whose GRN came from the supplier.
    const items = await client.saleItem.findMany({
      where: { sale: { organizationId, status: "Completed", saleDate: { gte: first, lte: last } } },
      select: { vehicle: { select: { grn: { select: { supplierId: true } } } } },
    })
    const units = new Map<string, number>()
    for (const item of items) {
      const id = item.vehicle.grn?.supplierId
      if (id) units.set(id, (units.get(id) ?? 0) + 1)
    }
    for (const supplierId of supplierIds) {
      const target = targets.find((t) => t.supplierId === supplierId && t.month === month)?.targetUnits ?? 0
      result.set(`${supplierId}|${month}`, computeSupplierCommission(liveSlabs, units.get(supplierId) ?? 0, target).amountPerUnit)
    }
  }))
  return result
}

export function canSeeDoAmountFor(user: PermissionSubject) {
  return hasPermission(user, "MANAGE_DOCUMENTS") || hasPermission(user, "MANAGE_FINANCE_RECEIVABLES")
}

/** Loads (and filters) the per-bike supplier payment rows for one organization. Branch-restricted users see their branch only. */
export async function loadSupplierBikeOverview(
  user: PermissionSubject & { organizationId: string },
  filters: SupplierBikeFilters,
): Promise<SupplierBikeOverview> {
  const organizationId = user.organizationId
  await ensureBikePayables(prisma, organizationId)

  const search = filters.search?.trim()
  const grnFrom = dayStart(filters.grnFrom)
  const grnTo = dayEnd(filters.grnTo)

  const [payables, suppliers, defaultRmvCharge] = await Promise.all([
    prisma.supplierBikePayable.findMany({
      where: {
        organizationId,
        ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
        grn: {
          ...branchFilter(user),
          ...(grnFrom || grnTo ? { date: { ...(grnFrom ? { gte: grnFrom } : {}), ...(grnTo ? { lte: grnTo } : {}) } } : {}),
        },
        ...(search
          ? {
              vehicle: {
                OR: [
                  { chassisNumber: { contains: search, mode: "insensitive" } },
                  { motorNumber: { contains: search, mode: "insensitive" } },
                  { unitGrnNumber: { contains: search, mode: "insensitive" } },
                ],
              },
            }
          : {}),
      },
      include: {
        supplier: { select: { name: true } },
        grn: { select: { grnNumber: true, date: true } },
        vehicle: {
          select: {
            chassisNumber: true,
            motorNumber: true,
            vehicleModel: { select: { brand: true, modelName: true } },
          },
        },
        payments: { orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }] },
      },
      orderBy: [{ grn: { date: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.supplier.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    loadDefaultRmvCharge(prisma, organizationId),
  ])

  const vehicleIds = payables.map((p) => p.vehicleId)
  // One query for every sale of these bikes: the latest non-cancelled one is "the sale"; a cancelled one only raises a flag.
  const allSales = vehicleIds.length
    ? await prisma.sale.findMany({
        where: { organizationId, vehicleId: { in: vehicleIds } },
        select: {
          vehicleId: true,
          invoiceNumber: true,
          saleDate: true,
          status: true,
          paymentType: true,
          deliveryOrder: { select: { status: true, doAmount: true } },
          financeDetail: { select: { status: true } },
        },
        orderBy: { saleDate: "desc" },
      })
    : []
  const saleByVehicle = new Map<string, (typeof allSales)[number]>()
  const hadCancelled = new Set<string>()
  for (const sale of allSales) {
    if (sale.status === CANCELLED_SALE_STATUS) hadCancelled.add(sale.vehicleId)
    else if (!saleByVehicle.has(sale.vehicleId)) saleByVehicle.set(sale.vehicleId, sale)
  }

  const showCommission = isOwner(user)
  const showDo = canSeeDoAmountFor(user)
  const now = new Date()

  const commissionPairs: Array<{ supplierId: string; month: string }> = []
  if (showCommission) {
    for (const payable of payables) {
      const sale = saleByVehicle.get(payable.vehicleId)
      if (sale && payable.supplierId) commissionPairs.push({ supplierId: payable.supplierId, month: colomboMonthKey(sale.saleDate) })
    }
  }
  const perUnit = showCommission ? await commissionPerUnit(prisma, organizationId, commissionPairs) : new Map<string, number>()

  const saleFrom = dayStart(filters.saleFrom)
  const saleTo = dayEnd(filters.saleTo)

  const rows: SupplierBikeRow[] = []
  for (const payable of payables) {
    const sale = saleByVehicle.get(payable.vehicleId) ?? null
    const sold = sale !== null
    if (filters.stock === "SOLD" && !sold) continue
    if (filters.stock === "IN_STOCK" && sold) continue
    if (saleFrom || saleTo) {
      if (!sale) continue
      if (saleFrom && sale.saleDate < saleFrom) continue
      if (saleTo && sale.saleDate > saleTo) continue
    }

    const lines: BikePaymentLine[] = payable.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      method: p.method,
      paymentDate: p.paymentDate.toISOString(),
      referenceNo: p.referenceNo,
      note: p.note,
      status: p.status,
      wasAdvance: p.wasAdvance,
      wasOverpay: p.wasOverpay,
      createdByName: p.createdByName,
      createdAt: p.createdAt.toISOString(),
      voidedAt: p.voidedAt?.toISOString() ?? null,
      voidedByName: p.voidedByName,
      voidReason: p.voidReason,
      editReason: p.editReason,
      batchId: p.batchId,
    }))
    const paid = round2(lines.filter((l) => l.status === "ACTIVE").reduce((sum, l) => sum + l.amount, 0))
    const total = round2(payable.unitPrice + payable.rmvCharge)
    const status = deriveBikePayStatus({ sold, total, paid })
    if (!statusMatches(filters.status ?? "OUTSTANDING", status)) continue

    const doRecord = sale?.deliveryOrder ?? null
    const doStage = sale && sale.paymentType === "FINANCE" ? effectiveDoStage(doRecord?.status, sale.financeDetail?.status === "Received") : null

    rows.push({
      payableId: payable.id,
      version: payable.version,
      supplierId: payable.supplierId,
      supplierName: payable.supplier?.name ?? null,
      grnId: payable.grnId,
      grnNumber: payable.grn.grnNumber,
      grnDate: payable.grn.date.toISOString(),
      vehicleId: payable.vehicleId,
      modelName: `${payable.vehicle.vehicleModel.brand} ${payable.vehicle.vehicleModel.modelName}`,
      chassisNumber: payable.vehicle.chassisNumber,
      engineNumber: payable.vehicle.motorNumber,
      unitPrice: payable.unitPrice,
      rmvCharge: payable.rmvCharge,
      total,
      paid,
      balance: round2(total - paid),
      doAmount: showDo && doRecord?.doAmount != null ? doRecord.doAmount : null,
      doStatus: doStage ? DO_STAGE_SHORT[doStage] : null,
      commission:
        showCommission && sale && payable.supplierId
          ? (perUnit.get(`${payable.supplierId}|${colomboMonthKey(sale.saleDate)}`) ?? 0)
          : null,
      sale: sale ? { invoiceNumber: sale.invoiceNumber, saleDate: sale.saleDate.toISOString() } : null,
      daysSinceSale: sale ? Math.max(0, Math.floor((now.getTime() - sale.saleDate.getTime()) / 86_400_000)) : null,
      status,
      advancePaid: sold ? 0 : paid,
      reviewNote:
        !sold && paid > 0.005 && hadCancelled.has(payable.vehicleId)
          ? "The sale of this bike was cancelled. Payments made to the supplier are kept: please review them."
          : null,
      payments: lines,
    })
  }

  const month = colomboMonthKey(now)
  const summary: SupplierBikeSummary = { dueNow: 0, dueNowCount: 0, notYetDue: 0, notYetDueCount: 0, paidThisMonth: 0, totalBalance: 0 }
  const totalsBySupplier = new Map<string, SupplierBikeTotals>()
  for (const row of rows) {
    const sold = row.sale !== null
    if (sold && row.balance > 0.005) {
      summary.dueNow += row.balance
      summary.dueNowCount += 1
    }
    if (!sold) {
      summary.notYetDue += row.total
      summary.notYetDueCount += 1
    }
    for (const line of row.payments) {
      if (line.status === "ACTIVE" && colomboMonthKey(new Date(line.paymentDate)) === month) summary.paidThisMonth += line.amount
    }
    summary.totalBalance += row.balance

    const key = row.supplierId ?? "none"
    const entry =
      totalsBySupplier.get(key) ??
      { supplierId: row.supplierId, supplierName: row.supplierName ?? "No supplier set", bikes: 0, bikesSold: 0, due: 0, paid: 0, balance: 0 }
    entry.bikes += 1
    if (sold) {
      entry.bikesSold += 1
      if (row.balance > 0.005) entry.due += row.balance
    }
    entry.paid += row.paid
    entry.balance += row.balance
    totalsBySupplier.set(key, entry)
  }
  summary.dueNow = round2(summary.dueNow)
  summary.notYetDue = round2(summary.notYetDue)
  summary.paidThisMonth = round2(summary.paidThisMonth)
  summary.totalBalance = round2(summary.totalBalance)

  return {
    rows,
    summary,
    supplierTotals: Array.from(totalsBySupplier.values())
      .map((t) => ({ ...t, due: round2(t.due), paid: round2(t.paid), balance: round2(t.balance) }))
      .sort((a, b) => b.balance - a.balance),
    suppliers,
    defaultRmvCharge,
    canSeeCommission: showCommission,
    canSeeDoAmount: showDo,
    total: rows.length,
  }
}

/** Dashboard figure: what is due to suppliers now (sold bikes with a balance). A light query: no row detail. */
export async function loadSupplierDueSummary(user: PermissionSubject & { organizationId: string }) {
  const organizationId = user.organizationId
  await ensureBikePayables(prisma, organizationId)
  const payables = await prisma.supplierBikePayable.findMany({
    where: { organizationId, grn: branchFilter(user) },
    select: {
      vehicleId: true,
      unitPrice: true,
      rmvCharge: true,
      payments: { where: { status: "ACTIVE" }, select: { amount: true } },
    },
  })
  const sold = new Set(
    (
      await prisma.sale.findMany({
        where: { organizationId, ...activeSale, vehicleId: { in: payables.map((p) => p.vehicleId) } },
        select: { vehicleId: true },
      })
    ).map((s) => s.vehicleId),
  )
  let dueNow = 0
  let count = 0
  for (const p of payables) {
    if (!sold.has(p.vehicleId)) continue
    const balance = round2(p.unitPrice + p.rmvCharge - p.payments.reduce((sum, x) => sum + x.amount, 0))
    if (balance > 0.005) {
      dueNow += balance
      count += 1
    }
  }
  return { dueNow: round2(dueNow), count }
}
