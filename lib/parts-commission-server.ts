import { allLimited } from "@/lib/db-concurrency"
import type { Prisma } from "@prisma/client"
import { colomboDayRange, colomboMonthKey, parseMonthKey } from "@/lib/dates"
import { prisma } from "@/lib/prisma"

/**
 * Supplier PARTS commission (rule SUPPLIER_COMMISSION): the dealership pays the supplier the full list price and sells at it,
 * and the supplier pays a commission % monthly. Owner only (callers check). Pure reads: nothing is written here.
 *
 * Each GRN line keeps the % and basis in force when it was saved, and every sold unit is matched to a GRN lot (see
 * lib/parts-lots-server.ts), so a later change of the setting never moves old months:
 *   - basis SOLD: the value the units sold for, in the month they were sold (cancelled sales drop out)
 *   - basis PURCHASED: qty x list price of the GRN line, in the month of the GRN (voided GRNs drop out)
 */

type Client = Prisma.TransactionClient | typeof prisma

export type PartsCommissionStatus = "NONE" | "PENDING" | "PARTLY" | "RECEIVED" | "OVER"
export type PartsCommissionRowBasis = "SOLD" | "PURCHASED" | "MIXED"

export interface PartsCommissionReceiptLine {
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

export interface PartsCommissionRow {
  key: string
  supplierId: string
  supplierName: string
  month: string
  monthLabel: string
  basis: PartsCommissionRowBasis
  /** Value the commission is worked out on (sold value and/or purchased value). */
  base: number
  /** The commission %: the % of the lines, or the blended % when they differ. */
  percent: number
  mixedPercent: boolean
  expected: number
  /** Active receipts only (voided ones never count). */
  received: number
  difference: number
  status: PartsCommissionStatus
  needsReview: boolean
  reviewNote: string | null
  cancelledLines: number
  receipts: PartsCommissionReceiptLine[]
}

export interface PartsCommissionFilters {
  supplierId?: string
  /** "YYYY-MM"; default: five months back. */
  from?: string
  /** "YYYY-MM"; default: the current month. */
  to?: string
  status?: string
}

export interface PartsCommissionStatement {
  from: string
  to: string
  rows: PartsCommissionRow[]
  suppliers: Array<{ id: string; name: string }>
  totals: { base: number; expected: number; received: number; difference: number; pending: number }
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const COMMISSION_EPS = 0.005
const MAX_MONTHS = 36
const STATUS_VALUES: PartsCommissionStatus[] = ["NONE", "PENDING", "PARTLY", "RECEIVED", "OVER"]

export function statusOf(expected: number, received: number): PartsCommissionStatus {
  if (expected <= COMMISSION_EPS && received <= COMMISSION_EPS) return "NONE"
  if (received <= COMMISSION_EPS) return "PENDING"
  if (received < expected - COMMISSION_EPS) return "PARTLY"
  if (received > expected + COMMISSION_EPS) return "OVER"
  return "RECEIVED"
}

export function monthKeyOf(year: number, monthIndex: number) {
  const d = new Date(Date.UTC(year, monthIndex, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

export function monthLabelOf(key: string) {
  const parsed = parseMonthKey(key)!
  return new Date(Date.UTC(parsed.year, parsed.month, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

/** The first and last instant (Colombo) of a "YYYY-MM" range, and its month keys. */
export function monthRange(filters: { from?: string; to?: string }) {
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
  const firstParsed = parseMonthKey(from)!
  const lastParsed = parseMonthKey(to)!
  return {
    months,
    from,
    to,
    first: colomboDayRange(firstParsed.year, firstParsed.month, 1).start,
    last: colomboDayRange(lastParsed.year, lastParsed.month + 1, 0).end,
    // GRN dates are stored as UTC midnight of the calendar day.
    grnFirst: new Date(`${from}-01T00:00:00.000Z`),
    grnLast: new Date(Date.UTC(lastParsed.year, lastParsed.month + 1, 0, 23, 59, 59, 999)),
  }
}

interface Bucket {
  supplierId: string
  month: string
  soldBase: number
  purchasedBase: number
  expected: number
  percents: Set<number>
  cancelled: number
}

export async function buildPartsCommissionStatement(client: Client, organizationId: string, filters: PartsCommissionFilters): Promise<PartsCommissionStatement> {
  const range = monthRange(filters)
  const supplierFilter = filters.supplierId?.trim() || undefined

  const [suppliers, receipts, sold, purchased] = await allLimited([
    () => client.supplier.findMany({ where: { organizationId }, select: { id: true, name: true, kind: true }, orderBy: { name: "asc" } }),
    () => client.partsCommissionReceipt.findMany({ where: { organizationId, month: { gte: range.from, lte: range.to } }, orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }] }),
    () => client.partSaleAllocation.findMany({
      where: { organizationId, supplierId: supplierFilter ?? { not: null }, commissionBasis: "SOLD", soldAt: { gte: range.first, lte: range.last } },
      select: { supplierId: true, soldAt: true, soldValue: true, commissionPercent: true, active: true },
    }),
    () => client.partsGrnLine.findMany({
      where: {
        commissionBasis: "PURCHASED",
        commissionPercent: { not: null },
        grn: { organizationId, status: "ACTIVE", supplierId: supplierFilter ?? { not: null }, grnDate: { gte: range.grnFirst, lte: range.grnLast } },
      },
      select: { quantity: true, unitCost: true, commissionPercent: true, grn: { select: { supplierId: true, grnDate: true } } },
    }),
  ])

  const buckets = new Map<string, Bucket>()
  const bucketOf = (supplierId: string, month: string) => {
    const key = `${supplierId}|${month}`
    let b = buckets.get(key)
    if (!b) {
      b = { supplierId, month, soldBase: 0, purchasedBase: 0, expected: 0, percents: new Set(), cancelled: 0 }
      buckets.set(key, b)
    }
    return b
  }
  for (const a of sold) {
    if (!a.supplierId) continue
    const b = bucketOf(a.supplierId, colomboMonthKey(a.soldAt))
    if (!a.active) {
      b.cancelled += 1
      continue
    }
    b.soldBase += a.soldValue
    b.expected += (a.soldValue * (a.commissionPercent ?? 0)) / 100
    b.percents.add(a.commissionPercent ?? 0)
  }
  for (const l of purchased) {
    if (!l.grn.supplierId) continue
    const value = l.quantity * l.unitCost
    const b = bucketOf(l.grn.supplierId, l.grn.grnDate.toISOString().slice(0, 7))
    b.purchasedBase += value
    b.expected += (value * (l.commissionPercent ?? 0)) / 100
    b.percents.add(l.commissionPercent ?? 0)
  }

  const receiptsOf = new Map<string, typeof receipts>()
  for (const r of receipts) {
    const key = `${r.supplierId}|${r.month}`
    receiptsOf.set(key, [...(receiptsOf.get(key) ?? []), r])
    if (!supplierFilter || r.supplierId === supplierFilter) bucketOf(r.supplierId, r.month)
  }
  const nameOf = new Map(suppliers.map((s) => [s.id, s.name]))

  const rows: PartsCommissionRow[] = []
  for (const b of buckets.values()) {
    if (supplierFilter && b.supplierId !== supplierFilter) continue
    const key = `${b.supplierId}|${b.month}`
    const list = receiptsOf.get(key) ?? []
    const received = round2(list.filter((r) => r.status === "ACTIVE").reduce((sum, r) => sum + r.amount, 0))
    const base = round2(b.soldBase + b.purchasedBase)
    const expected = round2(b.expected)
    const percents = [...b.percents]
    const basis: PartsCommissionRowBasis = b.soldBase > 0 && b.purchasedBase > 0 ? "MIXED" : b.purchasedBase > 0 ? "PURCHASED" : "SOLD"
    // A cancelled sale only needs a second look when money was already received on the old figure.
    const reviewNote =
      b.cancelled > 0 && received > COMMISSION_EPS && Math.abs(received - expected) > COMMISSION_EPS
        ? `${b.cancelled} sold line(s) of this supplier's parts were cancelled; the expected commission was recalculated, the received amounts were not touched.`
        : null
    rows.push({
      key,
      supplierId: b.supplierId,
      supplierName: nameOf.get(b.supplierId) ?? list[0]?.supplierName ?? "Supplier",
      month: b.month,
      monthLabel: monthLabelOf(b.month),
      basis,
      base,
      percent: percents.length === 1 ? percents[0] : base > 0 ? round2((expected / base) * 100) : (percents[0] ?? 0),
      mixedPercent: percents.length > 1,
      expected,
      received,
      difference: round2(received - expected),
      status: statusOf(expected, received),
      needsReview: reviewNote !== null,
      reviewNote,
      cancelledLines: b.cancelled,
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
  rows.sort((a, b) => b.month.localeCompare(a.month) || a.supplierName.localeCompare(b.supplierName))

  const wanted = STATUS_VALUES.find((s) => s === filters.status)
  const shown = wanted ? rows.filter((row) => row.status === wanted) : rows
  return {
    from: range.from,
    to: range.to,
    rows: shown,
    suppliers: suppliers.filter((s) => s.kind !== "BIKES").map((s) => ({ id: s.id, name: s.name })),
    totals: {
      base: round2(shown.reduce((s, r) => s + r.base, 0)),
      expected: round2(shown.reduce((s, r) => s + r.expected, 0)),
      received: round2(shown.reduce((s, r) => s + r.received, 0)),
      difference: round2(shown.reduce((s, r) => s + r.difference, 0)),
      pending: round2(shown.reduce((s, r) => s + (r.expected > r.received + COMMISSION_EPS ? r.expected - r.received : 0), 0)),
    },
  }
}
