import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { addMonths, freeServiceState } from "@/lib/free-services"

type Client = Prisma.TransactionClient | typeof prisma

export interface FreeServiceSettings {
  defaultFreeServices: number
  validityMonths: number | null
  validityKm: number | null
}

export const DEFAULT_FREE_SERVICES = 3

export async function loadFreeServiceSettings(client: Client, organizationId: string): Promise<FreeServiceSettings> {
  const s = await client.commissionSettings.findUnique({
    where: { organizationId },
    select: { defaultFreeServices: true, freeServiceValidityMonths: true, freeServiceValidityKm: true },
  })
  return {
    defaultFreeServices: s?.defaultFreeServices ?? DEFAULT_FREE_SERVICES,
    validityMonths: s?.freeServiceValidityMonths ?? null,
    validityKm: s?.freeServiceValidityKm ?? null,
  }
}

/** Called when a sale completes: one entitlement for the sold bike (used = 0). Skipped when 0 free services were given. */
export async function issueFreeServices(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; vehicleId: string; customerId: string; saleId: string; branchId: string; total: number; issuedAt: Date },
) {
  if (input.total <= 0) return null
  const settings = await loadFreeServiceSettings(tx, input.organizationId)
  return tx.freeServiceEntitlement.create({
    data: {
      organizationId: input.organizationId,
      vehicleId: input.vehicleId,
      customerId: input.customerId,
      saleId: input.saleId,
      branchId: input.branchId,
      total: input.total,
      used: 0,
      issuedAt: input.issuedAt,
      expiresAt: settings.validityMonths ? addMonths(input.issuedAt, settings.validityMonths) : null,
      expiryKm: settings.validityKm,
    },
  })
}

/** The bike's live entitlement (one per active sale), or null. */
export function findActiveEntitlement(client: Client, organizationId: string, vehicleId: string) {
  return client.freeServiceEntitlement.findFirst({
    where: { organizationId, vehicleId, status: "ACTIVE" },
    orderBy: { issuedAt: "desc" },
  })
}

/**
 * Uses one free service for a job. Rejects when none are left, it is expired, or the mileage is past the km limit.
 * The `used < total` guard in the UPDATE stops two jobs racing past the total.
 */
export async function consumeFreeService(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; vehicleId: string; serviceRecordId: string; branchId: string; mileage: string | null },
) {
  const e = await findActiveEntitlement(tx, input.organizationId, input.vehicleId)
  if (!e) throw new Error("No free services left: this bike has no free-service entitlement.")
  const state = freeServiceState(e, { mileage: input.mileage })
  if (!state.canUse) throw new Error(`${state.blockedLabel}. A free service cannot be used on this job.`)
  const bumped = await tx.freeServiceEntitlement.updateMany({
    where: { id: e.id, used: e.used },
    data: { used: { increment: 1 } },
  })
  if (bumped.count !== 1) throw new Error("The free-service balance just changed. Please try again.")
  await tx.freeServiceUse.create({
    data: { entitlementId: e.id, serviceRecordId: input.serviceRecordId, sequence: e.used + 1, mileage: input.mileage, branchId: input.branchId },
  })
  return { entitlementId: e.id, sequence: e.used + 1, total: e.total }
}

/** Gives the free service back when its job is voided or deleted. Returns true when one was restored. */
export async function restoreFreeService(tx: Prisma.TransactionClient, serviceRecordId: string): Promise<boolean> {
  const use = await tx.freeServiceUse.findUnique({ where: { serviceRecordId } })
  if (!use) return false
  await tx.freeServiceUse.delete({ where: { id: use.id } })
  await tx.freeServiceEntitlement.updateMany({ where: { id: use.entitlementId, used: { gt: 0 } }, data: { used: { decrement: 1 } } })
  return true
}

/** Sale cancelled: the entitlement stops being usable (history is kept). */
export async function cancelFreeServices(tx: Prisma.TransactionClient, saleId: string) {
  await tx.freeServiceEntitlement.updateMany({ where: { saleId }, data: { status: "CANCELLED" } })
}

export interface FreeServiceCardData {
  vehicleId: string
  vehicleLabel: string
  chassisNumber: string
  hasEntitlement: boolean
  total: number
  used: number
  remaining: number
  expiresAt: string | null
  expiryKm: number | null
  /** "No free services left" / "Expired" / null when still usable. */
  blockedLabel: string | null
  history: Array<{ serviceRecordId: string; sequence: number; date: string; jobNo: string; mileage: string | null; branch: string }>
}

/** Cards (entitlement + history) for the given bikes, in the order of `vehicleIds`. Plain data, safe to pass to the client. */
export async function loadFreeServiceCards(client: Client, organizationId: string, vehicleIds: string[]): Promise<FreeServiceCardData[]> {
  if (!vehicleIds.length) return []
  const [vehicles, entitlements] = await Promise.all([
    client.vehicle.findMany({
      where: { organizationId, id: { in: vehicleIds } },
      select: { id: true, chassisNumber: true, vehicleModel: { select: { brand: true, modelName: true } } },
    }),
    client.freeServiceEntitlement.findMany({
      where: { organizationId, vehicleId: { in: vehicleIds }, status: "ACTIVE" },
      orderBy: { issuedAt: "desc" },
      include: { uses: { orderBy: { sequence: "asc" }, include: { serviceRecord: { select: { id: true, inDate: true, branch: { select: { name: true } } } } } } },
    }),
  ])
  const vById = new Map(vehicles.map((v) => [v.id, v]))
  const eByVehicle = new Map<string, (typeof entitlements)[number]>()
  for (const e of entitlements) if (!eByVehicle.has(e.vehicleId)) eByVehicle.set(e.vehicleId, e)
  return vehicleIds.flatMap((id) => {
    const v = vById.get(id)
    if (!v) return []
    const e = eByVehicle.get(id)
    const state = e ? freeServiceState(e) : null
    return [{
      vehicleId: id,
      vehicleLabel: `${v.vehicleModel.brand} ${v.vehicleModel.modelName}`,
      chassisNumber: v.chassisNumber,
      hasEntitlement: Boolean(e),
      total: e?.total ?? 0,
      used: e?.used ?? 0,
      remaining: state?.remaining ?? 0,
      expiresAt: e?.expiresAt ? e.expiresAt.toISOString() : null,
      expiryKm: e?.expiryKm ?? null,
      blockedLabel: state?.blockedLabel ?? (e ? null : "No free services"),
      history: (e?.uses ?? []).map((u) => ({
        serviceRecordId: u.serviceRecordId,
        sequence: u.sequence,
        date: u.serviceRecord.inDate.toISOString(),
        jobNo: `JOB-${u.serviceRecordId.slice(0, 8).toUpperCase()}`,
        mileage: u.mileage,
        branch: u.serviceRecord.branch.name,
      })),
    }]
  })
}
