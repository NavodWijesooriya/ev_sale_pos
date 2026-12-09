"use server"

import { revalidatePath } from "next/cache"
import { normalizeTin, optionalTinSchema } from "@/lib/validations/tin"
import { prisma } from "@/lib/prisma"
import { getAuthSession } from "@/lib/auth"
import { branchFilter, hasAnyPermission, type Permission } from "@/lib/permissions"
import { redactForUser } from "@/lib/redact"
import { effectiveDoStage, rmvStatusKey, rmvWaitingHandover, type DoStage, type RmvStatusKey } from "@/lib/documents"
import { CustomerCategory, CustomerType } from "@prisma/client"
import { findNicConflict, isNicUniqueViolation, nicConflictMessage, NIC_RACE_MESSAGE, normalizeNic } from "@/lib/nic"
import { activeSale } from "@/lib/sale-status"

/**
 * Enforces session authentication and extracts the user's organizationId
 */
async function requireAuthOrg(allowed: Permission[] = ["MANAGE_CUSTOMERS"]) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }
  if (!hasAnyPermission(session.user, allowed)) {
    throw new Error("You do not have permission to manage customers.")
  }
  return {
    organizationId: session.user.organizationId,
    user: session.user,
  }
}

/** One bike of a sale customer, with its RMV and Delivery Order status (status and DO number only, never amounts). */
export interface CustomerBikeStatus {
  saleId: string
  invoiceNumber: string
  model: string
  chassisNumber: string
  rmv: RmvStatusKey
  /** A received document is waiting to be handed over. */
  waitingHandover: boolean
  isFinance: boolean
  /** Delivery Order stage for a finance sale, null for a cash sale. */
  doStage: DoStage | null
  doNumber: string | null
  doNumberInternal: boolean
}

export interface CustomerSummaryItem {
  id: string
  category: CustomerCategory
  customerType: CustomerType
  name: string
  phone: string
  email?: string | null
  nic?: string | null
  address?: string | null
  title?: string | null
  city?: string | null
  interestedModel?: string | null
  quantity: number
  testRide: boolean
  leadSource?: string | null
  socialMediaPlatform?: string | null
  websiteSource?: string | null
  firstCallNote?: string | null
  secondCallNote?: string | null
  thirdCallNote?: string | null
  fourthCallNote?: string | null
  totalSpent: number
  totalPurchases: number
  totalServices: number
  lastActivityDate?: Date | string | null
  /** Sum of all advance payment amounts linked to this customer */
  totalAdvancePaid: number
  /** Number of advance payment records linked to this customer */
  advancePaymentCount: number
  /** One entry per bike bought (this user's branch only), for the RMV / DO status columns. */
  bikes: CustomerBikeStatus[]
}

const COMMON_CUSTOMER_CITIES = [
  "Ampara",
  "Anuradhapura",
  "Badulla",
  "Batticaloa",
  "Colombo",
  "Galle",
  "Gampaha",
  "Hambantota",
  "Jaffna",
  "Kalutara",
  "Kandy",
  "Kegalle",
  "Kurunegala",
  "Matara",
  "Negombo",
  "Nuwara Eliya",
  "Polonnaruwa",
  "Puttalam",
  "Ratnapura",
  "Trincomalee",
]

const CRM_LEAD_SOURCES = ["Hotline", "Social Media", "Dealer BTL (Promotion)", "Website"] as const
const SOCIAL_MEDIA_PLATFORMS = ["Facebook", "TikTok", "Instagram"] as const
const WEBSITE_SOURCES = ["Jayakodi Groups", "Ather Energy", "Evolution Auto", "Storefront"] as const
const CUSTOMER_TITLES = ["Mr", "Mrs", "Miss"] as const

function isOneOf<const T extends readonly string[]>(value: string, values: T): value is T[number] {
  return values.some((item) => item === value)
}

/**
 * Retrieves all customers belonging to the current organization with summary calculations
 */
export async function getCustomers(customerType?: CustomerType) {
  try {
    const { organizationId, user } = await requireAuthOrg()
    const scope = branchFilter(user)

    const customers = await prisma.customer.findMany({
      where: {
        organizationId,
        ...(customerType ? { customerType } : {}),
      },
      include: {
        sales: {
          where: activeSale,
          select: {
            id: true,
            invoiceNumber: true,
            branchId: true,
            paymentType: true,
            totalAmount: true,
            saleDate: true,
            items: { select: { vehicle: { select: { chassisNumber: true, vehicleModel: { select: { brand: true, modelName: true } } } } } },
            dmtRegistration: { select: { status: true, isBookOk: true, numberPlateStatus: true, crHandedOverAt: true, plateHandedOverAt: true } },
            deliveryOrder: { select: { status: true, doNumber: true, doNumberInternal: true } },
            financeDetail: { select: { status: true } },
          },
          orderBy: { saleDate: "desc" },
        },
        serviceRecords: {
          select: {
            id: true,
            serviceDate: true,
          },
          orderBy: { serviceDate: "desc" },
          take: 1,
        },
        advancePayments: {
          select: {
            amount: true,
          },
        },
        _count: {
          select: {
            sales: true,
            serviceRecords: true,
          },
        },
      },
      orderBy: {
        name: "asc",
      },
    })

    const formatted: CustomerSummaryItem[] = customers.map((c) => {
      const totalSpent = c.sales.reduce((sum, s) => sum + s.totalAmount, 0)
      const lastSaleDate = c.sales[0]?.saleDate
      const lastServiceDate = c.serviceRecords[0]?.serviceDate

      let lastActivity: Date | null = null
      if (lastSaleDate && lastServiceDate) {
        lastActivity = new Date(lastSaleDate) > new Date(lastServiceDate) ? lastSaleDate : lastServiceDate
      } else {
        lastActivity = lastSaleDate || lastServiceDate || null
      }

      return {
        id: c.id,
        category: c.category,
        customerType: c.customerType,
        name: c.name,
        phone: c.phone,
        email: c.email,
        nic: c.nic,
        address: c.address,
        title: c.title,
        city: c.city,
        interestedModel: c.interestedModel,
        quantity: c.quantity,
        testRide: c.testRide,
        leadSource: c.leadSource,
        socialMediaPlatform: c.socialMediaPlatform,
        websiteSource: c.websiteSource,
        firstCallNote: c.firstCallNote,
        secondCallNote: c.secondCallNote,
        thirdCallNote: c.thirdCallNote,
        fourthCallNote: c.fourthCallNote,
        totalSpent,
        totalPurchases: c._count.sales,
        totalServices: c._count.serviceRecords,
        lastActivityDate: lastActivity,
        totalAdvancePaid: c.advancePayments.reduce((sum, adv) => sum + adv.amount, 0),
        advancePaymentCount: c.advancePayments.length,
        bikes: c.sales
          .filter((s) => !scope.branchId || s.branchId === scope.branchId)
          .map((s): CustomerBikeStatus => {
            const vehicle = s.items[0]?.vehicle
            const isFinance = s.paymentType === "FINANCE"
            return {
              saleId: s.id,
              invoiceNumber: s.invoiceNumber,
              model: vehicle ? `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName}` : "EV bike",
              chassisNumber: vehicle?.chassisNumber ?? "",
              rmv: rmvStatusKey(s.dmtRegistration),
              waitingHandover: rmvWaitingHandover(s.dmtRegistration),
              isFinance,
              doStage: isFinance ? effectiveDoStage(s.deliveryOrder?.status, s.financeDetail?.status === "Received") : null,
              doNumber: isFinance ? (s.deliveryOrder?.doNumber ?? null) : null,
              doNumberInternal: isFinance ? (s.deliveryOrder?.doNumberInternal ?? false) : false,
            }
          }),
      }
    })

    return {
      success: true,
      data: formatted,
    }
  } catch (error) {
    console.error("getCustomers error:", error)
    return {
      success: false,
      error: (error as Error).message,
      data: [],
    }
  }
}

export async function getCRMCustomerFormOptions() {
  try {
    const { organizationId } = await requireAuthOrg()
    const [models, customers] = await Promise.all([
      prisma.vehicleModel.findMany({
        where: { organizationId },
        select: { id: true, brand: true, modelName: true },
        orderBy: [{ brand: "asc" }, { modelName: "asc" }],
      }),
      prisma.customer.findMany({
        where: { organizationId, city: { not: null } },
        select: { city: true },
        distinct: ["city"],
        orderBy: { city: "asc" },
      }),
    ])

    return {
      success: true,
      data: {
        models: models.map((model) => ({
          id: model.id,
          name: `${model.brand} ${model.modelName}`,
        })),
        cities: Array.from(new Set([
          ...COMMON_CUSTOMER_CITIES,
          ...customers.flatMap((customer) => customer.city ? [customer.city] : []),
        ])).sort((a, b) => a.localeCompare(b)),
      },
    }
  } catch (error) {
    console.error("getCRMCustomerFormOptions error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load CRM form options.",
      data: { models: [], cities: [] },
    }
  }
}

export async function updateCustomer(customerId: string, formData: FormData) {
  try {
    const { organizationId } = await requireAuthOrg()
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, organizationId },
      select: { id: true, interestedModel: true },
    })

    if (!customer) {
      return { success: false, error: "Customer not found in your dealership records." }
    }

    const name = String(formData.get("name") ?? "").trim()
    const phone = String(formData.get("phone") ?? "").trim()
    const email = String(formData.get("email") ?? "").trim()
    const nic = normalizeNic(String(formData.get("nic") ?? ""))
    const tin = optionalTinSchema.safeParse(String(formData.get("tinNumber") ?? ""))
    const address = String(formData.get("address") ?? "").trim()
    const title = String(formData.get("title") ?? "").trim()
    const city = String(formData.get("city") ?? "").trim()
    const interestedModel = String(formData.get("interestedModel") ?? "").trim()
    const leadSource = String(formData.get("leadSource") ?? "").trim()
    const socialMediaPlatform = String(formData.get("socialMediaPlatform") ?? "").trim()
    const websiteSource = String(formData.get("websiteSource") ?? "").trim()
    const rawQuantity = String(formData.get("quantity") ?? "").trim()
    const quantity = Number(rawQuantity)

    if (!name || !phone) {
      return { success: false, error: "Customer name and phone number are required." }
    }
    if (name.length > 120 || phone.length > 32 || email.length > 254 || (nic?.length ?? 0) > 64 || address.length > 500) {
      return { success: false, error: "One or more customer details exceed the allowed length." }
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { success: false, error: "Enter a valid email address." }
    }
    if (!tin.success) {
      return { success: false, error: tin.error.issues[0]?.message ?? "Enter a valid TIN." }
    }
    if (title && !isOneOf(title, CUSTOMER_TITLES)) {
      return { success: false, error: "Select a valid customer title." }
    }
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      return { success: false, error: "Quantity must be a whole number greater than 0." }
    }
    if (leadSource && !isOneOf(leadSource, CRM_LEAD_SOURCES)) {
      return { success: false, error: "Select a valid lead source." }
    }
    if (
      (leadSource === "Social Media" && !isOneOf(socialMediaPlatform, SOCIAL_MEDIA_PLATFORMS)) ||
      (leadSource !== "Social Media" && socialMediaPlatform)
    ) {
      return { success: false, error: "Select a valid social media platform." }
    }
    if (
      (leadSource === "Website" && !isOneOf(websiteSource, WEBSITE_SOURCES)) ||
      (leadSource !== "Website" && websiteSource)
    ) {
      return { success: false, error: "Select a valid website source." }
    }
    if (interestedModel.length > 160) {
      return { success: false, error: "Interested model is too long." }
    }

    if (interestedModel && interestedModel !== customer.interestedModel) {
      const models = await prisma.vehicleModel.findMany({
        where: { organizationId },
        select: { brand: true, modelName: true },
      })
      if (!models.some((model) => `${model.brand} ${model.modelName}` === interestedModel)) {
        return { success: false, error: "Select a valid vehicle model." }
      }
    }

    const notes = ["firstCallNote", "secondCallNote", "thirdCallNote", "fourthCallNote"] as const
    const callNotes = Object.fromEntries(
      notes.map((field) => [field, String(formData.get(field) ?? "").trim() || null]),
    )
    if (notes.some((field) => String(formData.get(field) ?? "").length > 10000)) {
      return { success: false, error: "Call notes must not exceed 10,000 characters." }
    }

    if (nic) {
      const clash = await findNicConflict(prisma, organizationId, nic, customer.id)
      if (clash) return { success: false, error: nicConflictMessage(clash) }
    }

    await prisma.customer.update({
      where: { id: customer.id },
      data: {
        name,
        phone,
        email: email || null,
        nic,
        tinNumber: normalizeTin(tin.data),
        address: address || null,
        title: title || null,
        city: city || null,
        interestedModel: interestedModel || null,
        quantity,
        testRide: formData.get("testRide") === "on",
        leadSource: leadSource || null,
        socialMediaPlatform: socialMediaPlatform || null,
        websiteSource: websiteSource || null,
        ...callNotes,
      },
    })

    revalidatePath("/dashboard/customers")
    revalidatePath("/dashboard/customers/crm")
    revalidatePath("/dashboard/customers/sales")
    revalidatePath(`/dashboard/customers/${customer.id}`)
    return { success: true }
  } catch (error) {
    if (isNicUniqueViolation(error)) return { success: false, error: NIC_RACE_MESSAGE }
    console.error("updateCustomer error:", error)
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update customer.",
    }
  }
}

/**
 * Retrieves a customer's detailed CRM profile with complete purchase and service history
 */
export async function getCustomerProfile(customerId: string) {
  try {
    const { organizationId, user } = await requireAuthOrg()

    const customer = await prisma.customer.findFirst({
      where: {
        id: customerId,
        organizationId,
      },
      include: {
        sales: {
          where: activeSale,
          orderBy: { saleDate: "desc" },
          include: {
            branch: {
              select: {
                id: true,
                name: true,
                location: true,
              },
            },
            soldBy: {
              select: {
                id: true,
                name: true,
                email: true,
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
            dmtRegistration: true,
          },
        },
        serviceRecords: {
          orderBy: { serviceDate: "desc" },
          include: {
            branch: {
              select: {
                id: true,
                name: true,
                location: true,
              },
            },
            vehicle: {
              include: {
                vehicleModel: true,
              },
            },
          },
        },
      },
    })

    if (!customer) {
      return {
        success: false,
        error: "Customer not found in your dealership records.",
        data: null,
      }
    }

    const totalSpent = customer.sales.reduce((sum, s) => sum + s.totalAmount, 0)

    return {
      success: true,
      // Commission figures on the customer's sales are owner-only: stripped here, before the data reaches the browser.
      data: redactForUser({
        ...customer,
        totalSpent,
      }, user),
    }
  } catch (error) {
    console.error("getCustomerProfile error:", error)
    return {
      success: false,
      error: (error as Error).message,
      data: null,
    }
  }
}

export interface CreateCustomerOnTheFlyInput {
  name: string
  phone: string
  nic?: string | null
  address?: string | null
}

export async function createCustomerOnTheFly(data: CreateCustomerOnTheFlyInput) {
  try {
    // Sales staff may add a customer while taking an advance or making a sale.
    const { organizationId } = await requireAuthOrg(["MANAGE_CUSTOMERS", "CREATE_SALE"])

    const name = data.name?.trim()
    const phone = data.phone?.trim()
    const nic = normalizeNic(data.nic)
    const address = data.address?.trim() || null

    if (!name || name.length < 2) {
      return { success: false, error: "Customer name must be at least 2 characters." }
    }

    if (!phone || phone.length < 7) {
      return { success: false, error: "Please enter a valid phone number." }
    }

    const existing = await prisma.customer.findFirst({
      where: {
        organizationId,
        phone,
      },
      select: { id: true, name: true, phone: true, nic: true },
    })

    if (existing) {
      return {
        success: true,
        customer: existing,
        alreadyExisted: true,
      }
    }

    if (nic) {
      const clash = await findNicConflict(prisma, organizationId, nic)
      if (clash) return { success: false, error: nicConflictMessage(clash) }
    }

    const newCustomer = await prisma.customer.create({
      data: {
        organizationId,
        name,
        phone,
        nic,
        address,
        category: CustomerCategory.CRM,
        customerType: CustomerType.CRM,
      },
      select: {
        id: true,
        name: true,
        phone: true,
        nic: true,
      },
    })

    revalidatePath("/dashboard/customers")
    revalidatePath("/dashboard/sales/advances")

    return {
      success: true,
      customer: newCustomer,
    }
  } catch (error) {
    if (isNicUniqueViolation(error)) return { success: false, error: NIC_RACE_MESSAGE }
    console.error("createCustomerOnTheFly error:", error)
    return {
      success: false,
      error: (error as Error).message || "Failed to create customer.",
    }
  }
}

export interface PosCustomerInput {
  name: string
  nic: string
  phone: string
  address: string
  tinNumber?: string | null
  email?: string | null
}

export interface PosCustomer {
  id: string
  customerType: CustomerType
  name: string
  phone: string
  email: string | null
  nic: string | null
  tinNumber: string | null
  address: string | null
}

const POS_CUSTOMER_SELECT = {
  id: true,
  customerType: true,
  name: true,
  phone: true,
  email: true,
  nic: true,
  tinNumber: true,
  address: true,
} as const

/**
 * Quick-add a customer from New Sale. Name, NIC / passport, phone and address (the RMV needs it) are required; TIN and email
 * are optional. The NIC is unique per organization: when it already belongs to a customer, NOTHING is created and that
 * customer comes back as `existing` so the cashier can use them instead.
 */
export async function createCustomerForPos(
  input: PosCustomerInput,
): Promise<{ success: true; customer: PosCustomer } | { success: false; error: string; existing?: PosCustomer }> {
  try {
    const { organizationId } = await requireAuthOrg(["MANAGE_CUSTOMERS", "CREATE_SALE"])

    const name = input.name?.trim() ?? ""
    const phone = input.phone?.trim() ?? ""
    const nic = normalizeNic(input.nic)
    const address = input.address?.trim() ?? ""
    const email = input.email?.trim() || null
    const tin = normalizeTin(input.tinNumber)

    if (name.length < 2) return { success: false, error: "Enter the customer's name (at least 2 letters)." }
    if (name.length > 120) return { success: false, error: "The name is too long." }
    if (!nic) return { success: false, error: "Enter the NIC or passport number." }
    if (nic.length > 64) return { success: false, error: "The NIC / passport number is too long." }
    if (phone.length < 7 || phone.length > 32) return { success: false, error: "Enter a valid phone number." }
    if (address.length < 5) return { success: false, error: "Enter the address: the RMV registration needs it." }
    if (address.length > 500) return { success: false, error: "The address is too long." }
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { success: false, error: "Enter a valid email address, or leave it blank." }
    if (tin && !/^[A-Z0-9-]{5,20}$/.test(tin)) return { success: false, error: "TIN must be 5 to 20 letters, numbers or dashes." }

    const found = async () => {
      const clash = await findNicConflict(prisma, organizationId, nic)
      return clash ? prisma.customer.findUnique({ where: { id: clash.id }, select: POS_CUSTOMER_SELECT }) : null
    }
    const duplicate = await found()
    if (duplicate) return { success: false, error: "Customer already exists.", existing: duplicate }

    try {
      const customer = await prisma.customer.create({
        data: { organizationId, name, phone, nic, address, email, tinNumber: tin, category: CustomerCategory.CRM, customerType: CustomerType.CRM },
        select: POS_CUSTOMER_SELECT,
      })
      revalidatePath("/dashboard/customers")
      return { success: true, customer }
    } catch (error) {
      // Two cashiers saving the same NIC at once: the database constraint decides, the loser gets the winner back.
      if (isNicUniqueViolation(error)) {
        const winner = await found()
        return { success: false, error: "Customer already exists.", ...(winner ? { existing: winner } : {}) }
      }
      throw error
    }
  } catch (error) {
    console.error("createCustomerForPos error:", error)
    return { success: false, error: error instanceof Error ? error.message : "Could not create the customer." }
  }
}
