import { z } from "zod"
import { optionalTinSchema } from "@/lib/validations/tin"

export const createAdvancePaymentSchema = z.object({
  customerId: z.string().trim().min(1, "Select a customer."),
  nicNumber: z.string().trim().min(1, "Enter the customer's NIC number."),
  tinNumber: optionalTinSchema,
  bikeModel: z.string().trim().min(1, "Enter the bike model.").max(120),
  amount: z.number().finite().positive("Amount must be greater than zero."),
  advanceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid advance date.")
    .refine((value) => {
      const date = new Date(`${value}T00:00:00.000Z`)
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    }, "Select a valid advance date."),
  branchId: z.string().trim().min(1, "Select a showroom."),
  paymentDetails: z.string().trim().max(1000, "Payment details must be 1,000 characters or fewer."),
})

export type CreateAdvancePaymentInput = z.infer<typeof createAdvancePaymentSchema>

export const refundAdvancePaymentSchema = z.object({
  paymentMethod: z.enum(["Cash", "Card", "BankTransfer", "CHEQUE"]),
})

export type RefundAdvancePaymentInput = z.infer<typeof refundAdvancePaymentSchema>

export const changeAdvanceVehicleSchema = z
  .object({
    /** The AVAILABLE bike to move the advance to. Empty with a model id means "no specific bike (model only)". */
    newVehicleId: z.string().trim().optional().or(z.literal("")),
    newVehicleModelId: z.string().trim().optional().or(z.literal("")),
    reason: z.string().trim().min(3, "Enter the reason for changing the bike.").max(500),
  })
  .refine((v) => Boolean(v.newVehicleId) || Boolean(v.newVehicleModelId), {
    message: "Choose a bike, or a bike model.",
    path: ["newVehicleId"],
  })

export type ChangeAdvanceVehicleInput = z.infer<typeof changeAdvanceVehicleSchema>

export const transferAdvancePaymentSchema = z.object({
  targetCustomerId: z.string().trim().min(1, "Select a destination customer."),
  /** Optional: move the advance to another AVAILABLE bike. Empty (and no model) keeps the advance's current bike. */
  targetVehicleId: z.string().trim().optional().or(z.literal("")),
  /** Optional: book a bike model only (no specific bike). Ignored when a bike is chosen. */
  targetVehicleModelId: z.string().trim().optional().or(z.literal("")),
  transferNote: z.string().trim().max(1000).optional().or(z.literal("")),
  /** Part of the advance to move; leave out to transfer the whole remaining balance. */
  transferAmount: z.number().finite().positive("Enter an amount above zero.").optional(),
  /** NIC verification: the advance holder's FULL NIC (spaces and case ignored); required for a transfer. */
  sourceNic: z.string().trim().max(64).optional().or(z.literal("")),
  /** Not checked any more: the receiver is chosen by id. Kept optional so older clients still validate. */
  targetNic: z.string().trim().max(64).optional().or(z.literal("")),
})

export type TransferAdvancePaymentInput = z.infer<typeof transferAdvancePaymentSchema>
