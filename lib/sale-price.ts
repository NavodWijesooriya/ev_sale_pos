/**
 * The selling price of a bike in POS.
 *
 * Bikes are sold at the SUPPLIER's price, and the bike's payable unit price is the single source of it: the GRN sets it when the
 * bike is received, and Supplier Payments edits update it. So POS charges that price, not today's catalogue price. A bike
 * without a payable price (old stock, or a price not set) falls back to the model price.
 */

export interface BikePrice {
  /** What POS charges for the bike. */
  price: number
  source: "SUPPLIER" | "MODEL"
  /** The bike's payable unit price (null when it has none). */
  supplierUnitPrice: number | null
  /** The current catalogue price of the model. */
  modelPrice: number
}

export function bikeSalePrice(vehicle: { supplierPayable?: { unitPrice: number } | null }, modelPrice: number): BikePrice {
  const unit = vehicle.supplierPayable?.unitPrice
  const supplier = typeof unit === "number" && Number.isFinite(unit) && unit > 0 ? unit : null
  return supplier !== null
    ? { price: supplier, source: "SUPPLIER", supplierUnitPrice: supplier, modelPrice }
    : { price: modelPrice, source: "MODEL", supplierUnitPrice: null, modelPrice }
}
