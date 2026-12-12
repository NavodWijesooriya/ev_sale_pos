"use server"

/**
 * Sales by model report. Needs the Reports permission (the same one the other reports use); a user tied to one branch
 * only ever sees that branch. Cancelled sales are left out. Revenue is the bike price only: no RMV, warranty, parts or
 * any commission. Everything is grouped in SQL (one query per figure, no per-model queries).
 */

import { Prisma } from "@prisma/client"
import { requirePermission } from "@/lib/authorize"
import { allLimited } from "@/lib/db-concurrency"
import { colomboDateKey, colomboDayRange, parseDateKey } from "@/lib/dates"
import { isBranchRestricted } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import {
  PAYMENT_FILTERS,
  type ModelDrilldownData,
  type ModelMonthlyData,
  type ModelSalesFilters,
  type ModelSalesReportData,
  type ModelSalesRow,
  type PaymentFilter,
} from "@/lib/model-sales"

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const DRILLDOWN_LIMIT = 1000

/** The same rule as isFinanceSale(): "FINANCE", or an older sale paid by Leasing / Finance. */
const FINANCE_SQL = Prisma.sql`(s."paymentType" = 'FINANCE' OR s."paymentMethod" IN ('Leasing', 'Finance'))`

interface Resolved {
  organizationId: string
  filters: ModelSalesFilters
  start: Date
  end: Date
  branchSql: Prisma.Sql
  paymentSql: Prisma.Sql
  branches: Array<{ id: string; name: string }>
  canPickBranch: boolean
}

async function resolve(input: Partial<ModelSalesFilters> | undefined): Promise<Resolved> {
  const user = await requirePermission("VIEW_REPORTS")
  const organizationId = user.organizationId
  const todayKey = colomboDateKey(new Date())
  const monthStart = `${todayKey.slice(0, 8)}01`
  let from = input?.from && parseDateKey(input.from) ? input.from : monthStart
  let to = input?.to && parseDateKey(input.to) ? input.to : todayKey
  if (from > to) [from, to] = [to, from]
  const f = parseDateKey(from)!
  const t = parseDateKey(to)!

  const branches = await prisma.branch.findMany({
    where: { organizationId, ...(isBranchRestricted(user) ? { id: user.branchId as string } : {}) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  })
  const canPickBranch = !isBranchRestricted(user)
  const branchId = canPickBranch ? (branches.some((b) => b.id === input?.branchId) ? (input?.branchId as string) : "") : (user.branchId as string)
  const payment: PaymentFilter = PAYMENT_FILTERS.includes(input?.payment as PaymentFilter) ? (input?.payment as PaymentFilter) : "all"

  return {
    organizationId,
    filters: { from, to, branchId, payment },
    start: colomboDayRange(f.year, f.month, f.day).start,
    end: colomboDayRange(t.year, t.month, t.day).end,
    branchSql: branchId ? Prisma.sql`AND s."branchId" = ${branchId}` : Prisma.empty,
    paymentSql: payment === "finance" ? Prisma.sql`AND ${FINANCE_SQL}` : payment === "cash" ? Prisma.sql`AND NOT ${FINANCE_SQL}` : Prisma.empty,
    branches,
    canPickBranch,
  }
}

export async function getModelSalesReport(input?: Partial<ModelSalesFilters>): Promise<ModelSalesReportData> {
  const r = await resolve(input)
  const stockBranch = r.filters.branchId ? { branchId: r.filters.branchId } : {}

  const [models, sold, stock] = await allLimited([
    () => prisma.vehicleModel.findMany({
      where: { organizationId: r.organizationId },
      select: { id: true, brand: true, modelName: true },
    }),
    () => prisma.$queryRaw<Array<{ modelId: string; units: number; finance: number; revenue: number }>>`
      SELECT v."vehicleModelId" AS "modelId",
             COUNT(*)::int AS "units",
             (COUNT(*) FILTER (WHERE ${FINANCE_SQL}))::int AS "finance",
             COALESCE(SUM(si."price"), 0)::float8 AS "revenue"
      FROM "Sale" s
      JOIN "Vehicle" v ON v."id" = s."vehicleId"
      LEFT JOIN "SaleItem" si ON si."saleId" = s."id" AND si."vehicleId" = s."vehicleId"
      WHERE s."organizationId" = ${r.organizationId}
        AND s."status" <> 'CANCELLED'
        AND s."saleDate" >= ${r.start} AND s."saleDate" <= ${r.end}
        ${r.branchSql} ${r.paymentSql}
      GROUP BY v."vehicleModelId"`,
    () => prisma.vehicle.groupBy({
      by: ["vehicleModelId"],
      where: { organizationId: r.organizationId, status: "AVAILABLE", ...stockBranch },
      _count: { _all: true },
    }),
  ])

  const soldBy = new Map(sold.map((s) => [s.modelId, s]))
  const stockBy = new Map(stock.map((s) => [s.vehicleModelId, s._count._all]))
  const totalUnits = sold.reduce((sum, s) => sum + s.units, 0)

  const rows: ModelSalesRow[] = models
    .map((model) => {
      const s = soldBy.get(model.id)
      const units = s?.units ?? 0
      const financeUnits = s?.finance ?? 0
      const revenue = round2(s?.revenue ?? 0)
      return {
        modelId: model.id,
        modelName: `${model.brand} ${model.modelName}`.trim(),
        units,
        cashUnits: units - financeUnits,
        financeUnits,
        revenue,
        averagePrice: units > 0 ? round2(revenue / units) : 0,
        stock: stockBy.get(model.id) ?? 0,
        sharePercent: totalUnits > 0 ? round2((units / totalUnits) * 100) : 0,
      }
    })
    // Models that never sold in the period and have no stock are noise: keep them only when there is something to show.
    .filter((row) => row.units > 0 || row.stock > 0)
    .sort((a, b) => b.units - a.units || b.stock - a.stock || a.modelName.localeCompare(b.modelName))

  const units = rows.reduce((sum, row) => sum + row.units, 0)
  const revenue = round2(rows.reduce((sum, row) => sum + row.revenue, 0))
  return {
    filters: r.filters,
    branches: r.branches,
    canPickBranch: r.canPickBranch,
    rows,
    totals: {
      units,
      cashUnits: rows.reduce((sum, row) => sum + row.cashUnits, 0),
      financeUnits: rows.reduce((sum, row) => sum + row.financeUnits, 0),
      revenue,
      averagePrice: units > 0 ? round2(revenue / units) : 0,
      stock: rows.reduce((sum, row) => sum + row.stock, 0),
    },
  }
}

export async function getModelSalesDrilldown(modelId: string, input?: Partial<ModelSalesFilters>): Promise<ModelDrilldownData> {
  const r = await resolve(input)
  const model = await prisma.vehicleModel.findFirst({
    where: { id: String(modelId), organizationId: r.organizationId },
    select: { id: true, brand: true, modelName: true },
  })
  if (!model) throw new Error("Model not found.")

  const [colours, sales] = await allLimited([
    () => prisma.$queryRaw<Array<{ colour: string | null; units: number }>>`
      SELECT v."color" AS "colour", COUNT(*)::int AS "units"
      FROM "Sale" s
      JOIN "Vehicle" v ON v."id" = s."vehicleId"
      WHERE s."organizationId" = ${r.organizationId}
        AND v."vehicleModelId" = ${model.id}
        AND s."status" <> 'CANCELLED'
        AND s."saleDate" >= ${r.start} AND s."saleDate" <= ${r.end}
        ${r.branchSql} ${r.paymentSql}
      GROUP BY v."color"
      ORDER BY COUNT(*) DESC`,
    () => prisma.$queryRaw<Array<{
      id: string
      saleDate: Date
      invoiceNumber: string
      customerName: string | null
      chassisNumber: string
      colour: string | null
      branchName: string | null
      isFinance: boolean
    }>>`
      SELECT s."id", s."saleDate", s."invoiceNumber", c."name" AS "customerName", v."chassisNumber",
             v."color" AS "colour", b."name" AS "branchName", ${FINANCE_SQL} AS "isFinance"
      FROM "Sale" s
      JOIN "Vehicle" v ON v."id" = s."vehicleId"
      LEFT JOIN "Customer" c ON c."id" = s."customerId"
      LEFT JOIN "Branch" b ON b."id" = s."branchId"
      WHERE s."organizationId" = ${r.organizationId}
        AND v."vehicleModelId" = ${model.id}
        AND s."status" <> 'CANCELLED'
        AND s."saleDate" >= ${r.start} AND s."saleDate" <= ${r.end}
        ${r.branchSql} ${r.paymentSql}
      ORDER BY s."saleDate" DESC
      LIMIT ${DRILLDOWN_LIMIT + 1}`,
  ])

  return {
    modelId: model.id,
    modelName: `${model.brand} ${model.modelName}`.trim(),
    colours: colours.map((c) => ({ colour: c.colour?.trim() || "Not recorded", units: c.units })),
    sales: sales.slice(0, DRILLDOWN_LIMIT).map((s) => ({
      saleId: s.id,
      saleDate: s.saleDate.toISOString(),
      invoiceNumber: s.invoiceNumber,
      customerName: s.customerName ?? "-",
      chassisNumber: s.chassisNumber,
      colour: s.colour?.trim() || "Not recorded",
      branchName: s.branchName ?? "-",
      paymentType: s.isFinance ? "Finance" : "Cash",
    })),
    truncated: sales.length > DRILLDOWN_LIMIT,
  }
}

/** Units sold per model for the last 12 months (branch and payment filters apply; the date range does not). */
export async function getModelSalesMonthly(input?: Partial<ModelSalesFilters>): Promise<ModelMonthlyData> {
  const r = await resolve(input)
  const todayKey = colomboDateKey(new Date())
  const [ty, tm] = todayKey.split("-").map(Number)
  const months: Array<{ key: string; label: string }> = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(ty, tm - 1 - i, 1))
    months.push({
      key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }),
    })
  }
  const first = parseDateKey(`${months[0].key}-01`)!
  const windowStart = colomboDayRange(first.year, first.month, 1).start

  const [models, grouped] = await allLimited([
    () => prisma.vehicleModel.findMany({ where: { organizationId: r.organizationId }, select: { id: true, brand: true, modelName: true } }),
    () => prisma.$queryRaw<Array<{ modelId: string; month: string; units: number }>>`
      SELECT v."vehicleModelId" AS "modelId",
             to_char(s."saleDate" AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS "month",
             COUNT(*)::int AS "units"
      FROM "Sale" s
      JOIN "Vehicle" v ON v."id" = s."vehicleId"
      WHERE s."organizationId" = ${r.organizationId}
        AND s."status" <> 'CANCELLED'
        AND s."saleDate" >= ${windowStart}
        ${r.branchSql} ${r.paymentSql}
      GROUP BY v."vehicleModelId", "month"`,
  ])

  const index = new Map(months.map((m, i) => [m.key, i]))
  const names = new Map(models.map((m) => [m.id, `${m.brand} ${m.modelName}`.trim()]))
  const byModel = new Map<string, number[]>()
  for (const row of grouped) {
    const i = index.get(row.month)
    if (i === undefined) continue
    const units = byModel.get(row.modelId) ?? new Array<number>(months.length).fill(0)
    units[i] += row.units
    byModel.set(row.modelId, units)
  }
  const series = [...byModel.entries()]
    .map(([modelId, units]) => ({ modelId, modelName: names.get(modelId) ?? "Unknown model", units }))
    .sort((a, b) => b.units.reduce((x, y) => x + y, 0) - a.units.reduce((x, y) => x + y, 0))
  return { months, series }
}
