import { Prisma } from "@prisma/client"
import { unstable_cache } from "next/cache"
import { createLimiter, type Limiter } from "@/lib/db-concurrency"
import { colomboDayRange, colomboMonthKey, parseDateKey } from "@/lib/dates"
import { DO_STAGE_SHORT, effectiveDoStage } from "@/lib/documents"
import { branchFilter, hasPermission, isOwner, type PermissionSubject } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { CANCELLED_SALE_STATUS } from "@/lib/sale-status"
import { computeSupplierCommission, DEFAULT_SUPPLIER_SLABS, type CommissionSlab } from "@/lib/supplier-commission"
import {
  OUTSTANDING_STATUSES,
  round2,
  type BikePayStatus,
  type BikePaymentLine,
  type StatusFilter,
  type SupplierBikeFilters,
  type SupplierBikeOverview,
  type SupplierBikeRow,
  type SupplierBikeSummary,
  type SupplierBikeTotals,
} from "@/lib/supplier-bike-payments"

type Client = Prisma.TransactionClient | typeof prisma

export const SUPPLIER_BIKE_PAGE_SIZE = 50
const EXPORT_LIMIT = 20000

interface Lookups {
  suppliers: Array<{ id: string; name: string }>
  models: Array<{ id: string; name: string }>
  defaultRmvCharge: number
}

/**
 * Supplier list, catalogue models and the default RMV charge in ONE query, cached per organization for a short time:
 * they rarely change, and every page load used to run three queries for them. (A new supplier or model can take up to
 * LOOKUP_REVALIDATE_SECONDS to show up in the dropdowns.)
 */
const LOOKUP_REVALIDATE_SECONDS = 30
function loadLookups(organizationId: string): Promise<Lookups> {
  return unstable_cache(
    async (): Promise<Lookups> => {
      const rows = await prisma.$queryRaw<Array<{ suppliers: Lookups["suppliers"]; models: Lookups["models"]; rmv: number | null }>>`
        SELECT
          (SELECT COALESCE(json_agg(json_build_object('id', x."id", 'name', x."name") ORDER BY x."name"), '[]'::json)
             FROM "Supplier" x WHERE x."organizationId" = ${organizationId}) AS "suppliers",
          (SELECT COALESCE(json_agg(json_build_object('id', m."id", 'name', m."brand" || ' ' || m."modelName") ORDER BY m."brand", m."modelName"), '[]'::json)
             FROM "VehicleModel" m WHERE m."organizationId" = ${organizationId}) AS "models",
          (SELECT cs."supplierRmvCharge" FROM "CommissionSettings" cs WHERE cs."organizationId" = ${organizationId}) AS "rmv"`
      const row = rows[0]
      return { suppliers: row?.suppliers ?? [], models: row?.models ?? [], defaultRmvCharge: row?.rmv ?? 0 }
    },
    ["supplier-bike-lookups", organizationId],
    { revalidate: LOOKUP_REVALIDATE_SECONDS },
  )()
}

export async function loadDefaultRmvCharge(client: Client, organizationId: string): Promise<number> {
  const settings = await client.commissionSettings.findUnique({
    where: { organizationId },
    select: { supplierRmvCharge: true },
  })
  return settings?.supplierRmvCharge ?? 0
}

/**
 * Creates the payable row for every bike received on a GRN that has none yet (a safety net: new GRNs create theirs, and
 * the migration backfilled the old ones). One statement, no rows travel to the server.
 * Unit price = the GRN line cost (or the bike's recorded purchase price), RMV = the organization default.
 */
export async function ensureBikePayables(client: Client, organizationId: string) {
  await client.$executeRaw`
    INSERT INTO "SupplierBikePayable" ("id", "organizationId", "vehicleId", "grnId", "supplierId", "unitPrice", "rmvCharge", "version", "updatedAt")
    SELECT gen_random_uuid()::text, g."organizationId", i."vehicleId", i."grnId", g."supplierId",
           CASE WHEN i."unitPrice" > 0 THEN i."unitPrice" ELSE v."purchasePrice" END,
           COALESCE((SELECT cs."supplierRmvCharge" FROM "CommissionSettings" cs WHERE cs."organizationId" = g."organizationId"), 0), 0, CURRENT_TIMESTAMP
    FROM (SELECT DISTINCT ON ("vehicleId") * FROM "GRNItem" ORDER BY "vehicleId", "id") i
    JOIN "GRN" g ON g."id" = i."grnId"
    JOIN "Vehicle" v ON v."id" = i."vehicleId"
    WHERE g."organizationId" = ${organizationId}
      AND NOT EXISTS (SELECT 1 FROM "SupplierBikePayable" p WHERE p."vehicleId" = i."vehicleId")
    ON CONFLICT ("vehicleId") DO NOTHING`
}

function dayStart(key: string | undefined) {
  const parts = parseDateKey(key)
  return parts ? colomboDayRange(parts.year, parts.month, parts.day).start : null
}
function dayEnd(key: string | undefined) {
  const parts = parseDateKey(key)
  return parts ? colomboDayRange(parts.year, parts.month, parts.day).end : null
}

interface CommissionData {
  closed: Map<string, Map<string, number>> // month -> supplierId -> amount per unit (closed months use their snapshot)
  targets: Map<string, number> // `${supplierId}|${month}` -> target units
  slabs: CommissionSlab[]
  units: Map<string, number> // `${supplierId}|${month}` -> completed sales of the supplier's bikes
}

/**
 * Inputs for the supplier commission per bike. A handful of small aggregate queries, run in parallel with the page.
 * OWNER ONLY: callers must check before using it.
 */
async function loadCommissionData(client: Client, organizationId: string, limit: Limiter): Promise<CommissionData> {
  const [closedMonths, targets, slabRows, unitRows] = await Promise.all([
    limit(() => client.supplierCommissionMonth.findMany({ where: { organizationId }, include: { lines: true } })),
    limit(() => client.supplierMonthlyTarget.findMany({ where: { organizationId } })),
    limit(() => client.supplierCommissionSlab.findMany({ where: { organizationId }, orderBy: { fromPercent: "asc" } })),
    // Same count the monthly commission report uses: completed sales of bikes whose GRN came from the supplier (Colombo month).
    limit(() => client.$queryRaw<Array<{ supplierId: string; month: string; units: number }>>`
      SELECT g."supplierId", to_char(s."saleDate" + interval '5 hours 30 minutes', 'YYYY-MM') AS "month", COUNT(*)::int AS "units"
      FROM "SaleItem" si
      JOIN "Sale" s ON s."id" = si."saleId"
      JOIN "Vehicle" v ON v."id" = si."vehicleId"
      JOIN "GRN" g ON g."id" = v."grnId"
      WHERE s."organizationId" = ${organizationId} AND s."status" = 'Completed' AND g."supplierId" IS NOT NULL
      GROUP BY 1, 2`),
  ])
  const closed = new Map<string, Map<string, number>>()
  for (const month of closedMonths) closed.set(month.month, new Map(month.lines.map((l) => [l.supplierId, l.amountPerUnit])))
  return {
    closed,
    targets: new Map(targets.map((t) => [`${t.supplierId}|${t.month}`, t.targetUnits])),
    slabs: slabRows.length ? slabRows.map((s) => ({ fromPercent: s.fromPercent, amountPerUnit: s.amountPerUnit })) : DEFAULT_SUPPLIER_SLABS,
    units: new Map(unitRows.map((u) => [`${u.supplierId}|${u.month}`, u.units])),
  }
}

/** The per-unit amount the supplier target slabs give for the sale month (the snapshot when the month is closed). */
function commissionPerUnit(data: CommissionData, supplierId: string, month: string): number {
  const closedMonth = data.closed.get(month)
  if (closedMonth) return closedMonth.get(supplierId) ?? 0
  const key = `${supplierId}|${month}`
  return computeSupplierCommission(data.slabs, data.units.get(key) ?? 0, data.targets.get(key) ?? 0).amountPerUnit
}

export function canSeeDoAmountFor(user: PermissionSubject) {
  return hasPermission(user, "MANAGE_DOCUMENTS") || hasPermission(user, "MANAGE_FINANCE_RECEIVABLES")
}

// ---------------------------------------------------------------------------------------------
// The list: filters, status, paging and totals are all computed by the database.
// ---------------------------------------------------------------------------------------------

type User = PermissionSubject & { organizationId: string }

/** One row per bike with its paid amount, sale and payment status. Filters that apply to the bike itself are inside. */
function baseSql(user: User, filters: SupplierBikeFilters) {
  const where: Prisma.Sql[] = [Prisma.sql`p."organizationId" = ${user.organizationId}`]
  const branchId = branchFilter(user).branchId
  if (branchId) where.push(Prisma.sql`g."branchId" = ${branchId}`)
  if (filters.supplierId) where.push(Prisma.sql`p."supplierId" = ${filters.supplierId}`)
  if (filters.modelId) where.push(Prisma.sql`v."vehicleModelId" = ${filters.modelId}`)
  const grnFrom = dayStart(filters.grnFrom)
  const grnTo = dayEnd(filters.grnTo)
  if (grnFrom) where.push(Prisma.sql`g."date" >= ${grnFrom}`)
  if (grnTo) where.push(Prisma.sql`g."date" <= ${grnTo}`)
  const search = filters.search?.trim()
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    // Chassis, engine / motor no., model ("Ather 450"), colour, GRN no. and invoice no.
    where.push(Prisma.sql`(
      v."chassisNumber" ILIKE ${like} OR v."motorNumber" ILIKE ${like} OR v."unitGrnNumber" ILIKE ${like}
      OR (vm."brand" || ' ' || vm."modelName") ILIKE ${like} OR v."color" ILIKE ${like}
      OR g."grnNumber" ILIKE ${like}
      OR s."invoiceNumber" ILIKE ${like}
    )`)
  }
  const saleFrom = dayStart(filters.saleFrom)
  const saleTo = dayEnd(filters.saleTo)
  if (saleFrom) where.push(Prisma.sql`s."saleDate" >= ${saleFrom}`)
  if (saleTo) where.push(Prisma.sql`s."saleDate" <= ${saleTo}`)
  if (filters.stock === "SOLD") where.push(Prisma.sql`s."id" IS NOT NULL`)
  if (filters.stock === "IN_STOCK") where.push(Prisma.sql`s."id" IS NULL`)

  return Prisma.sql`
    SELECT x.*,
      CASE
        WHEN x."saleId" IS NULL THEN 'NOT_DUE'
        WHEN x."total" <= 0.005 AND x."paid" <= 0.005 THEN 'PRICE_NOT_SET'
        WHEN x."total" - x."paid" < -0.005 THEN 'OVERPAID'
        WHEN x."total" - x."paid" <= 0.005 THEN 'PAID'
        WHEN x."paid" > 0.005 THEN 'PARTLY_PAID'
        ELSE 'DUE'
      END AS "pstatus"
    FROM (
      SELECT p."id", p."supplierId", p."grnId", p."vehicleId", p."unitPrice", p."rmvCharge", p."version",
             (p."unitPrice" + p."rmvCharge") AS "total",
             COALESCE((SELECT SUM(pay."amount") FROM "SupplierBikePayment" pay WHERE pay."payableId" = p."id" AND pay."status" = 'ACTIVE'), 0) AS "paid",
             g."grnNumber", g."date" AS "grnDate", sup."name" AS "supplierName",
             v."chassisNumber", v."motorNumber", v."color", vm."brand", vm."modelName",
             s."id" AS "saleId", s."invoiceNumber", s."saleDate", s."soldPrice", s."paymentType", s."doStatus", s."doAmount", s."financeStatus",
             EXISTS (SELECT 1 FROM "Sale" c WHERE c."vehicleId" = p."vehicleId" AND c."status" = ${CANCELLED_SALE_STATUS}) AS "hadCancelled",
             (SELECT ch."status"::text FROM "SupplierBikePayment" pv JOIN "SupplierBikeCheque" ch ON ch."id" = pv."chequeId"
               WHERE pv."payableId" = p."id" AND pv."status" = 'VOIDED' AND ch."status" IN ('BOUNCED', 'CANCELLED')
               ORDER BY pv."voidedAt" DESC NULLS LAST LIMIT 1) AS "chequeFlag"
      FROM "SupplierBikePayable" p
      JOIN "GRN" g ON g."id" = p."grnId"
      JOIN "Vehicle" v ON v."id" = p."vehicleId"
      JOIN "VehicleModel" vm ON vm."id" = v."vehicleModelId"
      LEFT JOIN "Supplier" sup ON sup."id" = p."supplierId"
      LEFT JOIN LATERAL (
        SELECT s2."id", s2."invoiceNumber", s2."saleDate", s2."paymentType",
               (SELECT si."price" FROM "SaleItem" si WHERE si."saleId" = s2."id" AND si."vehicleId" = p."vehicleId" LIMIT 1) AS "soldPrice",
               d."status" AS "doStatus", d."doAmount", fd."status" AS "financeStatus"
        FROM "Sale" s2
        LEFT JOIN "DeliveryOrder" d ON d."saleId" = s2."id"
        LEFT JOIN "FinanceDetail" fd ON fd."saleId" = s2."id"
        WHERE s2."vehicleId" = p."vehicleId" AND s2."status" <> ${CANCELLED_SALE_STATUS}
        ORDER BY s2."saleDate" DESC LIMIT 1
      ) s ON TRUE
      WHERE ${Prisma.join(where, " AND ")}
    ) x`
}

function statusSql(filter: StatusFilter | undefined): Prisma.Sql {
  const f = filter ?? "OUTSTANDING"
  if (f === "ALL") return Prisma.sql`TRUE`
  if (f === "OUTSTANDING") return Prisma.sql`b."pstatus" IN (${Prisma.join(OUTSTANDING_STATUSES)})`
  return Prisma.sql`b."pstatus" = ${f}`
}

interface StatRow {
  dueNow: number | null
  dueNowCount: number
  notYet: number | null
  notYetCount: number
  balance: number | null
  total: number
  filteredBalance: number | null
  paidMonth: number | null
  supplierTotals: Array<{ supplierId: string | null; supplierName: string | null; bikes: number; bikesSold: number; due: number | null; paid: number | null; balance: number | null }>
}

interface BaseRow {
  id: string
  supplierId: string | null
  grnId: string
  vehicleId: string
  unitPrice: number
  rmvCharge: number
  version: number
  total: number
  paid: number
  grnNumber: string
  grnDate: Date
  supplierName: string | null
  chassisNumber: string
  motorNumber: string | null
  brand: string
  modelName: string
  saleId: string | null
  invoiceNumber: string | null
  saleDate: Date | null
  soldPrice: number | null
  paymentType: string | null
  doStatus: string | null
  doAmount: number | null
  financeStatus: string | null
  hadCancelled: boolean
  chequeFlag: "BOUNCED" | "CANCELLED" | null
  pstatus: BikePayStatus
  payments: Array<Omit<BikePaymentLine, "paymentDate" | "createdAt" | "voidedAt"> & { paymentDate: string; createdAt: string; voidedAt: string | null }>
}

interface LoadOptions {
  page?: number
  /** Export: every matching row (capped), no payment history. */
  all?: boolean
}

export async function loadSupplierBikeOverview(
  user: User,
  filters: SupplierBikeFilters,
  options: LoadOptions = {},
): Promise<SupplierBikeOverview> {
  const organizationId = user.organizationId

  const base = baseSql(user, filters)
  // The summary cards are org-wide: only the branch (and a page fixed to one supplier) scope them, never the table filters.
  const summaryBase = baseSql(user, { supplierId: filters.scopeSupplierId })
  const statusCond = statusSql(filters.status)
  const pageSize = options.all ? EXPORT_LIMIT : SUPPLIER_BIKE_PAGE_SIZE
  const page = options.all ? 0 : Math.max(0, Math.floor(options.page ?? filters.page ?? 0))
  const monthKey = colomboMonthKey(new Date())
  const [year, mon] = monthKey.split("-").map(Number)
  const monthStart = colomboDayRange(year, mon - 1, 1).start
  const monthEnd = colomboDayRange(year, mon, 0).end

  const showCommission = isOwner(user)
  const showDo = canSeeDoAmountFor(user)
  const now = new Date()
  const paymentsSql = options.all
    ? Prisma.sql`'[]'::json`
    : Prisma.sql`COALESCE((
        SELECT json_agg(json_build_object(
          'id', pay."id", 'amount', pay."amount", 'method', pay."method",
          'paymentDate', to_char(pay."paymentDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'referenceNo', pay."referenceNo", 'note', pay."note", 'status', pay."status",
          'wasAdvance', pay."wasAdvance", 'wasOverpay', pay."wasOverpay", 'createdByName', pay."createdByName",
          'createdAt', to_char(pay."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'voidedAt', to_char(pay."voidedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'voidedByName', pay."voidedByName", 'voidReason', pay."voidReason", 'editReason', pay."editReason", 'batchId', pay."batchId",
          'chequeId', pay."chequeId", 'chequeNumber', chq."chequeNumber", 'chequeStatus', chq."status"
        ) ORDER BY pay."paymentDate" DESC, pay."createdAt" DESC)
        FROM "SupplierBikePayment" pay LEFT JOIN "SupplierBikeCheque" chq ON chq."id" = pay."chequeId"
        WHERE pay."payableId" = t."id"), '[]'::json)`

  // Few, light round trips: the production pool is tiny (connection_limit=3), so at most 2 queries run at once per request.
  //  - the page (with each bike's payments, sale, DO and cancelled-sale flag)
  //  - ONE statistics query: summary cards (org-wide), filtered count + balance, per-supplier totals, paid this month
  //  - suppliers + models + default RMV: one cached query (rarely changes)
  //  - owner only: the commission inputs
  const limit = createLimiter()
  const [pageRows, statRows, lookups, commissionData] = await Promise.all([
    limit(
      () => prisma.$queryRaw<BaseRow[]>`
      WITH b AS (${base})
      SELECT t.*, ${paymentsSql} AS "payments"
      FROM (SELECT b.* FROM b WHERE ${statusCond} ORDER BY b."saleDate" ASC NULLS LAST, b."grnDate" ASC, b."id" LIMIT ${pageSize} OFFSET ${page * pageSize}) t
      ORDER BY t."saleDate" ASC NULLS LAST, t."grnDate" ASC, t."id"`,
    ),
    limit(
      () => prisma.$queryRaw<StatRow[]>`
      WITH s AS (${summaryBase}),
      f AS (SELECT b.* FROM (${base}) b WHERE ${statusCond})
      SELECT sm.*, fl."total", fl."filteredBalance", pm."paidMonth", st."supplierTotals"
      FROM (
        SELECT
          SUM(CASE WHEN s."saleId" IS NOT NULL AND s."total" - s."paid" > 0.005 THEN s."total" - s."paid" ELSE 0 END) AS "dueNow",
          COUNT(*) FILTER (WHERE s."saleId" IS NOT NULL AND s."total" - s."paid" > 0.005)::int AS "dueNowCount",
          SUM(CASE WHEN s."saleId" IS NULL THEN s."total" ELSE 0 END) AS "notYet",
          COUNT(*) FILTER (WHERE s."saleId" IS NULL)::int AS "notYetCount",
          SUM(s."total" - s."paid") AS "balance"
        FROM s
      ) sm,
      (SELECT COUNT(*)::int AS "total", SUM(f."total" - f."paid") AS "filteredBalance" FROM f) fl,
      (
        SELECT SUM(pay."amount") AS "paidMonth" FROM "SupplierBikePayment" pay
        WHERE pay."status" = 'ACTIVE' AND pay."paymentDate" >= ${monthStart} AND pay."paymentDate" <= ${monthEnd}
          AND pay."payableId" IN (SELECT s."id" FROM s)
      ) pm,
      (
        SELECT COALESCE(json_agg(t), '[]'::json) AS "supplierTotals" FROM (
          SELECT f."supplierId", MAX(f."supplierName") AS "supplierName", COUNT(*)::int AS "bikes",
            COUNT(*) FILTER (WHERE f."saleId" IS NOT NULL)::int AS "bikesSold",
            SUM(CASE WHEN f."saleId" IS NOT NULL AND f."total" - f."paid" > 0.005 THEN f."total" - f."paid" ELSE 0 END) AS "due",
            SUM(f."paid") AS "paid", SUM(f."total" - f."paid") AS "balance"
          FROM f GROUP BY f."supplierId"
        ) t
      ) st`,
    ),
    limit(() => loadLookups(organizationId)),
    // Owner only. Its small queries share the same limiter (it is not itself wrapped in `limit`).
    showCommission ? loadCommissionData(prisma, organizationId, limit) : Promise.resolve(null),
    // Safety net only (new GRNs create their own payables); it never delays the page.
    limit(() => ensureBikePayables(prisma, organizationId)).catch((error) => console.error("ensureBikePayables error:", error)),
  ])
  const { suppliers, models, defaultRmvCharge } = lookups

  const commissionFor = (supplierId: string | null, saleDate: Date | null) =>
    commissionData && supplierId && saleDate ? commissionPerUnit(commissionData, supplierId, colomboMonthKey(saleDate)) : null

  const rows: SupplierBikeRow[] = pageRows.map((r) => {
    const doStage =
      r.saleId && r.paymentType === "FINANCE" ? effectiveDoStage(r.doStatus, r.financeStatus === "Received") : null
    const paid = round2(r.paid)
    return {
      payableId: r.id,
      version: r.version,
      supplierId: r.supplierId,
      supplierName: r.supplierName,
      grnId: r.grnId,
      grnNumber: r.grnNumber,
      grnDate: r.grnDate.toISOString(),
      vehicleId: r.vehicleId,
      modelName: `${r.brand} ${r.modelName}`,
      chassisNumber: r.chassisNumber,
      engineNumber: r.motorNumber,
      unitPrice: r.unitPrice,
      rmvCharge: r.rmvCharge,
      total: round2(r.total),
      paid,
      balance: round2(r.total - paid),
      doAmount: showDo && r.doAmount != null ? r.doAmount : null,
      doStatus: doStage ? DO_STAGE_SHORT[doStage] : null,
      commission: commissionFor(r.supplierId, r.saleDate),
      sale: r.saleId && r.invoiceNumber && r.saleDate ? { invoiceNumber: r.invoiceNumber, saleDate: r.saleDate.toISOString() } : null,
      soldPrice: r.saleId ? (r.soldPrice ?? null) : null,
      daysSinceSale: r.saleDate ? Math.max(0, Math.floor((now.getTime() - r.saleDate.getTime()) / 86_400_000)) : null,
      status: r.pstatus,
      advancePaid: r.saleId ? 0 : paid,
      reviewNote:
        !r.saleId && paid > 0.005 && r.hadCancelled
          ? "The sale of this bike was cancelled. Payments made to the supplier are kept: please review them."
          : null,
      // Shown until the bike is paid in full again (a bounced cheque is the reason the balance went back up).
      chequeFlag: r.pstatus === "PAID" || r.pstatus === "OVERPAID" ? null : r.chequeFlag,
      payments: r.payments ?? [],
    }
  })

  const s = statRows[0]
  const summary: SupplierBikeSummary = {
    dueNow: round2(s?.dueNow ?? 0),
    dueNowCount: s?.dueNowCount ?? 0,
    notYetDue: round2(s?.notYet ?? 0),
    notYetDueCount: s?.notYetCount ?? 0,
    paidThisMonth: round2(s?.paidMonth ?? 0),
    totalBalance: round2(s?.balance ?? 0),
  }
  const supplierTotals: SupplierBikeTotals[] = (s?.supplierTotals ?? [])
    .map((t) => ({
      supplierId: t.supplierId,
      supplierName: t.supplierName ?? "No supplier set",
      bikes: t.bikes,
      bikesSold: t.bikesSold,
      due: round2(t.due ?? 0),
      paid: round2(t.paid ?? 0),
      balance: round2(t.balance ?? 0),
    }))
    .sort((a, b) => b.balance - a.balance)

  return {
    rows,
    summary,
    supplierTotals,
    suppliers,
    defaultRmvCharge,
    canSeeCommission: showCommission,
    canEditSoldPrice: isOwner(user),
    canSeeDoAmount: showDo,
    models,
    filteredBalance: round2(s?.filteredBalance ?? 0),
    total: s?.total ?? 0,
    page,
    pageSize,
  }
}

/** Dashboard figure: what is due to suppliers now (sold bikes with a balance). One aggregate query. */
export async function loadSupplierDueSummary(user: User) {
  const organizationId = user.organizationId
  const branchId = branchFilter(user).branchId
  const branchCond = branchId ? Prisma.sql`AND g."branchId" = ${branchId}` : Prisma.empty
  const rows = await prisma.$queryRaw<Array<{ dueNow: number | null; count: number }>>`
    SELECT COALESCE(SUM(t."total" - t."paid"), 0) AS "dueNow", COUNT(*)::int AS "count"
    FROM (
      SELECT (p."unitPrice" + p."rmvCharge") AS "total",
             COALESCE((SELECT SUM(pay."amount") FROM "SupplierBikePayment" pay WHERE pay."payableId" = p."id" AND pay."status" = 'ACTIVE'), 0) AS "paid"
      FROM "SupplierBikePayable" p
      JOIN "GRN" g ON g."id" = p."grnId"
      WHERE p."organizationId" = ${organizationId} ${branchCond}
        AND EXISTS (SELECT 1 FROM "Sale" s WHERE s."vehicleId" = p."vehicleId" AND s."status" <> ${CANCELLED_SALE_STATUS})
    ) t
    WHERE t."total" - t."paid" > 0.005`
  return { dueNow: round2(rows[0]?.dueNow ?? 0), count: rows[0]?.count ?? 0 }
}
