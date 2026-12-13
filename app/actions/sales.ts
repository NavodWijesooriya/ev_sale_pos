"use server"

import { allLimited } from "@/lib/db-concurrency"
import { revalidatePath } from "next/cache"
import { randomUUID } from "node:crypto"
import { prisma } from "@/lib/prisma"
import { getAuthSession } from "@/lib/auth"
import {
  AdvancePaymentStatus,
  VehicleStatus,
  PaymentMethod,
  FinanceStatus,
  DMTStatus,
  CustomerType,
} from "@prisma/client"
import { generateNextCustomerCrn } from "@/lib/customer-crn"
import { recordAudit } from "@/lib/audit"
import { applyDmtPatch, dmtRevalidationPaths } from "@/lib/dmt-server"
import { initialFinanceTracking } from "@/lib/finance-receivables"
import { loadSaleChargeSettings } from "@/lib/sale-charges"
import { loadActiveFreeItems } from "@/lib/free-items"
import { earnStaffCommission } from "@/lib/staff-compensation"
import { normalizeTin } from "@/lib/validations/tin"
import { findNicConflict, isNicUniqueViolation, nicConflictMessage, NIC_RACE_MESSAGE, normalizeNic } from "@/lib/nic"
import { branchFilter, hasPermission } from "@/lib/permissions"
import { buildRmvInfo } from "@/lib/rmv-info"
import { activeSale } from "@/lib/sale-status"
import { redactForUser } from "@/lib/redact"
import { saleDoStage, saleRmvInfo } from "@/lib/sales-history-status"
import { canViewDocuments } from "@/lib/documents"
import { issueFreeServices } from "@/lib/free-services-server"
import { commitPartLines, planPartLines } from "@/lib/parts-sale-server"
import type { AuthorizedUser } from "@/lib/authorize"
import { bikeSalePrice } from "@/lib/sale-price"
import {
  createNewSaleSchema,
  extendedWarrantyPrice,
  insuranceCommissionFor,
  FULL_INSURANCE_COMMISSION,
  rmvChargeFor,
  saleWarrantyOptions,
  type CreateNewSaleInput,
} from "@/lib/validations/new-sale"

type AuthorizedSaleUser = Parameters<typeof applyDmtPatch>[0]

/** Only the dealership owner / platform admin may see or set commissions. */
const COMMISSION_ROLES = ["OrgAdmin", "SuperAdmin"]
const canManageCommissions = (role: string) => COMMISSION_ROLES.includes(role)

/**
 * Enforces session authentication and extracts the user's organizationId and userId
 */
async function requireAuthOrg() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }
  // Every sales action (POS, history, invoices, DMT paperwork) needs the Create sales permission.
  if (!hasPermission(session.user, "CREATE_SALE")) {
    throw new Error("You do not have permission to create or manage sales.")
  }
  return {
    organizationId: session.user.organizationId,
    userId: session.user.id,
    user: session.user,
  }
}

export interface ProcessSaleInput {
  // Customer info
  customerId?: string // If existing customer chosen
  customerName: string
  customerPhone: string
  customerNic?: string
  customerEmail?: string
  customerAddress?: string

  // Vehicle info
  vehicleId: string
  salePrice: number
  discount?: number
  additionalCharges?: number
  deliveryDate?: Date | string

  // Payment info
  paymentMethod: PaymentMethod
  financeCompany?: string
  totalFinanceAmount?: number
  downPaymentPaid?: number
  dealerCommission?: number
}

export interface PendingCustomerAdvance {
  id: string
  amount: number
  tinNumber: string | null
}

export async function getPendingCustomerAdvance(
  customerId: string,
): Promise<PendingCustomerAdvance | null> {
  const { organizationId } = await requireAuthOrg()
  const advance = await prisma.advancePayment.findFirst({
    where: {
      customerId,
      organizationId,
      status: AdvancePaymentStatus.PENDING,
    },
    select: { id: true, amount: true, tinNumber: true },
    orderBy: [{ advanceDate: "desc" }, { id: "desc" }],
  })

  return advance
}

export async function createNewSale(
  input: CreateNewSaleInput,
): Promise<{ success: true; saleId: string; invoiceNumber: string } | { success: false; error: string }> {
  try {
    const { organizationId, userId, user } = await requireAuthOrg()
    const actor = { id: user.id, name: user.name, organizationId, branchId: user.branchId }
    const commissionsAllowed = canManageCommissions(user.role)
    // Finance companies finance the bike only. A request that still asks for parts on the finance amount (an old or
    // hand-made client) is refused outright, not quietly ignored.
    if ((input as Record<string, unknown>).partsInFinance) {
      return { success: false, error: "Parts and accessories cannot be added to the finance amount. The customer pays for them at the POS." }
    }
    const parsedInput = createNewSaleSchema.safeParse(input)
    if (!parsedInput.success) {
      return {
        success: false,
        error: parsedInput.error.issues[0]?.message ?? "Enter valid sale details.",
      }
    }

    const data = parsedInput.data
    const advancePaymentId = data.advancePaymentId?.trim() || null
    const financeCompanyId = data.financeCompanyId?.trim() || null
    const insuranceCompanyId = data.insuranceCompanyId?.trim() || null
    const financeOfficeId = data.financeOfficeId?.trim() || null
    const insuranceOfficeId = data.insuranceOfficeId?.trim() || null
    // Non-owner/admin users can never set commissions: anything sent by the client is ignored.
    const commissionRecipientId = commissionsAllowed ? data.commissionRecipientId?.trim() || null : null
    // All read-only lookups happen BEFORE the transaction so it only holds the writes (a slow database
    // used to push the whole checkout past the interactive-transaction timeout). The vehicle and advance
    // guards below are compare-and-set updates inside the transaction, so a stale read here can never
    // sell a bike twice or use an advance twice.
    const [customer, vehicle, financeCompany, insuranceCompany, pendingAdvance, chargeSettings, activeFreeItems, financeOffice, insuranceOffice] = await allLimited([
      () => prisma.customer.findFirst({
        where: { id: data.customerId, organizationId },
        select: { id: true },
      }),
      () => prisma.vehicle.findFirst({
        where: {
          id: data.vehicleId,
          organizationId,
          // Branch-assigned staff can only sell bikes from their own branch
          ...branchFilter(user),
          status: VehicleStatus.AVAILABLE,
        },
        include: { vehicleModel: true, supplierPayable: { select: { unitPrice: true } } },
      }),
      () => financeCompanyId
        ? prisma.financeCompany.findFirst({
            where: { id: financeCompanyId, organizationId },
            select: { id: true, name: true, defaultCommissionRate: true },
          })
        : Promise.resolve(null),
      () => insuranceCompanyId
        ? prisma.insuranceCompany.findFirst({
            where: { id: insuranceCompanyId, organizationId },
            select: { id: true, fullInsuranceCommission: true },
          })
        : Promise.resolve(null),
      () => advancePaymentId
        ? prisma.advancePayment.findFirst({
            where: {
              id: advancePaymentId,
              customerId: data.customerId,
              organizationId,
              status: AdvancePaymentStatus.PENDING,
            },
            select: { id: true, amount: true, tinNumber: true, vehicleId: true },
          })
        : Promise.resolve(null),
      () => loadSaleChargeSettings(prisma, organizationId),
      () => loadActiveFreeItems(prisma, organizationId),
      // The office must be an active office of the company that was chosen.
      () => financeOfficeId && financeCompanyId
        ? prisma.companyOffice.findFirst({
            where: { id: financeOfficeId, financeCompanyId, organizationId, isActive: true },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
      () => insuranceOfficeId && insuranceCompanyId
        ? prisma.companyOffice.findFirst({
            where: { id: insuranceOfficeId, insuranceCompanyId, organizationId, isActive: true },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
    ])

    if (!customer) throw new Error("The selected customer was not found.")
    if (!vehicle) throw new Error("This vehicle is no longer available. Refresh stock and choose another vehicle.")
    if (financeCompanyId && !financeCompany) {
      throw new Error("The selected finance company was not found.")
    }
    if (insuranceCompanyId && !insuranceCompany) {
      throw new Error("The selected insurance company was not found.")
    }
    if (advancePaymentId && !pendingAdvance) throw new Error("The selected customer advance is no longer pending.")
    if (financeOfficeId && !financeOffice) throw new Error("The selected finance company office is not available.")
    if (insuranceOfficeId && !insuranceOffice) throw new Error("The selected insurance company office is not available.")
    // Only active items can be given on a new sale; their names are saved on the sale as a snapshot.
    const chosenFreeItems = activeFreeItems.filter((item) => data.freeItemIds.includes(item.id))
    if (chosenFreeItems.length !== new Set(data.freeItemIds).size) {
      throw new Error("A selected free item is no longer available. Refresh the page and choose again.")
    }

    // Bikes are sold at the supplier's price: the bike's payable unit price (GRN sets it, Supplier Payments edits it), else the model price.
    const subtotal = bikeSalePrice(vehicle, vehicle.vehicleModel.defaultPrice).price
    const advanceAmount = pendingAdvance?.amount ?? 0
    const result = await prisma.$transaction(async (tx) => {
      if (pendingAdvance) {
        const advance = pendingAdvance
        const updatedAdvance = await tx.advancePayment.updateMany({
          where: {
            id: advance.id,
            customerId: customer.id,
            organizationId,
            status: AdvancePaymentStatus.PENDING,
          },
          // An advance that booked only a bike model (nothing in stock then) is linked to the bike actually sold.
          data: {
            status: AdvancePaymentStatus.USED,
            ...(advance.vehicleId ? {} : { vehicleId: vehicle.id, vehicleModelId: vehicle.vehicleModelId }),
          },
        })
        if (updatedAdvance.count !== 1) {
          throw new Error("The selected advance was already used by another sale.")
        }
      }

      const reservedVehicle = await tx.vehicle.updateMany({
        where: {
          id: vehicle.id,
          organizationId,
          status: VehicleStatus.AVAILABLE,
        },
        data: { status: VehicleStatus.Sold },
      })
      if (reservedVehicle.count !== 1) {
        throw new Error("This vehicle was just sold or reserved. Refresh stock and try again.")
      }

      const invoiceNumber = `INV-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`
      const saleDate = new Date()
      const warrantyCharge =
        data.warrantyOption === saleWarrantyOptions[1] ? extendedWarrantyPrice : 0
      const isFinance = data.paymentType === "FINANCE" || Boolean(financeCompanyId)
      // Spare parts & accessories on the same invoice: stock is checked and locked at the bike's branch, inside this
      // transaction. Finance companies finance the bike only: the customer always pays for parts at the POS.
      const partsPlan = await planPartLines(tx, user as AuthorizedUser, organizationId, vehicle.branchId, data.partLines ?? [])
      // Customer-paid charges are decided here from the owner's settings (never taken from the client) and saved
      // on the sale, so a later settings change does not touch this sale. They are not part of the commission basis
      // or of the finance amount: the finance loan (and the receivable) cover the bike price only.
      const rmvCharge = rmvChargeFor(chargeSettings, isFinance)
      // The customer's own policy (arranged by the customer) is only recorded: no company, no charge, no commission.
      const customerOwnInsurance = data.insuranceType !== "NONE" && data.insuranceArrangedBy === "CUSTOMER"
      const dealerInsurance = data.insuranceType !== "NONE" && !customerOwnInsurance
      if (dealerInsurance && !insuranceCompany) {
        throw new Error("Select the insurance company for the insurance arranged by the dealership.")
      }
      // The customer pays EVERY insurance premium (third-party or full) directly to the insurance company, so no insurance
      // amount is ever added to this sale: the premium typed here is saved as information only.
      const insurancePremiumInfo = dealerInsurance && (data.insurancePremium ?? 0) > 0 ? data.insurancePremium! : null
      const financeAmt = isFinance ? (data.financeAmount ?? 0) : 0
      // The finance amount covers the bike price only. The extended warranty, RMV, insurance, parts and any other
      // customer-paid item are paid by the customer at the POS, so a larger figure is rejected.
      if (financeAmt > subtotal + 0.5) {
        throw new Error("The finance amount cannot be more than the bike price. The extended warranty, parts, RMV and other charges are paid by the customer.")
      }
      const downPmt = isFinance ? (data.downPayment ?? 0) : 0
      // Commission is worked out and saved on EVERY finance sale, whoever creates it. Only the owner can change the
      // basis, rate, amount or recipient (a non-owner's values are ignored and the company's default rate is used).
      const financeCommissionApplies = isFinance
      const commBasis = financeCommissionApplies && commissionsAllowed ? (data.commissionBasis ?? "FINANCE_AMOUNT") : "FINANCE_AMOUNT"
      // Finance commission is auto-calculated from the owner's configured rate for the
      // finance company; an owner may still override the amount in the form.
      const configuredRate = financeCompany?.defaultCommissionRate ?? 0
      const commRate = financeCommissionApplies ? (commissionsAllowed ? (data.commissionRate ?? configuredRate) : configuredRate) : 0
      const autoFinanceCommission = Math.round((financeAmt * configuredRate) / 100)
      const finalCommissionAmt = financeCommissionApplies
        ? (commissionsAllowed ? (data.commissionAmount ?? data.financeCommission ?? autoFinanceCommission) : autoFinanceCommission)
        : 0
      // Was the finance commission typed in by hand? Decided here from the basis and rate (never trusted from the client):
      // an amount that differs from what the basis gives is a manual override. It is then never recalculated automatically
      // (e.g. when a Delivery Order changes the finance amount), see lib/do-commission.ts.
      const commissionAmountGiven = commissionsAllowed && (data.commissionAmount != null || data.financeCommission != null)
      const commissionFromBasis =
        commBasis === "VEHICLE_PRICE"
          ? Math.round((subtotal * commRate) / 100)
          : commBasis === "FIXED"
            ? Math.round(commRate)
            : Math.round((financeAmt * commRate) / 100)
      const financeCommissionManual = financeCommissionApplies && commissionAmountGiven && Math.abs(finalCommissionAmt - commissionFromBasis) > 0.5
      // Insurance commission is computed here, never taken from the client, and saved for every sale: the insurance
      // company's fixed amount (default Rs. 2,000) for Full insurance arranged by the dealer, cash or finance.
      // Third-party and the customer's own insurance earn none.
      const insuranceType = customerOwnInsurance ? "CUSTOMER_OWN" : data.insuranceType
      const insuranceCommissionAmt = insuranceCommissionFor(
        data.insuranceType,
        customerOwnInsurance ? "CUSTOMER" : "DEALER",
        insuranceCompany?.fullInsuranceCommission ?? FULL_INSURANCE_COMMISSION,
      )
      const effectiveInsuranceCompanyId = dealerInsurance ? insuranceCompanyId : null

      const sale = await tx.sale.create({
        data: {
          organizationId,
          branchId: vehicle.branchId,
          customerId: customer.id,
          userId,
          vehicleId: vehicle.id,
          invoiceNumber,
          totalAmount: Math.max(0, subtotal + warrantyCharge + rmvCharge - advanceAmount),
          rmvCharge,
          insurancePremiumInfo,
          // The TIN typed on the sale wins; otherwise the one captured with the advance being used.
          tinNumber: normalizeTin(data.tinNumber) ?? normalizeTin(pendingAdvance?.tinNumber),
          paymentMethod: data.paymentMethod,
          paymentType: isFinance ? "FINANCE" : "CASH",
          financeAmount: financeAmt,
          partsTotal: partsPlan.total,
          downPayment: downPmt,
          commissionBasis: commBasis,
          commissionRate: commRate,
          commissionAmount: finalCommissionAmt,
          warrantyOption: data.warrantyOption,
          saleDate,
          status: "Completed",
          freeItems: chosenFreeItems.map((item) => item.name),
          freeItemLinks: { create: chosenFreeItems.map((item) => ({ freeItemId: item.id, itemName: item.name })) },
          freeServices: data.freeServices,
          advancePaymentId,
          financeCompanyId: isFinance ? financeCompanyId : null,
          insuranceCompanyId: effectiveInsuranceCompanyId,
          insuranceType,
          insurancePolicyNo: data.insuranceType !== "NONE" ? data.insurancePolicyNo?.trim() || null : null,
          // Office names are kept on the sale as they were.
          financeOfficeId: isFinance && financeOffice ? financeOffice.id : null,
          financeOfficeName: isFinance && financeOffice ? financeOffice.name : null,
          insuranceOfficeId: effectiveInsuranceCompanyId && insuranceOffice ? insuranceOffice.id : null,
          insuranceOfficeName: effectiveInsuranceCompanyId && insuranceOffice ? insuranceOffice.name : null,
          advanceDeducted: advanceAmount,
          financeCommission: isFinance ? finalCommissionAmt : null,
          financeCommissionManual,
          insuranceCommission: insuranceCommissionAmt,
          commissionRecipientId,
          items: {
            create: {
              vehicleId: vehicle.id,
              price: subtotal,
            },
          },
          ...(isFinance && financeCompanyId ? {
            financeDetail: {
              create: {
                financeCompany: financeCompany?.name || "Finance Company",
                totalFinanceAmount: financeAmt,
                downPaymentPaid: downPmt,
                dealerCommission: finalCommissionAmt || null,
                // The finance company now owes the dealership the finance amount (tracked as a receivable)
                financeCompanyId,
                ...initialFinanceTracking(financeAmt),
              },
            },
          } : {}),
          dmtRegistration: {
            create: {
              status: DMTStatus.Pending,
              hasMTA2: false,
              hasNIC: false,
              hasPassportPhotos: false,
              hasFullDocsSigned: false,
            },
          },
        },
        select: { id: true, invoiceNumber: true },
      })

      if (partsPlan.lines.length > 0) {
        await commitPartLines(tx, user as AuthorizedUser, organizationId, partsPlan, { saleId: sale.id, invoiceNumber: sale.invoiceNumber })
      }

      // The free-service entitlement for this bike and customer (used = 0, expiry from Settings when set).
      await issueFreeServices(tx, {
        organizationId,
        vehicleId: vehicle.id,
        customerId: customer.id,
        saleId: sale.id,
        branchId: vehicle.branchId,
        total: data.freeServices,
        issuedAt: saleDate,
      })

      await recordAudit(tx, actor, {
        action: "SALE_CREATED",
        entityType: "Sale",
        entityId: sale.id,
        branchId: vehicle.branchId,
        description: `Invoice ${sale.invoiceNumber}: ${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName} (${vehicle.chassisNumber}), ${isFinance ? "finance" : "cash"} sale (RMV ${rmvCharge}, extended warranty ${warrantyCharge}, insurance ${insuranceType})${partsPlan.lines.length > 0 ? `; parts & accessories ${partsPlan.lines.map((l) => `${l.quantity} x ${l.sku}`).join(", ")} (Rs. ${partsPlan.total})` : ""}`,
      })

      // What the seller earns on this sale (staff commission), frozen with the rates in force today.
      await earnStaffCommission(tx, {
        id: sale.id,
        organizationId,
        userId,
        saleDate,
        paymentType: isFinance ? "FINANCE" : "CASH",
        financeAmount: financeAmt,
        bikePrice: subtotal,
      })

      await tx.customer.update({
        where: { id: customer.id },
        data: { customerType: CustomerType.SALE, category: "DIRECT" },
      })

      return { saleId: sale.id, invoiceNumber: sale.invoiceNumber }
    }, { maxWait: 10000, timeout: 30000 })

    revalidatePath("/dashboard/sales")
    revalidatePath("/dashboard/sales/new")
    revalidatePath("/dashboard/sales/history")
    revalidatePath("/dashboard/grn/stock")
    revalidatePath("/dashboard/customers")
    revalidatePath("/dashboard/customers/sales")
    revalidatePath("/dashboard/sales/advances")
    if (data.partLines?.length) {
      revalidatePath("/dashboard/parts/spare-parts/stock")
      revalidatePath("/dashboard/parts/accessories/stock")
      revalidatePath("/dashboard/reports")
    }

    return { success: true, ...result }
  } catch (error) {
    console.error("createNewSale error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unable to complete this sale.",
    }
  }
}

/**
 * Loads all in-stock vehicles, customers, branches, and active staff for the POS terminal
 */
export async function getPOSInitialData() {
  try {
    const { organizationId, user } = await requireAuthOrg()

    const [vehicles, customers, branches, staff] = await allLimited([
      // Only AVAILABLE (in stock) vehicles for this organization (and the user's branch, if assigned)
      () => prisma.vehicle.findMany({
        where: {
          organizationId,
          ...branchFilter(user),
          status: VehicleStatus.AVAILABLE,
        },
        include: {
          vehicleModel: true,
          branch: true,
          grn: { select: { grnNumber: true } },
          supplierPayable: { select: { unitPrice: true } },
        },
        orderBy: {
          createdAt: "desc",
        },
      }),

      // Existing customers for quick auto-complete
      () => prisma.customer.findMany({
        where: {
          organizationId,
          customerType: { in: [CustomerType.CRM, CustomerType.SALE] },
        },
        orderBy: { name: "asc" },
      }),

      // Dealership branches
      () => prisma.branch.findMany({
        where: { organizationId, ...(branchFilter(user).branchId ? { id: branchFilter(user).branchId } : {}) },
        orderBy: { name: "asc" },
      }),

      // Active staff members for commission recipient dropdown
      () => prisma.user.findMany({
        where: { organizationId, isActive: true },
        select: { id: true, name: true, email: true, role: true },
        orderBy: { name: "asc" },
      }),
    ])

    return {
      success: true,
      data: {
        // Each bike carries its selling price (its own GRN unit cost, else the model price) and where that came from.
        vehicles: redactForUser(
          vehicles.map(({ supplierPayable, ...vehicle }) => {
            const price = bikeSalePrice({ supplierPayable }, vehicle.vehicleModel.defaultPrice)
            return { ...vehicle, salePrice: price.price, priceSource: price.source, supplierUnitPrice: price.supplierUnitPrice }
          }),
          user,
        ),
        customers,
        branches,
        staff,
      },
    }
  } catch (error) {
    console.error("getPOSInitialData error:", error)
    return {
      success: false,
      error: (error as Error).message,
      data: { vehicles: [], customers: [], branches: [], staff: [] },
    }
  }
}

/**
 * Loads sales history with comprehensive customer, vehicle, user and finance details
 */
export async function getSalesHistory() {
  try {
    const { organizationId, user } = await requireAuthOrg()

    const sales = await prisma.sale.findMany({
      where: { organizationId, ...branchFilter(user) },
      orderBy: { saleDate: "desc" },
      include: {
        customer: true,
        vehicle: {
          include: {
            vehicleModel: true,
          },
        },
        soldBy: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            location: true,
          },
        },
        items: {
          include: {
            vehicle: {
              include: {
                vehicleModel: true,
              },
            },
          },
        },
        financeDetail: true,
        financeCompany: {
          select: { id: true, name: true },
        },
        dmtRegistration: true,
        deliveryOrder: { select: { status: true } },
        advancePayment: {
          select: { amount: true },
        },
      },
    })

    // Status badges come from the rows above (no extra queries); the full documents are not sent to the browser.
    const rows = sales.map(({ dmtRegistration, deliveryOrder, ...sale }) => ({
      ...sale,
      doStage: saleDoStage({ ...sale, deliveryOrder }),
      rmv: saleRmvInfo({ dmtRegistration }),
    }))

    return {
      success: true,
      data: redactForUser(rows, user),
      canOpenDocuments: canViewDocuments(user),
    }
  } catch (error) {
    console.error("getSalesHistory error:", error)
    return {
      success: false,
      error: (error as Error).message,
      data: [],
      canOpenDocuments: false,
    }
  }
}

/**
 * Process a vehicle sale with an atomic Prisma Transaction:
 * 1. Upsert / connect Customer
 * 2. Verify selected Vehicle is currently AVAILABLE (in stock)
 * 3. Create Sale record
 * 4. Create SaleItem record
 * 5. Update Vehicle status to Sold
 * 6. Create FinanceDetail if Finance or SplitPayment
 */
export async function processSale(input: ProcessSaleInput) {
  try {
    const { organizationId, userId, user } = await requireAuthOrg()
    // Commissions are owner/admin only; ignore any dealerCommission sent by other roles.
    const dealerCommission = canManageCommissions(user.role) ? input.dealerCommission : undefined
    // A discount may only be given by someone allowed to approve discounts.
    if ((Number(input.discount) || 0) > 0 && !hasPermission(user, "APPROVE_DISCOUNTS")) {
      throw new Error("You do not have permission to approve discounts.")
    }

    // 1. Validation
    if (!input.vehicleId?.trim()) {
      throw new Error("Please select a vehicle to proceed with the sale.")
    }
    if (!input.customerName?.trim()) {
      throw new Error("Customer name is required.")
    }
    if (!input.customerPhone?.trim()) {
      throw new Error("Customer phone number is required.")
    }
    if (!input.salePrice || input.salePrice <= 0) {
      throw new Error("A valid sale price greater than 0 is required.")
    }
    if (!input.paymentMethod) {
      throw new Error("Payment method is required.")
    }

    const isFinance =
      input.paymentMethod === PaymentMethod.Finance ||
      input.paymentMethod === PaymentMethod.SplitPayment

    if (isFinance) {
      if (!input.financeCompany?.trim()) {
        throw new Error("Finance company name is required for Finance/Split Payment.")
      }
      if (input.totalFinanceAmount === undefined || input.totalFinanceAmount < 0) {
        throw new Error("Valid finance amount is required.")
      }
      if (input.downPaymentPaid === undefined || input.downPaymentPaid < 0) {
        throw new Error("Down payment amount is required.")
      }
    }

    const inputNic = normalizeNic(input.customerNic)

    // 2. Read-only lookups BEFORE the transaction, so it only holds the writes (see createNewSale).
    // The vehicle claim below is a compare-and-set update, so a stale read here cannot double-sell a bike.
    const existingCust = input.customerId
      ? await prisma.customer.findFirst({ where: { id: input.customerId, organizationId } })
      : null
    const matchingCust = existingCust
      ? null
      : await prisma.customer.findFirst({
          where: {
            organizationId,
            OR: [
              { phone: input.customerPhone.trim() },
              ...(inputNic ? [{ nic: inputNic }] : []),
            ],
          },
        })
    // The NIC may already belong to a different customer than the one matched by phone.
    if (matchingCust && inputNic && inputNic !== matchingCust.nic) {
      const clash = await findNicConflict(prisma, organizationId, inputNic, matchingCust.id)
      if (clash) throw new Error(nicConflictMessage(clash))
    }

    // Step B: Verify vehicle is AVAILABLE (in stock) and belongs to this organization
    const vehicle = await prisma.vehicle.findFirst({
      where: { id: input.vehicleId, organizationId },
      include: { vehicleModel: true },
    })
    if (!vehicle) {
      throw new Error("Vehicle not found in your dealership inventory.")
    }
    if (vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new Error(`Vehicle (${vehicle.chassisNumber}) cannot be sold. Current status is ${vehicle.status}.`)
    }

    // Link the receivable to the registered finance company when the name matches one
    const financeCompanyName = isFinance ? input.financeCompany!.trim() : ""
    const matchedCompany = isFinance
      ? await prisma.financeCompany.findFirst({
          where: { organizationId, name: { equals: financeCompanyName, mode: "insensitive" } },
          select: { id: true },
        })
      : null

    // 3. Atomic Prisma Transaction: writes only
    const result = await prisma.$transaction(async (tx) => {
      // Step A: Customer resolution
      let customerId: string | undefined

      if (existingCust) {
        const promotedCustomer = await tx.customer.update({
          where: { id: existingCust.id },
          data: {
            customerType: CustomerType.SALE,
            category: "DIRECT",
          },
        })
        customerId = promotedCustomer.id
      }

      if (!customerId) {
        if (matchingCust) {
          // Update customer information
          const updatedCust = await tx.customer.update({
            where: { id: matchingCust.id },
            data: {
              name: input.customerName.trim(),
              email: input.customerEmail?.trim() || matchingCust.email,
              address: input.customerAddress?.trim() || matchingCust.address,
              nic: inputNic ?? matchingCust.nic,
              customerType: CustomerType.SALE,
              category: "DIRECT",
            },
          })
          customerId = updatedCust.id
        } else {
          // Create new customer
          const crn = await generateNextCustomerCrn(tx)
          const newCust = await tx.customer.create({
            data: {
              organizationId,
              category: "DIRECT",
              customerType: CustomerType.SALE,
              name: input.customerName.trim(),
              phone: input.customerPhone.trim(),
              email: input.customerEmail?.trim() || null,
              nic: inputNic,
              address: input.customerAddress?.trim() || null,
              crn,
            },
          })
          customerId = newCust.id
        }
      }

      // Dynamic financial calculation: (Vehicle Price + Additional Charges) - Discount
      const discount = Math.max(0, Number(input.discount) || 0)
      const additionalCharges = Math.max(0, Number(input.additionalCharges) || 0)
      const calculatedTotal = Math.max(0, (input.salePrice + additionalCharges) - discount)
      const invoiceNumber = `INV-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`

      // Step C: Create Sale record
      const sale = await tx.sale.create({
        data: {
          organizationId,
          branchId: vehicle.branchId,
          customerId,
          userId,
          invoiceNumber,
          vehicleId: vehicle.id,
          totalAmount: calculatedTotal,
          discount,
          additionalCharges,
          paymentType: isFinance ? "FINANCE" : "CASH",
          financeAmount: isFinance ? (Number(input.totalFinanceAmount) || 0) : 0,
          downPayment: isFinance ? (Number(input.downPaymentPaid) || 0) : 0,
          commissionAmount: isFinance && dealerCommission ? Number(dealerCommission) : 0,
          deliveryDate: input.deliveryDate ? new Date(input.deliveryDate) : new Date(),
          paymentMethod: input.paymentMethod,
          status: "Completed",
          saleDate: new Date(),
        },
      })

      await earnStaffCommission(tx, {
        id: sale.id,
        organizationId,
        userId,
        saleDate: sale.saleDate,
        paymentType: sale.paymentType,
        financeAmount: sale.financeAmount,
        bikePrice: input.salePrice,
      })

      // Step D: Create SaleItem record
      const saleItem = await tx.saleItem.create({
        data: {
          saleId: sale.id,
          vehicleId: vehicle.id,
          price: input.salePrice,
        },
      })

      // Step E: Atomically claim the vehicle. The status filter makes concurrent
      // sales of the same bike fail instead of both succeeding.
      const claimed = await tx.vehicle.updateMany({
        where: {
          id: vehicle.id,
          organizationId,
          status: VehicleStatus.AVAILABLE,
        },
        data: { status: VehicleStatus.Sold },
      })
      if (claimed.count !== 1) {
        throw new Error("This vehicle was just sold or reserved. Refresh stock and try again.")
      }

      // Step F: Create FinanceDetail record if applicable
      let financeRecord = null
      if (isFinance) {
        const companyName = financeCompanyName
        const loanAmount = Number(input.totalFinanceAmount) || 0
        financeRecord = await tx.financeDetail.create({
          data: {
            saleId: sale.id,
            financeCompany: companyName,
            totalFinanceAmount: loanAmount,
            downPaymentPaid: Number(input.downPaymentPaid) || 0,
            dealerCommission: dealerCommission !== undefined ? Number(dealerCommission) : null,
            financeCompanyId: matchedCompany?.id ?? null,
            ...initialFinanceTracking(loanAmount),
          },
        })
      }

      // Step G: Automatically create an empty DMTRegistration record linked to the new Sale
      const dmtRecord = await tx.dMTRegistration.create({
        data: {
          saleId: sale.id,
          status: DMTStatus.Pending,
          hasMTA2: false,
          hasNIC: false,
          hasPassportPhotos: false,
          hasFullDocsSigned: false,
        },
      })

      return {
        sale,
        saleItem,
        chassisNumber: vehicle.chassisNumber,
        modelName: `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName}`,
        financeRecord,
        dmtRecord,
      }
    }, { maxWait: 10000, timeout: 30000 })

    // Revalidate affected pages
    revalidatePath("/dashboard/sales")
    revalidatePath("/dashboard/grn/stock")
    revalidatePath("/dashboard")
    revalidatePath("/dashboard/customers")
    revalidatePath("/dashboard/customers/crm")
    revalidatePath("/dashboard/customers/sales")

    return {
      success: true,
      message: `Sale successfully completed for ${result.modelName} (VIN: ${result.chassisNumber})!`,
      saleId: result.sale.id,
    }
  } catch (error) {
    console.error("processSale error:", error)
    if (isNicUniqueViolation(error)) return { success: false, error: NIC_RACE_MESSAGE }
    return {
      success: false,
      error: (error as Error).message || "Failed to process sale.",
    }
  }
}

/**
 * Fetch a single sale's comprehensive overview, customer, vehicle, warranty, finance, and DMT record
 */
export async function getSaleDetails(saleId: string) {
  try {
    const { organizationId, user } = await requireAuthOrg()

    const sale = await prisma.sale.findFirst({
      where: { id: saleId, organizationId, ...branchFilter(user) },
      include: {
        organization: true,
        branch: true,
        customer: true,
        soldBy: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        items: {
          include: {
            vehicle: {
              include: {
                vehicleModel: true,
              },
            },
          },
        },
        financeDetail: true,
        financeCompany: {
          select: { id: true, name: true },
        },
        dmtRegistration: true,
      },
    })

    if (!sale) {
      return { success: false, error: "Sale not found in your dealership records.", data: null }
    }

    return { success: true, data: redactForUser(sale, user) }
  } catch (error) {
    console.error("getSaleDetails error:", error)
    return { success: false, error: (error as Error).message, data: null }
  }
}

/**
 * Logs customer SMS / WhatsApp notification timestamp
 */
export async function logCustomerNotification({ saleId }: { saleId: string }) {
  try {
    const { organizationId } = await requireAuthOrg()

    if (!saleId) {
      throw new Error("Sale ID is required.")
    }

    const sale = await prisma.sale.findFirst({
      where: { id: saleId, organizationId },
      select: { id: true, customerId: true },
    })

    if (!sale) {
      throw new Error("Sale not found in your dealership records.")
    }

    const now = new Date()

    const dmt = await prisma.dMTRegistration.upsert({
      where: { saleId },
      update: {
        lastNotifiedAt: now,
      },
      create: {
        saleId,
        lastNotifiedAt: now,
      },
    })

    revalidatePath(`/dashboard/customers/${sale.customerId}`)
    revalidatePath("/dashboard/customers")
    revalidatePath("/dashboard/documents/rmv")
    revalidatePath(`/dashboard/sales/${saleId}`)

    return {
      success: true,
      message: "Customer notification logged successfully!",
      lastNotifiedAt: now,
      data: dmt,
    }
  } catch (error) {
    console.error("logCustomerNotification error:", error)
    return {
      success: false,
      error: (error as Error).message || "Failed to log notification.",
    }
  }
}

/**
 * Retrieves all sales with DMT / RMV registration tracking records for the organization
 */
export async function getRMVRegistry() {
  try {
    const { organizationId, user } = await requireAuthOrg()

    const sales = await prisma.sale.findMany({
      // A cancelled sale has no registration to track.
      where: { organizationId, ...branchFilter(user), ...activeSale },
      orderBy: { saleDate: "desc" },
      include: {
        financeCompany: { select: { name: true } },
        financeDetail: { select: { financeCompany: true } },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            nic: true,
            address: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
        items: {
          include: {
            vehicle: {
              include: {
                vehicleModel: true,
              },
            },
          },
        },
        dmtRegistration: {
          include: { ownerCustomer: { select: { id: true, name: true, phone: true, nic: true, address: true } } },
        },
      },
    })

    // The registry shows the CURRENT registered owner: when the registration was moved to a new owner by an
    // ownership transfer, that person is listed and the original buyer is kept as a note.
    const data = sales.map((sale) => {
      const owner = sale.dmtRegistration?.ownerCustomer
      // Received-document tracking (CR / number plate hand-over), prepared on the server.
      const rmv = buildRmvInfo(sale)
      return owner && owner.id !== sale.customer.id
        ? { ...sale, customer: owner, transferredFrom: sale.customer.name, rmv }
        : { ...sale, transferredFrom: null as string | null, rmv }
    })

    return {
      success: true,
      data,
    }
  } catch (error) {
    console.error("getRMVRegistry error:", error)
    return {
      success: false,
      error: (error as Error).message || "Failed to load RMV registry records.",
      data: [],
    }
  }
}
