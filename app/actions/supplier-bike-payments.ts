"use server"

/**
 * Supplier payments per bike. The dealership pays the supplier for each bike after that bike is sold.
 * The DO amount and the supplier target commission are display-only and never change a balance.
 *
 * Every function checks MANAGE_SUPPLIER_PAYMENTS (owners always pass) on the server, scopes by organization (and
 * branch for branch-restricted users), writes inside a transaction with the payable rows locked, and audits.
 */

import { randomUUID } from "node:crypto"
import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireOwner, requirePermission } from "@/lib/authorize"
import { branchFilter, isOwner } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { activeSale } from "@/lib/sale-status"
import { EPSILON, PAY_METHODS, round2, type SupplierBikeFilters, type SupplierBikeOverview } from "@/lib/supplier-bike-payments"
import { loadSupplierBikeOverview } from "@/lib/supplier-bike-payments-server"

type Tx = Prisma.TransactionClient
type Result<T = object> = ({ success: true; message: string } & T) | { success: false; message: string }

const PERMISSION = "MANAGE_SUPPLIER_PAYMENTS" as const

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid date.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  }, "Select a valid date.")

const amountSchema = z.number({ error: "Enter an amount." }).finite("Enter an amount.").positive("Amount must be greater than zero.").max(1_000_000_000)
const moneySchema = (label: string) =>
  z.number({ error: `${label} must be a number.` }).finite(`${label} must be a number.`).min(0, `${label} cannot be negative.`).max(1_000_000_000, `${label} is too large.`)
const reasonSchema = z.string().trim().min(3, "Enter a reason.").max(300, "The reason is too long.")

async function requireSupplierPaymentsUser() {
  const user = await requirePermission(PERMISSION)
  const actor = { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId }
  return { user, organizationId: user.organizationId, actor }
}

function failure(label: string, error: unknown): { success: false; message: string } {
  console.error(`${label} error:`, error)
  if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
  return { success: false, message: error instanceof Error ? error.message : "Something went wrong." }
}

function revalidateAll() {
  for (const path of [
    "/dashboard/suppliers/bike-payments",
    "/dashboard/suppliers/cheques",
    "/dashboard/suppliers/[supplierId]",
    "/dashboard",
  ]) {
    revalidatePath(path, path.includes("[") ? "page" : undefined)
  }
}

const parseDay = (value: string) => new Date(`${value}T00:00:00.000Z`)
const todayKey = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

/** Locks payable rows in id order so two people paying the same bike cannot both pass the balance check. */
async function lockPayables(tx: Tx, ids: string[], organizationId: string) {
  if (ids.length === 0) return
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "SupplierBikePayable" WHERE "organizationId" = ${organizationId} AND "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`,
  )
}

async function paidByPayable(tx: Tx, ids: string[]) {
  const sums = await tx.supplierBikePayment.groupBy({
    by: ["payableId"],
    where: { payableId: { in: ids }, status: "ACTIVE" },
    _sum: { amount: true },
  })
  return new Map(sums.map((s) => [s.payableId, round2(s._sum.amount ?? 0)]))
}

async function soldVehicleIds(tx: Tx, organizationId: string, vehicleIds: string[]) {
  const sales = await tx.sale.findMany({
    where: { organizationId, vehicleId: { in: vehicleIds }, ...activeSale },
    select: { vehicleId: true },
  })
  return new Set(sales.map((s) => s.vehicleId))
}

const rs = (n: number) => `Rs. ${new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

export async function getSupplierBikeOverview(filters: SupplierBikeFilters): Promise<SupplierBikeOverview> {
  const { user } = await requireSupplierPaymentsUser()
  return loadSupplierBikeOverview(user, filters ?? {})
}

/** Every row matching the filters (capped), for the CSV export. */
export async function getSupplierBikeExportRows(filters: SupplierBikeFilters): Promise<SupplierBikeOverview> {
  const { user } = await requireSupplierPaymentsUser()
  return loadSupplierBikeOverview(user, filters ?? {}, { all: true })
}

// ---------------------------------------------------------------------------------------------
// Price / RMV per bike
// ---------------------------------------------------------------------------------------------

const priceSchema = z.object({
  payableId: z.string().trim().min(1),
  unitPrice: moneySchema("Unit price"),
  rmvCharge: moneySchema("RMV charge"),
  expectedVersion: z.number().int(),
  reason: z.string().trim().max(300).optional(),
  /** The editor saw "this bike is already sold ... the invoice will not change" (needed to change a sold bike's unit price). */
  confirmSold: z.boolean().optional(),
})

export async function updateBikePrice(input: z.infer<typeof priceSchema>): Promise<Result> {
  try {
    const { user, organizationId, actor } = await requireSupplierPaymentsUser()
    const data = priceSchema.parse(input)

    await prisma.$transaction(async (tx) => {
      await lockPayables(tx, [data.payableId], organizationId)
      const payable = await tx.supplierBikePayable.findFirst({
        where: { id: data.payableId, organizationId, grn: branchFilter(user) },
        include: { vehicle: { select: { chassisNumber: true } } },
      })
      if (!payable) throw new Error("Bike not found.")
      const unitPrice = round2(data.unitPrice)
      const rmvCharge = round2(data.rmvCharge)
      if (Math.abs(unitPrice - payable.unitPrice) < EPSILON && Math.abs(rmvCharge - payable.rmvCharge) < EPSILON) {
        throw new Error("Nothing changed.")
      }
      // A bike that is already sold: the customer invoice was fixed at the sale and does NOT change. Only the owner may change what the
      // supplier is paid for it, after being warned, and both the change and the unchanged sale are written to the audit log.
      const unitChanged = Math.abs(unitPrice - payable.unitPrice) >= EPSILON
      const soldItem = await tx.saleItem.findFirst({
        where: { vehicleId: payable.vehicleId, sale: { organizationId, ...activeSale } },
        select: { price: true, sale: { select: { invoiceNumber: true } } },
        orderBy: { sale: { saleDate: "desc" } },
      })
      if (soldItem && unitChanged) {
        if (!isOwner(user)) throw new Error("Only the owner can change the unit price of a bike that is already sold.")
        if (!data.confirmSold) {
          throw new Error(`This bike is already sold at ${rs(soldItem.price)}. The customer invoice will not change. Confirm to change the supplier price.`)
        }
      }
      const paid = (await paidByPayable(tx, [payable.id])).get(payable.id) ?? 0
      if (paid > unitPrice + rmvCharge + EPSILON && !data.reason) {
        throw new Error("This bike has already been paid more than the new total. Enter a reason to confirm.")
      }
      // Compare-and-set: only apply the edit if nobody changed the bike since the page was loaded.
      const updated = await tx.supplierBikePayable.updateMany({
        where: { id: payable.id, organizationId, version: data.expectedVersion },
        data: { unitPrice, rmvCharge, version: { increment: 1 } },
      })
      if (updated.count !== 1) throw new Error("This bike was changed by someone else. Refresh the page and try again.")
      await recordAudit(tx, actor, {
        action: "SUPPLIER_BIKE_PRICE_CHANGED",
        entityType: "SupplierBikePayable",
        entityId: payable.id,
        description: `${payable.vehicle.chassisNumber}: unit price ${rs(payable.unitPrice)} -> ${rs(unitPrice)}; RMV ${rs(payable.rmvCharge)} -> ${rs(rmvCharge)}${soldItem ? `. ALREADY SOLD (${soldItem.sale.invoiceNumber}) at ${rs(soldItem.price)}: the sale and customer invoice are unchanged` : ". Bike in stock: POS now sells it at the new unit price"}${data.reason ? `. Reason: ${data.reason}` : ""}`,
      })
    })
    revalidateAll()
    return { success: true, message: "Price saved." }
  } catch (error) {
    return failure("updateBikePrice", error)
  }
}

// ---------------------------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------------------------

const recordSchema = z
  .object({
    items: z
      .array(z.object({ payableId: z.string().trim().min(1), amount: amountSchema }))
      .min(1, "Select at least one bike.")
      .max(100, "Pay at most 100 bikes at once."),
    paymentDate: dateString,
    method: z.enum(PAY_METHODS),
    referenceNo: z.string().trim().max(120).optional(),
    /** Cheque payments only: the bank on the cheque. The payment date is the date written on the cheque (post-dated allowed). */
    bankName: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
    confirmAdvance: z.boolean().optional(),
    confirmOverpay: z.boolean().optional(),
  })
  .refine((v) => v.method !== "CHEQUE" || !!v.referenceNo, { message: "Enter the cheque number.", path: ["referenceNo"] })
  .refine((v) => v.method !== "CHEQUE" || !!v.bankName, { message: "Enter the bank on the cheque.", path: ["bankName"] })
  .refine((v) => new Set(v.items.map((i) => i.payableId)).size === v.items.length, { message: "A bike can appear only once." })

export type RecordSupplierBikePaymentsInput = z.infer<typeof recordSchema>

/**
 * One payment for one bike, or one bulk payment: a separate payment line is stored for each bike.
 * A bulk payment is for sold bikes of the same supplier. An advance (unsold bike) or an overpayment needs a confirmation.
 */
export async function recordSupplierBikePayments(input: RecordSupplierBikePaymentsInput): Promise<Result<{ count: number }>> {
  try {
    const { user, organizationId, actor } = await requireSupplierPaymentsUser()
    const data = recordSchema.parse(input)
    if (data.method !== "CHEQUE" && data.paymentDate > todayKey()) throw new Error("The payment date cannot be in the future.")

    const ids = data.items.map((i) => i.payableId)
    const batchId = data.items.length > 1 ? randomUUID() : null

    await prisma.$transaction(async (tx) => {
      await lockPayables(tx, ids, organizationId)
      const payables = await tx.supplierBikePayable.findMany({
        where: { id: { in: ids }, organizationId, grn: branchFilter(user) },
        include: { vehicle: { select: { chassisNumber: true } } },
      })
      if (payables.length !== ids.length) throw new Error("One or more bikes were not found.")

      if (payables.length > 1) {
        const supplierIds = new Set(payables.map((p) => p.supplierId))
        if (supplierIds.size !== 1 || payables[0].supplierId === null) throw new Error("A bulk payment is for bikes of one supplier.")
      }
      const sold = await soldVehicleIds(tx, organizationId, payables.map((p) => p.vehicleId))
      if (payables.length > 1 && payables.some((p) => !sold.has(p.vehicleId))) {
        throw new Error("A bulk payment can only include bikes that have been sold.")
      }
      const paid = await paidByPayable(tx, ids)

      // A cheque payment creates ONE issued cheque for all the lines of this payment.
      let chequeId: string | null = null
      if (data.method === "CHEQUE") {
        const supplierId = payables[0].supplierId
        if (!supplierId) throw new Error("Set the supplier of this bike's GRN before paying by cheque.")
        const supplier = await tx.supplier.findFirst({ where: { id: supplierId, organizationId }, select: { name: true } })
        const duplicate = await tx.supplierBikeCheque.findFirst({
          where: { organizationId, supplierId, chequeNumber: data.referenceNo!, bankName: { equals: data.bankName!, mode: "insensitive" }, status: { in: ["ISSUED", "PRESENTED", "CLEARED"] } },
          select: { id: true },
        })
        if (duplicate) throw new Error(`Cheque ${data.referenceNo} (${data.bankName}) was already issued to this supplier.`)
        const cheque = await tx.supplierBikeCheque.create({
          data: {
            organizationId,
            supplierId,
            supplierName: supplier?.name ?? "Supplier",
            chequeNumber: data.referenceNo!,
            bankName: data.bankName!,
            chequeDate: parseDay(data.paymentDate),
            amount: round2(data.items.reduce((sum, item) => sum + item.amount, 0)),
            note: data.note || null,
            createdById: user.id,
            createdByName: user.name,
            events: { create: { toStatus: "ISSUED", userName: user.name } },
          },
        })
        chequeId = cheque.id
        await recordAudit(tx, actor, {
          action: "SUPPLIER_BIKE_CHEQUE_ISSUED",
          entityType: "SupplierBikeCheque",
          entityId: cheque.id,
          description: `Cheque ${cheque.chequeNumber} (${cheque.bankName}) dated ${data.paymentDate} for ${rs(cheque.amount)} issued to ${cheque.supplierName} covering ${ids.length} bike payment line(s)`,
        })
      }

      for (const item of data.items) {
        const payable = payables.find((p) => p.id === item.payableId)!
        const amount = round2(item.amount)
        const total = round2(payable.unitPrice + payable.rmvCharge)
        const balance = round2(total - (paid.get(payable.id) ?? 0))
        const isSold = sold.has(payable.vehicleId)
        const isOverpay = amount > balance + EPSILON
        if (!isSold && !data.confirmAdvance) {
          throw new Error(`${payable.vehicle.chassisNumber} has not been sold yet. Confirm that this is an advance payment to the supplier.`)
        }
        if (isSold && isOverpay && !data.confirmOverpay) {
          throw new Error(`The amount for ${payable.vehicle.chassisNumber} is more than its balance (${rs(Math.max(0, balance))}). Confirm the overpayment to continue.`)
        }

        const payment = await tx.supplierBikePayment.create({
          data: {
            organizationId,
            payableId: payable.id,
            supplierId: payable.supplierId,
            batchId,
            chequeId,
            amount,
            method: data.method,
            paymentDate: parseDay(data.paymentDate),
            referenceNo: data.referenceNo || null,
            note: data.note || null,
            wasAdvance: !isSold,
            wasOverpay: isSold && isOverpay,
            createdById: user.id,
            createdByName: user.name,
          },
        })
        await tx.supplierBikePayable.update({ where: { id: payable.id }, data: { version: { increment: 1 } } })
        await recordAudit(tx, actor, {
          action: "SUPPLIER_BIKE_PAYMENT_RECORDED",
          entityType: "SupplierBikePayment",
          entityId: payment.id,
          description: `${payable.vehicle.chassisNumber}: ${rs(amount)} by ${data.method}${data.referenceNo ? ` (${data.referenceNo})` : ""} on ${data.paymentDate}${!isSold ? ". ADVANCE: bike not sold yet" : ""}${isSold && isOverpay ? ". OVERPAYMENT" : ""}${batchId ? `. Bulk payment of ${ids.length} bikes` : ""}`,
        })
      }
    })

    revalidateAll()
    return { success: true, message: ids.length > 1 ? `Payment recorded for ${ids.length} bikes.` : "Payment recorded.", count: ids.length }
  } catch (error) {
    return failure("recordSupplierBikePayments", error)
  }
}

const editSchema = z.object({
  paymentId: z.string().trim().min(1),
  amount: amountSchema,
  paymentDate: dateString,
  method: z.enum(PAY_METHODS),
  referenceNo: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
  reason: reasonSchema,
  confirmOverpay: z.boolean().optional(),
})

export async function editBikePayment(input: z.infer<typeof editSchema>): Promise<Result> {
  try {
    const { user, organizationId, actor } = await requireSupplierPaymentsUser()
    const data = editSchema.parse(input)
    if (data.method !== "CHEQUE" && data.paymentDate > todayKey()) throw new Error("The payment date cannot be in the future.")

    await prisma.$transaction(async (tx) => {
      const existing = await tx.supplierBikePayment.findFirst({
        where: { id: data.paymentId, organizationId, payable: { grn: branchFilter(user) } },
        select: { payableId: true },
      })
      if (!existing) throw new Error("Payment not found.")
      await lockPayables(tx, [existing.payableId], organizationId)
      const payment = await tx.supplierBikePayment.findUniqueOrThrow({
        where: { id: data.paymentId },
        include: { payable: { include: { vehicle: { select: { chassisNumber: true } } } } },
      })
      if (payment.status !== "ACTIVE") throw new Error("A voided payment cannot be edited.")
      if (payment.chequeId) throw new Error("This payment was made by a cheque. Cancel or bounce the cheque in Cheque Management instead.")
      if (data.method === "CHEQUE") throw new Error("To pay by cheque, record a new payment: it creates the cheque in Cheque Management.")
      const amount = round2(data.amount)
      const paid = (await paidByPayable(tx, [payment.payableId])).get(payment.payableId) ?? 0
      const total = round2(payment.payable.unitPrice + payment.payable.rmvCharge)
      const newPaid = round2(paid - payment.amount + amount)
      const overpaid = newPaid > total + EPSILON
      const isSold = (await soldVehicleIds(tx, organizationId, [payment.payable.vehicleId])).has(payment.payable.vehicleId)
      if (overpaid && isSold && !data.confirmOverpay) {
        throw new Error(`This would pay more than the bike's total (${rs(total)}). Confirm the overpayment to continue.`)
      }
      const updated = await tx.supplierBikePayment.updateMany({
        where: { id: payment.id, status: "ACTIVE", updatedAt: payment.updatedAt },
        data: {
          amount,
          method: data.method,
          paymentDate: parseDay(data.paymentDate),
          referenceNo: data.referenceNo || null,
          note: data.note || null,
          editReason: data.reason,
          wasOverpay: isSold && overpaid,
        },
      })
      if (updated.count !== 1) throw new Error("This payment was changed by someone else. Refresh the page and try again.")
      await tx.supplierBikePayable.update({ where: { id: payment.payableId }, data: { version: { increment: 1 } } })
      await recordAudit(tx, actor, {
        action: "SUPPLIER_BIKE_PAYMENT_EDITED",
        entityType: "SupplierBikePayment",
        entityId: payment.id,
        description: `${payment.payable.vehicle.chassisNumber}: ${rs(payment.amount)} ${payment.method} ${payment.paymentDate.toISOString().slice(0, 10)} -> ${rs(amount)} ${data.method} ${data.paymentDate}. Reason: ${data.reason}`,
      })
    })
    revalidateAll()
    return { success: true, message: "Payment updated." }
  } catch (error) {
    return failure("editBikePayment", error)
  }
}

const voidSchema = z.object({ paymentId: z.string().trim().min(1), reason: reasonSchema })

/** Payments are never deleted: a voided payment stays in the history and stops counting. */
export async function voidBikePayment(input: z.infer<typeof voidSchema>): Promise<Result> {
  try {
    const { user, organizationId, actor } = await requireSupplierPaymentsUser()
    const data = voidSchema.parse(input)

    await prisma.$transaction(async (tx) => {
      const existing = await tx.supplierBikePayment.findFirst({
        where: { id: data.paymentId, organizationId, payable: { grn: branchFilter(user) } },
        select: { payableId: true },
      })
      if (!existing) throw new Error("Payment not found.")
      await lockPayables(tx, [existing.payableId], organizationId)
      const payment = await tx.supplierBikePayment.findUniqueOrThrow({
        where: { id: data.paymentId },
        include: { payable: { include: { vehicle: { select: { chassisNumber: true } } } } },
      })
      if (payment.chequeId && payment.status === "ACTIVE") throw new Error("This payment was made by a cheque. Cancel or bounce the cheque in Cheque Management instead.")
      // Exactly-once: only an ACTIVE payment can be voided, so a double click cannot void it twice.
      const updated = await tx.supplierBikePayment.updateMany({
        where: { id: payment.id, status: "ACTIVE" },
        data: { status: "VOIDED", voidedAt: new Date(), voidedByName: user.name, voidReason: data.reason },
      })
      if (updated.count !== 1) throw new Error("This payment is already voided.")
      await tx.supplierBikePayable.update({ where: { id: payment.payableId }, data: { version: { increment: 1 } } })
      await recordAudit(tx, actor, {
        action: "SUPPLIER_BIKE_PAYMENT_VOIDED",
        entityType: "SupplierBikePayment",
        entityId: payment.id,
        description: `${payment.payable.vehicle.chassisNumber}: voided ${rs(payment.amount)} ${payment.method} payment. Reason: ${data.reason}`,
      })
    })
    revalidateAll()
    return { success: true, message: "Payment voided." }
  } catch (error) {
    return failure("voidBikePayment", error)
  }
}

// ---------------------------------------------------------------------------------------------
// Supplier of a GRN, default RMV charge
// ---------------------------------------------------------------------------------------------

const assignSchema = z.object({ grnId: z.string().trim().min(1), supplierId: z.string().trim().min(1, "Select a supplier.") })

/** Sets the supplier of a GRN that has none (or whose bikes have no payments yet) and on all its bikes. */
export async function assignGrnSupplier(input: z.infer<typeof assignSchema>): Promise<Result> {
  try {
    const { user, organizationId, actor } = await requireSupplierPaymentsUser()
    const data = assignSchema.parse(input)

    await prisma.$transaction(async (tx) => {
      const [grn, supplier] = await Promise.all([
        tx.gRN.findFirst({ where: { id: data.grnId, organizationId, ...branchFilter(user) }, select: { id: true, grnNumber: true, supplierId: true } }),
        tx.supplier.findFirst({ where: { id: data.supplierId, organizationId }, select: { id: true, name: true } }),
      ])
      if (!grn) throw new Error("GRN not found.")
      if (!supplier) throw new Error("Supplier not found.")
      if (grn.supplierId === supplier.id) throw new Error("This GRN already has that supplier.")
      const payments = await tx.supplierBikePayment.count({ where: { payable: { grnId: grn.id }, status: "ACTIVE" } })
      if (grn.supplierId && payments > 0) throw new Error("Payments were already made to the current supplier of this GRN, so it cannot be changed.")
      await tx.gRN.update({ where: { id: grn.id }, data: { supplierId: supplier.id } })
      await tx.supplierBikePayable.updateMany({ where: { grnId: grn.id, organizationId }, data: { supplierId: supplier.id, version: { increment: 1 } } })
      await tx.supplierBikePayment.updateMany({ where: { payable: { grnId: grn.id }, organizationId }, data: { supplierId: supplier.id } })
      await recordAudit(tx, actor, {
        action: "GRN_SUPPLIER_ASSIGNED",
        entityType: "GRN",
        entityId: grn.id,
        description: `${grn.grnNumber}: supplier set to ${supplier.name}`,
      })
    })
    revalidateAll()
    return { success: true, message: "Supplier set for the GRN." }
  } catch (error) {
    return failure("assignGrnSupplier", error)
  }
}

export async function getSupplierRmvDefault(): Promise<number> {
  const owner = await requireOwner()
  const settings = await prisma.commissionSettings.findUnique({
    where: { organizationId: owner.organizationId },
    select: { supplierRmvCharge: true },
  })
  return settings?.supplierRmvCharge ?? 0
}

/** Owner only. Applies to bikes received from now on: existing bikes keep the RMV charge they have. */
export async function saveSupplierRmvDefault(input: { amount: number }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const amount = round2(moneySchema("RMV charge").parse(input.amount))
    const actor = { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }
    const changed = await prisma.$transaction(async (tx) => {
      const before = await tx.commissionSettings.findUnique({
        where: { organizationId: owner.organizationId },
        select: { supplierRmvCharge: true },
      })
      const previous = before?.supplierRmvCharge ?? 0
      if (before && Math.abs(previous - amount) < EPSILON) return false
      await tx.commissionSettings.upsert({
        where: { organizationId: owner.organizationId },
        create: { organizationId: owner.organizationId, supplierRmvCharge: amount, updatedById: owner.id },
        update: { supplierRmvCharge: amount, updatedById: owner.id },
      })
      await recordAudit(tx, actor, {
        action: "SUPPLIER_RMV_DEFAULT_CHANGED",
        entityType: "CommissionSettings",
        entityId: owner.organizationId,
        description: `Default supplier RMV charge ${rs(previous)} -> ${rs(amount)}`,
      })
      return true
    })
    revalidatePath("/dashboard/settings/sale-charges")
    return { success: true, message: changed ? "Default supplier RMV charge saved." : "No changes to save." }
  } catch (error) {
    return failure("saveSupplierRmvDefault", error)
  }
}
