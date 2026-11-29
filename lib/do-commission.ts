/**
 * What happens to commissions when a Delivery Order changes the finance amount of a sale (see lib/do-split.ts).
 *
 * The finance amount that commissions follow is the sale's EFFECTIVE finance amount: the amount the finance company owes.
 * That is the DO amount whenever the DO is lower than (or equal to) the amount the sale was made with. A HIGHER DO does not
 * change the sale split, so it does not change commissions either.
 *
 * Dealership finance commission (owner only):
 *   - basis "% of Finance Amount"  -> recalculated as effective finance amount x rate
 *   - basis "% of Vehicle Total" / "Fixed" -> never changed
 *   - manually overridden amount   -> not changed; a warning with a "Recalculate from DO amount" button (owner)
 *   - already settled / received   -> not changed; a warning only
 * Staff finance commission:
 *   - PERCENT (of the finance amount) -> recalculated, unless its payroll month is closed (then a warning only)
 *   - FIXED -> not changed
 * Insurance commission is a fixed amount per insurance type, not based on the finance amount, so it never changes.
 *
 * Pure: shared by the server and the dialog preview.
 */

export type DealerCommissionDecision =
  | { action: "NO_CHANGE"; reason: "BASIS" | "SAME" | "NOT_FINANCE"; current: number }
  | { action: "RECALCULATE"; current: number; next: number }
  | { action: "WARN_OVERRIDDEN"; current: number; next: number }
  | { action: "WARN_SETTLED"; current: number; next: number }

export interface DealerCommissionInput {
  basis: string | null
  /** Percentage rate (for the "% of Finance Amount" basis). */
  rate: number
  /** The amount stored on the sale. */
  currentAmount: number
  /** Finance amounts the stored commission may have been worked out from (the original and the current effective one). */
  financeAmountsInUse: number[]
  /** The effective finance amount after the change (what the commission should follow). */
  newFinanceAmount: number
  /** The finance commission has already been received / settled. */
  settled: boolean
}

export const percentOf = (base: number, rate: number) => Math.round((base * rate) / 100)

/** True when the stored amount is not what the rate gives for any finance amount in use (someone typed it in). */
export function isManuallyOverridden(input: Pick<DealerCommissionInput, "rate" | "currentAmount" | "financeAmountsInUse">): boolean {
  return !input.financeAmountsInUse.some((amount) => Math.abs(percentOf(amount, input.rate) - input.currentAmount) <= 1)
}

export function decideDealerCommission(input: DealerCommissionInput): DealerCommissionDecision {
  if (input.basis !== "FINANCE_AMOUNT") return { action: "NO_CHANGE", reason: "BASIS", current: input.currentAmount }
  const next = percentOf(input.newFinanceAmount, input.rate)
  if (Math.abs(next - input.currentAmount) <= 0.5) return { action: "NO_CHANGE", reason: "SAME", current: input.currentAmount }
  if (input.settled) return { action: "WARN_SETTLED", current: input.currentAmount, next }
  if (isManuallyOverridden(input)) return { action: "WARN_OVERRIDDEN", current: input.currentAmount, next }
  return { action: "RECALCULATE", current: input.currentAmount, next }
}

export type StaffCommissionDecision =
  | { action: "NO_CHANGE"; reason: "FIXED" | "SAME" | "NONE"; current: number }
  | { action: "RECALCULATE"; current: number; next: number }
  | { action: "WARN_PAYROLL_CLOSED"; current: number; next: number }

export interface StaffCommissionInput {
  /** PERCENT or FIXED, as the staff member's rate was when the commission was earned. */
  type: string | null
  value: number
  current: number
  newFinanceAmount: number
  payrollMonthClosed: boolean
  /** The staff commission row exists and is active (not voided). */
  active: boolean
}

export function decideStaffCommission(input: StaffCommissionInput): StaffCommissionDecision {
  if (!input.active) return { action: "NO_CHANGE", reason: "NONE", current: input.current }
  if (input.type !== "PERCENT") return { action: "NO_CHANGE", reason: "FIXED", current: input.current }
  const next = Math.round(((input.newFinanceAmount * input.value) / 100 + Number.EPSILON) * 100) / 100
  if (Math.abs(next - input.current) < 0.005) return { action: "NO_CHANGE", reason: "SAME", current: input.current }
  if (input.payrollMonthClosed) return { action: "WARN_PAYROLL_CLOSED", current: input.current, next }
  return { action: "RECALCULATE", current: input.current, next }
}
