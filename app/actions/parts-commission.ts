"use server"

/**
 * Supplier PARTS commission: what each supplier owes the dealership each month on the spare parts / accessories bought
 * from it on the SUPPLIER_COMMISSION rule, and what has been received. Dealership income, so every function is OWNER ONLY.
 * The figures come from lib/parts-commission-server.ts; this file adds the lines behind a row and the receipts.
 */

import { revalidatePath } from "next/cache"
import { z } from "zod"
import type { Prisma } from "@prisma/client"
import { recordAudit } from "@/lib/audit"
import { requireOwner } from "@/lib/authorize"
import { colomboMonthKey, parseDateKey, parseMonthKey } from "@/lib/dates"
import {
  buildPartsCommissionStatement,
  COMMISSION_EPS as EPS,
  monthKeyOf,
  monthRange,
  round2,
  type PartsCommissionFilters,
  type PartsCommissionStatement,
} from "@/lib/parts-commission-server"
import { prisma } from "@/lib/prisma"

type Client = Prisma.TransactionClient | typeof prisma

const PAGE = "/dashboard/suppliers/commission"
const METHODS = ["Cash", "BankTransfer", "CHEQUE"] as const

function revalidate() {
  revalidatePath(PAGE)
  revalidatePath("/dashboard")
  revalidatePath("/dashboard/reports/income")
}

function failure(error: unknown, fallback: string) {
  if (error instanceof z.ZodError) return { success: false as const, error: error.issues[0]?.message ?? fallback }
  return { success: false as const, error: error instanceof Error ? error.message : fallback }
}

function actorOf(owner: { id: string; name: string; organizationId: string; branchId?: string | null }) {
  return { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }
}

const rs = (n: number) => `Rs. ${n.toLocaleString("en-LK")}`

export async function getPartsCommissionStatement(filters: PartsCommissionFilters = {}): Promise<PartsCommissionStatement> {
  const owner = await requireOwner()
  return buildPartsCommissionStatement(prisma, owner.organizationId, filters)
}

/** Owner dashboard card: parts commission still to receive (ended months) and what is building up this month. */
export async function getPartsCommissionPending(): Promise<{ pending: number; thisMonth: number; rows: number } | null> {
  try {
    const owner = await requireOwner()
    const current = colomboMonthKey(new Date())
    const parsed = parseMonthKey(current)!
    const start = new Date(Date.UTC(parsed.year, parsed.month - 23, 1))
    const statement = await buildPartsCommissionStatement(prisma, owner.organizationId, { from: monthKeyOf(start.getUTCFullYear(), start.getUTCMonth()), to: current })
    let pending = 0
    let thisMonth = 0
    let rows = 0
    for (const row of statement.rows) {
      const open = Math.max(0, row.expected - row.received)
      if (row.month === current) thisMonth += open
      else if (open > EPS) {
        pending += open
        rows += 1
      }
    }
    return { pending: round2(pending), thisMonth: round2(thisMonth), rows }
  } catch (error) {
    console.error("getPartsCommissionPending error:", error)
    return null
  }
}

/** Owner only: expected and received parts commission per month (all suppliers), for the Income report. */
export async function getPartsCommissionByMonth(from: string, to: string): Promise<Array<{ month: string; expected: number; received: number }>> {
  const owner = await requireOwner()
  const statement = await buildPartsCommissionStatement(prisma, owner.organizationId, { from, to })
  const byMonth = new Map<string, { month: string; expected: number; received: number }>()
  for (const row of statement.rows) {
    const entry = byMonth.get(row.month) ?? { month: row.month, expected: 0, received: 0 }
    entry.expected = round2(entry.expected + row.expected)
    entry.received = round2(entry.received + row.received)
    byMonth.set(row.month, entry)
  }
  return [...byMonth.values()]
}

// ---------------------------------------------------------------------------------------------
// The lines behind one statement row
// ---------------------------------------------------------------------------------------------

export interface PartsCommissionLineRow {
  kind: "SOLD" | "PURCHASED"
  date: string
  reference: string
  /** Where the invoice / GRN opens (null when there is no page for it). */
  href: string | null
  sku: string
  itemName: string
  quantity: number
  /** Sold value (SOLD) or quantity x list price (PURCHASED). */
  value: number
  percent: number
  commission: number
  /** false: a cancelled sale, shown but not counted. */
  counted: boolean
}

export async function getPartsCommissionLines(input: { supplierId: string; month: string }): Promise<PartsCommissionLineRow[]> {
  const owner = await requireOwner()
  if (!parseMonthKey(input.month)) return []
  const range = monthRange({ from: input.month, to: input.month })
  const organizationId = owner.organizationId
  const [sold, purchased] = await Promise.all([
    prisma.partSaleAllocation.findMany({
      where: { organizationId, supplierId: input.supplierId, commissionBasis: "SOLD", soldAt: { gte: range.first, lte: range.last } },
      select: {
        soldAt: true,
        soldValue: true,
        quantity: true,
        commissionPercent: true,
        active: true,
        saleLine: { select: { sku: true, itemName: true, saleId: true, partsSaleId: true, sale: { select: { invoiceNumber: true } }, partsSale: { select: { invoiceNumber: true } } } },
      },
      orderBy: { soldAt: "asc" },
    }),
    prisma.partsGrnLine.findMany({
      where: { commissionBasis: "PURCHASED", commissionPercent: { not: null }, grn: { organizationId, status: "ACTIVE", supplierId: input.supplierId, grnDate: { gte: range.grnFirst, lte: range.grnLast } } },
      select: { quantity: true, unitCost: true, commissionPercent: true, item: { select: { sku: true, name: true } }, grn: { select: { id: true, grnNumber: true, grnDate: true, type: true } } },
      orderBy: { grn: { grnDate: "asc" } },
    }),
  ])
  const rows: PartsCommissionLineRow[] = []
  for (const a of sold) {
    const pct = a.commissionPercent ?? 0
    rows.push({
      kind: "SOLD",
      date: a.soldAt.toISOString(),
      reference: a.saleLine.sale?.invoiceNumber ?? a.saleLine.partsSale?.invoiceNumber ?? "-",
      href: a.saleLine.saleId ? `/dashboard/sales/${a.saleLine.saleId}/invoice` : a.saleLine.partsSaleId ? `/dashboard/sales/parts/${a.saleLine.partsSaleId}/invoice` : null,
      sku: a.saleLine.sku,
      itemName: a.saleLine.itemName,
      quantity: a.quantity,
      value: a.soldValue,
      percent: pct,
      commission: round2((a.soldValue * pct) / 100),
      counted: a.active,
    })
  }
  for (const l of purchased) {
    const pct = l.commissionPercent ?? 0
    const value = round2(l.quantity * l.unitCost)
    rows.push({
      kind: "PURCHASED",
      date: l.grn.grnDate.toISOString(),
      reference: l.grn.grnNumber,
      href: `/dashboard/parts/${l.grn.type === "SPARE_PART" ? "spare-parts" : "accessories"}/grn`,
      sku: l.item.sku,
      itemName: l.item.name,
      quantity: l.quantity,
      value,
      percent: pct,
      commission: round2((value * pct) / 100),
      counted: true,
    })
  }
  return rows
}

// ---------------------------------------------------------------------------------------------
// Receipts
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
  // Noon UTC (17:30 in Colombo): the same calendar day in UTC and in Sri Lanka.
  return new Date(Date.UTC(day.year, day.month, day.day, 12))
}

async function monthFigures(client: Client, organizationId: string, supplierId: string, month: string) {
  const statement = await buildPartsCommissionStatement(client, organizationId, { from: month, to: month, supplierId })
  return statement.rows[0] ?? null
}

export async function recordPartsCommissionReceipt(input: z.input<typeof recordSchema>) {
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
        error: `This would make the received total ${rs(received + amount)}, more than the expected ${rs(expected)}. Confirm to record it anyway.`,
      }
    }

    await prisma.$transaction(async (tx) => {
      const receipt = await tx.partsCommissionReceipt.create({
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
        action: "PARTS_COMMISSION_RECEIVED",
        entityType: "PartsCommissionReceipt",
        entityId: receipt.id,
        description: `${supplier.name}: ${rs(amount)} of the ${data.month} parts commission received on ${data.receivedAt} by ${data.method}${data.reference ? ` (ref ${data.reference})` : ""}. Expected ${rs(expected)}, received before ${rs(received)}.`,
      })
    })
    revalidate()
    return { success: true as const, message: `Recorded ${rs(amount)} from ${supplier.name}.` }
  } catch (error) {
    console.error("recordPartsCommissionReceipt error:", error)
    return failure(error, "Could not record the receipt.")
  }
}

const editSchema = z.object({
  receiptId: z.string().trim().min(1),
  ...receiptFields,
  reason: z.string().trim().min(3, "Give a reason for the change.").max(300, "The reason is too long."),
  confirmOver: z.boolean().optional(),
})

export async function editPartsCommissionReceipt(input: z.input<typeof editSchema>) {
  try {
    const owner = await requireOwner()
    const data = editSchema.parse(input)
    const receivedAt = receiptDay(data.receivedAt)
    if (!receivedAt) return { success: false as const, error: "Enter a valid date." }
    const receipt = await prisma.partsCommissionReceipt.findFirst({ where: { id: data.receiptId, organizationId: owner.organizationId } })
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
        error: `The received total would be ${rs(others + amount)}, more than the expected ${rs(expected)}. Confirm to save anyway.`,
      }
    }

    await prisma.$transaction(async (tx) => {
      // Compare-and-set: only an ACTIVE receipt that is still as we read it can change.
      const changed = await tx.partsCommissionReceipt.updateMany({
        where: { id: receipt.id, organizationId: owner.organizationId, status: "ACTIVE", updatedAt: receipt.updatedAt },
        data: { amount, receivedAt, method: data.method, reference: data.reference || null, note: data.note || null, editReason: data.reason },
      })
      if (changed.count === 0) throw new Error("This receipt was changed by someone else. Reload and try again.")
      await recordAudit(tx, actorOf(owner), {
        action: "PARTS_COMMISSION_RECEIPT_EDITED",
        entityType: "PartsCommissionReceipt",
        entityId: receipt.id,
        description: `${receipt.supplierName}: ${receipt.month} parts commission receipt changed from ${rs(receipt.amount)} (${receipt.receivedAt.toISOString().slice(0, 10)}, ${receipt.method ?? "no method"}) to ${rs(amount)} (${data.receivedAt}, ${data.method}). Reason: ${data.reason}`,
      })
    })
    revalidate()
    return { success: true as const, message: "Receipt updated." }
  } catch (error) {
    console.error("editPartsCommissionReceipt error:", error)
    return failure(error, "Could not update the receipt.")
  }
}

const voidSchema = z.object({
  receiptId: z.string().trim().min(1),
  reason: z.string().trim().min(3, "Give a reason for voiding.").max(300, "The reason is too long."),
})

export async function voidPartsCommissionReceipt(input: z.input<typeof voidSchema>) {
  try {
    const owner = await requireOwner()
    const data = voidSchema.parse(input)
    await prisma.$transaction(async (tx) => {
      const receipt = await tx.partsCommissionReceipt.findFirst({ where: { id: data.receiptId, organizationId: owner.organizationId } })
      if (!receipt) throw new Error("Receipt not found.")
      const changed = await tx.partsCommissionReceipt.updateMany({
        where: { id: receipt.id, organizationId: owner.organizationId, status: "ACTIVE" },
        data: { status: "VOIDED", voidedAt: new Date(), voidedById: owner.id, voidedByName: owner.name, voidReason: data.reason },
      })
      if (changed.count === 0) throw new Error("This receipt is already voided.")
      await recordAudit(tx, actorOf(owner), {
        action: "PARTS_COMMISSION_RECEIPT_VOIDED",
        entityType: "PartsCommissionReceipt",
        entityId: receipt.id,
        description: `${receipt.supplierName}: ${receipt.month} parts commission receipt of ${rs(receipt.amount)} voided. Reason: ${data.reason}`,
      })
    })
    revalidate()
    return { success: true as const, message: "Receipt voided." }
  } catch (error) {
    console.error("voidPartsCommissionReceipt error:", error)
    return failure(error, "Could not void the receipt.")
  }
}
