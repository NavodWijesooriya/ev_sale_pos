import { AdvancePaymentStatus, VehicleStatus, type Prisma } from "@prisma/client"

type Tx = Prisma.TransactionClient

export interface AdvanceBike {
  vehicleId: string | null
  vehicleModelId: string | null
  /** Text stored on the advance (AdvancePayment.bikeModel), e.g. "Ather 450 · JM0602". */
  bikeModel: string
}

/** "Ather 450 · JM0602": the unit GRN number identifies a bike on the shop floor, the chassis number is the fallback. */
export function bikeLabel(
  vehicle: { chassisNumber: string; unitGrnNumber: string | null; vehicleModel: { brand: string; modelName: string } },
): string {
  return `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName} · ${vehicle.unitGrnNumber || vehicle.chassisNumber}`.trim()
}

/**
 * Checks that a bike can be given to an advance and returns what to store on the advance.
 *
 * An advance does not change the bike's stock status (the bike stays AVAILABLE so the sale of that very bike can still
 * be made); the advance's vehicleId is the reservation. So a bike can be taken only while it is AVAILABLE and no
 * other pending advance already holds it. The bike row is locked first, so two staff picking the same bike at the same
 * moment run one after the other and the second one is refused.
 */
export async function claimBikeForAdvance(
  tx: Tx,
  args: { organizationId: string; vehicleId: string; excludeAdvanceIds: string[] },
): Promise<AdvanceBike & { label: string }> {
  const { organizationId, vehicleId, excludeAdvanceIds } = args
  await tx.$queryRaw`SELECT id FROM "Vehicle" WHERE id = ${vehicleId} AND "organizationId" = ${organizationId} FOR UPDATE`

  const vehicle = await tx.vehicle.findFirst({
    where: { id: vehicleId, organizationId },
    select: {
      id: true,
      status: true,
      chassisNumber: true,
      unitGrnNumber: true,
      vehicleModelId: true,
      vehicleModel: { select: { brand: true, modelName: true } },
    },
  })
  if (!vehicle) throw new Error("The selected bike could not be found.")
  const label = bikeLabel(vehicle)
  if (vehicle.status === VehicleStatus.Sold) throw new Error(`${label} has already been sold.`)
  if (vehicle.status !== VehicleStatus.AVAILABLE) {
    throw new Error(`${label} is not available (it is ${vehicle.status}). Choose a bike that is in stock.`)
  }

  const holder = await tx.advancePayment.findFirst({
    where: {
      organizationId,
      vehicleId: vehicle.id,
      status: AdvancePaymentStatus.PENDING,
      sale: null,
      id: { notIn: excludeAdvanceIds },
    },
    select: { customer: { select: { name: true } } },
  })
  if (holder) throw new Error(`${label} is already reserved by another advance (${holder.customer.name}).`)

  return { vehicleId: vehicle.id, vehicleModelId: vehicle.vehicleModelId, bikeModel: label, label }
}

/** A bike model booked without a specific bike (same as an advance recorded for a model that is not in stock). */
export async function claimModelForAdvance(
  tx: Tx,
  args: { organizationId: string; vehicleModelId: string },
): Promise<AdvanceBike & { label: string }> {
  const model = await tx.vehicleModel.findFirst({
    where: { id: args.vehicleModelId, organizationId: args.organizationId },
    select: { id: true, brand: true, modelName: true },
  })
  if (!model) throw new Error("The selected bike model was not found.")
  const label = `${model.brand} ${model.modelName}`
  return { vehicleId: null, vehicleModelId: model.id, bikeModel: label, label }
}

/**
 * Gives a bike back to stock once an advance lets go of it. Bikes under an advance stay AVAILABLE in this system, so
 * this only matters for a bike that was marked Reserved some other way: it goes back to AVAILABLE when no other
 * pending advance still holds it.
 */
export async function releaseBikeFromAdvance(
  tx: Tx,
  args: { organizationId: string; vehicleId: string | null; stillHeldByAdvanceIds?: string[] },
) {
  if (!args.vehicleId) return
  const holder = await tx.advancePayment.findFirst({
    where: {
      organizationId: args.organizationId,
      vehicleId: args.vehicleId,
      status: AdvancePaymentStatus.PENDING,
      sale: null,
      id: { notIn: args.stillHeldByAdvanceIds ?? [] },
    },
    select: { id: true },
  })
  if (holder) return
  await tx.vehicle.updateMany({
    where: { id: args.vehicleId, organizationId: args.organizationId, status: VehicleStatus.Reserved },
    data: { status: VehicleStatus.AVAILABLE },
  })
}
