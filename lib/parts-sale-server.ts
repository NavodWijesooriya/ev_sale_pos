import { Prisma, type PartItemType } from "@prisma/client"
import type { AuthorizedUser } from "@/lib/authorize"
import { pickLots, releaseAllocations, saveAllocations } from "@/lib/parts-lots-server"
import { changeStock, lockItems } from "@/lib/parts-stock-server"
import { hasPermission } from "@/lib/permissions"
import { isDiscountedLine, lineTotalOf, netUnitPrice, partLinesSchema, PART_LINE_NET_TOLERANCE, type PartLineInput } from "@/lib/parts-sale"

type Tx = Prisma.TransactionClient

const money = (n: number) => `Rs. ${n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export interface PlannedPartLine {
  itemId: string
  itemName: string
  sku: string
  itemType: PartItemType
  categoryName: string | null
  quantity: number
  unitCost: number
  listPrice: number
  unitPrice: number
  discount: number
  lineTotal: number
}

export interface PartLinesPlan {
  branchId: string
  lines: PlannedPartLine[]
  total: number
  cost: number
}

/**
 * Validates the cashier's lines against the catalogue and builds the snapshots. Call it INSIDE the sale transaction:
 * it locks the item rows first, so the cost and price it reads cannot change before the stock is taken.
 *
 * - every line is kept as typed; stock is taken line by line, so the same item twice is still checked in total
 * - a line sold below the item's selling price (lower price or a discount) needs "Approve discounts"
 * - a line sold below its cost needs "Sell below cost"
 */
export async function planPartLines(
  tx: Tx,
  user: AuthorizedUser,
  organizationId: string,
  branchId: string,
  rawLines: PartLineInput[],
): Promise<PartLinesPlan> {
  const parsed = partLinesSchema.safeParse(rawLines)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the spare parts and accessories lines.")
  const lines = parsed.data
  if (lines.length === 0) return { branchId, lines: [], total: 0, cost: 0 }

  const itemIds = lines.map((l) => l.itemId)
  await lockItems(tx, organizationId, itemIds)
  const items = await tx.sparePart.findMany({
    where: { organizationId, id: { in: [...new Set(itemIds)] } },
    select: { id: true, name: true, sku: true, type: true, price: true, avgCost: true, isActive: true, category: { select: { name: true } } },
  })
  const byId = new Map(items.map((i) => [i.id, i]))

  const canDiscount = hasPermission(user, "APPROVE_DISCOUNTS")
  const canBelowCost = hasPermission(user, "SELL_BELOW_COST")
  const planned: PlannedPartLine[] = []
  for (const line of lines) {
    const item = byId.get(line.itemId)
    if (!item) throw new Error("An item on this sale was not found in your dealership.")
    if (!item.isActive) throw new Error(`${item.name} is inactive and cannot be sold.`)
    const gross = line.quantity * line.unitPrice
    if (line.discount > gross + 0.004) throw new Error(`The discount on ${item.name} is more than the line amount.`)
    const lineTotal = lineTotalOf(line.quantity, line.unitPrice, line.discount)
    if (isDiscountedLine(line.quantity, line.unitPrice, line.discount, item.price) && !canDiscount) {
      throw new Error(`You do not have permission to sell ${item.name} below its selling price (${money(item.price)}).`)
    }
    if (netUnitPrice(line.quantity, line.unitPrice, line.discount) < item.avgCost - PART_LINE_NET_TOLERANCE && !canBelowCost) {
      throw new Error(`${item.name} cannot be sold below its cost. Ask the owner for the "Sell below cost" permission.`)
    }
    planned.push({
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      itemType: item.type,
      categoryName: item.category?.name ?? null,
      quantity: line.quantity,
      unitCost: item.avgCost,
      listPrice: item.price,
      unitPrice: line.unitPrice,
      discount: line.discount,
      lineTotal,
    })
  }
  const total = planned.reduce((sum, l) => sum + l.lineTotal, 0)
  const cost = planned.reduce((sum, l) => sum + l.unitCost * l.quantity, 0)
  return { branchId, lines: planned, total: Math.round(total * 100) / 100, cost }
}

/**
 * Takes the stock out (row-locked, never below zero, ledger row per line) and saves the lines on the sale.
 * `ref` is the sale the lines belong to: a bike Sale or a PartsSale.
 */
export async function commitPartLines(
  tx: Tx,
  user: AuthorizedUser,
  organizationId: string,
  plan: PartLinesPlan,
  ref: { saleId: string; invoiceNumber: string } | { partsSaleId: string; invoiceNumber: string },
) {
  const refType = "saleId" in ref ? "Sale" : "PartsSale"
  const refId = "saleId" in ref ? ref.saleId : ref.partsSaleId
  for (const line of plan.lines) {
    await changeStock(tx, {
      organizationId,
      itemId: line.itemId,
      branchId: plan.branchId,
      delta: -line.quantity,
      type: "SALE_OUT",
      unitCost: line.unitCost,
      reason: `Sold on invoice ${ref.invoiceNumber}`,
      refType,
      refId,
      actor: { id: user.id, name: user.name },
    })
  }
  // One row at a time: each line then matches its units to GRN lots (FIFO) so we know which supplier it came from.
  const now = new Date()
  for (const line of plan.lines) {
    const saved = await tx.partSaleLine.create({
      data: {
        organizationId,
        branchId: plan.branchId,
        saleId: "saleId" in ref ? ref.saleId : null,
        partsSaleId: "partsSaleId" in ref ? ref.partsSaleId : null,
        itemId: line.itemId,
        itemName: line.itemName,
        sku: line.sku,
        itemType: line.itemType,
        categoryName: line.categoryName,
        quantity: line.quantity,
        unitCost: line.unitCost,
        listPrice: line.listPrice,
        unitPrice: line.unitPrice,
        discount: line.discount,
        lineTotal: line.lineTotal,
        createdAt: now,
      },
      select: { id: true },
    })
    const slices = await pickLots(tx, organizationId, line.itemId, line.quantity)
    await saveAllocations(tx, { organizationId, saleLineId: saved.id, itemType: line.itemType, lineTotal: line.lineTotal, lineQuantity: line.quantity, soldAt: now, slices })
  }
}

/** Puts the parts of a cancelled sale back into the branch they were sold from ("sale cancelled" movement). */
export async function returnPartLines(
  tx: Tx,
  user: AuthorizedUser,
  organizationId: string,
  where: { saleId: string } | { partsSaleId: string },
  invoiceNumber: string,
  reason: string,
): Promise<{ count: number; summary: string }> {
  const lines = await tx.partSaleLine.findMany({ where: { organizationId, ...where }, orderBy: { createdAt: "asc" } })
  if (lines.length === 0) return { count: 0, summary: "" }
  await lockItems(tx, organizationId, lines.map((l) => l.itemId))
  for (const line of lines) {
    await changeStock(tx, {
      organizationId,
      itemId: line.itemId,
      branchId: line.branchId,
      delta: line.quantity,
      type: "SALE_CANCEL",
      unitCost: line.unitCost,
      reason: `Sale cancelled (${invoiceNumber}): ${reason}`,
      refType: "saleId" in where ? "Sale" : "PartsSale",
      refId: "saleId" in where ? where.saleId : where.partsSaleId,
      actor: { id: user.id, name: user.name },
    })
  }
  // The units go back to their GRN lots; supplier commission on them is no longer expected.
  await releaseAllocations(tx, lines.map((l) => l.id))
  return { count: lines.length, summary: lines.map((l) => `${l.quantity} x ${l.sku}`).join(", ") }
}
