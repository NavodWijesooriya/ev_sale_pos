"use server"

/** Spare parts / accessories stock per branch: overview, valuation (owner), adjustments, transfers and the movement ledger. */

import { allLimited } from "@/lib/db-concurrency"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireAnyPermission, requirePermission, type AuthorizedUser } from "@/lib/authorize"
import { PART_KINDS, round2, type PartKind } from "@/lib/parts"
import { changeStock, lockItems, resolveBranchId } from "@/lib/parts-stock-server"
import { hasPermission, isBranchRestricted, isOwner } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

export interface PartStockRow {
  itemId: string
  sku: string
  name: string
  categoryName: string | null
  compatibleModelIds: string[]
  unit: string
  reorderLevel: number
  price: number
  /** Owner only. */
  avgCost: number | null
  qtyByBranch: Record<string, number>
  total: number
  low: boolean
}

export interface PartsStockOverview {
  branches: Array<{ id: string; name: string }>
  categories: Array<{ id: string; name: string }>
  models: Array<{ id: string; name: string }>
  rows: PartStockRow[]
  /** Owner only: quantity x weighted average cost. */
  valuation: { byBranch: Array<{ branchId: string; branchName: string; quantity: number; value: number }>; totalValue: number } | null
  canManage: boolean
  isOwner: boolean
  restrictedBranchId: string | null
}

export interface PartsStockFilters {
  q?: string
  branchId?: string
  categoryId?: string
  lowStock?: boolean
  /** Parts that fit this bike model (plus universal ones). */
  modelId?: string
}

const viewer = () => requireAnyPermission("MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK")
const actorOf = (u: AuthorizedUser) => ({ id: u.id, name: u.name, organizationId: u.organizationId, branchId: u.branchId })

function failure(label: string, error: unknown): { success: false; message: string } {
  console.error(`${label} error:`, error)
  if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
  return { success: false, message: error instanceof Error ? error.message : "Something went wrong." }
}

function revalidateStock(kind: PartKind) {
  revalidatePath(`/dashboard/parts/${kind}/stock`)
  revalidatePath(`/dashboard/parts/${kind}/items`)
  revalidatePath("/dashboard")
}

export async function getPartsStock(kind: PartKind, filters: PartsStockFilters = {}): Promise<PartsStockOverview> {
  const user = await viewer()
  const type = PART_KINDS[kind].type
  const organizationId = user.organizationId
  const owner = isOwner(user)
  const restricted = isBranchRestricted(user)
  const q = filters.q?.trim()
  const scopeBranch = restricted ? (user.branchId as string) : filters.branchId || null

  const [branches, categories, items, models] = await allLimited([
    () => prisma.branch.findMany({ where: { organizationId, ...(restricted ? { id: user.branchId as string } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.partCategory.findMany({ where: { organizationId, type }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.sparePart.findMany({
      where: {
        organizationId,
        type,
        isActive: true,
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(filters.modelId ? { AND: [{ OR: [{ compatibleModelIds: { has: filters.modelId } }, { compatibleModelIds: { isEmpty: true }, compatibleModels: null }] }] } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }, { brand: { contains: q, mode: "insensitive" } }] } : {}),
      },
      include: { category: { select: { name: true } }, stocks: { select: { branchId: true, quantity: true } } },
      orderBy: { name: "asc" },
      take: 2000,
    }),
    () => prisma.vehicleModel.findMany({ where: { organizationId }, select: { id: true, brand: true, modelName: true }, orderBy: [{ brand: "asc" }, { modelName: "asc" }] }),
  ])
  const allowed = new Set(branches.map((b) => b.id))

  const rows: PartStockRow[] = items.map((i) => {
    const qtyByBranch: Record<string, number> = {}
    for (const s of i.stocks) if (allowed.has(s.branchId)) qtyByBranch[s.branchId] = s.quantity
    const total = scopeBranch ? (qtyByBranch[scopeBranch] ?? 0) : Object.values(qtyByBranch).reduce((a, b) => a + b, 0)
    return {
      itemId: i.id,
      sku: i.sku,
      name: i.name,
      categoryName: i.category?.name ?? null,
      compatibleModelIds: i.compatibleModelIds,
      unit: i.unit,
      reorderLevel: i.reorderLevel,
      price: i.price,
      avgCost: owner ? i.avgCost : null,
      qtyByBranch,
      total,
      low: i.reorderLevel > 0 && total <= i.reorderLevel,
    }
  })

  let valuation: PartsStockOverview["valuation"] = null
  if (owner) {
    const byBranch = branches.map((b) => {
      let quantity = 0
      let value = 0
      for (const i of items) {
        const qty = i.stocks.find((s) => s.branchId === b.id)?.quantity ?? 0
        quantity += qty
        value += qty * i.avgCost
      }
      return { branchId: b.id, branchName: b.name, quantity, value: round2(value) }
    })
    valuation = { byBranch, totalValue: round2(byBranch.reduce((s, b) => s + b.value, 0)) }
  }

  return {
    branches,
    categories,
    models: models.map((m) => ({ id: m.id, name: `${m.brand} ${m.modelName}` })),
    rows: filters.lowStock ? rows.filter((r) => r.low) : rows,
    valuation,
    canManage: hasPermission(user, "MANAGE_PARTS_STOCK"),
    isOwner: owner,
    restrictedBranchId: restricted ? (user.branchId as string) : null,
  }
}

const adjustSchema = z.object({
  kind: z.enum(["spare-parts", "accessories"]),
  itemId: z.string().trim().min(1),
  branchId: z.string().trim().min(1).optional(),
  delta: z.number({ error: "Enter the quantity." }).int("Quantity must be a whole number.").refine((n) => n !== 0, "Quantity cannot be zero.").refine((n) => Math.abs(n) <= 1_000_000),
  reason: z.string().trim().min(3, "Enter a reason for the adjustment.").max(300),
})

/** Adds (+) or removes (-) stock with a reason. Never lets stock go below zero. */
export async function adjustPartStock(input: z.input<typeof adjustSchema>): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_STOCK")
    const data = adjustSchema.parse(input)
    await prisma.$transaction(async (tx) => {
      const branchId = await resolveBranchId(tx, user, data.branchId)
      const item = await tx.sparePart.findFirst({ where: { id: data.itemId, organizationId: user.organizationId, type: PART_KINDS[data.kind].type }, select: { id: true, sku: true, name: true, avgCost: true } })
      if (!item) throw new Error("Item not found.")
      await lockItems(tx, user.organizationId, [item.id])
      const balance = await changeStock(tx, {
        organizationId: user.organizationId,
        itemId: item.id,
        branchId,
        delta: data.delta,
        type: "ADJUSTMENT",
        unitCost: item.avgCost,
        reason: data.reason,
        actor: user,
      })
      await recordAudit(tx, actorOf(user), {
        action: "PARTS_STOCK_ADJUSTED",
        entityType: "SparePart",
        entityId: item.id,
        branchId,
        description: `${item.sku} "${item.name}": ${data.delta > 0 ? "+" : ""}${data.delta} (balance ${balance}). Reason: ${data.reason}`,
      })
    })
    revalidateStock(data.kind)
    return { success: true, message: "Stock adjusted." }
  } catch (error) {
    return failure("adjustPartStock", error)
  }
}

const transferSchema = z.object({
  kind: z.enum(["spare-parts", "accessories"]),
  itemId: z.string().trim().min(1),
  fromBranchId: z.string().trim().min(1),
  toBranchId: z.string().trim().min(1),
  quantity: z.number({ error: "Enter the quantity." }).int("Quantity must be a whole number.").positive("Quantity must be greater than zero.").max(1_000_000),
  note: z.string().trim().max(300).optional(),
})

/** Moves stock between two branches at once (out of one, into the other, in one transaction). */
export async function transferPartStock(input: z.input<typeof transferSchema>): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_STOCK")
    const data = transferSchema.parse(input)
    if (data.fromBranchId === data.toBranchId) throw new Error("Choose two different branches.")
    if (isBranchRestricted(user) && data.fromBranchId !== user.branchId) throw new Error("You can only transfer stock out of your own branch.")
    await prisma.$transaction(async (tx) => {
      const from = await resolveBranchId(tx, user, data.fromBranchId)
      const to = await tx.branch.findFirst({ where: { id: data.toBranchId, organizationId: user.organizationId }, select: { id: true, name: true } })
      if (!to) throw new Error("Destination branch not found.")
      const item = await tx.sparePart.findFirst({ where: { id: data.itemId, organizationId: user.organizationId, type: PART_KINDS[data.kind].type }, select: { id: true, sku: true, name: true, avgCost: true } })
      if (!item) throw new Error("Item not found.")
      await lockItems(tx, user.organizationId, [item.id])
      const common = { organizationId: user.organizationId, itemId: item.id, unitCost: item.avgCost, reason: data.note || null, refType: "Transfer", actor: user }
      const transferId = crypto.randomUUID()
      await changeStock(tx, { ...common, branchId: from, delta: -data.quantity, type: "TRANSFER_OUT", refId: transferId })
      await changeStock(tx, { ...common, branchId: to.id, delta: data.quantity, type: "TRANSFER_IN", refId: transferId })
      await recordAudit(tx, actorOf(user), {
        action: "PARTS_STOCK_TRANSFERRED",
        entityType: "SparePart",
        entityId: item.id,
        branchId: from,
        description: `${item.sku} "${item.name}": ${data.quantity} moved to ${to.name}${data.note ? `. ${data.note}` : ""}`,
      })
    })
    revalidateStock(data.kind)
    return { success: true, message: "Stock transferred." }
  } catch (error) {
    return failure("transferPartStock", error)
  }
}

export interface PartMovementRow {
  id: string
  createdAt: string
  sku: string
  itemName: string
  branchName: string
  type: string
  quantity: number
  balanceAfter: number
  reason: string | null
  userName: string
}

export async function getPartMovements(kind: PartKind, filters: { itemId?: string; branchId?: string } = {}): Promise<PartMovementRow[]> {
  const user = await viewer()
  const rows = await prisma.partStockMovement.findMany({
    where: {
      organizationId: user.organizationId,
      item: { type: PART_KINDS[kind].type },
      ...(filters.itemId ? { itemId: filters.itemId } : {}),
      ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : filters.branchId ? { branchId: filters.branchId } : {}),
    },
    include: { item: { select: { sku: true, name: true } }, branch: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  })
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    sku: r.item.sku,
    itemName: r.item.name,
    branchName: r.branch.name,
    type: r.type,
    quantity: r.quantity,
    balanceAfter: r.balanceAfter,
    reason: r.reason,
    userName: r.createdByName,
  }))
}

export interface PartsLowStockSummary {
  spareParts: { count: number; items: Array<{ name: string; sku: string; quantity: number; reorderLevel: number }> }
  accessories: { count: number; items: Array<{ name: string; sku: string; quantity: number; reorderLevel: number }> }
}

/** Dashboard card: items at or below their reorder level (null when the viewer has no parts permission). */
export async function getPartsLowStockSummary(): Promise<PartsLowStockSummary | null> {
  let user: AuthorizedUser
  try {
    user = await viewer()
  } catch {
    return null
  }
  // A card on the dashboard must never take the dashboard down (e.g. before the parts migration has been applied).
  const items = await prisma.sparePart
    .findMany({
      where: { organizationId: user.organizationId, isActive: true, reorderLevel: { gt: 0 } },
      select: { name: true, sku: true, type: true, reorderLevel: true, stocks: { select: { branchId: true, quantity: true } } },
    })
    .catch((error) => {
      console.error("getPartsLowStockSummary error:", error)
      return null
    })
  if (!items) return null
  const restricted = isBranchRestricted(user)
  const out: PartsLowStockSummary = { spareParts: { count: 0, items: [] }, accessories: { count: 0, items: [] } }
  for (const i of items) {
    const quantity = i.stocks.filter((s) => !restricted || s.branchId === user.branchId).reduce((a, s) => a + s.quantity, 0)
    if (quantity > i.reorderLevel) continue
    const bucket = i.type === "SPARE_PART" ? out.spareParts : out.accessories
    bucket.count += 1
    if (bucket.items.length < 5) bucket.items.push({ name: i.name, sku: i.sku, quantity, reorderLevel: i.reorderLevel })
  }
  return out
}
