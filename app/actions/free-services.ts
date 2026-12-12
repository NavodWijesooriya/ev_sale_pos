"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireOwner } from "@/lib/authorize"
import { prisma } from "@/lib/prisma"
import { FREE_SERVICE_MAX } from "@/lib/free-services"
import { loadFreeServiceSettings, type FreeServiceSettings } from "@/lib/free-services-server"
import { activeSale } from "@/lib/sale-status"
import { addMonths } from "@/lib/free-services"

const optionalInt = (label: string, max: number) =>
  z
    .number({ error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(1, `${label} must be at least 1, or leave it blank for no limit.`)
    .max(max, `${label} is too large.`)
    .nullable()

const settingsSchema = z.object({
  defaultFreeServices: z.number({ error: "Default free services must be a number." }).int().min(0).max(FREE_SERVICE_MAX, `Default free services cannot be more than ${FREE_SERVICE_MAX}.`),
  validityMonths: optionalInt("Validity (months)", 120),
  validityKm: optionalInt("Validity (km)", 1_000_000),
})
export type SaveFreeServiceSettingsInput = z.infer<typeof settingsSchema>

/** Owner only. Defaults and validity apply to NEW sales; bikes already sold keep their entitlement. */
export async function getFreeServiceSettings(): Promise<FreeServiceSettings> {
  const owner = await requireOwner()
  return loadFreeServiceSettings(prisma, owner.organizationId)
}

export async function saveFreeServiceSettings(input: SaveFreeServiceSettingsInput) {
  try {
    const owner = await requireOwner()
    const data = settingsSchema.parse(input)
    const actor = { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }
    await prisma.$transaction(async (tx) => {
      const prev = await loadFreeServiceSettings(tx, owner.organizationId)
      const values = { defaultFreeServices: data.defaultFreeServices, freeServiceValidityMonths: data.validityMonths, freeServiceValidityKm: data.validityKm }
      await tx.commissionSettings.upsert({
        where: { organizationId: owner.organizationId },
        create: { organizationId: owner.organizationId, ...values, updatedById: owner.id },
        update: { ...values, updatedById: owner.id },
      })
      await recordAudit(tx, actor, {
        action: "FREE_SERVICE_SETTINGS_CHANGED",
        entityType: "CommissionSettings",
        entityId: owner.organizationId,
        description: `Default ${prev.defaultFreeServices} -> ${data.defaultFreeServices}; months ${prev.validityMonths ?? "no limit"} -> ${data.validityMonths ?? "no limit"}; km ${prev.validityKm ?? "no limit"} -> ${data.validityKm ?? "no limit"}`,
      })
    })
    revalidatePath("/dashboard/settings/sale-charges")
    revalidatePath("/dashboard/sales/new")
    return { success: true as const, message: "Free-service settings saved." }
  } catch (error) {
    console.error("saveFreeServiceSettings error:", error)
    const message = error instanceof z.ZodError ? (error.issues[0]?.message ?? "Enter valid values.") : error instanceof Error ? error.message : "Could not save."
    return { success: false as const, message }
  }
}

const adjustSchema = z.object({
  vehicleId: z.string().trim().min(1),
  total: z.number().int("Enter a whole number.").min(0).max(FREE_SERVICE_MAX, `Total cannot be more than ${FREE_SERVICE_MAX}.`),
  /** yyyy-mm-dd; blank/null = no expiry. `undefined` leaves the expiry as it is. */
  expiresAt: z.string().trim().nullable().optional(),
  reason: z.string().trim().min(3, "Enter the reason for this adjustment.").max(300),
})
export type AdjustFreeServicesInput = z.input<typeof adjustSchema>

/** Owner only: change a bike's total free services (and optionally its expiry). A reason is required and audit logged. */
export async function adjustFreeServices(input: AdjustFreeServicesInput) {
  try {
    const owner = await requireOwner()
    const data = adjustSchema.parse(input)
    const actor = { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }
    let expiry: Date | null | undefined
    if (data.expiresAt !== undefined) {
      expiry = data.expiresAt ? new Date(`${data.expiresAt}T23:59:59`) : null
      if (expiry && Number.isNaN(expiry.getTime())) throw new Error("Enter a valid expiry date.")
    }

    await prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.findFirst({
        where: { id: data.vehicleId, organizationId: owner.organizationId },
        select: { id: true, chassisNumber: true, branchId: true },
      })
      if (!vehicle) throw new Error("Bike not found.")
      let e = await tx.freeServiceEntitlement.findFirst({
        where: { organizationId: owner.organizationId, vehicleId: vehicle.id, status: "ACTIVE" },
      })
      if (!e) {
        // Old bike with no entitlement yet: create it from the live sale.
        const sale = await tx.sale.findFirst({
          where: { organizationId: owner.organizationId, vehicleId: vehicle.id, ...activeSale },
          orderBy: { saleDate: "desc" },
          select: { id: true, customerId: true, branchId: true, saleDate: true },
        })
        if (!sale) throw new Error("This bike has no active sale, so it has no free services.")
        const settings = await loadFreeServiceSettings(tx, owner.organizationId)
        e = await tx.freeServiceEntitlement.create({
          data: {
            organizationId: owner.organizationId,
            vehicleId: vehicle.id,
            customerId: sale.customerId,
            saleId: sale.id,
            branchId: sale.branchId,
            total: 0,
            issuedAt: sale.saleDate,
            expiresAt: settings.validityMonths ? addMonths(sale.saleDate, settings.validityMonths) : null,
            expiryKm: settings.validityKm,
          },
        })
      }
      if (data.total < e.used) throw new Error(`Total cannot be less than the ${e.used} free service(s) already used.`)
      await tx.freeServiceEntitlement.update({
        where: { id: e.id },
        data: { total: data.total, ...(expiry !== undefined ? { expiresAt: expiry } : {}) },
      })
      const expiryText = expiry === undefined ? "" : `; expiry ${e.expiresAt ? e.expiresAt.toISOString().slice(0, 10) : "none"} -> ${expiry ? expiry.toISOString().slice(0, 10) : "none"}`
      await recordAudit(tx, actor, {
        action: "FREE_SERVICE_ADJUSTED",
        entityType: "Vehicle",
        entityId: vehicle.id,
        branchId: vehicle.branchId,
        description: `${vehicle.chassisNumber}: total ${e.total} -> ${data.total} (used ${e.used})${expiryText}. Reason: ${data.reason}`,
      })
    })
    revalidatePath("/dashboard/customers")
    revalidatePath(`/dashboard/bikes/${data.vehicleId}`)
    revalidatePath("/dashboard/services")
    return { success: true as const, message: "Free services updated." }
  } catch (error) {
    console.error("adjustFreeServices error:", error)
    const message = error instanceof z.ZodError ? (error.issues[0]?.message ?? "Enter valid values.") : error instanceof Error ? error.message : "Could not adjust free services."
    return { success: false as const, message }
  }
}
