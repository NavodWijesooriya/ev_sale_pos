/**
 * Selling spare parts & accessories (pure: shared by the server, the POS screen and the invoice).
 */
import { z } from "zod"
import type { PartItemTypeKey } from "@/lib/parts"

export const WALK_IN_CUSTOMER = "Walk-in customer"

export const PARTS_SALE_PAYMENT_METHODS = ["Cash", "Card", "Bank Transfer"] as const

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** One line the cashier adds: the server re-reads the item, so only the id, quantity and money the cashier chose are trusted. */
export const partLineSchema = z.object({
  itemId: z.string().trim().min(1, "Select an item on every line."),
  quantity: z.number({ error: "Enter the quantity." }).int("Quantity must be a whole number.").positive("Quantity must be greater than zero.").max(100_000),
  unitPrice: z.number({ error: "Enter the unit price." }).finite().min(0, "Unit price cannot be negative.").max(1_000_000_000),
  discount: z.number().finite().min(0, "Discount cannot be negative.").max(1_000_000_000),
})

export type PartLineInput = z.input<typeof partLineSchema>

export const partLinesSchema = z.array(partLineSchema).max(100, "Too many items on one sale.")

export const createPartsSaleSchema = z.object({
  customerId: z.string().trim().optional().or(z.literal("")),
  branchId: z.string().trim().optional().or(z.literal("")),
  paymentMethod: z.enum(PARTS_SALE_PAYMENT_METHODS, { error: "Select a payment method." }),
  note: z.string().trim().max(300).optional().or(z.literal("")),
  lines: partLinesSchema.min(1, "Add at least one item."),
})

export type CreatePartsSaleInput = z.input<typeof createPartsSaleSchema>

export function lineTotalOf(quantity: number, unitPrice: number, discount: number): number {
  return round2(quantity * unitPrice - discount)
}

/** The price one unit really sold for after the line discount. */
export function netUnitPrice(quantity: number, unitPrice: number, discount: number): number {
  return quantity > 0 ? (quantity * unitPrice - discount) / quantity : 0
}

/** A line sold for less than the item's selling price (price lowered or a discount taken). */
export function isDiscountedLine(quantity: number, unitPrice: number, discount: number, listPrice: number): boolean {
  return discount > 0.004 || unitPrice < listPrice - 0.004 || quantity < 0
}

export const PART_LINE_NET_TOLERANCE = 0.005

export interface PosPartItem {
  id: string
  sku: string
  name: string
  type: PartItemTypeKey
  categoryName: string | null
  brand: string | null
  /** Bike models the part fits (empty = universal) and the old free-text note, for ordering by fit. */
  compatibleModelIds: string[]
  legacyCompatibleModels: string | null
  unit: string
  price: number
  /** Stock at each branch (branchId -> quantity). */
  stock: Record<string, number>
  /** Average cost: only sent to people who may sell below cost. */
  cost: number | null
}

/** Row of a printed invoice / receipt. */
export interface PartInvoiceLine {
  id: string
  sku: string
  itemName: string
  itemType: PartItemTypeKey
  quantity: number
  unitPrice: number
  discount: number
  lineTotal: number
}
