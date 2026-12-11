"use server"

/**
 * Cheque Management for supplier BIKE payments. A cheque is created when a bike payment (single or bulk) is made by cheque;
 * one cheque can cover several payment lines. Flow: Issued -> Presented -> Cleared / Bounced / Cancelled.
 * Bounced or Cancelled: every linked payment is voided in the same transaction, so the bikes' balances go back up.
 */

import { allLimited } from "@/lib/db-concurrency"
import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/authorize"
import { parseDateKey } from "@/lib/dates"
import { branchFilter } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

export type BikeChequeStatusKey = "ISSUED" | "PRESENTED" | "CLEARED" | "BOUNCED" | "CANCELLED"

export interface BikeChequeLine {
  paymentId: string
  chassisNumber: string
  modelName: string
  amount: number
  status: "ACTIVE" | "VOIDED"
}

export interface BikeChequeEventRow {
  fromStatus: BikeChequeStatusKey | null
  toStatus: BikeChequeStatusKey
  note: string | null
  userName: string | null
  createdAt: string
}

export interface BikeChequeRow {
  id: string
  chequeNumber: string
  bankName: string
  chequeDate: string // YYYY-MM-DD
  amount: number
  status: BikeChequeStatusKey
  statusReason: string | null
  supplierId: string | null
  supplierName: string
  note: string | null
  createdByName: string
  createdAt: string
  /** Open cheque (issued or presented) dated within the next 7 days (or already past). */
  dueThisWeek: boolean
  lines: BikeChequeLine[]
  events: BikeChequeEventRow[]
}

export interface BikeChequeFilters {
  /** "OPEN" = issued + presented. Default: all. */
  status?: BikeChequeStatusKey | "OPEN" | "ALL"
  supplierId?: string
  from?: string // YYYY-MM-DD, cheque date
  to?: string
  dueThisWeek?: boolean
}

export interface BikeChequeOverview {
  rows: BikeChequeRow[]
  suppliers: Array<{ id: string; name: string }>
  counts: Record<BikeChequeStatusKey, number>
  dueThisWeek: { count: number; amount: number }
}

const PERMISSION = "MANAGE_SUPPLIER_PAYMENTS" as const

/** One cheque can cover bike payment lines OR spare-parts GRN payments: visible when any of its lines is in the viewer's branch. */
function visibleTo(user: Parameters<typeof branchFilter>[0]): Prisma.SupplierBikeChequeWhereInput {
  return { OR: [{ payments: { some: { payable: { grn: branchFilter(user) } } } }, { partsPayments: { some: { grn: branchFilter(user) } } }] }
}
const STATUSES: BikeChequeStatusKey[] = ["ISSUED", "PRESENTED", "CLEARED", "BOUNCED", "CANCELLED"]
const NEXT: Record<BikeChequeStatusKey, BikeChequeStatusKey[]> = {
  ISSUED: ["PRESENTED", "CANCELLED"],
  PRESENTED: ["CLEARED", "BOUNCED", "CANCELLED"],
  CLEARED: [],
  BOUNCED: [],
  CANCELLED: [],
}
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const rs = (n: number) => `Rs. ${new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`
const todayKey = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
const addDays = (key: string, days: number) => new Date(new Date(`${key}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10)

function revalidateAll() {
  for (const path of ["/dashboard/suppliers/bike-payments", "/dashboard/suppliers/parts-payments", "/dashboard/suppliers/cheques", "/dashboard/suppliers/reports", "/dashboard"]) {
    revalidatePath(path)
  }
  revalidatePath("/dashboard/suppliers/[supplierId]", "page")
}

export async function getBikeCheques(filters: BikeChequeFilters = {}): Promise<BikeChequeOverview> {
  const user = await requirePermission(PERMISSION)
  const organizationId = user.organizationId
  const today = todayKey()
  const weekEnd = addDays(today, 7)

  const status = STATUSES.find((s) => s === filters.status)
  const from = parseDateKey(filters.from) ? new Date(`${filters.from}T00:00:00.000Z`) : null
  const to = parseDateKey(filters.to) ? new Date(`${filters.to}T00:00:00.000Z`) : null
  // Branch-restricted staff see the cheques that cover bikes of their own branch.
  const where: Prisma.SupplierBikeChequeWhereInput = {
    organizationId,
    ...visibleTo(user),
    ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
    ...(status ? { status } : filters.status === "OPEN" ? { status: { in: ["ISSUED", "PRESENTED"] } } : {}),
    ...(filters.dueThisWeek ? { status: { in: ["ISSUED", "PRESENTED"] }, chequeDate: { lte: new Date(`${weekEnd}T00:00:00.000Z`) } } : {}),
    ...(from || to ? { chequeDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  }

  const [cheques, suppliers, grouped, open] = await allLimited([
    () => prisma.supplierBikeCheque.findMany({
      where,
      orderBy: [{ chequeDate: "asc" }, { createdAt: "desc" }],
      take: 500,
      include: {
        payments: { select: { id: true, amount: true, status: true, payable: { select: { vehicle: { select: { chassisNumber: true, vehicleModel: { select: { brand: true, modelName: true } } } } } } } },
        partsPayments: { select: { id: true, amount: true, status: true, grn: { select: { grnNumber: true, type: true } } } },
        events: { orderBy: { createdAt: "asc" } },
      },
    }),
    () => prisma.supplier.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.supplierBikeCheque.groupBy({ by: ["status"], where: { organizationId, ...visibleTo(user) }, _count: { _all: true } }),
    () => prisma.supplierBikeCheque.aggregate({
      where: { organizationId, status: { in: ["ISSUED", "PRESENTED"] }, chequeDate: { lte: new Date(`${weekEnd}T00:00:00.000Z`) }, ...visibleTo(user) },
      _count: { _all: true },
      _sum: { amount: true },
    }),
  ])

  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<BikeChequeStatusKey, number>
  for (const g of grouped) counts[g.status] = g._count._all

  return {
    rows: cheques.map((c) => {
      const dateKey = c.chequeDate.toISOString().slice(0, 10)
      return {
        id: c.id,
        chequeNumber: c.chequeNumber,
        bankName: c.bankName,
        chequeDate: dateKey,
        amount: c.amount,
        status: c.status,
        statusReason: c.statusReason,
        supplierId: c.supplierId,
        supplierName: c.supplierName,
        note: c.note,
        createdByName: c.createdByName,
        createdAt: c.createdAt.toISOString(),
        dueThisWeek: (c.status === "ISSUED" || c.status === "PRESENTED") && dateKey <= weekEnd,
        lines: [
          ...c.payments.map((p) => ({
            paymentId: p.id,
            chassisNumber: p.payable.vehicle.chassisNumber,
            modelName: p.payable.vehicle.vehicleModel ? `${p.payable.vehicle.vehicleModel.brand} ${p.payable.vehicle.vehicleModel.modelName}` : "-",
            amount: p.amount,
            status: p.status,
          })),
          // Spare parts / accessories GRN payments: the GRN number is shown where a bike shows its chassis number.
          ...c.partsPayments.map((p) => ({
            paymentId: p.id,
            chassisNumber: p.grn.grnNumber,
            modelName: p.grn.type === "SPARE_PART" ? "Spare parts GRN" : "Accessories GRN",
            amount: p.amount,
            status: p.status,
          })),
        ],
        events: c.events.map((e) => ({
          fromStatus: e.fromStatus,
          toStatus: e.toStatus,
          note: e.note,
          userName: e.userName,
          createdAt: e.createdAt.toISOString(),
        })),
      }
    }),
    suppliers,
    counts,
    dueThisWeek: { count: open._count._all, amount: round2(open._sum.amount ?? 0) },
  }
}

const transitionSchema = z.object({
  chequeId: z.string().trim().min(1),
  to: z.enum(["PRESENTED", "CLEARED", "BOUNCED", "CANCELLED"]),
  reason: z.string().trim().max(300).optional(),
})

type Result = { success: true; message: string } | { success: false; message: string }

/**
 * Moves a cheque to its next status. Bounced / Cancelled need a reason and void every linked payment (exactly once,
 * inside the same transaction, with the payable rows locked so a balance can never be read half-way).
 */
export async function transitionBikeCheque(input: z.infer<typeof transitionSchema>): Promise<Result> {
  try {
    const user = await requirePermission(PERMISSION)
    const actor = { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId }
    const data = transitionSchema.parse(input)
    const voids = data.to === "BOUNCED" || data.to === "CANCELLED"
    if (voids && (data.reason ?? "").length < 3) return { success: false, message: data.to === "BOUNCED" ? "Enter the reason the cheque bounced." : "Enter the reason for cancelling the cheque." }

    const voidedCount = await prisma.$transaction(async (tx) => {
      const visible = await tx.supplierBikeCheque.findFirst({
        where: { id: data.chequeId, organizationId: user.organizationId, ...visibleTo(user) },
        select: { id: true },
      })
      if (!visible) throw new Error("Cheque not found.")
      // One writer at a time per cheque: a double click or two people cannot both change it.
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "SupplierBikeCheque" WHERE "id" = ${data.chequeId} FOR UPDATE`)
      const cheque = await tx.supplierBikeCheque.findUniqueOrThrow({
        where: { id: data.chequeId },
        include: {
          payments: { include: { payable: { select: { id: true, vehicle: { select: { chassisNumber: true } } } } } },
          partsPayments: { include: { grn: { select: { grnNumber: true, branchId: true } } } },
        },
      })
      if (!NEXT[cheque.status].includes(data.to)) {
        throw new Error(`A ${cheque.status.toLowerCase()} cheque cannot be marked ${data.to.toLowerCase()}.`)
      }
      const now = new Date()
      await tx.supplierBikeCheque.update({
        where: { id: cheque.id },
        data: {
          status: data.to,
          statusReason: voids ? data.reason : cheque.statusReason,
          ...(data.to === "PRESENTED" ? { presentedAt: now } : {}),
          ...(data.to === "CLEARED" ? { clearedAt: now } : {}),
          ...(data.to === "BOUNCED" ? { bouncedAt: now } : {}),
          ...(data.to === "CANCELLED" ? { cancelledAt: now } : {}),
          events: { create: { fromStatus: cheque.status, toStatus: data.to, note: data.reason || null, userName: user.name } },
        },
      })

      let voided = 0
      if (voids) {
        const payableIds = [...new Set(cheque.payments.map((p) => p.payableId))].sort()
        if (payableIds.length > 0) {
          await tx.$queryRaw(
            Prisma.sql`SELECT "id" FROM "SupplierBikePayable" WHERE "organizationId" = ${user.organizationId} AND "id" IN (${Prisma.join(payableIds)}) ORDER BY "id" FOR UPDATE`,
          )
        }
        for (const payment of cheque.payments) {
          const changed = await tx.supplierBikePayment.updateMany({
            where: { id: payment.id, status: "ACTIVE" },
            data: {
              status: "VOIDED",
              voidedAt: now,
              voidedByName: user.name,
              voidReason: `Cheque ${cheque.chequeNumber} ${data.to === "BOUNCED" ? "bounced" : "cancelled"}: ${data.reason}`,
            },
          })
          if (changed.count !== 1) continue
          voided += 1
          await tx.supplierBikePayable.update({ where: { id: payment.payableId }, data: { version: { increment: 1 } } })
          await recordAudit(tx, actor, {
            action: "SUPPLIER_BIKE_PAYMENT_VOIDED",
            entityType: "SupplierBikePayment",
            entityId: payment.id,
            description: `${payment.payable.vehicle.chassisNumber}: ${rs(payment.amount)} payment voided because cheque ${cheque.chequeNumber} ${data.to === "BOUNCED" ? "bounced" : "was cancelled"}. Reason: ${data.reason}`,
          })
        }
      }
      if (voids) {
        // Spare parts / accessories GRN payments made with this cheque are voided too: the GRN balance goes back up.
        for (const payment of cheque.partsPayments) {
          const changed = await tx.partsGrnPayment.updateMany({
            where: { id: payment.id, status: "ACTIVE" },
            data: {
              status: "VOIDED",
              voidedAt: now,
              voidedByName: user.name,
              voidReason: `Cheque ${cheque.chequeNumber} ${data.to === "BOUNCED" ? "bounced" : "cancelled"}: ${data.reason}`,
            },
          })
          if (changed.count !== 1) continue
          voided += 1
          await recordAudit(tx, actor, {
            action: "PARTS_PAYMENT_VOIDED",
            entityType: "PartsGrnPayment",
            entityId: payment.id,
            branchId: payment.grn.branchId,
            description: `${payment.grn.grnNumber}: ${rs(payment.amount)} payment voided because cheque ${cheque.chequeNumber} ${data.to === "BOUNCED" ? "bounced" : "was cancelled"}. Reason: ${data.reason}`,
          })
        }
      }
      await recordAudit(tx, actor, {
        action: "SUPPLIER_BIKE_CHEQUE_STATUS_CHANGED",
        entityType: "SupplierBikeCheque",
        entityId: cheque.id,
        description: `Cheque ${cheque.chequeNumber} (${cheque.bankName}, ${rs(cheque.amount)}, ${cheque.supplierName}): ${cheque.status} -> ${data.to}${data.reason ? `. Reason: ${data.reason}` : ""}${voids ? `. ${voided} payment line(s) voided` : ""}`,
      })
      return voided
    })

    revalidateAll()
    const label = { PRESENTED: "presented", CLEARED: "cleared", BOUNCED: "bounced", CANCELLED: "cancelled" }[data.to]
    return {
      success: true,
      message: voids ? `Cheque marked ${label}. ${voidedCount} payment line(s) voided: the balances are back up.` : `Cheque marked ${label}.`,
    }
  } catch (error) {
    console.error("transitionBikeCheque error:", error)
    if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
    return { success: false, message: error instanceof Error ? error.message : "Could not change the cheque." }
  }
}

