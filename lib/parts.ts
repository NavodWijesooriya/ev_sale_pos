/**
 * Spare parts & accessories (pure: shared by the server and the UI).
 *
 * One code base serves two separate sections. A section is picked with a URL "kind" (spare-parts | accessories) that maps
 * to the stored PartItemType (SPARE_PART | ACCESSORY).
 */

export type PartItemTypeKey = "SPARE_PART" | "ACCESSORY"
export type PartKind = "spare-parts" | "accessories"
export type PartsMarginRuleKey = "DISCOUNT_OFF_LIST" | "MARKUP_ON_COST" | "SUPPLIER_COMMISSION"
export type PartsCommissionBasisKey = "SOLD" | "PURCHASED"

/** Rules the UI offers. DISCOUNT_OFF_LIST is legacy: it is only read from old rows. */
export const SELECTABLE_MARGIN_RULES: PartsMarginRuleKey[] = ["SUPPLIER_COMMISSION", "MARKUP_ON_COST"]

export const COMMISSION_BASIS_LABELS: Record<PartsCommissionBasisKey, string> = { SOLD: "Parts sold", PURCHASED: "Parts purchased (GRN)" }
export type SupplierKindKey = "BIKES" | "PARTS" | "BOTH"

export const PART_KINDS: Record<PartKind, { type: PartItemTypeKey; title: string; singular: string; prefix: string }> = {
  "spare-parts": { type: "SPARE_PART", title: "Spare Parts", singular: "spare part", prefix: "SP" },
  accessories: { type: "ACCESSORY", title: "Accessories", singular: "accessory", prefix: "AC" },
}

export function kindOf(value: string | undefined | null): PartKind | null {
  return value === "spare-parts" || value === "accessories" ? value : null
}

export function kindOfType(type: PartItemTypeKey): PartKind {
  return type === "SPARE_PART" ? "spare-parts" : "accessories"
}

export const PART_TYPE_LABELS: Record<PartItemTypeKey, string> = { SPARE_PART: "Spare part", ACCESSORY: "Accessory" }

export const SUPPLIER_KIND_LABELS: Record<SupplierKindKey, string> = { BIKES: "Bikes", PARTS: "Parts", BOTH: "Bikes + parts" }

export const MARGIN_RULE_LABELS: Record<PartsMarginRuleKey, string> = {
  SUPPLIER_COMMISSION: "Supplier commission (cost = selling = list price)",
  MARKUP_ON_COST: "Markup on cost",
  DISCOUNT_OFF_LIST: "Discount off list price (old)",
}

export const PARTS_PAY_METHODS = ["Cash", "BankTransfer", "CHEQUE"] as const

export const MOVEMENT_LABELS: Record<string, string> = {
  GRN_IN: "GRN in",
  GRN_VOID: "GRN voided",
  SALE_OUT: "Sale out",
  SERVICE_USE: "Service use",
  SERVICE_RETURN: "Service return",
  ADJUSTMENT: "Adjustment",
  TRANSFER_OUT: "Transfer out",
  TRANSFER_IN: "Transfer in",
  SALE_CANCEL: "Sale cancelled",
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const EPSILON = 0.005

export interface MarginSetting {
  rule: PartsMarginRuleKey
  /** SUPPLIER_COMMISSION: the commission %; MARKUP_ON_COST: the markup %. */
  percent: number
}

export interface OrgPartsDefaults extends MarginSetting {
  creditDays: number
  basis: PartsCommissionBasisKey
}

/** The rule that applies to a supplier: its own values, else the organization defaults. */
export function effectiveMargin(
  supplier: { partsMarginRule: PartsMarginRuleKey | null; partsMarginPercent: number | null; creditDays: number | null; partsCommissionBasis?: PartsCommissionBasisKey | null },
  defaults: OrgPartsDefaults,
): OrgPartsDefaults {
  return {
    rule: supplier.partsMarginRule ?? defaults.rule,
    percent: supplier.partsMarginPercent ?? defaults.percent,
    creditDays: supplier.creditDays ?? defaults.creditDays,
    basis: supplier.partsCommissionBasis ?? defaults.basis,
  }
}

/** Commission % and basis snapshotted on a GRN line (null when the supplier is not on the commission rule). */
export function commissionOf(margin: MarginSetting | null, basis: PartsCommissionBasisKey): { percent: number; basis: PartsCommissionBasisKey } | null {
  return margin?.rule === "SUPPLIER_COMMISSION" ? { percent: margin.percent, basis } : null
}

export interface LinePricingInput {
  /** null = outside vendor (no margin rule). */
  margin: MarginSetting | null
  listPrice?: number | null
  unitCost?: number | null
  /** The item's current selling price (pre-fills the selling price of a vendor purchase). */
  currentPrice: number
  /** Outside vendor: the selling price typed on the line (falls back to the current price). */
  sellingPrice?: number | null
}

export interface LinePricing {
  listPrice: number | null
  unitCost: number
  suggestedSelling: number
}

/**
 * Supplier on SUPPLIER_COMMISSION: the dealership pays the full list price and sells at it, so unit cost = selling price =
 * list price (the income is the commission the supplier pays later).
 * Supplier on MARKUP_ON_COST: the cost is typed, selling price = cost x (1 + markup%).
 * Supplier on the old DISCOUNT_OFF_LIST: unit cost = list x (1 - margin%), selling price = list (only so old rows still price).
 * Outside vendor: the cost AND the selling price are typed (the selling price starts at the item's current price).
 */
export function priceLine(input: LinePricingInput): LinePricing {
  const { margin } = input
  if (margin?.rule === "SUPPLIER_COMMISSION") {
    const list = input.listPrice ?? NaN
    if (!Number.isFinite(list) || list <= 0) throw new Error("Enter the list price.")
    return { listPrice: round2(list), unitCost: round2(list), suggestedSelling: round2(list) }
  }
  if (margin?.rule === "DISCOUNT_OFF_LIST") {
    const list = input.listPrice ?? NaN
    if (!Number.isFinite(list) || list <= 0) throw new Error("Enter the list price.")
    return { listPrice: round2(list), unitCost: round2(list * (1 - margin.percent / 100)), suggestedSelling: round2(list) }
  }
  const cost = input.unitCost ?? NaN
  if (!Number.isFinite(cost) || cost < 0) throw new Error("Enter the unit cost.")
  const unitCost = round2(cost)
  if (margin?.rule === "MARKUP_ON_COST") {
    return { listPrice: input.listPrice ?? null, unitCost, suggestedSelling: round2(unitCost * (1 + margin.percent / 100)) }
  }
  const selling = input.sellingPrice ?? input.currentPrice
  if (!Number.isFinite(selling) || selling < 0) throw new Error("Enter the selling price.")
  return { listPrice: input.listPrice ?? null, unitCost, suggestedSelling: round2(selling) }
}

/** Weighted average cost after receiving `qty` more at `cost` on top of `onHand` at `avg`. */
export function weightedAverage(onHand: number, avg: number, qty: number, cost: number): number {
  const total = onHand + qty
  if (total <= 0) return round2(cost)
  return round2((Math.max(onHand, 0) * avg + qty * cost) / total)
}

export type PayableStatus = "UNPAID" | "PARTLY_PAID" | "PAID" | "OVERDUE"

export const PAYABLE_STATUS_LABELS: Record<PayableStatus, string> = {
  UNPAID: "Unpaid",
  PARTLY_PAID: "Partly paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
}

/** `today` and `dueDate` are YYYY-MM-DD. Overdue = something still owed after the due date. */
export function payableStatus(total: number, paid: number, dueDate: string | null, today: string): PayableStatus {
  const balance = round2(total - paid)
  if (balance <= EPSILON) return "PAID"
  if (dueDate && dueDate < today) return "OVERDUE"
  return paid > EPSILON ? "PARTLY_PAID" : "UNPAID"
}

export function addDaysKey(key: string, days: number): string {
  return new Date(new Date(`${key}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10)
}

export const todayKeyColombo = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

/** Suggests the next SKU for a type, e.g. SP-0007, from the SKUs already in use. */
export function suggestSku(type: PartItemTypeKey, existing: readonly string[]): string {
  const prefix = type === "SPARE_PART" ? "SP" : "AC"
  let max = 0
  for (const sku of existing) {
    const m = new RegExp(`^${prefix}-(\\d+)$`, "i").exec(sku)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`
}

export const CSV_COLUMNS = ["SKU", "Name", "Category", "Brand", "Part number", "Compatible models", "Unit", "List price", "Selling price", "Reorder level", "Active"] as const

/** Units offered in the item dialog. Anything else is typed in with "Other…". */
export const PART_UNITS = ["pcs", "set", "pair", "litre", "metre", "kg"] as const

/**
 * Fit of a part for a bike model, used to order the parts picker on a bike sale:
 * 0 = made for that model, 1 = universal (no models chosen and no old free-text note), 2 = other.
 */
export function partFitRank(item: { compatibleModelIds: string[]; legacyCompatibleModels?: string | null }, modelId: string | null | undefined): 0 | 1 | 2 {
  if (modelId && item.compatibleModelIds.includes(modelId)) return 0
  if (item.compatibleModelIds.length === 0 && !item.legacyCompatibleModels) return 1
  return 2
}

/** Model filter on the items / stock lists: parts that fit the model, plus universal ones. */
export function partFitsModel(item: { compatibleModelIds: string[]; legacyCompatibleModels?: string | null }, modelId: string): boolean {
  return partFitRank(item, modelId) < 2
}
