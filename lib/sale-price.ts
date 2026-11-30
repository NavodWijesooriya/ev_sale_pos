/**
 * The selling price of a bike in POS.
 *
 * Bikes are sold at the SUPPLIER's price, so the price defaults to what THAT bike was received at on its GRN (the GRN line's
 * unit cost), not to today's catalogue price: the model price can change after the bike was received. A bike without a
 * GRN price (old stock) falls back to the model price.
 */

export interface BikePrice {
  /** What POS charges for the bike. */
  price: number
  source: "GRN" | "MODEL"
  /** The GRN unit cost the bike was received at (null when it has none). */
  grnUnitCost: number | null
  /** The current catalogue price of the model. */
  modelPrice: number
}

export function bikeSalePrice(vehicle: { grnItems?: Array<{ unitPrice: number }> | null }, modelPrice: number): BikePrice {
  const grn = vehicle.grnItems?.find((item) => Number.isFinite(item.unitPrice) && item.unitPrice > 0)?.unitPrice ?? null
  return grn !== null ? { price: grn, source: "GRN", grnUnitCost: grn, modelPrice } : { price: modelPrice, source: "MODEL", grnUnitCost: null, modelPrice }
}
