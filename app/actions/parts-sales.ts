"use server"

/**
 * Selling spare parts & accessories without a bike (a "parts sale"). Bike sales carry their parts lines in
 * createNewSale (app/actions/sales.ts); both use lib/parts-sale-server.ts so stock, snapshots and permission checks
 * are the same. Cancelling a parts sale puts the stock back.
 */

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/authorize"
import { CANCELLED_SALE_STATUS } from "@/lib/sale-status"
import { CANCEL_REFUND_METHODS } from "@/lib/sale-status"
import { createPartsSaleSchema, WALK_IN_CUSTOMER, type CreatePartsSaleInput, type PosPartItem } from "@/lib/parts-sale"
import { commitPartLines, planPartLines, returnPartLines } from "@/lib/parts-sale-server"
import { resolveBranchId } from "@/lib/parts-stock-server"
import { hasPermission, isBranchRestricted } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

const money = (n: number) => `Rs. ${n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Active catalogue items with their stock at every branch the person can sell from. Cost goes only to people who may sell below it. */
export async function getPosPartItems(): Promise<PosPartItem[]> {
  const user = await requirePermission("CREATE_SALE")
  const showCost = hasPermission(user, "SELL_BELOW_COST")
  const items = await prisma.sparePart.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    select: {
      id: true,
      sku: true,
      name: true,
      type: true,
      brand: true,
      compatibleModelIds: true,
      compatibleModels: true,
      unit: true,
      price: true,
      avgCost: true,
      category: { select: { name: true } },
      stocks: { where: isBranchRestricted(user) ? { branchId: user.branchId as string } : {}, select: { branchId: true, quantity: true } },
    },
    orderBy: [{ name: "asc" }],
  })
  return items.map((item) => ({
    id: item.id,
    sku: item.sku,
    name: item.name,
    type: item.type,
    categoryName: item.category?.name ?? null,
    brand: item.brand,
    compatibleModelIds: item.compatibleModelIds,
    legacyCompatibleModels: item.compatibleModels,
    unit: item.unit,
    price: item.price,
    stock: Object.fromEntries(item.stocks.map((s) => [s.branchId, s.quantity])),
    cost: showCost ? item.avgCost : null,
  }))
}

export async function createPartsSale(
  input: CreatePartsSaleInput,
): Promise<{ success: true; id: string; invoiceNumber: string } | { success: false; error: string }> {
  try {
    const user = await requirePermission("CREATE_SALE")
    const parsed = createPartsSaleSchema.safeParse(input)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Check the sale details." }
    const data = parsed.data
    const organizationId = user.organizationId
    const branchId = await resolveBranchId(prisma, user, data.branchId)
    const customer = data.customerId
      ? await prisma.customer.findFirst({ where: { id: data.customerId, organizationId }, select: { id: true, name: true, phone: true } })
      : null
    if (data.customerId && !customer) throw new Error("The selected customer was not found.")

    const created = await prisma.$transaction(
      async (tx) => {
        const plan = await planPartLines(tx, user, organizationId, branchId, data.lines)
        const invoiceNumber = `PS-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomUUID().slice(0, 6).toUpperCase()}`
        const sale = await tx.partsSale.create({
          data: {
            organizationId,
            branchId,
            customerId: customer?.id ?? null,
            customerName: customer?.name ?? WALK_IN_CUSTOMER,
            customerPhone: customer?.phone ?? null,
            userId: user.id,
            soldByName: user.name,
            invoiceNumber,
            subtotal: plan.total,
            totalAmount: plan.total,
            paymentMethod: data.paymentMethod,
            note: data.note?.trim() || null,
          },
          select: { id: true, invoiceNumber: true },
        })
        await commitPartLines(tx, user, organizationId, plan, { partsSaleId: sale.id, invoiceNumber })
        await recordAudit(tx, { id: user.id, name: user.name, organizationId, branchId: user.branchId }, {
          action: "PARTS_SALE_CREATED",
          entityType: "PartsSale",
          entityId: sale.id,
          branchId,
          description: `Parts sale ${invoiceNumber} to ${customer?.name ?? WALK_IN_CUSTOMER}: ${plan.lines.map((l) => `${l.quantity} x ${l.sku}`).join(", ")}, total ${money(plan.total)} (${data.paymentMethod})`,
        })
        return sale
      },
      { maxWait: 10000, timeout: 30000 },
    )

    for (const path of ["/dashboard", "/dashboard/sales", "/dashboard/sales/history", "/dashboard/sales/parts", "/dashboard/reports", "/dashboard/parts/spare-parts/stock", "/dashboard/parts/accessories/stock"]) {
      revalidatePath(path)
    }
    return { success: true, id: created.id, invoiceNumber: created.invoiceNumber }
  } catch (error) {
    console.error("createPartsSale error:", error)
    return { success: false, error: error instanceof Error ? error.message : "Unable to complete this sale." }
  }
}

const cancelSchema = z
  .object({
    id: z.string().min(1),
    reason: z.string().trim().min(3, "Enter the reason for cancelling this sale.").max(500),
    refundAmount: z.number().min(0).default(0),
    refundMethod: z.enum(CANCEL_REFUND_METHODS).optional(),
  })
  .refine((v) => v.refundAmount === 0 || Boolean(v.refundMethod), { message: "Choose how the refund is paid.", path: ["refundMethod"] })

/** Cancels a parts sale: the stock goes back (movement "Sale cancelled") and the sale leaves every report. */
export async function cancelPartsSale(input: z.input<typeof cancelSchema>): Promise<{ success: true; message: string } | { success: false; error: string }> {
  try {
    const user = await requirePermission("CANCEL_SALE")
    const parsed = cancelSchema.safeParse(input)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Check the details." }
    const data = parsed.data
    const result = await prisma.$transaction(
      async (tx) => {
        const sale = await tx.partsSale.findFirst({
          where: { id: data.id, organizationId: user.organizationId, ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : {}) },
        })
        if (!sale) throw new Error("Sale not found in your dealership records.")
        if (data.refundAmount > sale.totalAmount + 0.005) throw new Error(`The refund cannot be more than ${money(sale.totalAmount)}.`)
        const claimed = await tx.partsSale.updateMany({
          where: { id: sale.id, status: { not: CANCELLED_SALE_STATUS } },
          data: {
            status: CANCELLED_SALE_STATUS,
            cancelledAt: new Date(),
            cancelledById: user.id,
            cancelledByName: user.name,
            cancelReason: data.reason,
            cancelRefundAmount: data.refundAmount,
            cancelRefundMethod: data.refundAmount > 0 ? (data.refundMethod ?? null) : null,
          },
        })
        if (claimed.count !== 1) throw new Error("This sale was already cancelled.")
        const returned = await returnPartLines(tx, user, user.organizationId, { partsSaleId: sale.id }, sale.invoiceNumber, data.reason)
        await recordAudit(tx, { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId }, {
          action: "PARTS_SALE_CANCELLED",
          entityType: "PartsSale",
          entityId: sale.id,
          branchId: sale.branchId,
          description: `Parts sale ${sale.invoiceNumber} cancelled: ${data.reason}; back in stock: ${returned.summary || "nothing"}; ${data.refundAmount > 0 ? `refund ${money(data.refundAmount)} by ${data.refundMethod}` : "no refund"}`,
        })
        return sale.invoiceNumber
      },
      { maxWait: 10000, timeout: 30000 },
    )
    for (const path of ["/dashboard", "/dashboard/sales", "/dashboard/sales/history", "/dashboard/sales/parts", "/dashboard/reports", "/dashboard/parts/spare-parts/stock", "/dashboard/parts/accessories/stock"]) {
      revalidatePath(path)
    }
    return { success: true, message: `Sale ${result} cancelled. The items are back in stock.` }
  } catch (error) {
    console.error("cancelPartsSale error:", error)
    return { success: false, error: error instanceof Error ? error.message : "Unable to cancel this sale." }
  }
}
