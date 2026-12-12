"use server"

import { allLimited } from "@/lib/db-concurrency"
import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { Prisma, VehicleStatus } from "@prisma/client"
import { getAuthSession } from "@/lib/auth"
import { recordAudit } from "@/lib/audit"
import { branchFilter, hasAnyPermission, hasPermission, type Permission } from "@/lib/permissions"
import { redactKeys } from "@/lib/redact"
import { generateNextGRNNumber, lockGRNNumberSequence } from "@/lib/grn-number"
import { prisma } from "@/lib/prisma"
import { ensureBikePayables, loadDefaultRmvCharge } from "@/lib/supplier-bike-payments-server"

const GRN_BIKE_COLORS = [
  "Pangong Blue",
  "Terracotta Red",
  "Siachen White",
  "Deccan Grey",
] as const

export interface GRNBikeInput {
  chassisNumber: string
  motorNumber?: string
  chargingSerialNumber?: string
  batterySerialNumber: string
  vehicleModelId: string
  year?: number
  color: string
  /** What the supplier charges for this bike (required, > 0). Saved as the purchase price and the payable's unit price. */
  unitCostPrice: number
}

export interface CreateGRNInput {
  date: string
  branchId: string
  transportRefNumber?: string
  orderNumber?: string
  transportCost?: number
  /** Supplier the bikes came from (required): suppliers are paid per bike against it. */
  supplierId: string
  bikes: GRNBikeInput[]
}

/** GRN screens: anyone with one of these may view GRNs and stock. */
const GRN_VIEW_PERMISSIONS: Permission[] = ["CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST"]
/** The GRN report is also open to anyone who can view reports. */
const GRN_REPORT_PERMISSIONS: Permission[] = [...GRN_VIEW_PERMISSIONS, "VIEW_REPORTS"]

async function requireOrgUser(allowed: Permission[] = ["CREATE_GRN"]) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }
  if (!hasAnyPermission(session.user, allowed)) {
    throw new Error("You do not have permission to manage GRNs and stock.")
  }
  return { organizationId: session.user.organizationId, user: session.user }
}

export async function getGRNFormOptions() {
  try {
    const { organizationId, user } = await requireOrgUser()
    const own = branchFilter(user).branchId
    const [suppliers, defaultRmvCharge, branches, models] = await allLimited([
      () => prisma.supplier.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      () => loadDefaultRmvCharge(prisma, organizationId),
      () => prisma.branch.findMany({
        where: { organizationId, ...(own ? { id: own } : {}) },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      () => prisma.vehicleModel.findMany({
        where: { organizationId },
        select: { id: true, brand: true, modelName: true, defaultPrice: true },
        orderBy: [{ brand: "asc" }, { modelName: "asc" }],
      }),
    ])

    return {
      success: true,
      data: {
        branches,
        suppliers,
        defaultRmvCharge,
        models: models.map((model) => ({
          id: model.id,
          label: `${model.brand} ${model.modelName}`,
          /** The catalogue selling price: pre-fills the bike's unit cost (the dealership sells at the supplier's price). */
          defaultPrice: model.defaultPrice,
        })),
        colors: GRN_BIKE_COLORS,
      },
    }
  } catch (error) {
    console.error("getGRNFormOptions error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load GRN form options.",
      data: { branches: [], suppliers: [], defaultRmvCharge: 0, models: [], colors: GRN_BIKE_COLORS },
    }
  }
}

export async function createGRN(input: CreateGRNInput) {
  try {
    const { organizationId, user } = await requireOrgUser()
    const actor = { id: user.id, name: user.name, organizationId, branchId: user.branchId }
    if (!input.branchId?.trim()) throw new Error("Select a showroom branch.")
    const ownBranchId = branchFilter(user).branchId
    if (ownBranchId && input.branchId !== ownBranchId) {
      throw new Error("You can only receive stock into your assigned branch.")
    }
    if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw new Error("Enter a valid GRN date.")
    }
    const date = new Date(`${input.date}T00:00:00.000Z`)
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input.date) {
      throw new Error("Enter a valid GRN date.")
    }
    if (!input.bikes?.length) throw new Error("Add at least one bike to this GRN.")
    if (input.bikes.length > 99) throw new Error("A GRN cannot contain more than 99 bikes.")
    if (
      input.transportCost !== undefined &&
      (!Number.isFinite(input.transportCost) || input.transportCost < 0)
    ) {
      throw new Error("Transport cost must be zero or greater.")
    }

    const branch = await prisma.branch.findFirst({
      where: { id: input.branchId, organizationId },
      select: { id: true },
    })
    if (!branch) throw new Error("Select a valid showroom branch.")

    const supplierId = input.supplierId?.trim()
    if (!supplierId) throw new Error("Select the supplier these bikes came from.")
    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, organizationId }, select: { id: true } })
    if (!supplier) throw new Error("Select a valid supplier.")
    const unitCosts = input.bikes.map((bike) => Math.round((Number(bike.unitCostPrice) + Number.EPSILON) * 100) / 100)
    if (unitCosts.some((cost) => !Number.isFinite(cost) || cost <= 0 || cost > 1_000_000_000)) {
      throw new Error("Enter a unit cost price greater than zero for every bike.")
    }

    const modelIds = new Set(input.bikes.map((bike) => bike.vehicleModelId))
    if (modelIds.has("")) throw new Error("Select a model for each bike.")
    const models = await prisma.vehicleModel.findMany({
      where: { organizationId, id: { in: Array.from(modelIds) } },
      select: { id: true },
    })
    if (models.length !== modelIds.size) {
      throw new Error("One or more selected EV models are not available in your dealership.")
    }

    const chassisNumbers = input.bikes.map((bike) => bike.chassisNumber.trim().toUpperCase())
    if (chassisNumbers.some((chassisNumber) => !chassisNumber)) {
      throw new Error("Chassis number is required for every bike.")
    }
    if (new Set(chassisNumbers).size !== chassisNumbers.length) {
      throw new Error("Chassis numbers must be unique within the GRN.")
    }
    // Battery serial: required for every bike, upper-cased like the chassis number, unique across all bikes.
    const batterySerials = input.bikes.map((bike) => (bike.batterySerialNumber ?? "").replace(/\s+/g, "").toUpperCase())
    if (batterySerials.some((serial) => !serial)) {
      throw new Error("Battery serial number is required for every bike.")
    }
    if (new Set(batterySerials).size !== batterySerials.length) {
      throw new Error("Battery serial numbers must be unique within the GRN.")
    }
    if (input.bikes.some((bike) => !GRN_BIKE_COLORS.some((color) => color === bike.color))) {
      throw new Error("Select a valid color for every bike.")
    }
    if (input.bikes.some((bike) =>
      bike.year !== undefined &&
      (!Number.isInteger(bike.year) || bike.year < 1900 || bike.year > 2200),
    )) {
      throw new Error("Enter a valid year for each bike.")
    }
    if (input.bikes.some((bike) =>
      bike.chassisNumber.length > 120 ||
      (bike.motorNumber?.length ?? 0) > 120 ||
      (bike.chargingSerialNumber?.length ?? 0) > 120 ||
      (bike.batterySerialNumber?.length ?? 0) > 120,
    )) {
      throw new Error("Bike serial numbers must not exceed 120 characters.")
    }

    const duplicates = await prisma.vehicle.findMany({
      where: { chassisNumber: { in: chassisNumbers } },
      select: { chassisNumber: true },
    })
    if (duplicates.length) {
      throw new Error(`Chassis number(s) already exist: ${duplicates.map((vehicle) => vehicle.chassisNumber).join(", ")}`)
    }

    const batteryClashes = await prisma.vehicle.findMany({
      where: { batterySerialNumber: { in: batterySerials } },
      select: { batterySerialNumber: true },
    })
    if (batteryClashes.length) {
      throw new Error(
        `Battery serial number(s) already exist: ${batteryClashes.map((vehicle) => vehicle.batterySerialNumber).join(", ")}`,
      )
    }

    const grn = await prisma.$transaction(async (tx) => {
      await lockGRNNumberSequence(tx, organizationId)
      const grnNumber = await generateNextGRNNumber(tx, organizationId)
      const rmvCharge = await loadDefaultRmvCharge(tx, organizationId)
      const createdGRN = await tx.gRN.create({
        data: {
          organizationId,
          branchId: branch.id,
          supplierId,
          grnNumber,
          date,
          receivedDate: date,
          transportRefNumber: input.transportRefNumber?.trim() || null,
          orderNumber: input.orderNumber?.trim() || null,
          transportCost: input.transportCost ?? null,
          // Total payable to the supplier: units x (cost + default RMV charge).
          totalAmount: unitCosts.reduce((sum, cost) => sum + cost + rmvCharge, 0),
        },
      })

      // Bulk insert: two queries for the whole batch instead of two per bike (a 99-bike GRN used to
      // need ~200 sequential round trips and could not finish inside the transaction timeout).
      // Per-bike unit code: batch number without spaces + 2-digit index, e.g. 'JM 01', bike 2 -> 'JM0102'.
      const batchCode = grnNumber.replace(/\s+/g, "")
      const vehicleRows = input.bikes.map((bike, index) => ({
        id: randomUUID(),
        organizationId,
        branchId: branch.id,
        grnId: createdGRN.id,
        vehicleModelId: bike.vehicleModelId,
        chassisNumber: chassisNumbers[index],
        unitGrnNumber: `${batchCode}${String(index + 1).padStart(2, "0")}`,
        motorNumber: bike.motorNumber?.trim() || null,
        chargingSerialNumber: bike.chargingSerialNumber?.trim() || null,
        batterySerialNumber: batterySerials[index],
        year: bike.year ?? null,
        color: bike.color,
        status: VehicleStatus.AVAILABLE,
        purchasePrice: unitCosts[index],
      }))
      await tx.vehicle.createMany({ data: vehicleRows })
      await tx.gRNItem.createMany({
        data: vehicleRows.map((vehicle, index) => ({ grnId: createdGRN.id, vehicleId: vehicle.id, unitPrice: unitCosts[index] })),
      })

      // One supplier payable per bike (unit price = the GRN line cost, RMV = the default supplier RMV charge).
      await ensureBikePayables(tx, organizationId)

      await recordAudit(tx, actor, {
        action: "GRN_CREATED",
        entityType: "GRN",
        entityId: createdGRN.id,
        branchId: branch.id,
        description: `${createdGRN.grnNumber}: received ${input.bikes.length} bike(s)`,
      })

      return createdGRN
    })

    revalidatePath("/dashboard/grn/create")
    revalidatePath("/dashboard/grn/report")
    revalidatePath("/dashboard/grn/stock")
    revalidatePath("/dashboard/sales")
    revalidatePath("/dashboard")
    revalidatePath("/site/[domain]", "page")

    return {
      success: true,
      message: `GRN ${grn.grnNumber} created with ${input.bikes.length} bike${input.bikes.length === 1 ? "" : "s"}.`,
      grnNumber: grn.grnNumber,
    }
  } catch (error) {
    console.error("createGRN error:", error)
    // Two requests with the same serial can both pass the check above; the unique index decides.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = String((error.meta as { target?: unknown } | undefined)?.target ?? "")
      return {
        success: false,
        message: /battery/i.test(target)
          ? "A bike with this battery serial number already exists."
          : "A bike with this chassis number already exists.",
      }
    }
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to create GRN.",
    }
  }
}

export async function getGRNReport() {
  try {
    const { organizationId, user } = await requireOrgUser(GRN_REPORT_PERMISSIONS)
    const grns = await prisma.gRN.findMany({
      where: { organizationId, ...branchFilter(user) },
      include: {
        branch: { select: { id: true, name: true } },
        supplier: { select: { name: true } },
        _count: { select: { vehicles: true, items: true } },
        vehicles: {
          select: { id: true, chassisNumber: true, motorNumber: true, batterySerialNumber: true, unitGrnNumber: true },
          orderBy: { unitGrnNumber: "asc" },
        },
      },
      orderBy: [{ date: "desc" }, { grnNumber: "desc" }],
    })
    return { success: true, data: grns }
  } catch (error) {
    console.error("getGRNReport error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load GRN report.",
      data: [],
    }
  }
}

export async function getAvailableBikeStock() {
  try {
    const { organizationId, user } = await requireOrgUser(GRN_VIEW_PERMISSIONS)
    const vehicles = await prisma.vehicle.findMany({
      where: { organizationId, ...branchFilter(user), status: VehicleStatus.AVAILABLE },
      include: {
        branch: { select: { id: true, name: true } },
        vehicleModel: { select: { brand: true, modelName: true } },
        grn: { select: { grnNumber: true, date: true } },
      },
      // unitGrnNumber is a direct column on Vehicle, included via findMany by default
      orderBy: [{ createdAt: "desc" }, { chassisNumber: "asc" }],
    })
    // Purchase cost is hidden from users without the View inventory cost permission.
    return {
      success: true,
      data: hasPermission(user, "VIEW_INVENTORY_COST") ? vehicles : redactKeys(vehicles, ["purchasePrice"]),
    }
  } catch (error) {
    console.error("getAvailableBikeStock error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load available bike stock.",
      data: [],
    }
  }
}
