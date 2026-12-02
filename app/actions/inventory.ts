"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { getAuthSession } from "@/lib/auth"
import { VehicleStatus } from "@prisma/client"
import { recordAudit } from "@/lib/audit"
import { requireAnyPermission, requirePermission } from "@/lib/authorize"
import { branchFilter, hasPermission } from "@/lib/permissions"
import { redactKeys } from "@/lib/redact"

/** Supplier changes need MANAGE_SUPPLIERS (owners always have it). */
async function requireSupplierManagement() {
  const user = await requirePermission("MANAGE_SUPPLIERS")
  return {
    organizationId: user.organizationId,
    isOwner: user.role === "OrgAdmin" || user.role === "SuperAdmin",
    actor: { id: user.id, name: user.name, organizationId: user.organizationId, branchId: user.branchId },
  }
}

/**
 * Enforces session authentication and extracts the user's organizationId
 */
async function requireAuthOrg() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }
  return {
    organizationId: session.user.organizationId,
    user: session.user,
  }
}

async function requireCatalogManagement() {
  const { organizationId, user } = await requireAuthOrg()

  if (user.role === "OrgAdmin") {
    return { organizationId }
  }

  if (user.role !== "BranchManager") {
    throw new Error("Forbidden. Only the dealership owner or permitted staff can manage the catalog.")
  }

  const organization = await prisma.organization.findFirst({
    where: { id: organizationId },
    select: { staffCanManageCatalog: true },
  })

  if (!organization?.staffCanManageCatalog) {
    throw new Error("Forbidden. Your dealership owner has not granted catalog management access.")
  }

  return { organizationId }
}

/** Photos live in cloud storage and are saved as links; an inline data: image would bloat the database. */
function cleanImageUrl(value: string | undefined): string | null {
  const url = value?.trim() ?? ""
  if (!url) return null
  if (!url.toLowerCase().startsWith("https://")) throw new Error("Upload the photo with the image uploader (a web link is expected).")
  return url
}

export async function getCatalogManagementAccess() {
  const { organizationId, user } = await requireAuthOrg()
  if (user.role === "OrgAdmin") return true
  if (user.role !== "BranchManager") return false

  const organization = await prisma.organization.findFirst({
    where: { id: organizationId },
    select: { staffCanManageCatalog: true },
  })
  return organization?.staffCanManageCatalog ?? false
}

// ==========================================
// 1. Vehicle Models
// ==========================================

export interface CreateVehicleModelInput {
  brand: string
  modelName: string
  defaultPrice: number
  minDownPayment?: number
  motorPower?: string
  batteryCapacity?: string
  rangePerCharge?: string
  range?: string
  topSpeed?: string
  chargingTime?: string
  imageUrl?: string
}

export interface UpdateVehicleModelInput extends CreateVehicleModelInput {
  id: string
}

function getVehicleModelData(input: CreateVehicleModelInput) {
  if (!input.brand?.trim()) throw new Error("Brand is required.")
  if (!input.modelName?.trim()) throw new Error("Model name is required.")
  if (typeof input.defaultPrice !== "number" || !Number.isFinite(input.defaultPrice) || input.defaultPrice <= 0) {
    throw new Error("Default price must be greater than 0.")
  }
  if (input.minDownPayment !== undefined && (!Number.isFinite(input.minDownPayment) || input.minDownPayment < 0)) {
    throw new Error("Minimum down payment must be zero or greater.")
  }

  const range = input.rangePerCharge?.trim() || input.range?.trim() || null
  return {
    brand: input.brand.trim(),
    modelName: input.modelName.trim(),
    defaultPrice: input.defaultPrice,
    minDownPayment: input.minDownPayment ?? Math.round(input.defaultPrice * 0.1),
    motorPower: input.motorPower?.trim() || null,
    batteryCapacity: input.batteryCapacity?.trim() || null,
    rangePerCharge: range,
    range,
    topSpeed: input.topSpeed?.trim() || null,
    chargingTime: input.chargingTime?.trim() || null,
    imageUrl: cleanImageUrl(input.imageUrl),
  }
}

export async function getVehicleModels() {
  try {
    const { organizationId } = await requireAuthOrg()

    const models = await prisma.vehicleModel.findMany({
      where: { organizationId },
      orderBy: { defaultPrice: "asc" },
      include: {
        _count: {
          select: {
            vehicles: {
              where: { status: VehicleStatus.AVAILABLE },
            },
          },
        },
      },
    })
    return { success: true, data: models }
  } catch (error) {
    console.error("getVehicleModels error:", error)
    return { success: false, error: (error as Error).message, data: [] }
  }
}

export async function createVehicleModel(input: CreateVehicleModelInput) {
  try {
    const { organizationId } = await requireCatalogManagement()

    const model = await prisma.vehicleModel.create({
      data: {
        organizationId,
        ...getVehicleModelData(input),
      },
    })

    revalidatePath("/dashboard/settings/vehicle-models")
    revalidatePath("/dashboard/grn/create")
    revalidatePath("/dashboard/sales")
    return { success: true, message: `EV Bike Model "${model.modelName}" added successfully!`, data: model }
  } catch (error) {
    console.error("createVehicleModel error:", error)
    return { success: false, message: (error as Error).message }
  }
}

export async function updateVehicleModel(input: UpdateVehicleModelInput) {
  try {
    const { organizationId } = await requireCatalogManagement()
    if (!input.id?.trim()) throw new Error("Model ID is required.")

    const model = await prisma.vehicleModel.updateMany({
      where: { id: input.id, organizationId },
      data: getVehicleModelData(input),
    })

    if (model.count === 0) throw new Error("EV model not found in your dealership.")
    const updatedModel = await prisma.vehicleModel.findFirstOrThrow({
      where: { id: input.id, organizationId },
    })

    revalidatePath("/dashboard/settings/vehicle-models")
    revalidatePath("/dashboard/grn/create")
    revalidatePath("/dashboard/sales")
    return { success: true, message: `EV Bike Model "${updatedModel.modelName}" updated successfully!`, data: updatedModel }
  } catch (error) {
    console.error("updateVehicleModel error:", error)
    return { success: false, message: (error as Error).message }
  }
}

export async function deleteVehicleModel(id: string) {
  try {
    const { organizationId } = await requireCatalogManagement()
    if (!id?.trim()) throw new Error("Model ID is required.")

    const model = await prisma.vehicleModel.findFirst({
      where: { id, organizationId },
      select: {
        modelName: true,
        _count: { select: { vehicles: true, testRides: true } },
      },
    })

    if (!model) throw new Error("EV model not found in your dealership.")
    if (model._count.vehicles > 0 || model._count.testRides > 0) {
      throw new Error("This model is linked to vehicles or test rides and cannot be deleted.")
    }

    const deleted = await prisma.vehicleModel.deleteMany({ where: { id, organizationId } })
    if (deleted.count !== 1) throw new Error("EV model could not be deleted because it no longer exists.")
    revalidatePath("/dashboard/settings/vehicle-models")
    revalidatePath("/dashboard/grn/create")
    revalidatePath("/dashboard/sales")
    return { success: true, message: `EV Bike Model "${model.modelName}" deleted successfully!` }
  } catch (error) {
    console.error("deleteVehicleModel error:", error)
    return { success: false, message: (error as Error).message }
  }
}

// ==========================================
// 2. Suppliers
// ==========================================

export interface CreateSupplierInput {
  name: string
  contactPerson?: string
  phone?: string
  email?: string
  /** What the supplier sells: bikes (default), parts or both. */
  kind?: "BIKES" | "PARTS" | "BOTH"
  /** Credit days for parts GRNs; null = the dealership default. */
  creditDays?: number | null
  /** Owner only. null = the dealership default. */
  partsMarginRule?: "SUPPLIER_COMMISSION" | "MARKUP_ON_COST" | null
  partsMarginPercent?: number | null
  /** Owner only. null = the dealership default. */
  partsCommissionBasis?: "SOLD" | "PURCHASED" | null
}

export interface UpdateSupplierInput extends CreateSupplierInput {
  id: string
}

function getSupplierData(input: CreateSupplierInput, isOwner: boolean) {
  if (!input.name?.trim()) throw new Error("Supplier company name is required.")

  const email = input.email?.trim() || null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Please provide a valid supplier email address.")
  }

  if (input.kind !== undefined && !["BIKES", "PARTS", "BOTH"].includes(input.kind)) throw new Error("Select what the supplier sells.")
  if (input.creditDays != null && (!Number.isInteger(input.creditDays) || input.creditDays < 0 || input.creditDays > 365)) {
    throw new Error("Credit days must be a whole number between 0 and 365.")
  }
  if (input.partsMarginPercent != null && (!Number.isFinite(input.partsMarginPercent) || input.partsMarginPercent < 0 || input.partsMarginPercent >= 95)) {
    throw new Error("Margin must be between 0% and 95%.")
  }

  return {
    name: input.name.trim(),
    contactPerson: input.contactPerson?.trim() || null,
    phone: input.phone?.trim() || null,
    email,
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.creditDays !== undefined ? { creditDays: input.creditDays } : {}),
    // Margin is owner-only: anyone else leaves it as it is.
    ...(isOwner && input.partsMarginRule !== undefined ? { partsMarginRule: input.partsMarginRule } : {}),
    ...(isOwner && input.partsMarginPercent !== undefined ? { partsMarginPercent: input.partsMarginPercent } : {}),
    ...(isOwner && input.partsCommissionBasis !== undefined ? { partsCommissionBasis: input.partsCommissionBasis } : {}),
  }
}

export async function getSuppliers() {
  try {
    const { organizationId } = await requireAnyPermission("MANAGE_SUPPLIERS", "RECORD_PAYMENTS", "CREATE_GRN")

    const suppliers = await prisma.supplier.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { grns: true },
        },
      },
    })
    return { success: true, data: suppliers }
  } catch (error) {
    console.error("getSuppliers error:", error)
    return { success: false, error: (error as Error).message, data: [] }
  }
}

export async function createSupplier(input: CreateSupplierInput) {
  try {
    const { organizationId, actor, isOwner } = await requireSupplierManagement()

    const supplier = await prisma.$transaction(async (tx) => {
      const created = await tx.supplier.create({
        data: {
          organizationId,
          ...getSupplierData(input, isOwner),
        },
      })
      await recordAudit(tx, actor, {
        action: "SUPPLIER_CREATED",
        entityType: "Supplier",
        entityId: created.id,
        description: `Created supplier "${created.name}"`,
      })
      return created
    })

    revalidatePath("/dashboard/suppliers/list")
    revalidatePath("/dashboard/suppliers/payments")
    return {
      success: true,
      message: `Supplier "${supplier.name}" created successfully!`,
      data: supplier,
    }
  } catch (error) {
    console.error("createSupplier error:", error)
    return { success: false, message: (error as Error).message }
  }
}

export async function updateSupplier(input: UpdateSupplierInput) {
  try {
    const { organizationId, actor, isOwner } = await requireSupplierManagement()
    if (!input.id?.trim()) throw new Error("Supplier ID is required.")

    const supplier = await prisma.$transaction(async (tx) => {
      const result = await tx.supplier.updateMany({
        where: { id: input.id, organizationId },
        data: getSupplierData(input, isOwner),
      })
      if (result.count === 0) throw new Error("Supplier not found in your dealership.")
      const updated = await tx.supplier.findFirstOrThrow({ where: { id: input.id, organizationId } })
      await recordAudit(tx, actor, {
        action: "SUPPLIER_UPDATED",
        entityType: "Supplier",
        entityId: updated.id,
        description: `Updated supplier "${updated.name}"`,
      })
      return updated
    })

    revalidatePath("/dashboard/suppliers/list")
    revalidatePath("/dashboard/suppliers/payments")
    return { success: true, message: `Supplier "${supplier.name}" updated successfully!`, data: supplier }
  } catch (error) {
    console.error("updateSupplier error:", error)
    return { success: false, message: (error as Error).message }
  }
}

export async function deleteSupplier(id: string) {
  try {
    const { organizationId, actor } = await requireSupplierManagement()
    if (!id?.trim()) throw new Error("Supplier ID is required.")

    const supplier = await prisma.supplier.findFirst({
      where: { id, organizationId },
      select: {
        name: true,
        _count: { select: { grns: true, payments: true, cheques: true, advances: true } },
      },
    })

    if (!supplier) throw new Error("Supplier not found in your dealership.")
    if (supplier._count.grns > 0) {
      throw new Error("This supplier is linked to GRNs and cannot be deleted.")
    }
    if (supplier._count.payments + supplier._count.cheques + supplier._count.advances > 0) {
      throw new Error("This supplier has payment records and cannot be deleted.")
    }

    await prisma.$transaction(async (tx) => {
      const deleted = await tx.supplier.deleteMany({ where: { id, organizationId } })
      if (deleted.count !== 1) throw new Error("Supplier could not be deleted because it no longer exists.")
      await recordAudit(tx, actor, {
        action: "SUPPLIER_DELETED",
        entityType: "Supplier",
        entityId: id,
        description: `Deleted supplier "${supplier.name}"`,
      })
    })
    revalidatePath("/dashboard/suppliers/list")
    return { success: true, message: `Supplier "${supplier.name}" deleted successfully!` }
  } catch (error) {
    console.error("deleteSupplier error:", error)
    return { success: false, message: (error as Error).message }
  }
}

// ==========================================
// 3. Stock Vehicles
// ==========================================

export async function getStockVehicles() {
  try {
    const user = await requireAnyPermission("CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST")
    const organizationId = user.organizationId

    const vehicles = await prisma.vehicle.findMany({
      where: {
        organizationId,
        ...branchFilter(user),
        status: VehicleStatus.AVAILABLE,
      },
      include: {
        vehicleModel: true,
        branch: { select: { id: true, name: true, location: true } },
        grnItems: {
          select: {
            grn: {
              select: {
                grnNumber: true,
                receivedDate: true,
              },
            },
          },
          take: 1,
        },
      },
      orderBy: { createdAt: "desc" },
    })

    return {
      success: true,
      data: hasPermission(user, "VIEW_INVENTORY_COST") ? vehicles : redactKeys(vehicles, ["purchasePrice"]),
    }
  } catch (error) {
    console.error("getStockVehicles error:", error)
    return { success: false, error: (error as Error).message, data: [] }
  }
}

// ==========================================
// 4. Branches
// ==========================================

export async function getDealershipBranches() {
  try {
    const { organizationId } = await requireAnyPermission("CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST")

    const branches = await prisma.branch.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
    })
    return { success: true, data: branches }
  } catch (error) {
    console.error("getDealershipBranches error:", error)
    return { success: false, error: (error as Error).message, data: [] }
  }
}

// ==========================================
// 5. GRN (Goods Received Note) Management
// ==========================================

export interface GRNVehicleItem {
  vehicleModelId: string
  chassisNumber: string
  motorNumber?: string
  batterySerialNumber?: string
  warrantyPeriod?: string
  color?: string
  purchasePrice: number
}

export interface CreateGRNInput {
  supplierId: string
  branchId: string
  totalAmount?: number
  paymentMethod: "Cash" | "CHEQUE"
  paymentAmount: number
  chequeNumber?: string
  bankName?: string
  dueDate?: string
  items: GRNVehicleItem[]
}

export async function getGRNs() {
  try {
    const user = await requireAnyPermission("CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST")
    const organizationId = user.organizationId

    const grns = await prisma.gRN.findMany({
      where: { organizationId, ...branchFilter(user) },
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        branch: { select: { id: true, name: true } },
        payments: {
          select: {
            id: true,
            amount: true,
            paymentMethod: true,
            chequeNumber: true,
            bankName: true,
            dueDate: true,
            chequeStatus: true,
            status: true,
          },
        },
        items: {
          include: {
            vehicle: {
              include: {
                vehicleModel: { select: { id: true, brand: true, modelName: true } },
              },
            },
          },
        },
      },
      orderBy: { receivedDate: "desc" },
    })

    return { success: true, data: grns }
  } catch (error) {
    console.error("getGRNs error:", error)
    return { success: false, error: (error as Error).message, data: [] }
  }
}

/**
 * RETIRED. This older entry point recorded a GRN-level payment. GRNs are created in app/actions/grn.ts, which creates one
 * payable per bike (suppliers are paid per bike only).
 */
export async function createGRN(input: CreateGRNInput) {
  void input
  return { success: false as const, message: "This GRN entry point is retired. Use Create GRN.", data: undefined }
}
