"use server"

/**
 * Commission follows the finance amount a Delivery Order sets (rules in lib/do-commission.ts). Everything here is OWNER ONLY:
 * commissions are dealership income and staff pay.
 */

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { getAuthSession } from "@/lib/auth"
import { requireOwner } from "@/lib/authorize"
import { planDoSplit } from "@/lib/do-split"
import { evaluateCommissionImpact, type CommissionSaleFacts } from "@/lib/do-commission-server"
import { isOwner } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

const money = (n: number) => `Rs. ${new Intl.NumberFormat("en-LK").format(n)}`

const SALE_SELECT = {
  id: true,
  organizationId: true,
  branchId: true,
  invoiceNumber: true,
  paymentType: true,
  saleDate: true,
  commissionBasis: true,
  commissionRate: true,
  commissionAmount: true,
  financeCommission: true,
  financeCommissionManual: true,
  financeAmount: true,
  originalFinanceAmount: true,
} as const

type SaleRow = {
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
  financeCommissionManual: boolean
  financeAmount: number
  originalFinanceAmount: number | null
}

function factsOf(sale: SaleRow): CommissionSaleFacts {
  return {
    id: sale.id,
    organizationId: sale.organizationId,
    branchId: sale.branchId,
    invoiceNumber: sale.invoiceNumber,
    paymentType: sale.paymentType,
    saleDate: sale.saleDate,
    commissionBasis: sale.commissionBasis,
    commissionRate: sale.commissionRate,
    commissionAmount: sale.commissionAmount,
    financeCommission: sale.financeCommission,
    financeCommissionManual: sale.financeCommissionManual,
  }
}

export interface CommissionPreviewLine {
  /** What will happen: recalculated, unchanged, or a warning. */
  tone: "change" | "same" | "warning"
  text: string
}

/**
 * Owner only: what saving a DO with this amount would do to the commissions, so the owner sees it before saving.
 * Returns null lines for everyone else (commission figures are never shown to staff).
 */
export async function previewDoCommission(input: { saleId: string; doAmount: number }): Promise<{ lines: CommissionPreviewLine[] | null }> {
  try {
    const session = await getAuthSession()
    const user = session?.user
    if (!user?.organizationId || !isOwner(user) || !Number.isFinite(input.doAmount) || input.doAmount < 0) return { lines: null }
    const sale = await prisma.sale.findFirst({
      where: { id: input.saleId, organizationId: user.organizationId, paymentType: "FINANCE" },
      select: SALE_SELECT,
    })
    if (!sale) return { lines: null }

    const plan = planDoSplit(sale.originalFinanceAmount ?? sale.financeAmount, input.doAmount)
    const impact = await evaluateCommissionImpact(prisma, factsOf(sale), plan.financeAmount)
    if (!impact) return { lines: null }

    const lines: CommissionPreviewLine[] = []
    const d = impact.dealer
    if (d.action === "RECALCULATE") {
      lines.push({ tone: "change", text: `Finance commission will be recalculated: ${money(d.current)} -> ${money(d.next)} (${sale.commissionRate}% of ${money(plan.financeAmount)}).` })
    } else if (d.action === "WARN_OVERRIDDEN") {
      lines.push({ tone: "warning", text: `Finance commission (${money(d.current)}) was entered by hand, so it will NOT change. You can recalculate it from the DO amount (${money(d.next)}) on the sale page.` })
    } else if (d.action === "WARN_SETTLED") {
      lines.push({ tone: "warning", text: `Finance commission (${money(d.current)}) is already received, so it will NOT change (it would be ${money(d.next)}).` })
    } else if (d.current > 0) {
      lines.push({
        tone: "same",
        text: d.reason === "BASIS" ? `Finance commission stays ${money(d.current)}: its basis is not "% of Finance Amount".` : `Finance commission stays ${money(d.current)}.`,
      })
    }
    const s = impact.staff
    if (s?.action === "RECALCULATE") {
      lines.push({ tone: "change", text: `Staff finance commission (${s.staffName}) will be recalculated: ${money(s.current)} -> ${money(s.next)}.` })
    } else if (s?.action === "WARN_PAYROLL_CLOSED") {
      lines.push({ tone: "warning", text: `Staff finance commission (${s.staffName}) will NOT change: its payroll month is closed.` })
    } else if (s && s.action === "NO_CHANGE" && s.reason === "FIXED") {
      lines.push({ tone: "same", text: `Staff finance commission (${s.staffName}) stays ${money(s.current)}: it is a fixed amount.` })
    }
    return { lines }
  } catch (error) {
    console.error("previewDoCommission error:", error)
    return { lines: null }
  }
}

export interface CommissionSyncWarning {
  saleId: string
  kind: "OVERRIDDEN" | "SETTLED"
  stored: number
  expected: number
  invoiceNumber: string
}

/**
 * Owner only: after a lower DO, the stored finance commission can differ from what the sale's rate gives on the new finance
 * amount because it was entered by hand (button to recalculate) or is already received (warning only).
 */
export async function getCommissionSyncWarning(saleId: string): Promise<CommissionSyncWarning | null> {
  try {
    const session = await getAuthSession()
    const user = session?.user
    if (!user?.organizationId || !isOwner(user)) return null
    const sale = await prisma.sale.findFirst({ where: { id: saleId, organizationId: user.organizationId, paymentType: "FINANCE" }, select: SALE_SELECT })
    // Only relevant once a lower DO has changed the finance amount.
    if (!sale || sale.originalFinanceAmount === null) return null
    const impact = await evaluateCommissionImpact(prisma, factsOf(sale), sale.financeAmount)
    const d = impact?.dealer
    if (d?.action === "WARN_OVERRIDDEN") return { saleId: sale.id, kind: "OVERRIDDEN", stored: d.current, expected: d.next, invoiceNumber: sale.invoiceNumber }
    if (d?.action === "WARN_SETTLED") return { saleId: sale.id, kind: "SETTLED", stored: d.current, expected: d.next, invoiceNumber: sale.invoiceNumber }
    return null
  } catch (error) {
    console.error("getCommissionSyncWarning error:", error)
    return null
  }
}

/** Owner only: recalculates a hand-entered finance commission from the DO amount. Never touches a commission already received. */
export async function recalculateCommissionFromDo(input: { saleId: string }): Promise<{ success: true; message: string } | { success: false; error: string }> {
  try {
    const owner = await requireOwner()
    const saleId = z.string().trim().min(1).parse(input.saleId)
    const message = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({ where: { id: saleId, organizationId: owner.organizationId, paymentType: "FINANCE" }, select: SALE_SELECT })
      if (!sale) throw new Error("Finance sale not found.")
      if (sale.originalFinanceAmount === null) throw new Error("This sale's finance amount was not changed by a Delivery Order.")
      const impact = await evaluateCommissionImpact(tx, factsOf(sale), sale.financeAmount)
      const d = impact?.dealer
      if (d?.action === "WARN_SETTLED") throw new Error("The finance commission is already received, so it cannot be recalculated.")
      if (d?.action !== "WARN_OVERRIDDEN") throw new Error("The finance commission already matches the DO amount.")
      // Recalculated from the basis again, so it is no longer a hand-entered amount.
      await tx.sale.update({ where: { id: sale.id }, data: { commissionAmount: d.next, financeCommission: d.next, financeCommissionManual: false } })
      await tx.financeDetail.updateMany({ where: { saleId: sale.id }, data: { dealerCommission: d.next } })
      await tx.commissionSettlement.updateMany({ where: { saleId: sale.id, type: "FINANCE", status: "PENDING" }, data: { amount: d.next } })
      await recordAudit(tx, { id: owner.id, name: owner.name, organizationId: owner.organizationId, branchId: owner.branchId }, {
        action: "DO_COMMISSION_RECALCULATED",
        entityType: "Sale",
        entityId: sale.id,
        branchId: sale.branchId,
        description: `${sale.invoiceNumber}: dealership finance commission ${money(d.current)} -> ${money(d.next)} (reason: DO amount changed; owner recalculated a hand-entered amount, ${sale.commissionRate}% of ${money(sale.financeAmount)})`,
      })
      return `Finance commission recalculated: ${money(d.current)} -> ${money(d.next)}.`
    })
    for (const path of [`/dashboard/sales/${saleId}`, "/dashboard/finance/commissions", "/dashboard/settings/payroll"]) revalidatePath(path)
    return { success: true, message }
  } catch (error) {
    console.error("recalculateCommissionFromDo error:", error)
    return { success: false, error: error instanceof Error ? error.message : "Could not recalculate the commission." }
  }
}
