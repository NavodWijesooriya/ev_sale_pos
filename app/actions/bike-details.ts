"use server"

import { requireAnyPermission } from "@/lib/authorize"
import { RMV_DOCUMENT_COUNT, computeRmvSteps, deriveDmtStatus, dmtStateOf, documentsCollectedCount, type DmtStatusKey } from "@/lib/dmt"
import { branchFilter, hasAnyPermission, hasPermission } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"
import { loadOwnershipHistory, type OwnershipHistory } from "@/lib/ownership"
import { activeSale } from "@/lib/sale-status"

export interface BikeDetails {
  id: string
  unitGrnNumber: string | null
  batch: string | null
  chassisNumber: string
  motorNumber: string | null
  chargingSerialNumber: string | null
  batterySerialNumber: string | null
  color: string | null
  year: number | null
  status: string
  model: string
  branchName: string
  /** Only for users with View inventory cost. */
  purchasePrice: number | null
  sale: null | {
    id: string
    invoiceNumber: string
    saleDate: string
    customerName: string
    customerPhone: string
    customerNic: string | null
  }
  /** Read-only summary of the sale's RMV checklist (it is worked on from the sale page / RMV Documents). */
  dmt: null | {
    status: DmtStatusKey
    documentsCollected: number
    documentsTotal: number
    registrationNumber: string | null
    steps: Array<{ n: number; title: string; done: boolean }>
  }
  /** Original buyer, every transfer and the current owner (only for a sold bike). */
  ownership: OwnershipHistory | null
  /** The viewer may transfer ownership of this (sold) bike. */
  canTransfer: boolean
  /** Links to the sale / customer pages are shown only to people who may open them. */
  canViewSale: boolean
  canViewCustomers: boolean
  /** Who the DMT / RMV registration is in the name of, when it was moved by a transfer. */
  dmtOwnerName: string | null
}

/** One bike with its batch, sale and DMT / RMV record. Branch-assigned staff only see their own branch's bikes. */
export async function getBikeDetails(vehicleId: string): Promise<BikeDetails | null> {
  const user = await requireAnyPermission("CREATE_SALE", "CREATE_GRN", "VIEW_INVENTORY_COST", "MANAGE_WARRANTY_SERVICE", "TRANSFER_OWNERSHIP")

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, organizationId: user.organizationId, ...branchFilter(user) },
    include: {
      vehicleModel: { select: { brand: true, modelName: true } },
      branch: { select: { name: true } },
      grn: { select: { grnNumber: true } },
      sales: {
        where: activeSale,
        take: 1,
        orderBy: { saleDate: "desc" },
        include: {
          customer: { select: { name: true, phone: true, nic: true } },
          dmtRegistration: true,
        },
      },
    },
  })
  if (!vehicle) return null

  const sale = vehicle.sales[0] ?? null
  const dmt = sale?.dmtRegistration ?? null

  return {
    id: vehicle.id,
    unitGrnNumber: vehicle.unitGrnNumber,
    batch: vehicle.grn?.grnNumber ?? null,
    chassisNumber: vehicle.chassisNumber,
    motorNumber: vehicle.motorNumber,
    chargingSerialNumber: vehicle.chargingSerialNumber,
    batterySerialNumber: vehicle.batterySerialNumber,
    color: vehicle.color,
    year: vehicle.year,
    status: vehicle.status,
    model: `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName}`,
    branchName: vehicle.branch.name,
    purchasePrice: hasPermission(user, "VIEW_INVENTORY_COST") ? vehicle.purchasePrice : null,
    sale: sale
      ? {
          id: sale.id,
          invoiceNumber: sale.invoiceNumber,
          saleDate: sale.saleDate.toISOString(),
          customerName: sale.customer.name,
          customerPhone: sale.customer.phone,
          customerNic: sale.customer.nic,
        }
      : null,
    dmt: sale
      ? (() => {
          const state = dmtStateOf(dmt)
          return {
            status: deriveDmtStatus(state),
            documentsCollected: documentsCollectedCount(state),
            documentsTotal: RMV_DOCUMENT_COUNT,
            registrationNumber: state.registrationNumber,
            steps: computeRmvSteps(state).map(({ n, title, done }) => ({ n, title, done })),
          }
        })()
      : null,
    ownership: sale ? await loadOwnershipHistory(prisma, user.organizationId, vehicle.id) : null,
    canTransfer: Boolean(sale) && vehicle.status === "Sold" && hasPermission(user, "TRANSFER_OWNERSHIP"),
    canViewSale: hasPermission(user, "CREATE_SALE"),
    canViewCustomers: hasAnyPermission(user, ["MANAGE_CUSTOMERS", "CREATE_SALE"]),
    dmtOwnerName: dmt?.ownerCustomerId
      ? ((await prisma.customer.findUnique({ where: { id: dmt.ownerCustomerId }, select: { name: true } }))?.name ?? null)
      : null,
  }
}
