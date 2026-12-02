import type { PartItemType, PartsCommissionBasis, Prisma } from "@prisma/client"
import { round2 } from "@/lib/parts"

type Tx = Prisma.TransactionClient

/**
 * Which supplier a sold part came from: FIFO over the GRN lots of the item (oldest GRN date first, across all branches).
 *
 * Why lots and not "the item's main supplier": an item is often bought from a supplier AND from outside vendors (and from
 * more than one supplier), and the commission, the cost and the margin differ per source. Each unit sold is therefore matched
 * to the oldest GRN line that still has units left. Only SALES consume a lot (a cancelled sale gives its units back); service
 * use, adjustments and transfers do not, so those units stay "unsold" in their lot. That can attribute a later sale to an
 * older lot than the physical bin, which is the accepted trade-off for not tracking every stock movement per lot.
 * Units with no lot left (stock that never came through a GRN) are simply not attributed: no commission, margin at average cost.
 */
export interface LotSlice {
  grnLineId: string
  /** Set only for lots bought on the SUPPLIER_COMMISSION rule. */
  supplierId: string | null
  quantity: number
  unitCost: number
  commissionPercent: number | null
  commissionBasis: PartsCommissionBasis | null
}

export async function pickLots(tx: Tx, organizationId: string, itemId: string, quantity: number): Promise<LotSlice[]> {
  const lines = await tx.partsGrnLine.findMany({
    where: { itemId, grn: { organizationId, status: "ACTIVE" } },
    select: {
      id: true,
      quantity: true,
      unitCost: true,
      commissionPercent: true,
      commissionBasis: true,
      grn: { select: { supplierId: true } },
    },
    orderBy: [{ grn: { grnDate: "asc" } }, { grn: { createdAt: "asc" } }, { id: "asc" }],
  })
  if (lines.length === 0) return []
  const used = await tx.partSaleAllocation.groupBy({
    by: ["grnLineId"],
    where: { grnLineId: { in: lines.map((l) => l.id) }, active: true },
    _sum: { quantity: true },
  })
  const usedBy = new Map(used.map((u) => [u.grnLineId, u._sum.quantity ?? 0]))
  const slices: LotSlice[] = []
  let need = quantity
  for (const line of lines) {
    if (need <= 0) break
    const left = line.quantity - (usedBy.get(line.id) ?? 0)
    if (left <= 0) continue
    const take = Math.min(left, need)
    const commission = line.commissionPercent != null && line.commissionBasis != null && line.grn.supplierId
    slices.push({
      grnLineId: line.id,
      supplierId: commission ? line.grn.supplierId : null,
      quantity: take,
      unitCost: line.unitCost,
      commissionPercent: commission ? line.commissionPercent : null,
      commissionBasis: commission ? line.commissionBasis : null,
    })
    need -= take
  }
  return slices
}

/** Saves the lot slices of one sold line. `soldValue` is the line total split by units. */
export async function saveAllocations(
  tx: Tx,
  input: { organizationId: string; saleLineId: string; itemType: PartItemType; lineTotal: number; lineQuantity: number; soldAt: Date; slices: LotSlice[] },
) {
  if (input.slices.length === 0) return
  await tx.partSaleAllocation.createMany({
    data: input.slices.map((s) => ({
      organizationId: input.organizationId,
      saleLineId: input.saleLineId,
      grnLineId: s.grnLineId,
      supplierId: s.supplierId,
      itemType: input.itemType,
      quantity: s.quantity,
      unitCost: s.unitCost,
      soldValue: round2((input.lineTotal * s.quantity) / input.lineQuantity),
      soldAt: input.soldAt,
      commissionPercent: s.commissionPercent,
      commissionBasis: s.commissionBasis,
    })),
  })
}

/** A cancelled sale gives its units back to their lots. */
export async function releaseAllocations(tx: Tx, saleLineIds: string[]) {
  if (saleLineIds.length === 0) return
  await tx.partSaleAllocation.updateMany({ where: { saleLineId: { in: saleLineIds }, active: true }, data: { active: false, releasedAt: new Date() } })
}
