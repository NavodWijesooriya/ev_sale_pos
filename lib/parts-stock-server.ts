import { randomUUID } from "node:crypto"
import { Prisma, type PartMovementType } from "@prisma/client"
import type { AuthorizedUser } from "@/lib/authorize"
import { isBranchRestricted } from "@/lib/permissions"

type Tx = Prisma.TransactionClient

/**
 * The ONLY writer of part stock. Every change locks the item row (ids in sorted order, so two writers cannot deadlock),
 * locks the branch's stock row, refuses to go below zero, appends a ledger row and keeps SparePart.stockQuantity
 * (the total over all branches) in step. Call it inside prisma.$transaction.
 */
export async function lockItems(tx: Tx, organizationId: string, itemIds: string[]) {
  const ids = [...new Set(itemIds)].sort()
  if (ids.length === 0) return
  const rows = await tx.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT "id" FROM "SparePart" WHERE "organizationId" = ${organizationId} AND "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`,
  )
  if (rows.length !== ids.length) throw new Error("An item was not found in your dealership.")
}

export interface StockChange {
  organizationId: string
  itemId: string
  branchId: string
  /** Signed: positive adds stock, negative removes it. */
  delta: number
  type: PartMovementType
  unitCost?: number | null
  reason?: string | null
  refType?: string | null
  refId?: string | null
  actor: { id: string | null; name: string }
}

export async function changeStock(tx: Tx, c: StockChange): Promise<number> {
  if (!Number.isInteger(c.delta) || c.delta === 0) throw new Error("Quantity must be a whole number other than zero.")
  const branch = await tx.branch.findFirst({ where: { id: c.branchId, organizationId: c.organizationId }, select: { id: true } })
  if (!branch) throw new Error("Branch not found.")
  await tx.$executeRaw(
    Prisma.sql`INSERT INTO "PartStock" ("id", "organizationId", "itemId", "branchId", "quantity", "updatedAt")
      VALUES (${randomUUID()}, ${c.organizationId}, ${c.itemId}, ${c.branchId}, 0, now())
      ON CONFLICT ("itemId", "branchId") DO NOTHING`,
  )
  const rows = await tx.$queryRaw<{ quantity: number }[]>(
    Prisma.sql`SELECT "quantity" FROM "PartStock" WHERE "itemId" = ${c.itemId} AND "branchId" = ${c.branchId} AND "organizationId" = ${c.organizationId} FOR UPDATE`,
  )
  if (rows.length !== 1) throw new Error("Stock row not found.")
  const next = rows[0].quantity + c.delta
  if (next < 0) {
    const item = await tx.sparePart.findUnique({ where: { id: c.itemId }, select: { name: true } })
    throw new Error(`Not enough stock of ${item?.name ?? "this item"} at this branch (${rows[0].quantity} available, ${-c.delta} needed).`)
  }
  await tx.partStock.update({ where: { itemId_branchId: { itemId: c.itemId, branchId: c.branchId } }, data: { quantity: next } })
  await tx.sparePart.update({ where: { id: c.itemId }, data: { stockQuantity: { increment: c.delta } } })
  await tx.partStockMovement.create({
    data: {
      organizationId: c.organizationId,
      itemId: c.itemId,
      branchId: c.branchId,
      type: c.type,
      quantity: c.delta,
      balanceAfter: next,
      unitCost: c.unitCost ?? null,
      reason: c.reason ?? null,
      refType: c.refType ?? null,
      refId: c.refId ?? null,
      createdById: c.actor.id,
      createdByName: c.actor.name,
    },
  })
  return next
}

/**
 * The branch an action applies to: branch-restricted staff always use their own; everyone else must name one that
 * belongs to the dealership.
 */
export async function resolveBranchId(tx: Tx | typeof import("@/lib/prisma").prisma, user: AuthorizedUser, requested: string | null | undefined) {
  const branchId = isBranchRestricted(user) ? (user.branchId as string) : requested?.trim()
  if (!branchId) throw new Error("Select a branch.")
  const branch = await tx.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId }, select: { id: true } })
  if (!branch) throw new Error("Branch not found.")
  return branch.id
}
