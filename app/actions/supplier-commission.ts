"use server"

/**
 * Supplier monthly target commission: an incentive the SUPPLIER pays the DEALERSHIP per unit sold, depending on how much
 * of the monthly target was achieved. It is dealership income, so every function here is OWNER ONLY (requireOwner).
 */

import { allLimited } from "@/lib/db-concurrency"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import type { Prisma } from "@prisma/client"
import { recordAudit } from "@/lib/audit"
import { requireOwner } from "@/lib/authorize"
import { colomboDayRange, colomboMonthKey, parseDateKey, parseMonthKey } from "@/lib/dates"
import { prisma } from "@/lib/prisma"
import {
  computeSupplierCommission,
  DEFAULT_SUPPLIER_SLABS,
  slabLabel,
  validateSlabs,
  type CommissionSlab,
} from "@/lib/supplier-commission"

type Client = Prisma.TransactionClient | typeof prisma

const PAGE = "/dashboard/suppliers/commission"
const SETTINGS_PAGE = "/dashboard/settings/supplier-commission"

function revalidate() {
  revalidatePath(PAGE)
  revalidatePath(SETTINGS_PAGE)
}

function failure(error: unknown, fallback: string) {
  if (error instanceof z.ZodError) return { success: false as const, error: error.issues[0]?.message ?? fallback }
  return { success: false as const, error: error instanceof Error ? error.message : fallback }
}

function actorOf(owner: { id: string; name: string; organizationId: string; branchId?: string | null }) {
  return { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }
}

/** The organization's slabs, seeding the defaults the first time (new organizations start with them). */
async function loadSlabs(client: Client, organizationId: string): Promise<CommissionSlab[]> {
  let rows = await client.supplierCommissionSlab.findMany({ where: { organizationId }, orderBy: { fromPercent: "asc" } })
  if (rows.length === 0) {
    await client.supplierCommissionSlab.createMany({
      data: DEFAULT_SUPPLIER_SLABS.map((slab) => ({ organizationId, ...slab })),
      skipDuplicates: true,
    })
    rows = await client.supplierCommissionSlab.findMany({ where: { organizationId }, orderBy: { fromPercent: "asc" } })
  }
  return rows.map((row) => ({ fromPercent: row.fromPercent, amountPerUnit: row.amountPerUnit }))
}

function resolveMonth(month?: string) {
  const current = colomboMonthKey(new Date())
  const parsed = parseMonthKey(month) ?? parseMonthKey(current)!
  const key = `${parsed.year}-${String(parsed.month + 1).padStart(2, "0")}`
  const first = colomboDayRange(parsed.year, parsed.month, 1).start
  const last = colomboDayRange(parsed.year, parsed.month + 1, 0).end
  const label = new Date(Date.UTC(parsed.year, parsed.month, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
  const prev = new Date(Date.UTC(parsed.year, parsed.month - 1, 1))
  const prevKey = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`
  return { key, first, last, label, prevKey, isFuture: key > current }
}

/**
 * Units sold per supplier in the month: completed (NOT cancelled) sales of bikes whose GRN came from that supplier.
 * Bikes without a GRN supplier are not counted for anyone.
 */
async function unitsBySupplier(client: Client, organizationId: string, first: Date, last: Date) {
  const items = await client.saleItem.findMany({
    where: { sale: { organizationId, status: "Completed", saleDate: { gte: first, lte: last } } },
    select: { vehicle: { select: { grn: { select: { supplierId: true } } } } },
  })
  const units = new Map<string, number>()
  for (const item of items) {
    const supplierId = item.vehicle.grn?.supplierId
    if (supplierId) units.set(supplierId, (units.get(supplierId) ?? 0) + 1)
  }
  return units
}

// ---------------------------------------------------------------------------------------------
// Slabs (Settings -> Sales Setup -> Supplier Commission)
// ---------------------------------------------------------------------------------------------

export interface SlabRow {
  fromPercent: number
  amountPerUnit: number
}

export async function getSupplierSlabs(): Promise<SlabRow[]> {
  const owner = await requireOwner()
  return loadSlabs(prisma, owner.organizationId)
}

const slabsSchema = z
  .array(z.object({ fromPercent: z.number().finite(), amountPerUnit: z.number().finite() }))
  .max(50, "Too many slabs.")

/** Replaces the whole ladder. Months that are already closed keep the slabs they were closed with. */
export async function saveSupplierSlabs(input: SlabRow[]) {
  try {
    const owner = await requireOwner()
    const slabs = slabsSchema.parse(input).map((slab) => ({
      fromPercent: Math.round(slab.fromPercent * 100) / 100,
      amountPerUnit: Math.round(slab.amountPerUnit * 100) / 100,
    }))
    const problem = validateSlabs(slabs)
    if (problem) return { success: false as const, error: problem }

    await prisma.$transaction(async (tx) => {
      const before = await loadSlabs(tx, owner.organizationId)
      await tx.supplierCommissionSlab.deleteMany({ where: { organizationId: owner.organizationId } })
      await tx.supplierCommissionSlab.createMany({ data: slabs.map((slab) => ({ organizationId: owner.organizationId, ...slab })) })
      const text = (list: CommissionSlab[]) =>
        [...list].sort((a, b) => a.fromPercent - b.fromPercent).map((s) => `${s.fromPercent}%=${s.amountPerUnit}`).join(", ")
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_COMMISSION_SLABS_CHANGED",
        entityType: "SupplierCommissionSlab",
        description: `Supplier commission slabs changed. Before: ${text(before)}. After: ${text(slabs)}.`,
      })
    })
    revalidate()
    return { success: true as const, message: "Supplier commission slabs saved. Closed months are not affected." }
  } catch (error) {
    console.error("saveSupplierSlabs error:", error)
    return failure(error, "Could not save the slabs.")
  }
}

// ---------------------------------------------------------------------------------------------
// Monthly statement (one row per supplier per month), receipts, bikes counted
// ---------------------------------------------------------------------------------------------

export type CommissionStatus = "NONE" | "PENDING" | "PARTLY" | "RECEIVED" | "OVER"

export interface CommissionReceiptLine {
  id: string
  amount: number
  receivedAt: string
  method: string | null
  reference: string | null
  note: string | null
  status: "ACTIVE" | "VOIDED"
  editReason: string | null
  voidReason: string | null
  voidedAt: string | null
  recordedByName: string | null
}

export interface CommissionStatementRow {
  key: string
  supplierId: string
  supplierName: string
  month: string
  monthLabel: string
  closed: boolean
  targetUnits: number
  unitsSold: number
  achievementPercent: number
  /** "60%+ → Rs. 22,500", or "No slab" when nothing is earned. */
  slabText: string
  amountPerUnit: number
  /** What the slabs say the supplier owes for the sales that count today. */
  expected: number
  /** Active receipts only (voided ones never count). */
  received: number
  difference: number
  status: CommissionStatus
  /** A sale of this supplier's bikes was cancelled after the commission was closed or (part) received. */
  needsReview: boolean
  reviewNote: string | null
  cancelledSales: number
  receipts: CommissionReceiptLine[]
  /** A target is saved: it is shown read-only and can only be corrected with "Change target" (and a reason). */
  targetLocked: boolean
  /** Why "Change target" is unavailable (closed month / receipts recorded); null when it is allowed. */
  changeBlockedReason: string | null
  /** The target was corrected at least once after it was first set. */
  targetChanged: boolean
  targetHistory: TargetHistoryEntry[]
}

export interface TargetHistoryEntry {
  id: string
  at: string
  userName: string
  kind: "SET" | "CHANGED"
  description: string
}

export interface CommissionStatementFilters {
  supplierId?: string
  /** "YYYY-MM"; default: five months back. */
  from?: string
  /** "YYYY-MM"; default: the current month. */
  to?: string
  status?: string
}

export interface CommissionStatement {
  from: string
  to: string
  rows: CommissionStatementRow[]
  suppliers: Array<{ id: string; name: string }>
  totals: { expected: number; received: number; difference: number; unitsSold: number; pending: number }
  slabs: SlabRow[]
}

const STATUS_VALUES: CommissionStatus[] = ["NONE", "PENDING", "PARTLY", "RECEIVED", "OVER"]
const MAX_MONTHS = 36
const EPS = 0.005
const METHODS = ["Cash", "BankTransfer", "CHEQUE"] as const

function monthKeyOf(year: number, monthIndex: number) {
  const d = new Date(Date.UTC(year, monthIndex, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

function monthLabelOf(key: string) {
  const parsed = parseMonthKey(key)!
  return new Date(Date.UTC(parsed.year, parsed.month, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

function statusOf(expected: number, received: number): CommissionStatus {
  if (expected <= EPS && received <= EPS) return "NONE"
  if (received <= EPS) return "PENDING"
  if (received < expected - EPS) return "PARTLY"
  if (received > expected + EPS) return "OVER"
  return "RECEIVED"
}

/** The statement rows for the months in range. Pure reads: nothing is written. */
async function buildStatement(client: Client, organizationId: string, filters: CommissionStatementFilters): Promise<CommissionStatement> {
  const current = colomboMonthKey(new Date())
  const parsedTo = parseMonthKey(filters.to) ?? parseMonthKey(current)!
  const defaultFrom = new Date(Date.UTC(parsedTo.year, parsedTo.month - 5, 1))
  const parsedFrom = parseMonthKey(filters.from) ?? { year: defaultFrom.getUTCFullYear(), month: defaultFrom.getUTCMonth() }
  let startIndex = parsedFrom.year * 12 + parsedFrom.month
  const endIndex = parsedTo.year * 12 + parsedTo.month
  if (startIndex > endIndex) startIndex = endIndex
  if (endIndex - startIndex + 1 > MAX_MONTHS) startIndex = endIndex - MAX_MONTHS + 1
  const months: string[] = []
  for (let i = startIndex; i <= endIndex; i++) months.push(monthKeyOf(Math.floor(i / 12), i % 12))
  const from = months[0]
  const to = months[months.length - 1]
  const first = colomboDayRange(parseMonthKey(from)!.year, parseMonthKey(from)!.month, 1).start
  const lastParsed = parseMonthKey(to)!
  const last = colomboDayRange(lastParsed.year, lastParsed.month + 1, 0).end

  const supplierFilter = filters.supplierId?.trim() || undefined
  const [liveSlabs, suppliers, targets, closedMonths, receipts, unitRows, targetLogs] = await allLimited([
    () => loadSlabs(client, organizationId),
    () => client.supplier.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => client.supplierMonthlyTarget.findMany({ where: { organizationId, month: { gte: from, lte: to } } }),
    () => client.supplierCommissionMonth.findMany({ where: { organizationId, month: { gte: from, lte: to } }, include: { lines: true } }),
    () => client.supplierCommissionReceipt.findMany({ where: { organizationId, month: { gte: from, lte: to } }, orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }] }),
    // Same count the monthly commission has always used: completed sales of bikes whose GRN came from the supplier.
    () => client.$queryRaw<Array<{ supplierId: string; month: string; units: number; cancelled: number }>>`
      SELECT g."supplierId", to_char(s."saleDate" + interval '5 hours 30 minutes', 'YYYY-MM') AS "month",
             COUNT(*) FILTER (WHERE s."status" = 'Completed')::int AS "units",
             COUNT(*) FILTER (WHERE s."status" = 'CANCELLED')::int AS "cancelled"
      FROM "SaleItem" si
      JOIN "Sale" s ON s."id" = si."saleId"
      JOIN "Vehicle" v ON v."id" = si."vehicleId"
      JOIN "GRN" g ON g."id" = v."grnId"
      WHERE s."organizationId" = ${organizationId} AND g."supplierId" IS NOT NULL
        AND s."saleDate" >= ${first} AND s."saleDate" <= ${last}
      GROUP BY 1, 2`,
    () =>
      client.auditLog.findMany({
        where: {
          organizationId,
          entityType: "SupplierMonthlyTarget",
          action: { in: ["SUPPLIER_TARGET_SET", "SUPPLIER_TARGET_CHANGED"] },
          OR: months.map((m) => ({ entityId: { endsWith: `|${m}` } })),
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, entityId: true, action: true, userName: true, description: true, createdAt: true },
      }),
  ])

  const historyOf = new Map<string, TargetHistoryEntry[]>()
  for (const log of targetLogs) {
    if (!log.entityId) continue
    historyOf.set(log.entityId, [
      ...(historyOf.get(log.entityId) ?? []),
      {
        id: log.id,
        at: log.createdAt.toISOString(),
        userName: log.userName,
        kind: log.action === "SUPPLIER_TARGET_CHANGED" ? "CHANGED" : "SET",
        description: log.description,
      },
    ])
  }
  const targetOf = new Map(targets.map((t) => [`${t.supplierId}|${t.month}`, t.targetUnits]))
  const closedOf = new Map(closedMonths.map((m) => [m.month, m]))
  const unitsOf = new Map(unitRows.map((u) => [`${u.supplierId}|${u.month}`, u]))
  const receiptsOf = new Map<string, typeof receipts>()
  for (const receipt of receipts) {
    const key = `${receipt.supplierId}|${receipt.month}`
    receiptsOf.set(key, [...(receiptsOf.get(key) ?? []), receipt])
  }
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]))

  const rows: CommissionStatementRow[] = []
  for (const month of [...months].reverse()) {
    const closed = closedOf.get(month)
    const slabs = closed ? ((closed.slabsSnapshot as unknown as CommissionSlab[]) ?? []) : liveSlabs
    const ids = new Set<string>()
    for (const s of suppliers) ids.add(s.id)
    for (const r of receipts) if (r.month === month) ids.add(r.supplierId)
    for (const id of ids) {
      if (supplierFilter && id !== supplierFilter) continue
      const key = `${id}|${month}`
      const line = closed?.lines.find((l) => l.supplierId === id)
      const live = unitsOf.get(key)
      const units = live?.units ?? 0
      const cancelled = live?.cancelled ?? 0
      const target = closed ? (line?.targetUnits ?? 0) : (targetOf.get(key) ?? 0)
      const list = receiptsOf.get(key) ?? []
      if (units === 0 && target === 0 && list.length === 0 && !line) continue

      const figures = computeSupplierCommission(slabs, units, target)
      const received = round2(list.filter((r) => r.status === "ACTIVE").reduce((sum, r) => sum + r.amount, 0))
      const expected = round2(figures.totalCommission)
      const status = statusOf(expected, received)
      // A cancelled sale only needs a second look when the money side was already settled on the old figure.
      let reviewNote: string | null = null
      if (closed && line && line.unitsSold !== units) {
        reviewNote = `Closed with ${line.unitsSold} bike(s) (Rs. ${line.totalCommission.toLocaleString("en-LK")}); now ${units} count after a sale change.`
      } else if (cancelled > 0 && received > EPS && Math.abs(received - expected) > EPS) {
        reviewNote = `${cancelled} sale(s) of this supplier's bikes were cancelled; expected was recalculated, received amounts were not touched.`
      }
      const targetHistory = historyOf.get(key) ?? []
      const hasReceipt = list.some((r) => r.status === "ACTIVE")
      const changeBlockedReason = closed
        ? "This month is closed. Reopen it first."
        : hasReceipt
          ? "Commission has already been received for this month. Void the receipts or reopen the month first."
          : null
      rows.push({
        key,
        targetLocked: target > 0,
        changeBlockedReason,
        targetChanged: targetHistory.some((h) => h.kind === "CHANGED"),
        targetHistory,
        supplierId: id,
        supplierName: supplierName.get(id) ?? list[0]?.supplierName ?? line?.supplierName ?? "Supplier",
        month,
        monthLabel: monthLabelOf(month),
        closed: Boolean(closed),
        targetUnits: figures.targetUnits,
        unitsSold: figures.unitsSold,
        achievementPercent: figures.achievementPercent,
        slabText: slabLabel(figures.slab),
        amountPerUnit: figures.amountPerUnit,
        expected,
        received,
        difference: round2(received - expected),
        status,
        needsReview: reviewNote !== null,
        reviewNote,
        cancelledSales: cancelled,
        receipts: list.map((r) => ({
          id: r.id,
          amount: r.amount,
          receivedAt: r.receivedAt.toISOString(),
          method: r.method,
          reference: r.reference,
          note: r.note,
          status: r.status,
          editReason: r.editReason,
          voidReason: r.voidReason,
          voidedAt: r.voidedAt?.toISOString() ?? null,
          recordedByName: r.recordedByName,
        })),
      })
    }
  }

  const wanted = STATUS_VALUES.find((s) => s === filters.status)
  const shown = wanted ? rows.filter((row) => row.status === wanted) : rows
  return {
    from,
    to,
    rows: shown,
    suppliers,
    totals: {
      expected: round2(shown.reduce((sum, r) => sum + r.expected, 0)),
      received: round2(shown.reduce((sum, r) => sum + r.received, 0)),
      difference: round2(shown.reduce((sum, r) => sum + r.difference, 0)),
      unitsSold: shown.reduce((sum, r) => sum + r.unitsSold, 0),
      pending: round2(shown.reduce((sum, r) => sum + (r.expected > r.received + EPS ? r.expected - r.received : 0), 0)),
    },
    slabs: liveSlabs,
  }
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export async function getCommissionStatement(filters: CommissionStatementFilters = {}): Promise<CommissionStatement> {
  const owner = await requireOwner()
  return buildStatement(prisma, owner.organizationId, filters)
}

/** Owner dashboard: commission still to receive for months that have ended, plus what is building up this month. */
export async function getSupplierCommissionPending() {
  const owner = await requireOwner()
  const current = colomboMonthKey(new Date())
  const parsed = parseMonthKey(current)!
  const start = new Date(Date.UTC(parsed.year, parsed.month - 23, 1))
  const statement = await buildStatement(prisma, owner.organizationId, {
    from: monthKeyOf(start.getUTCFullYear(), start.getUTCMonth()),
    to: current,
  })
  let pending = 0
  let thisMonth = 0
  let suppliers = 0
  for (const row of statement.rows) {
    const open = Math.max(0, row.expected - row.received)
    if (row.month === current) thisMonth += open
    else if (open > EPS) {
      pending += open
      suppliers += 1
    }
  }
  return { pending: round2(pending), thisMonth: round2(thisMonth), rows: suppliers }
}

export interface CommissionBikeLine {
  saleId: string
  invoiceNumber: string
  saleDate: string
  chassisNumber: string
  modelName: string
  counted: boolean
}

/** The bikes behind one statement row: sold that month (counted) and cancelled (shown, not counted). */
export async function getCommissionBikes(input: { supplierId: string; month: string }): Promise<CommissionBikeLine[]> {
  const owner = await requireOwner()
  const parsed = parseMonthKey(input.month)
  if (!parsed) return []
  const first = colomboDayRange(parsed.year, parsed.month, 1).start
  const last = colomboDayRange(parsed.year, parsed.month + 1, 0).end
  const items = await prisma.saleItem.findMany({
    where: {
      sale: { organizationId: owner.organizationId, saleDate: { gte: first, lte: last }, status: { in: ["Completed", "CANCELLED"] } },
      vehicle: { grn: { supplierId: input.supplierId } },
    },
    select: {
      sale: { select: { id: true, invoiceNumber: true, saleDate: true, status: true } },
      vehicle: { select: { chassisNumber: true, vehicleModel: { select: { brand: true, modelName: true } } } },
    },
    orderBy: { sale: { saleDate: "asc" } },
  })
  return items.map((item) => ({
    saleId: item.sale.id,
    invoiceNumber: item.sale.invoiceNumber,
    saleDate: item.sale.saleDate.toISOString(),
    chassisNumber: item.vehicle.chassisNumber,
    modelName: item.vehicle.vehicleModel ? `${item.vehicle.vehicleModel.brand} ${item.vehicle.vehicleModel.modelName}` : "-",
    counted: item.sale.status === "Completed",
  }))
}

const targetSchema = z.object({
  supplierId: z.string().trim().min(1),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Choose a month."),
  targetUnits: z.number().int("The target must be a whole number of bikes.").min(0, "The target cannot be negative.").max(100000),
})

async function assertOpen(client: Client, organizationId: string, month: string) {
  const closed = await client.supplierCommissionMonth.findUnique({ where: { organizationId_month: { organizationId, month } } })
  if (closed) throw new Error("This month is closed. Reopen it to change targets.")
}

/** First-time target for a supplier and month (owner only). A saved target is locked: use changeSupplierTarget. */
export async function setSupplierTarget(input: z.infer<typeof targetSchema>) {
  try {
    const owner = await requireOwner()
    const data = targetSchema.parse(input)
    if (!parseMonthKey(data.month)) return { success: false as const, error: "Choose a valid month." }
    if (data.targetUnits === 0) return { success: true as const }
    const supplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, organizationId: owner.organizationId } })
    if (!supplier) return { success: false as const, error: "Supplier not found." }

    await prisma.$transaction(async (tx) => {
      await assertOpen(tx, owner.organizationId, data.month)
      const existing = await tx.supplierMonthlyTarget.findUnique({ where: { supplierId_month: { supplierId: supplier.id, month: data.month } } })
      if (existing) throw new Error('This target is locked. Use "Change target" and give a reason.')
      await tx.supplierMonthlyTarget.create({
        data: { organizationId: owner.organizationId, supplierId: supplier.id, month: data.month, targetUnits: data.targetUnits },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_TARGET_SET",
        entityType: "SupplierMonthlyTarget",
        entityId: `${supplier.id}|${data.month}`,
        description: `${supplier.name}: target for ${data.month} set to ${data.targetUnits} bikes`,
      })
    })
    revalidate()
    return { success: true as const }
  } catch (error) {
    console.error("setSupplierTarget error:", error)
    return failure(error, "Could not save the target.")
  }
}

const changeTargetSchema = targetSchema.extend({
  targetUnits: z.number().int("The target must be a whole number of bikes.").min(1, "The target must be at least 1 bike.").max(100000),
  reason: z.string().trim().min(3, "Give a reason for the change.").max(300),
})

/** Corrects a locked target. Needs a reason; blocked when the month is closed or commission was received for it. */
export async function changeSupplierTarget(input: z.infer<typeof changeTargetSchema>) {
  try {
    const owner = await requireOwner()
    const data = changeTargetSchema.parse(input)
    if (!parseMonthKey(data.month)) return { success: false as const, error: "Choose a valid month." }
    const supplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, organizationId: owner.organizationId } })
    if (!supplier) return { success: false as const, error: "Supplier not found." }

    await prisma.$transaction(async (tx) => {
      await assertOpen(tx, owner.organizationId, data.month)
      const existing = await tx.supplierMonthlyTarget.findUnique({ where: { supplierId_month: { supplierId: supplier.id, month: data.month } } })
      if (!existing) throw new Error("There is no target to change. Set one first.")
      const received = await tx.supplierCommissionReceipt.count({
        where: { organizationId: owner.organizationId, supplierId: supplier.id, month: data.month, status: "ACTIVE" },
      })
      if (received > 0) throw new Error("Commission has already been received for this month, so the target cannot be changed. Void the receipts or reopen the month first.")
      if (existing.targetUnits === data.targetUnits) throw new Error("The new target is the same as the current one.")
      await tx.supplierMonthlyTarget.update({ where: { id: existing.id }, data: { targetUnits: data.targetUnits } })
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_TARGET_CHANGED",
        entityType: "SupplierMonthlyTarget",
        entityId: `${supplier.id}|${data.month}`,
        description: `${supplier.name}: target for ${data.month} changed from ${existing.targetUnits} to ${data.targetUnits} bikes. Reason: ${data.reason}`,
      })
    })
    revalidate()
    return { success: true as const, message: "Target changed." }
  } catch (error) {
    console.error("changeSupplierTarget error:", error)
    return failure(error, "Could not change the target.")
  }
}

/** Copies last month's targets to suppliers that have no target yet this month (existing targets are kept). */
export async function copyLastMonthTargets(month: string) {
  try {
    const owner = await requireOwner()
    const period = resolveMonth(month)
    const organizationId = owner.organizationId
    const copied = await prisma.$transaction(async (tx) => {
      await assertOpen(tx, organizationId, period.key)
      const [previous, current] = await Promise.all([
        tx.supplierMonthlyTarget.findMany({ where: { organizationId, month: period.prevKey } }),
        tx.supplierMonthlyTarget.findMany({ where: { organizationId, month: period.key } }),
      ])
      const have = new Set(current.map((t) => t.supplierId))
      const toCopy = previous.filter((t) => !have.has(t.supplierId))
      if (toCopy.length > 0) {
        await tx.supplierMonthlyTarget.createMany({
          data: toCopy.map((t) => ({ organizationId, supplierId: t.supplierId, month: period.key, targetUnits: t.targetUnits })),
          skipDuplicates: true,
        })
        await recordAudit(tx, actorOf(owner), {
          action: "SUPPLIER_TARGETS_COPIED",
          entityType: "SupplierMonthlyTarget",
          description: `Copied ${toCopy.length} supplier target(s) from ${period.prevKey} to ${period.key}`,
        })
      }
      return toCopy.length
    })
    revalidate()
    return {
      success: true as const,
      message: copied > 0 ? `Copied ${copied} target(s) from last month.` : "Nothing to copy: every supplier already has a target, or last month had none.",
    }
  } catch (error) {
    console.error("copyLastMonthTargets error:", error)
    return failure(error, "Could not copy last month's targets.")
  }
}

/** Saves a snapshot of the month's figures and the slabs used (the slabs stay frozen; units still follow cancellations). */
export async function closeSupplierMonth(month: string) {
  try {
    const owner = await requireOwner()
    const period = resolveMonth(month)
    if (period.isFuture) return { success: false as const, error: "A future month cannot be closed yet." }
    const organizationId = owner.organizationId

    const total = await prisma.$transaction(async (tx) => {
      await assertOpen(tx, organizationId, period.key)
      const [slabs, suppliers, targets, units] = await allLimited([
        () => loadSlabs(tx, organizationId),
        () => tx.supplier.findMany({ where: { organizationId }, select: { id: true, name: true } }),
        () => tx.supplierMonthlyTarget.findMany({ where: { organizationId, month: period.key } }),
        () => unitsBySupplier(tx, organizationId, period.first, period.last),
      ])
      const targetBySupplier = new Map(targets.map((t) => [t.supplierId, t.targetUnits]))
      const lines = suppliers
        .map((supplier) => ({ supplier, figures: computeSupplierCommission(slabs, units.get(supplier.id) ?? 0, targetBySupplier.get(supplier.id) ?? 0) }))
        .filter(({ figures }) => figures.targetUnits > 0 || figures.unitsSold > 0)

      const closed = await tx.supplierCommissionMonth.create({
        data: {
          organizationId,
          month: period.key,
          closedById: owner.id,
          closedByName: owner.name,
          slabsSnapshot: slabs as unknown as Prisma.InputJsonValue,
          lines: {
            create: lines.map(({ supplier, figures }) => ({
              supplierId: supplier.id,
              supplierName: supplier.name,
              targetUnits: figures.targetUnits,
              unitsSold: figures.unitsSold,
              achievementPercent: figures.achievementPercent,
              slabFromPercent: figures.slab?.fromPercent ?? null,
              amountPerUnit: figures.amountPerUnit,
              totalCommission: figures.totalCommission,
            })),
          },
        },
      })
      const sum = lines.reduce((acc, { figures }) => acc + figures.totalCommission, 0)
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_COMMISSION_MONTH_CLOSED",
        entityType: "SupplierCommissionMonth",
        entityId: closed.id,
        description: `Closed supplier commission for ${period.key}: ${lines.length} supplier(s), total Rs. ${sum.toLocaleString("en-LK")}`,
      })
      return sum
    })
    revalidate()
    return { success: true as const, message: `${period.label} closed. Total supplier commission: Rs. ${total.toLocaleString("en-LK")}.` }
  } catch (error) {
    console.error("closeSupplierMonth error:", error)
    return failure(error, "Could not close the month.")
  }
}

/** Deletes the snapshot so the month is calculated live again. Receipts are kept. */
export async function reopenSupplierMonth(month: string) {
  try {
    const owner = await requireOwner()
    const period = resolveMonth(month)
    await prisma.$transaction(async (tx) => {
      const closed = await tx.supplierCommissionMonth.findUnique({
        where: { organizationId_month: { organizationId: owner.organizationId, month: period.key } },
      })
      if (!closed) throw new Error("This month is not closed.")
      await tx.supplierCommissionMonth.delete({ where: { id: closed.id } })
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_COMMISSION_MONTH_REOPENED",
        entityType: "SupplierCommissionMonth",
        entityId: closed.id,
        description: `Reopened supplier commission for ${period.key} (it was closed on ${closed.closedAt.toISOString().slice(0, 10)}); figures will be recalculated`,
      })
    })
    revalidate()
    return { success: true as const, message: `${period.label} reopened.` }
  } catch (error) {
    console.error("reopenSupplierMonth error:", error)
    return failure(error, "Could not reopen the month.")
  }
}

// ---------------------------------------------------------------------------------------------
// Receipts: record (several per month), edit and void with a reason (never deleted)
// ---------------------------------------------------------------------------------------------

const receiptFields = {
  receivedAt: z.string().trim().min(1, "Enter the date the commission was received."),
  amount: z.number({ error: "Enter the amount received." }).finite().gt(0, "The amount must be greater than 0.").max(1_000_000_000, "That amount is too large."),
  method: z.enum(METHODS, { error: "Choose how it was received." }),
  reference: z.string().trim().max(120, "The reference is too long.").optional().or(z.literal("")),
  note: z.string().trim().max(500, "The note is too long.").optional().or(z.literal("")),
}

const recordSchema = z.object({
  supplierId: z.string().trim().min(1),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  ...receiptFields,
  /** Set after the owner saw the "more than expected" warning. */
  confirmOver: z.boolean().optional(),
})

function receiptDay(value: string) {
  const day = parseDateKey(value)
  if (!day) return null
  // Noon UTC (17:30 in Colombo): the same calendar day in UTC and in Sri Lanka, so the date shows correctly everywhere.
  return new Date(Date.UTC(day.year, day.month, day.day, 12))
}

async function monthFigures(client: Client, organizationId: string, supplierId: string, month: string) {
  const statement = await buildStatement(client, organizationId, { from: month, to: month, supplierId })
  return statement.rows[0] ?? null
}

export async function recordCommissionReceipt(input: z.input<typeof recordSchema>) {
  try {
    const owner = await requireOwner()
    const data = recordSchema.parse(input)
    const receivedAt = receiptDay(data.receivedAt)
    if (!receivedAt) return { success: false as const, error: "Enter a valid date." }
    if (!parseMonthKey(data.month)) return { success: false as const, error: "Choose a valid month." }
    const supplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, organizationId: owner.organizationId }, select: { id: true, name: true } })
    if (!supplier) return { success: false as const, error: "Supplier not found." }

    const figures = await monthFigures(prisma, owner.organizationId, supplier.id, data.month)
    const expected = figures?.expected ?? 0
    const received = figures?.received ?? 0
    const amount = round2(data.amount)
    if (received + amount > expected + EPS && !data.confirmOver) {
      return {
        success: false as const,
        needsConfirm: true as const,
        error: `This would make the received total Rs. ${(received + amount).toLocaleString("en-LK")}, more than the expected Rs. ${expected.toLocaleString("en-LK")}. Confirm to record it anyway.`,
      }
    }

    await prisma.$transaction(async (tx) => {
      const receipt = await tx.supplierCommissionReceipt.create({
        data: {
          organizationId: owner.organizationId,
          supplierId: supplier.id,
          supplierName: supplier.name,
          month: data.month,
          amount,
          receivedAt,
          method: data.method,
          reference: data.reference || null,
          note: data.note || null,
          recordedById: owner.id,
          recordedByName: owner.name,
        },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_COMMISSION_RECEIVED",
        entityType: "SupplierCommissionReceipt",
        entityId: receipt.id,
        description: `${supplier.name}: Rs. ${amount.toLocaleString("en-LK")} of the ${data.month} commission received on ${data.receivedAt} by ${data.method}${data.reference ? ` (ref ${data.reference})` : ""}. Expected Rs. ${expected.toLocaleString("en-LK")}, received before Rs. ${received.toLocaleString("en-LK")}.`,
      })
    })
    revalidate()
    return { success: true as const, message: `Recorded Rs. ${amount.toLocaleString("en-LK")} from ${supplier.name}.` }
  } catch (error) {
    console.error("recordCommissionReceipt error:", error)
    return failure(error, "Could not record the receipt.")
  }
}

const editSchema = z.object({
  receiptId: z.string().trim().min(1),
  ...receiptFields,
  reason: z.string().trim().min(3, "Give a reason for the change.").max(300, "The reason is too long."),
  confirmOver: z.boolean().optional(),
})

export async function editCommissionReceipt(input: z.input<typeof editSchema>) {
  try {
    const owner = await requireOwner()
    const data = editSchema.parse(input)
    const receivedAt = receiptDay(data.receivedAt)
    if (!receivedAt) return { success: false as const, error: "Enter a valid date." }
    const receipt = await prisma.supplierCommissionReceipt.findFirst({ where: { id: data.receiptId, organizationId: owner.organizationId } })
    if (!receipt) return { success: false as const, error: "Receipt not found." }
    if (receipt.status !== "ACTIVE") return { success: false as const, error: "A voided receipt cannot be edited." }
    const amount = round2(data.amount)

    const figures = await monthFigures(prisma, owner.organizationId, receipt.supplierId, receipt.month)
    const expected = figures?.expected ?? 0
    const others = (figures?.received ?? 0) - receipt.amount
    if (others + amount > expected + EPS && !data.confirmOver) {
      return {
        success: false as const,
        needsConfirm: true as const,
        error: `The received total would be Rs. ${(others + amount).toLocaleString("en-LK")}, more than the expected Rs. ${expected.toLocaleString("en-LK")}. Confirm to save anyway.`,
      }
    }

    await prisma.$transaction(async (tx) => {
      // Compare-and-set: only an ACTIVE receipt that is still as we read it can change.
      const changed = await tx.supplierCommissionReceipt.updateMany({
        where: { id: receipt.id, organizationId: owner.organizationId, status: "ACTIVE", updatedAt: receipt.updatedAt },
        data: { amount, receivedAt, method: data.method, reference: data.reference || null, note: data.note || null, editReason: data.reason },
      })
      if (changed.count === 0) throw new Error("This receipt was changed by someone else. Reload and try again.")
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_COMMISSION_RECEIPT_EDITED",
        entityType: "SupplierCommissionReceipt",
        entityId: receipt.id,
        description: `${receipt.supplierName}: ${receipt.month} receipt changed from Rs. ${receipt.amount.toLocaleString("en-LK")} (${receipt.receivedAt.toISOString().slice(0, 10)}, ${receipt.method ?? "no method"}) to Rs. ${amount.toLocaleString("en-LK")} (${data.receivedAt}, ${data.method}). Reason: ${data.reason}`,
      })
    })
    revalidate()
    return { success: true as const, message: "Receipt updated." }
  } catch (error) {
    console.error("editCommissionReceipt error:", error)
    return failure(error, "Could not update the receipt.")
  }
}

const voidSchema = z.object({
  receiptId: z.string().trim().min(1),
  reason: z.string().trim().min(3, "Give a reason for voiding.").max(300, "The reason is too long."),
})

export async function voidCommissionReceipt(input: z.input<typeof voidSchema>) {
  try {
    const owner = await requireOwner()
    const data = voidSchema.parse(input)
    await prisma.$transaction(async (tx) => {
      const receipt = await tx.supplierCommissionReceipt.findFirst({ where: { id: data.receiptId, organizationId: owner.organizationId } })
      if (!receipt) throw new Error("Receipt not found.")
      const changed = await tx.supplierCommissionReceipt.updateMany({
        where: { id: receipt.id, organizationId: owner.organizationId, status: "ACTIVE" },
        data: { status: "VOIDED", voidedAt: new Date(), voidedById: owner.id, voidedByName: owner.name, voidReason: data.reason },
      })
      if (changed.count === 0) throw new Error("This receipt is already voided.")
      await recordAudit(tx, actorOf(owner), {
        action: "SUPPLIER_COMMISSION_RECEIPT_VOIDED",
        entityType: "SupplierCommissionReceipt",
        entityId: receipt.id,
        description: `${receipt.supplierName}: ${receipt.month} receipt of Rs. ${receipt.amount.toLocaleString("en-LK")} voided. Reason: ${data.reason}`,
      })
    })
    revalidate()
    return { success: true as const, message: "Receipt voided." }
  } catch (error) {
    console.error("voidCommissionReceipt error:", error)
    return failure(error, "Could not void the receipt.")
  }
}

/** Owner only: expected and received supplier commission per month (all suppliers), for the Income report. */
export async function getSupplierCommissionByMonth(from: string, to: string): Promise<Array<{ month: string; expected: number; received: number }>> {
  const owner = await requireOwner()
  const statement = await buildStatement(prisma, owner.organizationId, { from, to })
  const byMonth = new Map<string, { month: string; expected: number; received: number }>()
  for (const row of statement.rows) {
    const entry = byMonth.get(row.month) ?? { month: row.month, expected: 0, received: 0 }
    entry.expected = round2(entry.expected + row.expected)
    entry.received = round2(entry.received + row.received)
    byMonth.set(row.month, entry)
  }
  return [...byMonth.values()]
}
