"use server"

/**
 * Spare parts / accessories GRNs (separate from the bike GRN; one set of screens per section).
 *
 * Saving a GRN increases stock at its branch and recalculates each item's weighted average cost, inside one transaction
 * with the item rows locked. A CREDIT GRN is a payable (total, due date, payments); a PAID NOW GRN is settled at once.
 * Voiding reverses the stock (refused when it would go negative) and needs a reason.
 */

import { allLimited } from "@/lib/db-concurrency"
import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireAnyPermission, requirePermission, type AuthorizedUser } from "@/lib/authorize"
import { parseDateKey } from "@/lib/dates"
import {
  PART_KINDS,
  addDaysKey,
  commissionOf,
  effectiveMargin,
  payableStatus,
  priceLine,
  round2,
  todayKeyColombo,
  weightedAverage,
  type MarginSetting,
  type OrgPartsDefaults,
  type PartKind,
  type PayableStatus,
  type PartsCommissionBasisKey,
  type PartsMarginRuleKey,
  type SupplierKindKey,
} from "@/lib/parts"
import { changeStock, lockItems, resolveBranchId } from "@/lib/parts-stock-server"
import { hasPermission, isBranchRestricted, isOwner } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

const viewer = () => requireAnyPermission("MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK")
const actorOf = (u: AuthorizedUser) => ({ id: u.id, name: u.name, organizationId: u.organizationId, branchId: u.branchId })
const day = (key: string) => new Date(`${key}T00:00:00.000Z`)
const dayKey = (d: Date) => d.toISOString().slice(0, 10)

function failure(label: string, error: unknown): { success: false; message: string } {
  console.error(`${label} error:`, error)
  if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { success: false, message: "That number is already in use. Try again." }
  return { success: false, message: error instanceof Error ? error.message : "Something went wrong." }
}

function revalidateGrn(kind: PartKind) {
  for (const p of [`/dashboard/parts/${kind}/grn`, `/dashboard/parts/${kind}/stock`, `/dashboard/parts/${kind}/items`, "/dashboard/suppliers/parts-payments", "/dashboard/suppliers/vendor-purchases", "/dashboard"]) revalidatePath(p)
}

export async function loadOrgPartsDefaults(client: Prisma.TransactionClient | typeof prisma, organizationId: string): Promise<OrgPartsDefaults> {
  const org = await client.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { partsCreditDays: true, partsMarginPercent: true, partsMarginRule: true, partsCommissionBasis: true } })
  return { creditDays: org.partsCreditDays, percent: org.partsMarginPercent, rule: org.partsMarginRule, basis: org.partsCommissionBasis }
}

// ---------------------------------------------------------------------------------------------
// Form data
// ---------------------------------------------------------------------------------------------

export interface GrnFormSupplier {
  id: string
  name: string
  kind: SupplierKindKey
  rule: PartsMarginRuleKey
  creditDays: number
  /** owner only */
  percent: number | null
  basis: PartsCommissionBasisKey
}

export interface GrnFormData {
  branches: Array<{ id: string; name: string }>
  defaultBranchId: string | null
  /** Every supplier: ones that sell parts first, bike-only suppliers can be switched to "Bikes + parts" from the form. */
  suppliers: GrnFormSupplier[]
  vendors: Array<{ id: string; name: string }>
  items: Array<{ id: string; sku: string; name: string; unit: string; price: number; listPrice: number | null }>
  isOwner: boolean
}

export async function getGrnFormData(kind: PartKind): Promise<GrnFormData> {
  const user = await requirePermission("MANAGE_PARTS_STOCK")
  const organizationId = user.organizationId
  const owner = isOwner(user)
  const restricted = isBranchRestricted(user)
  const [defaults, branches, suppliers, vendors, items] = await allLimited([
    () => loadOrgPartsDefaults(prisma, organizationId),
    () => prisma.branch.findMany({ where: { organizationId, ...(restricted ? { id: user.branchId as string } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.supplier.findMany({ where: { organizationId }, orderBy: { name: "asc" } }),
    () => prisma.vendor.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.sparePart.findMany({ where: { organizationId, type: PART_KINDS[kind].type, isActive: true }, select: { id: true, sku: true, name: true, unit: true, price: true, listPrice: true }, orderBy: { name: "asc" } }),
  ])
  return {
    branches,
    defaultBranchId: restricted ? (user.branchId as string) : (branches[0]?.id ?? null),
    suppliers: suppliers.map((s) => {
      const m = effectiveMargin({ partsMarginRule: s.partsMarginRule, partsMarginPercent: s.partsMarginPercent, creditDays: s.creditDays, partsCommissionBasis: s.partsCommissionBasis }, defaults)
      return { id: s.id, name: s.name, kind: s.kind as SupplierKindKey, rule: m.rule, creditDays: m.creditDays, percent: owner ? m.percent : null, basis: m.basis }
    }),
    vendors,
    items,
    isOwner: owner,
  }
}

/**
 * The GRN form lists every supplier. Choosing a bike-only supplier offers to mark it as also selling parts: this does that
 * (needs "Manage suppliers", is audit logged) and returns the supplier with its credit days / margin defaults.
 */
export async function markSupplierSellsParts(supplierId: string): Promise<{ success: true; supplier: GrnFormSupplier } | { success: false; message: string }> {
  try {
    const user = await requirePermission("MANAGE_SUPPLIERS")
    const organizationId = user.organizationId
    const defaults = await loadOrgPartsDefaults(prisma, organizationId)
    const supplier = await prisma.$transaction(async (tx) => {
      const found = await tx.supplier.findFirst({ where: { id: supplierId, organizationId } })
      if (!found) throw new Error("Supplier not found.")
      if ((found.kind as SupplierKindKey) !== "BIKES") return found
      const updated = await tx.supplier.update({ where: { id: found.id }, data: { kind: "BOTH" } })
      await recordAudit(tx, actorOf(user), {
        action: "SUPPLIER_UPDATED",
        entityType: "Supplier",
        entityId: updated.id,
        description: `Supplier "${updated.name}" marked as also selling parts (Bikes + parts) from the parts GRN form`,
      })
      return updated
    })
    const m = effectiveMargin({ partsMarginRule: supplier.partsMarginRule, partsMarginPercent: supplier.partsMarginPercent, creditDays: supplier.creditDays, partsCommissionBasis: supplier.partsCommissionBasis }, defaults)
    revalidatePath("/dashboard/suppliers/list")
    return { success: true, supplier: { id: supplier.id, name: supplier.name, kind: supplier.kind as SupplierKindKey, rule: m.rule, creditDays: m.creditDays, percent: isOwner(user) ? m.percent : null, basis: m.basis } }
  } catch (error) {
    return failure("markSupplierSellsParts", error)
  }
}

// ---------------------------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------------------------

const lineSchema = z.object({
  itemId: z.string().trim().min(1, "Select an item on every line."),
  quantity: z.number({ error: "Enter the quantity." }).int("Quantity must be a whole number.").positive("Quantity must be greater than zero.").max(1_000_000),
  listPrice: z.number().finite().positive("List price must be greater than zero.").max(1_000_000_000).nullish(),
  unitCost: z.number().finite().min(0, "Unit cost cannot be negative.").max(1_000_000_000).nullish(),
  /** Outside vendors: the selling price entered on the line (suppliers on a rule work it out). */
  sellingPrice: z.number().finite().min(0, "Selling price cannot be negative.").max(1_000_000_000).nullish(),
})

const createSchema = z
  .object({
    kind: z.enum(["spare-parts", "accessories"]),
    sourceType: z.enum(["SUPPLIER", "VENDOR"]),
    sourceId: z.string().trim().min(1, "Select the supplier or vendor."),
    branchId: z.string().trim().min(1).optional(),
    grnDate: z.string().refine((v) => !!parseDateKey(v), "Select a valid date."),
    invoiceNo: z.string().trim().max(60).nullish(),
    paymentMode: z.enum(["CREDIT", "PAID_NOW"]),
    paidMethod: z.enum(["Cash", "BankTransfer", "CHEQUE"]).optional(),
    paidReference: z.string().trim().max(80).nullish(),
    updateSellingPrice: z.boolean().default(true),
    note: z.string().trim().max(300).nullish(),
    lines: z.array(lineSchema).min(1, "Add at least one item.").max(200),
  })
  .refine((v) => v.sourceType === "SUPPLIER" || v.paymentMode === "PAID_NOW", { message: "Outside vendors are paid at once.", path: ["paymentMode"] })
  .refine((v) => v.paymentMode !== "PAID_NOW" || !!v.paidMethod, { message: "Select how it was paid.", path: ["paidMethod"] })
export type CreatePartsGrnInput = z.input<typeof createSchema>

async function nextGrnNumber(tx: Prisma.TransactionClient, organizationId: string, kind: PartKind) {
  const prefix = PART_KINDS[kind].prefix
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(874230602, hashtext(${organizationId + prefix}))`
  const existing = await tx.partsGrn.findMany({ where: { organizationId, grnNumber: { startsWith: `${prefix}-` } }, select: { grnNumber: true } })
  let max = 0
  for (const g of existing) {
    const m = new RegExp(`^${prefix}-(\\d+)$`).exec(g.grnNumber)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`
}

export async function createPartsGrn(input: CreatePartsGrnInput): Promise<{ success: true; message: string; id: string; grnNumber: string } | { success: false; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_STOCK")
    const data = createSchema.parse(input)
    const type = PART_KINDS[data.kind].type
    const ids = data.lines.map((l) => l.itemId)
    if (new Set(ids).size !== ids.length) throw new Error("An item appears on two lines. Combine them into one line.")

    const result = await prisma.$transaction(async (tx) => {
      const organizationId = user.organizationId
      const branchId = await resolveBranchId(tx, user, data.branchId)
      const defaults = await loadOrgPartsDefaults(tx, organizationId)

      let supplierId: string | null = null
      let vendorId: string | null = null
      let sourceName: string
      let margin: MarginSetting | null = null
      let basis: PartsCommissionBasisKey = defaults.basis
      let creditDays = defaults.creditDays
      if (data.sourceType === "SUPPLIER") {
        const supplier = await tx.supplier.findFirst({ where: { id: data.sourceId, organizationId } })
        if (!supplier) throw new Error("Supplier not found.")
        if ((supplier.kind as SupplierKindKey) === "BIKES") throw new Error(`${supplier.name} is a bike supplier. Set its type to Parts or Bikes + parts first.`)
        const eff = effectiveMargin({ partsMarginRule: supplier.partsMarginRule, partsMarginPercent: supplier.partsMarginPercent, creditDays: supplier.creditDays, partsCommissionBasis: supplier.partsCommissionBasis }, defaults)
        margin = { rule: eff.rule, percent: eff.percent }
        basis = eff.basis
        creditDays = eff.creditDays
        supplierId = supplier.id
        sourceName = supplier.name
      } else {
        const vendor = await tx.vendor.findFirst({ where: { id: data.sourceId, organizationId, isActive: true } })
        if (!vendor) throw new Error("Vendor not found.")
        vendorId = vendor.id
        sourceName = vendor.name
      }

      await lockItems(tx, organizationId, ids)
      const items = await tx.sparePart.findMany({ where: { id: { in: ids }, organizationId, type } })
      if (items.length !== ids.length) throw new Error(`Every item must be a ${PART_KINDS[data.kind].singular} of your dealership.`)
      const byId = new Map(items.map((i) => [i.id, i]))

      const priced = data.lines.map((line) => {
        const item = byId.get(line.itemId)!
        try {
          const p = priceLine({ margin, listPrice: line.listPrice, unitCost: line.unitCost, currentPrice: item.price, sellingPrice: line.sellingPrice })
          return { line, item, ...p, lineTotal: round2(line.quantity * p.unitCost) }
        } catch (error) {
          throw new Error(`${item.name}: ${error instanceof Error ? error.message : "check the prices."}`)
        }
      })
      const total = round2(priced.reduce((sum, p) => sum + p.lineTotal, 0))
      const dueDate = data.paymentMode === "CREDIT" ? day(addDaysKey(data.grnDate, creditDays)) : null
      const grnNumber = await nextGrnNumber(tx, organizationId, data.kind)
      // SUPPLIER_COMMISSION: the commission % and basis in force today are kept on every line, so later settings never change them.
      const commission = commissionOf(margin, basis)

      const grn = await tx.partsGrn.create({
        data: {
          organizationId,
          grnNumber,
          type,
          branchId,
          supplierId,
          vendorId,
          sourceName,
          grnDate: day(data.grnDate),
          invoiceNo: data.invoiceNo || null,
          paymentMode: data.paymentMode,
          paidMethod: data.paymentMode === "PAID_NOW" ? data.paidMethod : null,
          paidReference: data.paymentMode === "PAID_NOW" ? data.paidReference || null : null,
          dueDate,
          total,
          note: data.note || null,
          createdById: user.id,
          createdByName: user.name,
          lines: {
            create: priced.map((p) => ({
              itemId: p.item.id,
              quantity: p.line.quantity,
              listPrice: p.listPrice,
              unitCost: p.unitCost,
              sellingPrice: p.suggestedSelling,
              updatedPrice: data.updateSellingPrice && p.suggestedSelling > 0 && Math.abs(p.suggestedSelling - p.item.price) > 0.004,
              commissionPercent: commission?.percent ?? null,
              commissionBasis: commission?.basis ?? null,
            })),
          },
        },
        select: { id: true },
      })

      for (const p of priced.sort((a, b) => a.item.id.localeCompare(b.item.id))) {
        await changeStock(tx, {
          organizationId,
          itemId: p.item.id,
          branchId,
          delta: p.line.quantity,
          type: "GRN_IN",
          unitCost: p.unitCost,
          refType: "PartsGrn",
          refId: grn.id,
          reason: `${grnNumber} from ${sourceName}`,
          actor: user,
        })
        await tx.sparePart.update({
          where: { id: p.item.id },
          data: {
            avgCost: weightedAverage(p.item.stockQuantity, p.item.avgCost, p.line.quantity, p.unitCost),
            ...(data.updateSellingPrice && p.suggestedSelling > 0 ? { price: p.suggestedSelling } : {}),
            ...(p.listPrice ? { listPrice: p.listPrice } : {}),
          },
        })
      }

      await recordAudit(tx, actorOf(user), {
        action: "PARTS_GRN_CREATED",
        entityType: "PartsGrn",
        entityId: grn.id,
        branchId,
        description: `${grnNumber}: ${priced.length} line(s) from ${sourceName}, total ${total}, ${data.paymentMode === "CREDIT" ? `on credit due ${dayKey(dueDate!)}` : `paid now by ${data.paidMethod}`}${commission ? `, supplier commission ${commission.percent}% on ${commission.basis === "SOLD" ? "parts sold" : "parts purchased"}` : ""}`,
      })
      return { id: grn.id, grnNumber }
    })

    revalidateGrn(data.kind)
    return { success: true, message: `GRN ${result.grnNumber} saved. Stock updated.`, ...result }
  } catch (error) {
    return failure("createPartsGrn", error)
  }
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

export interface PartsGrnRow {
  id: string
  grnNumber: string
  date: string
  sourceName: string
  sourceKind: "supplier" | "vendor"
  branchName: string
  invoiceNo: string | null
  paymentMode: "CREDIT" | "PAID_NOW"
  paidMethod: string | null
  dueDate: string | null
  total: number
  paid: number
  balance: number
  payStatus: PayableStatus | "PAID_NOW"
  status: "ACTIVE" | "VOIDED"
  voidReason: string | null
  note: string | null
  createdByName: string
  lines: Array<{ itemId: string; sku: string; name: string; quantity: number; listPrice: number | null; /** owner only */ unitCost: number | null; sellingPrice: number; updatedPrice: boolean }>
}

export interface PartsGrnFilters {
  q?: string
  sourceId?: string // S:<id> | V:<id>
  from?: string
  to?: string
  paymentMode?: "CREDIT" | "PAID_NOW"
  status?: "ACTIVE" | "VOIDED"
  branchId?: string
}

export interface PartsGrnList {
  rows: PartsGrnRow[]
  sources: Array<{ id: string; name: string; kind: "supplier" | "vendor" }>
  branches: Array<{ id: string; name: string }>
  canManage: boolean
  isOwner: boolean
}

export async function getPartsGrns(kind: PartKind, filters: PartsGrnFilters = {}): Promise<PartsGrnList> {
  const user = await viewer()
  const organizationId = user.organizationId
  const owner = isOwner(user)
  const restricted = isBranchRestricted(user)
  const from = parseDateKey(filters.from) ? day(filters.from!) : null
  const to = parseDateKey(filters.to) ? day(filters.to!) : null
  const q = filters.q?.trim()
  const [prefix, sid] = (filters.sourceId ?? "").split(":")
  const where: Prisma.PartsGrnWhereInput = {
    organizationId,
    type: PART_KINDS[kind].type,
    ...(restricted ? { branchId: user.branchId as string } : filters.branchId ? { branchId: filters.branchId } : {}),
    ...(prefix === "S" && sid ? { supplierId: sid } : prefix === "V" && sid ? { vendorId: sid } : {}),
    ...(filters.paymentMode ? { paymentMode: filters.paymentMode } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(from || to ? { grnDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(q ? { OR: [{ grnNumber: { contains: q, mode: "insensitive" } }, { invoiceNo: { contains: q, mode: "insensitive" } }, { sourceName: { contains: q, mode: "insensitive" } }] } : {}),
  }
  const [grns, suppliers, vendors, branches] = await allLimited([
    () => prisma.partsGrn.findMany({
      where,
      include: {
        branch: { select: { name: true } },
        lines: { include: { item: { select: { sku: true, name: true } } } },
        payments: { where: { status: "ACTIVE" }, select: { amount: true } },
      },
      orderBy: [{ grnDate: "desc" }, { createdAt: "desc" }],
      take: 500,
    }),
    () => prisma.supplier.findMany({ where: { organizationId, kind: { in: ["PARTS", "BOTH"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.vendor.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.branch.findMany({ where: { organizationId, ...(restricted ? { id: user.branchId as string } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])
  const today = todayKeyColombo()
  return {
    rows: grns.map((g) => {
      const paid = g.paymentMode === "PAID_NOW" ? g.total : round2(g.payments.reduce((s, p) => s + p.amount, 0))
      return {
        id: g.id,
        grnNumber: g.grnNumber,
        date: dayKey(g.grnDate),
        sourceName: g.sourceName,
        sourceKind: g.vendorId ? "vendor" : "supplier",
        branchName: g.branch.name,
        invoiceNo: g.invoiceNo,
        paymentMode: g.paymentMode,
        paidMethod: g.paidMethod,
        dueDate: g.dueDate ? dayKey(g.dueDate) : null,
        total: g.total,
        paid,
        balance: g.status === "VOIDED" ? 0 : round2(g.total - paid),
        payStatus: g.paymentMode === "PAID_NOW" ? "PAID_NOW" : payableStatus(g.total, paid, g.dueDate ? dayKey(g.dueDate) : null, today),
        status: g.status,
        voidReason: g.voidReason,
        note: g.note,
        createdByName: g.createdByName,
        lines: g.lines.map((l) => ({
          itemId: l.itemId,
          sku: l.item.sku,
          name: l.item.name,
          quantity: l.quantity,
          listPrice: owner ? l.listPrice : null,
          unitCost: owner ? l.unitCost : null,
          sellingPrice: l.sellingPrice,
          updatedPrice: l.updatedPrice,
        })),
      }
    }),
    sources: [...suppliers.map((s) => ({ id: `S:${s.id}`, name: s.name, kind: "supplier" as const })), ...vendors.map((v) => ({ id: `V:${v.id}`, name: v.name, kind: "vendor" as const }))],
    branches,
    canManage: hasPermission(user, "MANAGE_PARTS_STOCK"),
    isOwner: owner,
  }
}

// ---------------------------------------------------------------------------------------------
// Edit / void
// ---------------------------------------------------------------------------------------------

const editSchema = z.object({
  kind: z.enum(["spare-parts", "accessories"]),
  id: z.string().trim().min(1),
  invoiceNo: z.string().trim().max(60).nullish(),
  note: z.string().trim().max(300).nullish(),
  grnDate: z.string().refine((v) => !!parseDateKey(v), "Select a valid date."),
  reason: z.string().trim().min(3, "Enter a reason for the change.").max(300),
})

/** Header corrections (invoice no., date, note). To change quantities or prices, void the GRN and enter it again. */
export async function editPartsGrn(input: z.input<typeof editSchema>): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_STOCK")
    const data = editSchema.parse(input)
    await prisma.$transaction(async (tx) => {
      const grn = await tx.partsGrn.findFirst({ where: { id: data.id, organizationId: user.organizationId, type: PART_KINDS[data.kind].type, ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : {}) } })
      if (!grn) throw new Error("GRN not found.")
      if (grn.status !== "ACTIVE") throw new Error("A voided GRN cannot be edited.")
      let dueDate = grn.dueDate
      if (grn.paymentMode === "CREDIT") {
        const supplier = grn.supplierId ? await tx.supplier.findUnique({ where: { id: grn.supplierId } }) : null
        const defaults = await loadOrgPartsDefaults(tx, user.organizationId)
        dueDate = day(addDaysKey(data.grnDate, supplier?.creditDays ?? defaults.creditDays))
      }
      await tx.partsGrn.update({ where: { id: grn.id }, data: { invoiceNo: data.invoiceNo || null, note: data.note || null, grnDate: day(data.grnDate), dueDate } })
      await recordAudit(tx, actorOf(user), {
        action: "PARTS_GRN_EDITED",
        entityType: "PartsGrn",
        entityId: grn.id,
        branchId: grn.branchId,
        description: `${grn.grnNumber}: invoice "${grn.invoiceNo ?? ""}" -> "${data.invoiceNo ?? ""}", date ${dayKey(grn.grnDate)} -> ${data.grnDate}. Reason: ${data.reason}`,
      })
    })
    revalidateGrn(data.kind)
    return { success: true, message: "GRN updated." }
  } catch (error) {
    return failure("editPartsGrn", error)
  }
}

const voidSchema = z.object({
  kind: z.enum(["spare-parts", "accessories"]),
  id: z.string().trim().min(1),
  reason: z.string().trim().min(3, "Enter the reason for voiding.").max(300),
})

export async function voidPartsGrn(input: z.input<typeof voidSchema>): Promise<{ success: boolean; message: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_STOCK")
    const data = voidSchema.parse(input)
    await prisma.$transaction(async (tx) => {
      const grn = await tx.partsGrn.findFirst({
        where: { id: data.id, organizationId: user.organizationId, type: PART_KINDS[data.kind].type, ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : {}) },
        include: { lines: true, payments: { where: { status: "ACTIVE" }, select: { id: true } } },
      })
      if (!grn) throw new Error("GRN not found.")
      if (grn.payments.length > 0) throw new Error("This GRN has payments. Void its payments (or the cheque) first.")
      // Units already sold from this GRN count towards supplier commission: those sales must be cancelled first.
      const sold = await tx.partSaleAllocation.count({ where: { grnLineId: { in: grn.lines.map((l) => l.id) }, active: true } })
      if (sold > 0) throw new Error("Some of the parts on this GRN were already sold. Cancel those sales first.")
      await lockItems(tx, user.organizationId, grn.lines.map((l) => l.itemId))
      const flipped = await tx.partsGrn.updateMany({ where: { id: grn.id, status: "ACTIVE" }, data: { status: "VOIDED", voidReason: data.reason, voidedAt: new Date(), voidedByName: user.name } })
      if (flipped.count !== 1) throw new Error("This GRN is already voided.")
      for (const line of [...grn.lines].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
        const item = await tx.sparePart.findUniqueOrThrow({ where: { id: line.itemId } })
        // Throws "Not enough stock" when the stock was already sold or used: the GRN cannot be voided then.
        await changeStock(tx, { organizationId: user.organizationId, itemId: line.itemId, branchId: grn.branchId, delta: -line.quantity, type: "GRN_VOID", unitCost: line.unitCost, refType: "PartsGrn", refId: grn.id, reason: `${grn.grnNumber} voided: ${data.reason}`, actor: user })
        const remaining = item.stockQuantity - line.quantity
        const avg = remaining > 0 ? Math.max(0, round2((item.stockQuantity * item.avgCost - line.quantity * line.unitCost) / remaining)) : item.avgCost
        await tx.sparePart.update({ where: { id: item.id }, data: { avgCost: avg } })
      }
      await recordAudit(tx, actorOf(user), { action: "PARTS_GRN_VOIDED", entityType: "PartsGrn", entityId: grn.id, branchId: grn.branchId, description: `${grn.grnNumber} (${grn.sourceName}, ${grn.total}) voided. Reason: ${data.reason}` })
    })
    revalidateGrn(data.kind)
    return { success: true, message: "GRN voided and stock reversed." }
  } catch (error) {
    return failure("voidPartsGrn", error)
  }
}
