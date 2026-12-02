"use server"

/**
 * Payables for CREDIT spare parts / accessories GRNs ("Parts Supplier Payments").
 * Balance = GRN total - active payments. Status: Unpaid / Partly paid / Paid / Overdue (balance left after the due date).
 * Cheque payments create (or reuse the model of) the same cheque used for bike payments, so a cheque bounce or cancel
 * voids the linked parts payments too (see supplier-bike-cheques.ts).
 */

import { randomUUID } from "node:crypto"
import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/authorize"
import { parseDateKey } from "@/lib/dates"
import { EPSILON, payableStatus, round2, todayKeyColombo, type PayableStatus } from "@/lib/parts"
import { branchFilter } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

const PERMISSION = "MANAGE_SUPPLIER_PAYMENTS" as const
const day = (key: string) => new Date(`${key}T00:00:00.000Z`)
const dayKey = (d: Date) => d.toISOString().slice(0, 10)
const rs = (n: number) => `Rs. ${new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`

function failure(label: string, error: unknown): { success: false; message: string } {
  console.error(`${label} error:`, error)
  if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
  return { success: false, message: error instanceof Error ? error.message : "Something went wrong." }
}

function revalidateAll() {
  for (const p of ["/dashboard/suppliers/parts-payments", "/dashboard/suppliers/cheques", "/dashboard/suppliers/reports", "/dashboard/parts/spare-parts/grn", "/dashboard/parts/accessories/grn", "/dashboard"]) revalidatePath(p)
  revalidatePath("/dashboard/suppliers/[supplierId]", "page")
}

export interface PartsPayableRow {
  grnId: string
  grnNumber: string
  type: "SPARE_PART" | "ACCESSORY"
  supplierId: string
  supplierName: string
  grnDate: string
  invoiceNo: string | null
  dueDate: string
  total: number
  paid: number
  balance: number
  status: PayableStatus
  payments: Array<{ id: string; date: string; amount: number; method: string; reference: string | null; chequeNumber: string | null; status: "ACTIVE" | "VOIDED"; voidReason: string | null }>
}

export interface PartsPayablesFilters {
  supplierId?: string
  type?: "SPARE_PART" | "ACCESSORY"
  /** "OPEN" = anything with a balance. */
  status?: PayableStatus | "OPEN" | "ALL"
  from?: string // GRN date
  to?: string
}

export interface PartsPayablesOverview {
  rows: PartsPayableRow[]
  suppliers: Array<{ id: string; name: string }>
  totals: { outstanding: number; overdue: number; overdueCount: number; dueThisWeek: number }
}

export async function getPartsPayables(filters: PartsPayablesFilters = {}): Promise<PartsPayablesOverview> {
  const user = await requirePermission(PERMISSION)
  const organizationId = user.organizationId
  const from = parseDateKey(filters.from) ? day(filters.from!) : null
  const to = parseDateKey(filters.to) ? day(filters.to!) : null
  const [grns, suppliers] = await Promise.all([
    prisma.partsGrn.findMany({
      where: {
        organizationId,
        paymentMode: "CREDIT",
        status: "ACTIVE",
        supplierId: filters.supplierId || { not: null },
        ...branchFilter(user),
        ...(filters.type ? { type: filters.type } : {}),
        ...(from || to ? { grnDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      include: { payments: { include: { cheque: { select: { chequeNumber: true } } }, orderBy: { createdAt: "asc" } } },
      orderBy: [{ dueDate: "asc" }, { grnDate: "desc" }],
      take: 1000,
    }),
    prisma.supplier.findMany({ where: { organizationId, kind: { in: ["PARTS", "BOTH"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])
  const today = todayKeyColombo()
  const weekEnd = new Date(Date.now() + 5.5 * 3600_000 + 7 * 86_400_000).toISOString().slice(0, 10)
  const all = grns.map<PartsPayableRow>((g) => {
    const paid = round2(g.payments.filter((p) => p.status === "ACTIVE").reduce((s, p) => s + p.amount, 0))
    const due = dayKey(g.dueDate ?? g.grnDate)
    return {
      grnId: g.id,
      grnNumber: g.grnNumber,
      type: g.type,
      supplierId: g.supplierId as string,
      supplierName: g.sourceName,
      grnDate: dayKey(g.grnDate),
      invoiceNo: g.invoiceNo,
      dueDate: due,
      total: g.total,
      paid,
      balance: round2(g.total - paid),
      status: payableStatus(g.total, paid, due, today),
      payments: g.payments.map((p) => ({ id: p.id, date: dayKey(p.paymentDate), amount: p.amount, method: p.method, reference: p.referenceNo, chequeNumber: p.cheque?.chequeNumber ?? null, status: p.status, voidReason: p.voidReason })),
    }
  })
  const open = all.filter((r) => r.balance > EPSILON)
  const overdue = open.filter((r) => r.status === "OVERDUE")
  const rows = all.filter((r) => (filters.status === "OPEN" ? r.balance > EPSILON : !filters.status || filters.status === "ALL" ? true : r.status === filters.status))
  return {
    rows,
    suppliers,
    totals: {
      outstanding: round2(open.reduce((s, r) => s + r.balance, 0)),
      overdue: round2(overdue.reduce((s, r) => s + r.balance, 0)),
      overdueCount: overdue.length,
      dueThisWeek: round2(open.filter((r) => r.dueDate >= today && r.dueDate <= weekEnd).reduce((s, r) => s + r.balance, 0)),
    },
  }
}

const paySchema = z
  .object({
    supplierId: z.string().trim().min(1),
    items: z.array(z.object({ grnId: z.string().trim().min(1), amount: z.number({ error: "Enter an amount." }).finite().positive("Amount must be greater than zero.").max(1_000_000_000) })).min(1, "Select at least one GRN.").max(100),
    method: z.enum(["Cash", "BankTransfer", "CHEQUE"]),
    paymentDate: z.string().refine((v) => !!parseDateKey(v), "Select a valid date."),
    referenceNo: z.string().trim().max(120).optional(),
    bankName: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.method !== "CHEQUE" || !!v.referenceNo, { message: "Enter the cheque number.", path: ["referenceNo"] })
  .refine((v) => v.method !== "CHEQUE" || !!v.bankName, { message: "Enter the bank on the cheque.", path: ["bankName"] })
  .refine((v) => new Set(v.items.map((i) => i.grnId)).size === v.items.length, { message: "A GRN can appear only once." })

/** Pays one or several GRNs of ONE supplier with one payment (one cheque when paying by cheque). Never above a GRN's balance. */
export async function payPartsGrns(input: z.input<typeof paySchema>): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission(PERMISSION)
    const data = paySchema.parse(input)
    if (data.method !== "CHEQUE" && data.paymentDate > todayKeyColombo()) throw new Error("The payment date cannot be in the future.")
    const actor = { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId }
    const ids = data.items.map((i) => i.grnId).sort()
    const batchId = data.items.length > 1 ? randomUUID() : null

    await prisma.$transaction(async (tx) => {
      const organizationId = user.organizationId
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "PartsGrn" WHERE "organizationId" = ${organizationId} AND "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`)
      const grns = await tx.partsGrn.findMany({ where: { id: { in: ids }, organizationId, supplierId: data.supplierId, paymentMode: "CREDIT", status: "ACTIVE", ...branchFilter(user) }, include: { payments: { where: { status: "ACTIVE" }, select: { amount: true } } } })
      if (grns.length !== ids.length) throw new Error("One or more GRNs were not found for this supplier.")

      let chequeId: string | null = null
      if (data.method === "CHEQUE") {
        const supplier = await tx.supplier.findFirst({ where: { id: data.supplierId, organizationId }, select: { name: true } })
        const duplicate = await tx.supplierBikeCheque.findFirst({
          where: { organizationId, supplierId: data.supplierId, chequeNumber: data.referenceNo!, bankName: { equals: data.bankName!, mode: "insensitive" }, status: { in: ["ISSUED", "PRESENTED", "CLEARED"] } },
          select: { id: true },
        })
        if (duplicate) throw new Error(`Cheque ${data.referenceNo} (${data.bankName}) was already issued to this supplier.`)
        const cheque = await tx.supplierBikeCheque.create({
          data: {
            organizationId,
            supplierId: data.supplierId,
            supplierName: supplier?.name ?? "Supplier",
            chequeNumber: data.referenceNo!,
            bankName: data.bankName!,
            chequeDate: day(data.paymentDate),
            amount: round2(data.items.reduce((s, i) => s + i.amount, 0)),
            note: data.note || null,
            createdById: user.id,
            createdByName: user.name,
            events: { create: { toStatus: "ISSUED", userName: user.name } },
          },
        })
        chequeId = cheque.id
        await recordAudit(tx, actor, { action: "SUPPLIER_BIKE_CHEQUE_ISSUED", entityType: "SupplierBikeCheque", entityId: cheque.id, description: `Cheque ${cheque.chequeNumber} (${cheque.bankName}) dated ${data.paymentDate} for ${rs(cheque.amount)} issued to ${cheque.supplierName} covering ${ids.length} parts GRN(s)` })
      }

      for (const item of data.items) {
        const grn = grns.find((g) => g.id === item.grnId)!
        const paid = round2(grn.payments.reduce((s, p) => s + p.amount, 0))
        const amount = round2(item.amount)
        const balance = round2(grn.total - paid)
        if (amount > balance + EPSILON) throw new Error(`${grn.grnNumber}: the amount is more than its balance (${rs(Math.max(0, balance))}).`)
        const payment = await tx.partsGrnPayment.create({
          data: { organizationId, grnId: grn.id, supplierId: data.supplierId, batchId, chequeId, amount, method: data.method, paymentDate: day(data.paymentDate), referenceNo: data.referenceNo || null, note: data.note || null, createdById: user.id, createdByName: user.name },
        })
        await recordAudit(tx, actor, { action: "PARTS_PAYMENT_RECORDED", entityType: "PartsGrnPayment", entityId: payment.id, branchId: grn.branchId, description: `${grn.grnNumber} (${grn.sourceName}): ${rs(amount)} paid by ${data.method}${data.referenceNo ? ` ref ${data.referenceNo}` : ""}` })
      }
    })
    revalidateAll()
    return { success: true, message: data.items.length > 1 ? `Payment recorded against ${data.items.length} GRNs.` : "Payment recorded." }
  } catch (error) {
    return failure("payPartsGrns", error)
  }
}

/** Voids a cash / bank payment. A cheque payment is cancelled or bounced from Cheque Management instead. */
export async function voidPartsPayment(input: { paymentId: string; reason: string }): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission(PERMISSION)
    const data = z.object({ paymentId: z.string().trim().min(1), reason: z.string().trim().min(3, "Enter a reason.").max(300) }).parse(input)
    await prisma.$transaction(async (tx) => {
      const payment = await tx.partsGrnPayment.findFirst({ where: { id: data.paymentId, organizationId: user.organizationId, grn: branchFilter(user) }, include: { grn: { select: { grnNumber: true, branchId: true } } } })
      if (!payment) throw new Error("Payment not found.")
      if (payment.chequeId) throw new Error("This payment was made by a cheque. Cancel or bounce the cheque in Cheque Management instead.")
      const changed = await tx.partsGrnPayment.updateMany({ where: { id: payment.id, status: "ACTIVE" }, data: { status: "VOIDED", voidedAt: new Date(), voidedByName: user.name, voidReason: data.reason } })
      if (changed.count !== 1) throw new Error("This payment is already voided.")
      await recordAudit(tx, { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId }, { action: "PARTS_PAYMENT_VOIDED", entityType: "PartsGrnPayment", entityId: payment.id, branchId: payment.grn.branchId, description: `${payment.grn.grnNumber}: ${rs(payment.amount)} payment voided. Reason: ${data.reason}` })
    })
    revalidateAll()
    return { success: true, message: "Payment voided. The balance is back up." }
  } catch (error) {
    return failure("voidPartsPayment", error)
  }
}
