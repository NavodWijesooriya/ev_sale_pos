import { z } from "zod"
import { optionalTinSchema } from "@/lib/validations/tin"
import { partLinesSchema } from "@/lib/parts-sale"

export const salePaymentMethods = ["Cash", "Card", "Bank Transfer", "Cheque"] as const

export const salePaymentTypes = ["CASH", "FINANCE"] as const

export const saleWarrantyOptions = [
  "5 Years or 60,000 km (Standard)",
  "8 Years or 80,000 km (Paid Additional Rs. 25,000)",
] as const

export const extendedWarrantyPrice = 25_000

export const commissionBasisOptions = ["FINANCE_AMOUNT", "VEHICLE_PRICE", "FIXED"] as const
export type CommissionBasis = (typeof commissionBasisOptions)[number]

// Saved sale value CUSTOMER_OWN = the customer arranged their own policy (chosen with "Arranged by: Customer").
// The form / input only ever sends NONE, THIRD_PARTY or FULL_DEALER (the cover) plus insuranceArrangedBy.
export const insuranceArrangedByOptions = ["DEALER", "CUSTOMER"] as const
export type InsuranceArrangedBy = (typeof insuranceArrangedByOptions)[number]

export const insuranceTypeOptions = ["NONE", "THIRD_PARTY", "FULL_DEALER"] as const
export type InsuranceTypeOption = (typeof insuranceTypeOptions)[number]

/** Default dealer insurance commission (LKR) for Full Insurance on a cash sale; the owner can change it in settings. */
export const FULL_INSURANCE_COMMISSION = 2_000

/**
 * Insurance commission rule (single source of truth for UI and server):
 * - Full insurance arranged by the dealer earns the insurance company's fixed amount (default Rs. 2,000), on cash AND finance sales
 * - third-party insurance and the customer's own insurance earn none
 */
export function insuranceCommissionFor(
  insuranceType: InsuranceTypeOption,
  arrangedBy: InsuranceArrangedBy,
  fullInsuranceAmount: number = FULL_INSURANCE_COMMISSION,
): number {
  return insuranceType === "FULL_DEALER" && arrangedBy === "DEALER" ? fullInsuranceAmount : 0
}

export const createNewSaleSchema = z.object({
  customerId: z.string().trim().min(1, "Select a customer."),
  vehicleId: z.string().trim().min(1, "Select a vehicle."),
  paymentType: z.enum(salePaymentTypes),
  paymentMethod: z.enum(salePaymentMethods, { error: "Select a payment method." }),
  warrantyOption: z.enum(saleWarrantyOptions, { error: "Select a warranty option." }),
  // Ids of the active free items the customer gets; the server saves their names on the sale.
  freeItemIds: z.array(z.string().trim().min(1)).max(100),
  freeServices: z.number().int().min(0, "Free services cannot be negative.").max(10, "Free services cannot be more than 10."),
  advancePaymentId: z.string().trim().optional().or(z.literal("")),
  financeCompanyId: z.string().trim().optional().or(z.literal("")),
  financeAmount: z.number().min(0).optional().nullable(),
  downPayment: z.number().min(0).optional().nullable(),
  commissionBasis: z.enum(commissionBasisOptions),
  commissionRate: z.number().min(0).optional().nullable(),
  commissionAmount: z.number().min(0).optional().nullable(),
  insuranceType: z.enum(insuranceTypeOptions),
  // Who arranges the insurance. Customer = their own policy: no company, no commission, nothing charged at the POS.
  insuranceArrangedBy: z.enum(insuranceArrangedByOptions).optional(),
  insurancePolicyNo: z.string().trim().max(60, "The policy number is too long.").optional().or(z.literal("")),
  insuranceCompanyId: z.string().trim().optional().or(z.literal("")),
  // Optional office of the chosen finance / insurance company (checked against that company on the server).
  financeOfficeId: z.string().trim().optional().or(z.literal("")),
  insuranceOfficeId: z.string().trim().optional().or(z.literal("")),
  financeCommission: z.number().min(0).optional().nullable(),
  insuranceCommission: z.number().min(0).optional().nullable(),
  commissionRecipientId: z.string().trim().optional().or(z.literal("")),
  // Policy premium of a Full insurance, entered by staff and paid by the customer. Third-party uses the owner setting.
  insurancePremium: z.number().min(0).optional().nullable(),
  // Optional customer TIN; when blank, the TIN of the advance being used (if any) is carried in.
  tinNumber: optionalTinSchema,
  // Spare parts & accessories sold on the same invoice (the server re-reads every item and price rule).
  partLines: partLinesSchema.optional(),
})

export type CreateNewSaleInput = z.infer<typeof createNewSaleSchema>

/** Defaults for the customer-paid sale charges (insurance is paid straight to the insurer, so it is not a sale charge); the owner can change them under Settings > Sale Charges. */
export const DEFAULT_RMV_CHARGE_FINANCE = 14_300
export const DEFAULT_RMV_CHARGE_CASH = 10_300

export interface SaleChargeSettings {
  rmvChargeFinance: number
  rmvChargeCash: number
}

/** RMV charge for a payment type. Finance sales and cash sales have different amounts. */
export function rmvChargeFor(settings: SaleChargeSettings, isFinance: boolean): number {
  return isFinance ? settings.rmvChargeFinance : settings.rmvChargeCash
}
