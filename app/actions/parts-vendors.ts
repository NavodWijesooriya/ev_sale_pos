"use server"

/** Outside vendors (separate from suppliers), the vendor purchases report and the spare parts defaults (owner). */

import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireAnyPermission, requireOwner, requirePermission } from "@/lib/authorize"
import { parseDateKey } from "@/lib/dates"
import { round2, type PartsCommissionBasisKey, type PartsMarginRuleKey } from "@/lib/parts"
import { isBranchRestricted } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

const day = (key: string) => new Date(`${key}T00:00:00.000Z`)
const dayKey = (d: Date) => d.toISOString().slice(0, 10)

function failure(label: string, error: unknown): { success: false; message: string } {
  console.error(`${label} error:`, error)
  if (error instanceof z.ZodError) return { success: false, message: error.issues[0]?.message ?? "Check the details and try again." }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { success: false, message: "A vendor with this name already exists." }
  return { success: false, message: error instanceof Error ? error.message : "Something went wrong." }
}

export interface VendorRow {
  id: string
  name: string
  phone: string | null
  address: string | null
  isActive: boolean
  purchases: number
}

export async function getVendors(): Promise<{ vendors: VendorRow[]; canEdit: boolean }> {
  const user = await requireAnyPermission("MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK")
  const vendors = await prisma.vendor.findMany({
    where: { organizationId: user.organizationId },
    include: { _count: { select: { grns: { where: { status: "ACTIVE" } } } } },
    orderBy: { name: "asc" },
  })
  return {
    vendors: vendors.map((v) => ({ id: v.id, name: v.name, phone: v.phone, address: v.address, isActive: v.isActive, purchases: v._count.grns })),
    canEdit: user.role === "OrgAdmin" || user.role === "SuperAdmin" || (user.permissions ?? []).includes("MANAGE_PARTS_CATALOGUE"),
  }
}

const vendorSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1, "Enter the vendor name.").max(120),
  phone: z.string().trim().max(40).nullish(),
  address: z.string().trim().max(250).nullish(),
  isActive: z.boolean().default(true),
})

export async function saveVendor(input: z.input<typeof vendorSchema>): Promise<{ success: boolean; message: string; id?: string }> {
  try {
    const user = await requirePermission("MANAGE_PARTS_CATALOGUE")
    const data = vendorSchema.parse(input)
    const fields = { name: data.name, phone: data.phone || null, address: data.address || null, isActive: data.isActive }
    const id = await prisma.$transaction(async (tx) => {
      let saved: { id: string }
      if (data.id) {
        const existing = await tx.vendor.findFirst({ where: { id: data.id, organizationId: user.organizationId }, select: { id: true } })
        if (!existing) throw new Error("Vendor not found.")
        saved = await tx.vendor.update({ where: { id: existing.id }, data: fields, select: { id: true } })
      } else {
        saved = await tx.vendor.create({ data: { ...fields, organizationId: user.organizationId }, select: { id: true } })
      }
      await recordAudit(tx, { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId }, { action: "VENDOR_SAVED", entityType: "Vendor", entityId: saved.id, description: `${data.id ? "Updated" : "Added"} outside vendor "${data.name}"` })
      return saved.id
    })
    revalidatePath("/dashboard/suppliers/vendors")
    return { success: true, message: data.id ? "Vendor updated." : "Vendor added.", id }
  } catch (error) {
    return failure("saveVendor", error)
  }
}

// ---------------------------------------------------------------------------------------------
// Vendor purchases report
// ---------------------------------------------------------------------------------------------

export interface VendorPurchaseRow {
  id: string
  date: string
  grnNumber: string
  type: "SPARE_PART" | "ACCESSORY"
  vendorId: string | null
  vendorName: string
  branchName: string
  invoiceNo: string | null
  paidMethod: string | null
  paidReference: string | null
  total: number
  status: "ACTIVE" | "VOIDED"
  items: string
}

export interface VendorPurchasesReport {
  rows: VendorPurchaseRow[]
  byVendor: Array<{ vendorId: string | null; vendorName: string; count: number; total: number }>
  vendors: Array<{ id: string; name: string }>
  grandTotal: number
}

export async function getVendorPurchases(filters: { from?: string; to?: string; vendorId?: string; type?: "SPARE_PART" | "ACCESSORY" } = {}): Promise<VendorPurchasesReport> {
  const user = await requireAnyPermission("MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK", "MANAGE_SUPPLIER_PAYMENTS")
  const from = parseDateKey(filters.from) ? day(filters.from!) : null
  const to = parseDateKey(filters.to) ? day(filters.to!) : null
  const [grns, vendors] = await Promise.all([
    prisma.partsGrn.findMany({
      where: {
        organizationId: user.organizationId,
        vendorId: filters.vendorId || { not: null },
        ...(isBranchRestricted(user) ? { branchId: user.branchId as string } : {}),
        ...(filters.type ? { type: filters.type } : {}),
        ...(from || to ? { grnDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      include: { branch: { select: { name: true } }, lines: { include: { item: { select: { name: true } } } } },
      orderBy: [{ grnDate: "desc" }, { createdAt: "desc" }],
      take: 1000,
    }),
    prisma.vendor.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])
  const rows = grns.map<VendorPurchaseRow>((g) => ({
    id: g.id,
    date: dayKey(g.grnDate),
    grnNumber: g.grnNumber,
    type: g.type,
    vendorId: g.vendorId,
    vendorName: g.sourceName,
    branchName: g.branch.name,
    invoiceNo: g.invoiceNo,
    paidMethod: g.paidMethod,
    paidReference: g.paidReference,
    total: g.total,
    status: g.status,
    items: g.lines.map((l) => `${l.item.name} x${l.quantity}`).join(", "),
  }))
  const map = new Map<string, { vendorId: string | null; vendorName: string; count: number; total: number }>()
  for (const r of rows) {
    if (r.status === "VOIDED") continue
    const key = r.vendorId ?? r.vendorName
    const entry = map.get(key) ?? { vendorId: r.vendorId, vendorName: r.vendorName, count: 0, total: 0 }
    entry.count += 1
    entry.total = round2(entry.total + r.total)
    map.set(key, entry)
  }
  const byVendor = [...map.values()].sort((a, b) => b.total - a.total)
  return { rows, byVendor, vendors, grandTotal: round2(byVendor.reduce((s, v) => s + v.total, 0)) }
}

// ---------------------------------------------------------------------------------------------
// Defaults (owner)
// ---------------------------------------------------------------------------------------------

export interface PartsDefaults {
  creditDays: number
  marginPercent: number
  marginRule: PartsMarginRuleKey
  commissionBasis: PartsCommissionBasisKey
}

export async function getPartsDefaults(): Promise<PartsDefaults> {
  const user = await requireOwner()
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { partsCreditDays: true, partsMarginPercent: true, partsMarginRule: true, partsCommissionBasis: true } })
  return { creditDays: org.partsCreditDays, marginPercent: org.partsMarginPercent, marginRule: org.partsMarginRule, commissionBasis: org.partsCommissionBasis }
}

const defaultsSchema = z.object({
  creditDays: z.number({ error: "Enter the credit days." }).int("Credit days must be a whole number.").min(0).max(365),
  marginPercent: z.number({ error: "Enter the margin." }).finite().min(0, "Margin cannot be negative.").max(95, "Margin must be below 95%."),
  marginRule: z.enum(["SUPPLIER_COMMISSION", "MARKUP_ON_COST"]),
  commissionBasis: z.enum(["SOLD", "PURCHASED"]),
})

export async function savePartsDefaults(input: z.input<typeof defaultsSchema>): Promise<{ success: boolean; message: string }> {
  try {
    const owner = await requireOwner()
    const data = defaultsSchema.parse(input)
    await prisma.$transaction(async (tx) => {
      await tx.organization.update({ where: { id: owner.organizationId }, data: { partsCreditDays: data.creditDays, partsMarginPercent: data.marginPercent, partsMarginRule: data.marginRule, partsCommissionBasis: data.commissionBasis } })
      await recordAudit(tx, { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }, { action: "PARTS_SETTINGS_CHANGED", entityType: "Organization", entityId: owner.organizationId, description: `Parts defaults: ${data.creditDays} credit days, ${data.marginPercent}% ${data.marginRule}, commission on ${data.commissionBasis === "SOLD" ? "parts sold" : "parts purchased"}` })
    })
    revalidatePath("/dashboard/settings/parts")
    return { success: true, message: "Defaults saved. They apply to new GRNs." }
  } catch (error) {
    return failure("savePartsDefaults", error)
  }
}
