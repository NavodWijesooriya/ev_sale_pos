"use server"

/**
 * Spare parts & accessories catalogue (one code base, two sections picked by `kind`).
 * Cost price (weighted average) is read-only here: only GRNs write it, and only the owner sees it.
 */

import { allLimited } from "@/lib/db-concurrency"
import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireAnyPermission, requirePermission, type AuthorizedUser } from "@/lib/authorize"
import { PART_KINDS, suggestSku, type PartKind } from "@/lib/parts"
import { isBranchRestricted, isOwner } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

export interface PartItemRow {
  id: string
  sku: string
  name: string
  partNumber: string | null
  categoryId: string | null
  categoryName: string | null
  brand: string | null
  /** LEGACY free text from before models were picked from the catalogue. */
  compatibleModels: string | null
  /** Catalogue bike models this part fits. Empty = universal. */
  compatibleModelIds: string[]
  unit: string
  listPrice: number | null
  /** Owner only (null for everyone else). */
  avgCost: number | null
  price: number
  reorderLevel: number
  imageUrl: string | null
  isActive: boolean
  /** Stock the viewer may see (their branch for branch-restricted staff, otherwise all branches). */
  totalStock: number
  lowStock: boolean
  branchStock: Array<{ branchId: string; quantity: number }>
}

export interface PartsCatalogueFilters {
  q?: string
  categoryId?: string
  lowStock?: boolean
  /** "S:<supplierId>" or "V:<vendorId>": items received from that source. */
  source?: string
  showInactive?: boolean
  /** Parts that fit this bike model (plus universal ones). */
  modelId?: string
}

export interface PartsCatalogue {
  items: PartItemRow[]
  categories: Array<{ id: string; name: string }>
  sources: Array<{ id: string; name: string; kind: "supplier" | "vendor" }>
  /** Catalogue bike models (for the compatible-models picker and the Model filter). */
  models: Array<{ id: string; name: string }>
  nextSku: string
  canEdit: boolean
  isOwner: boolean
}

const viewer = () => requireAnyPermission("MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK")
const actorOf = (u: AuthorizedUser) => ({ id: u.id, name: u.name, organizationId: u.organizationId, branchId: u.branchId })

function failure(label: string, error: unknown): { success: false; message: string } {
  console.error(`${label} error:`, error)
  if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { success: false, message: "That SKU or name is already in use." }
  return { success: false, message: error instanceof Error ? error.message : "Something went wrong." }
}

function revalidateParts(kind: PartKind) {
  revalidatePath(`/dashboard/parts/${kind}/items`)
  revalidatePath(`/dashboard/parts/${kind}/stock`)
  revalidatePath("/dashboard")
}

export async function getPartsCatalogue(kind: PartKind, filters: PartsCatalogueFilters = {}): Promise<PartsCatalogue> {
  const user = await viewer()
  const type = PART_KINDS[kind].type
  const organizationId = user.organizationId
  const owner = isOwner(user)
  const q = filters.q?.trim()
  let sourceItemIds: string[] | null = null
  if (filters.source) {
    const [prefix, id] = filters.source.split(":")
    const lines = await prisma.partsGrnLine.findMany({
      where: { grn: { organizationId, type, status: "ACTIVE", ...(prefix === "S" ? { supplierId: id } : { vendorId: id }) } },
      select: { itemId: true },
      distinct: ["itemId"],
    })
    sourceItemIds = lines.map((l) => l.itemId)
  }

  const [items, categories, suppliers, vendors, allSkus, models] = await allLimited([
    () => prisma.sparePart.findMany({
      where: {
        organizationId,
        type,
        ...(filters.showInactive ? {} : { isActive: true }),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(sourceItemIds ? { id: { in: sourceItemIds } } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }, { brand: { contains: q, mode: "insensitive" } }, { partNumber: { contains: q, mode: "insensitive" } }] } : {}),
        ...(filters.modelId ? { AND: [{ OR: [{ compatibleModelIds: { has: filters.modelId } }, { compatibleModelIds: { isEmpty: true }, compatibleModels: null }] }] } : {}),
      },
      include: { category: { select: { name: true } }, stocks: { select: { branchId: true, quantity: true } } },
      orderBy: { name: "asc" },
      take: 2000,
    }),
    () => prisma.partCategory.findMany({ where: { organizationId, type }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.supplier.findMany({ where: { organizationId, kind: { in: ["PARTS", "BOTH"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.vendor.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.sparePart.findMany({ where: { organizationId, type }, select: { sku: true } }),
    () => prisma.vehicleModel.findMany({ where: { organizationId }, select: { id: true, brand: true, modelName: true }, orderBy: [{ brand: "asc" }, { modelName: "asc" }] }),
  ])

  const restricted = isBranchRestricted(user)
  const rows = items.map<PartItemRow>((i) => {
    const visible = i.stocks.filter((s) => !restricted || s.branchId === user.branchId)
    const total = visible.reduce((sum, s) => sum + s.quantity, 0)
    return {
      id: i.id,
      sku: i.sku,
      name: i.name,
      partNumber: i.partNumber,
      categoryId: i.categoryId,
      categoryName: i.category?.name ?? null,
      brand: i.brand,
      compatibleModels: i.compatibleModels,
      compatibleModelIds: i.compatibleModelIds,
      unit: i.unit,
      listPrice: i.listPrice,
      avgCost: owner ? i.avgCost : null,
      price: i.price,
      reorderLevel: i.reorderLevel,
      imageUrl: i.imageUrl,
      isActive: i.isActive,
      totalStock: total,
      lowStock: i.isActive && i.reorderLevel > 0 && total <= i.reorderLevel,
      branchStock: visible.map((s) => ({ branchId: s.branchId, quantity: s.quantity })),
    }
  })

  return {
    items: filters.lowStock ? rows.filter((r) => r.lowStock) : rows,
    categories,
    sources: [
      ...suppliers.map((s) => ({ id: `S:${s.id}`, name: s.name, kind: "supplier" as const })),
      ...vendors.map((v) => ({ id: `V:${v.id}`, name: v.name, kind: "vendor" as const })),
    ],
    models: models.map((m) => ({ id: m.id, name: `${m.brand} ${m.modelName}` })),
    nextSku: suggestSku(type, allSkus.map((s) => s.sku)),
    canEdit: user.role === "OrgAdmin" || user.role === "SuperAdmin" || (user.permissions ?? []).includes("MANAGE_PARTS_CATALOGUE"),
    isOwner: owner,
  }
}

const itemSchema = z.object({
  id: z.string().trim().min(1).optional(),
  kind: z.enum(["spare-parts", "accessories"]),
  sku: z.string().trim().min(1, "Enter a SKU.").max(60),
  name: z.string().trim().min(1, "Enter the item name.").max(150),
  partNumber: z.string().trim().max(80).nullish(),
  categoryId: z.string().trim().min(1).nullish(),
  brand: z.string().trim().max(80).nullish(),
  /** Legacy free text: kept only while some old names are still unmapped. */
  compatibleModels: z.string().trim().max(300).nullish(),
  /** Catalogue model ids; empty = universal. */
  compatibleModelIds: z.array(z.string().trim().min(1)).max(200).default([]),
  unit: z.string().trim().min(1).max(20).default("pcs"),
  listPrice: z.number().finite().min(0).max(1_000_000_000).nullish(),
  price: z.number({ error: "Enter the selling price." }).finite().min(0, "Selling price cannot be negative.").max(1_000_000_000),
  reorderLevel: z.number().int("Reorder level must be a whole number.").min(0).max(1_000_000),
  imageUrl: z.string().trim().max(500).nullish(),
  isActive: z.boolean().default(true),
})
export type PartItemInput = z.input<typeof itemSchema>

async function assertCategory(organizationId: string, categoryId: string | null | undefined, type: "SPARE_PART" | "ACCESSORY") {
  if (!categoryId) return null
  const category = await prisma.partCategory.findFirst({ where: { id: categoryId, organizationId, type }, select: { id: true } })
  if (!category) throw new Error("Category not found.")
  return category.id
}

export async function savePartItem(input: PartItemInput): Promise<{ success: true; message: string; id: string } | { success: false; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_CATALOGUE")
    const data = itemSchema.parse(input)
    const type = PART_KINDS[data.kind].type
    const categoryId = await assertCategory(user.organizationId, data.categoryId, type)
    const compatibleModelIds = [...new Set(data.compatibleModelIds)]
    if (compatibleModelIds.length > 0) {
      const found = await prisma.vehicleModel.count({ where: { organizationId: user.organizationId, id: { in: compatibleModelIds } } })
      if (found !== compatibleModelIds.length) throw new Error("One of the compatible bike models was not found.")
    }
    const fields = {
      sku: data.sku,
      name: data.name,
      partNumber: data.partNumber || null,
      categoryId,
      brand: data.brand || null,
      compatibleModels: data.compatibleModels || null,
      compatibleModelIds,
      unit: data.unit,
      listPrice: data.listPrice ?? null,
      price: data.price,
      reorderLevel: data.reorderLevel,
      imageUrl: data.imageUrl || null,
      isActive: data.isActive,
    }
    const id = await prisma.$transaction(async (tx) => {
      let saved: { id: string }
      if (data.id) {
        const existing = await tx.sparePart.findFirst({ where: { id: data.id, organizationId: user.organizationId, type }, select: { id: true } })
        if (!existing) throw new Error("Item not found.")
        saved = await tx.sparePart.update({ where: { id: existing.id }, data: fields, select: { id: true } })
      } else {
        saved = await tx.sparePart.create({ data: { ...fields, organizationId: user.organizationId, type }, select: { id: true } })
      }
      await recordAudit(tx, actorOf(user), {
        action: "PARTS_ITEM_SAVED",
        entityType: "SparePart",
        entityId: saved.id,
        description: `${data.id ? "Updated" : "Added"} ${PART_KINDS[data.kind].singular} ${data.sku} "${data.name}" (selling price ${data.price})`,
      })
      return saved.id
    })
    revalidateParts(data.kind)
    return { success: true, message: data.id ? "Item updated." : "Item added.", id }
  } catch (error) {
    return failure("savePartItem", error)
  }
}

export async function deletePartItem(kind: PartKind, id: string): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_CATALOGUE")
    const type = PART_KINDS[kind].type
    const item = await prisma.sparePart.findFirst({
      where: { id, organizationId: user.organizationId, type },
      select: { id: true, sku: true, name: true, _count: { select: { movements: true, grnLines: true, serviceParts: true } } },
    })
    if (!item) throw new Error("Item not found.")
    if (item._count.movements + item._count.grnLines + item._count.serviceParts > 0) {
      throw new Error("This item has stock history. Mark it inactive instead of deleting it.")
    }
    await prisma.$transaction(async (tx) => {
      await tx.sparePart.delete({ where: { id: item.id } })
      await recordAudit(tx, actorOf(user), { action: "PARTS_ITEM_DELETED", entityType: "SparePart", entityId: item.id, description: `Deleted ${PART_KINDS[kind].singular} ${item.sku} "${item.name}"` })
    })
    revalidateParts(kind)
    return { success: true, message: "Item deleted." }
  } catch (error) {
    return failure("deletePartItem", error)
  }
}

export async function addPartCategory(kind: PartKind, name: string): Promise<{ success: boolean; message: string; id?: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_CATALOGUE")
    const clean = z.string().trim().min(1, "Enter a category name.").max(60).parse(name)
    const type = PART_KINDS[kind].type
    const existing = await prisma.partCategory.findFirst({ where: { organizationId: user.organizationId, type, name: { equals: clean, mode: "insensitive" } }, select: { id: true } })
    if (existing) return { success: true, message: "Category already exists.", id: existing.id }
    const created = await prisma.partCategory.create({ data: { organizationId: user.organizationId, type, name: clean }, select: { id: true } })
    revalidateParts(kind)
    return { success: true, message: "Category added.", id: created.id }
  } catch (error) {
    return failure("addPartCategory", error)
  }
}

export async function deletePartCategory(kind: PartKind, id: string): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_CATALOGUE")
    const category = await prisma.partCategory.findFirst({ where: { id, organizationId: user.organizationId, type: PART_KINDS[kind].type }, select: { id: true, _count: { select: { items: true } } } })
    if (!category) throw new Error("Category not found.")
    if (category._count.items > 0) throw new Error("This category still has items. Move them first.")
    await prisma.partCategory.delete({ where: { id: category.id } })
    revalidateParts(kind)
    return { success: true, message: "Category deleted." }
  } catch (error) {
    return failure("deletePartCategory", error)
  }
}

const importRowSchema = z.object({
  sku: z.string().trim().min(1, "SKU is required."),
  name: z.string().trim().min(1, "Name is required."),
  category: z.string().trim().max(60).optional(),
  brand: z.string().trim().max(80).optional(),
  partNumber: z.string().trim().max(80).optional(),
  compatibleModels: z.string().trim().max(300).optional(),
  unit: z.string().trim().max(20).optional(),
  listPrice: z.number().finite().min(0).nullish(),
  price: z.number().finite().min(0, "Selling price must be a number."),
  reorderLevel: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
})
export type PartImportRow = z.input<typeof importRowSchema>

/** Creates items that are new (by SKU) and updates the details of the ones that exist. Never touches stock or cost. */
export async function importPartItems(kind: PartKind, rows: PartImportRow[]): Promise<{ success: boolean; message: string; errors: string[] }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_CATALOGUE")
    if (!Array.isArray(rows) || rows.length === 0) return { success: false, message: "The file has no rows.", errors: [] }
    if (rows.length > 2000) return { success: false, message: "Import at most 2,000 rows at a time.", errors: [] }
    const type = PART_KINDS[kind].type
    const errors: string[] = []
    const parsed: z.infer<typeof importRowSchema>[] = []
    rows.forEach((row, index) => {
      const result = importRowSchema.safeParse(row)
      if (result.success) parsed.push(result.data)
      else errors.push(`Row ${index + 2}: ${result.error.issues[0]?.message ?? "invalid"}`)
    })
    if (errors.length > 0) return { success: false, message: "Nothing was imported. Fix these rows and try again.", errors: errors.slice(0, 20) }

    let created = 0
    let updated = 0
    await prisma.$transaction(async (tx) => {
      const categories = new Map((await tx.partCategory.findMany({ where: { organizationId: user.organizationId, type } })).map((c) => [c.name.toLowerCase(), c.id]))
      for (const row of parsed) {
        let categoryId: string | null = null
        if (row.category) {
          const key = row.category.toLowerCase()
          if (!categories.has(key)) {
            const c = await tx.partCategory.create({ data: { organizationId: user.organizationId, type, name: row.category }, select: { id: true } })
            categories.set(key, c.id)
          }
          categoryId = categories.get(key) ?? null
        }
        const fields = {
          name: row.name,
          categoryId,
          brand: row.brand || null,
          partNumber: row.partNumber || null,
          compatibleModels: row.compatibleModels || null,
          unit: row.unit || "pcs",
          listPrice: row.listPrice ?? null,
          price: row.price,
          reorderLevel: row.reorderLevel ?? 0,
          isActive: row.isActive ?? true,
        }
        const existing = await tx.sparePart.findUnique({ where: { organizationId_sku: { organizationId: user.organizationId, sku: row.sku } }, select: { id: true, type: true } })
        if (existing && existing.type !== type) throw new Error(`SKU ${row.sku} already belongs to the other section.`)
        if (existing) {
          await tx.sparePart.update({ where: { id: existing.id }, data: fields })
          updated += 1
        } else {
          await tx.sparePart.create({ data: { ...fields, organizationId: user.organizationId, type, sku: row.sku } })
          created += 1
        }
      }
      await recordAudit(tx, actorOf(user), { action: "PARTS_ITEMS_IMPORTED", entityType: "SparePart", description: `Imported ${PART_KINDS[kind].title} CSV: ${created} added, ${updated} updated` })
    })
    revalidateParts(kind)
    return { success: true, message: `Imported: ${created} added, ${updated} updated.`, errors: [] }
  } catch (error) {
    const r = failure("importPartItems", error)
    return { ...r, errors: [] }
  }
}
