import type { Prisma } from "@prisma/client"
import { recordAudit } from "@/lib/audit"
import {
  decideDealerCommission,
  decideStaffCommission,
  type DealerCommissionDecision,
  type StaffCommissionDecision,
} from "@/lib/do-commission"
import { prisma } from "@/lib/prisma"

type Client = Prisma.TransactionClient | typeof prisma

const money = (n: number) => `Rs. ${new Intl.NumberFormat("en-LK").format(n)}`

/** The sale fields the commission rules read (all are plain columns of Sale). */
export interface CommissionSaleFacts {
  id: string
  organizationId: string
  branchId: string
  invoiceNumber: string
  paymentType: string | null
  saleDate: Date
  commissionBasis: string | null
  commissionRate: number
  commissionAmount: number
  financeCommission: number | null
  /** The finance amount before this change, and the one the sale was originally made with. */
  currentFinanceAmount: number
  originalFinanceAmount: number
}

export interface CommissionImpact {
  dealer: DealerCommissionDecision
  staff: (StaffCommissionDecision & { staffName: string; staffCommissionId: string | null }) | null
  settled: boolean
}

/**
 * Staff payroll months are never closed in this app (a month is always calculated live), so a staff commission is always
 * recalculated. This is the single place to change if payroll months can be closed later.
 */
export async function isPayrollMonthClosed(_client: Client, _organizationId: string, _saleDate: Date): Promise<boolean> {
  return false
}

/** The finance commission amount stored on a sale: the explicit amount, else the stored finance commission. */
function storedDealerAmount(sale: Pick<CommissionSaleFacts, "commissionAmount" | "financeCommission">) {
  return sale.commissionAmount > 0 ? sale.commissionAmount : (sale.financeCommission ?? 0)
}

/** What a change of the sale's finance amount to `newFinanceAmount` would do to the commissions (reads only). */
export async function evaluateCommissionImpact(client: Client, sale: CommissionSaleFacts, newFinanceAmount: number): Promise<CommissionImpact | null> {
  if (sale.paymentType !== "FINANCE") return null
  const [settlements, staff] = await Promise.all([
    client.commissionSettlement.findMany({ where: { saleId: sale.id, type: "FINANCE" }, select: { status: true } }),
    client.staffSaleCommission.findFirst({
      where: { saleId: sale.id },
      select: { id: true, status: true, financeCommission: true, financeCommissionType: true, financeCommissionValue: true, user: { select: { name: true } } },
    }),
  ])
  const settled = settlements.some((row) => row.status === "SETTLED")
  const current = storedDealerAmount(sale)

  // No finance commission on this sale (e.g. sold by staff without commission): nothing to follow.
  const dealer: DealerCommissionDecision =
    current <= 0
      ? { action: "NO_CHANGE", reason: "SAME", current }
      : decideDealerCommission({
          basis: sale.commissionBasis,
          rate: sale.commissionRate,
          currentAmount: current,
          financeAmountsInUse: [sale.originalFinanceAmount, sale.currentFinanceAmount],
          newFinanceAmount,
          settled,
        })

  const staffDecision = staff
    ? {
        ...decideStaffCommission({
          type: staff.financeCommissionType,
          value: staff.financeCommissionValue,
          current: staff.financeCommission,
          newFinanceAmount,
          payrollMonthClosed: await isPayrollMonthClosed(client, sale.organizationId, sale.saleDate),
          active: staff.status === "ACTIVE",
        }),
        staffName: staff.user.name,
        staffCommissionId: staff.id,
      }
    : null

  return { dealer, staff: staffDecision, settled }
}

interface Actor {
  id: string
  name: string
  organizationId: string
  branchId?: string | null
}

/**
 * Applies the recalculations that are allowed (dealership finance commission and staff finance commission), writing one audit
 * entry per recalculation (old -> new, reason "DO amount changed"). Warnings are returned as text; nothing else is changed.
 */
export async function applyCommissionFollowsDo(tx: Prisma.TransactionClient, actor: Actor, sale: CommissionSaleFacts, newFinanceAmount: number, reason = "DO amount changed") {
  const impact = await evaluateCommissionImpact(tx, sale, newFinanceAmount)
  const notes: string[] = []
  if (!impact) return { impact, notes }

  if (impact.dealer.action === "RECALCULATE") {
    const { current, next } = impact.dealer
    await tx.sale.update({ where: { id: sale.id }, data: { commissionAmount: next, financeCommission: next } })
    await tx.financeDetail.updateMany({ where: { saleId: sale.id }, data: { dealerCommission: next } })
    // A not-yet-settled settlement row keeps the live amount.
    await tx.commissionSettlement.updateMany({ where: { saleId: sale.id, type: "FINANCE", status: "PENDING" }, data: { amount: next } })
    await recordAudit(tx, actor, {
      action: "DO_COMMISSION_RECALCULATED",
      entityType: "Sale",
      entityId: sale.id,
      branchId: sale.branchId,
      description: `${sale.invoiceNumber}: dealership finance commission ${money(current)} -> ${money(next)} (reason: ${reason}; ${sale.commissionRate}% of the ${money(newFinanceAmount)} finance amount)`,
    })
    notes.push(`Finance commission recalculated: ${money(current)} -> ${money(next)}.`)
  } else if (impact.dealer.action === "WARN_OVERRIDDEN") {
    notes.push(`Finance commission was entered by hand (${money(impact.dealer.current)}), so it was not changed. The owner can recalculate it from the DO amount (${money(impact.dealer.next)}).`)
  } else if (impact.dealer.action === "WARN_SETTLED") {
    notes.push(`Finance commission is already received (${money(impact.dealer.current)}), so it was not changed (it would now be ${money(impact.dealer.next)}).`)
  }

  const staff = impact.staff
  if (staff?.action === "RECALCULATE" && staff.staffCommissionId) {
    await tx.staffSaleCommission.update({
      where: { id: staff.staffCommissionId },
      data: { financeCommission: staff.next, financeAmount: newFinanceAmount },
    })
    await recordAudit(tx, actor, {
      action: "DO_COMMISSION_RECALCULATED",
      entityType: "StaffSaleCommission",
      entityId: staff.staffCommissionId,
      branchId: sale.branchId,
      description: `${sale.invoiceNumber}: staff finance commission of ${staff.staffName} ${money(staff.current)} -> ${money(staff.next)} (reason: ${reason})`,
    })
    notes.push(`Staff finance commission (${staff.staffName}) recalculated: ${money(staff.current)} -> ${money(staff.next)}.`)
  } else if (staff?.action === "WARN_PAYROLL_CLOSED") {
    notes.push(`Staff finance commission (${staff.staffName}) was not changed because its payroll month is closed.`)
  }
  return { impact, notes }
}
