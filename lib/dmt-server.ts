import { NumberPlateStatus, type DMTStatus, type Prisma } from "@prisma/client"
import { recordAudit } from "@/lib/audit"
import type { AuthSessionUser } from "@/lib/auth"
import {
  assertValidDmtState,
  deriveDmtStatus,
  dmtStateOf,
  type DmtState,
  type PlateStatusKey,
} from "@/lib/dmt"
import { branchFilter } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { activeSale } from "@/lib/sale-status"

export interface DmtPatch {
  hasNIC?: boolean
  hasPassportPhotos?: boolean
  hasMTA2?: boolean
  hasFullDocsSigned?: boolean
  /** Step 2. Turning it on without a date stamps "now"; turning it off clears the date. */
  rmvSubmitted?: boolean
  rmvSubmittedAt?: Date
  numberPlateStatus?: PlateStatusKey
  isBookOk?: boolean
  /** Not part of RMV: never affects the status. */
  isInsuranceOk?: boolean
  registrationNumber?: string | null
  /** Date the registration certificate / number plate came back from RMV (default: now, when it becomes received). */
  crReceivedAt?: Date
  plateReceivedAt?: Date
}

const FIELD_LABELS: Record<string, string> = {
  hasNIC: "NIC / Passport",
  hasPassportPhotos: "passport photos",
  hasMTA2: "MTA-2 signed",
  hasFullDocsSigned: "full documents signed",
  rmvSubmitted: "submitted to RMV",
  numberPlateStatus: "number plate",
  isBookOk: "registration certificate",
  isInsuranceOk: "insurance",
  registrationNumber: "registration no.",
}

/** Friendly messages for undoing a step while a later one still depends on it (the generic rules would read oddly). */
function assertUndoOrder(before: DmtState, next: DmtState) {
  const documentUnticked = (["hasNIC", "hasPassportPhotos", "hasMTA2", "hasFullDocsSigned"] as const).some((key) => before[key] && !next[key])
  if (documentUnticked && before.rmvSubmitted && next.rmvSubmitted) {
    throw new Error("The documents were already submitted to RMV, so a document cannot be unticked. Undo the RMV submission first.")
  }
  if (before.rmvSubmitted && !next.rmvSubmitted && (before.numberPlateStatus === "ISSUED" || before.isBookOk)) {
    throw new Error("Undo the number plate and the registration certificate first, then the RMV submission.")
  }
  if (before.numberPlateStatus === "ISSUED" && next.numberPlateStatus !== "ISSUED" && before.isBookOk && next.isBookOk) {
    throw new Error("Undo the registration certificate first, then the number plate.")
  }
}

/**
 * The single place a sale's RMV record is changed. It merges the patch into the stored record, rejects impossible
 * combinations (plain-language errors), DERIVES the status, saves, and writes an audit entry in one transaction.
 * Branch-assigned users can only touch sales of their own branch.
 */
export async function applyDmtPatch(
  user: AuthSessionUser & { organizationId: string },
  saleId: string,
  patch: DmtPatch,
) {
  const result = await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findFirst({
      where: { id: saleId, organizationId: user.organizationId, ...branchFilter(user), ...activeSale },
      select: { id: true, branchId: true, customerId: true, invoiceNumber: true, items: { select: { vehicleId: true } } },
    })
    if (!sale) throw new Error("Sale not found in your dealership records.")

    const existing = await tx.dMTRegistration.findUnique({ where: { saleId } })
    const before = dmtStateOf(existing)

    const next: DmtState = { ...before }
    for (const key of ["hasNIC", "hasPassportPhotos", "hasMTA2", "hasFullDocsSigned", "isBookOk", "isInsuranceOk"] as const) {
      if (patch[key] !== undefined) next[key] = patch[key] as boolean
    }
    if (patch.registrationNumber !== undefined) {
      const trimmed = patch.registrationNumber?.trim().toUpperCase() ?? ""
      next.registrationNumber = trimmed || null
    }
    if (patch.rmvSubmitted !== undefined) next.rmvSubmitted = patch.rmvSubmitted
    if (patch.numberPlateStatus !== undefined) next.numberPlateStatus = patch.numberPlateStatus === "ISSUED" ? "ISSUED" : "PENDING"

    assertUndoOrder(before, next)
    assertValidDmtState(next)
    const status = deriveDmtStatus(next)

    // Received dates (for hand-over aging). A document that was already handed over cannot become "not received".
    const plateIssuedNow = next.numberPlateStatus === "ISSUED"
    const plateIssuedBefore = before.numberPlateStatus === "ISSUED"
    if (!next.isBookOk && existing?.crHandedOverAt) {
      throw new Error("The registration certificate was already handed over. Undo the hand-over first.")
    }
    if (!plateIssuedNow && existing?.plateHandedOverAt) {
      throw new Error("The number plate was already handed over. Undo the hand-over first.")
    }
    const crReceivedAt = !next.isBookOk ? null : (patch.crReceivedAt ?? (!before.isBookOk ? new Date() : (existing?.crReceivedAt ?? null)))
    const plateReceivedAt = !plateIssuedNow
      ? null
      : (patch.plateReceivedAt ?? (!plateIssuedBefore ? new Date() : (existing?.plateReceivedAt ?? null)))
    const rmvSubmittedAt = !next.rmvSubmitted
      ? null
      : (patch.rmvSubmittedAt ?? (!before.rmvSubmitted ? new Date() : (existing?.rmvSubmittedAt ?? new Date())))

    const data = {
      status: status as DMTStatus,
      hasNIC: next.hasNIC,
      hasPassportPhotos: next.hasPassportPhotos,
      hasMTA2: next.hasMTA2,
      hasFullDocsSigned: next.hasFullDocsSigned,
      rmvSubmittedAt,
      registeredNumber: next.registrationNumber,
      registrationNumber: next.registrationNumber,
      isBookOk: next.isBookOk,
      isNumberPlateOk: plateIssuedNow,
      isInsuranceOk: next.isInsuranceOk,
      numberPlateStatus: next.numberPlateStatus as NumberPlateStatus,
      crReceivedAt,
      plateReceivedAt,
    }
    const dmt = await tx.dMTRegistration.upsert({ where: { saleId }, create: { saleId, ...data }, update: data })

    if (next.registrationNumber !== before.registrationNumber && sale.items.length > 0) {
      await tx.vehicle.updateMany({
        where: { id: { in: sale.items.map((i) => i.vehicleId) }, organizationId: user.organizationId },
        data: { registrationNumber: next.registrationNumber },
      })
    }

    const changes = (Object.keys(FIELD_LABELS) as Array<keyof DmtState>)
      .filter((key) => before[key] !== next[key])
      .map((key) => `${FIELD_LABELS[key]}: ${String(before[key] ?? "none")} -> ${String(next[key] ?? "none")}`)
    const beforeStatus = existing?.status ?? "Pending"
    if (changes.length > 0 || beforeStatus !== status) {
      await recordAudit(
        tx,
        { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId },
        {
          action: "DMT_UPDATED",
          entityType: "Sale",
          entityId: sale.id,
          branchId: sale.branchId,
          description: `${sale.invoiceNumber}: ${beforeStatus} -> ${status}${changes.length ? ` (${changes.join("; ")})` : ""}`,
        },
      )
    }

    return { dmt, status, customerId: sale.customerId, vehicleIds: sale.items.map((i) => i.vehicleId) }
  })

  return result
}

/**
 * Re-derives and stores the status after something changed OUTSIDE applyDmtPatch (a hand-over or its undo), because the
 * status depends on both hand-overs. Runs inside the caller's transaction.
 */
export async function refreshDmtStatus(tx: Prisma.TransactionClient, saleId: string) {
  const existing = await tx.dMTRegistration.findUnique({ where: { saleId } })
  if (!existing || existing.status === "Cancelled") return
  const status = deriveDmtStatus(dmtStateOf(existing))
  if (status !== existing.status) await tx.dMTRegistration.update({ where: { id: existing.id }, data: { status: status as DMTStatus } })
}

/** Pages whose numbers depend on the DMT record (kept in one place so nothing is forgotten). */
export function dmtRevalidationPaths(saleId: string, customerId: string, vehicleIds: string[]): string[] {
  return [
    "/dashboard",
    "/dashboard/reports",
    "/dashboard/customers",
    "/dashboard/documents/rmv",
    `/dashboard/customers/${customerId}`,
    `/dashboard/sales/${saleId}`,
    "/dashboard/sales",
    ...vehicleIds.map((id) => `/dashboard/bikes/${id}`),
  ]
}
