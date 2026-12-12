import { prisma } from "@/lib/prisma"
import { isBranchRestricted, type PermissionSubject } from "@/lib/permissions"

/**
 * Branch scoping shared by the Reports hub pages: a branch-restricted user is always pinned to their own branch,
 * everyone else may pick one (an unknown id falls back to "all branches").
 */
export async function reportBranchScope(user: PermissionSubject & { organizationId: string }, requested?: string) {
  const restricted = isBranchRestricted(user)
  const branches = await prisma.branch.findMany({
    where: { organizationId: user.organizationId, ...(restricted ? { id: user.branchId as string } : {}) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  })
  const branchId = restricted ? (user.branchId as string) : branches.some((b) => b.id === requested) ? (requested as string) : ""
  return { branches, branchId }
}

/** Turnover of one sale: invoiced + advance already paid, without the RMV charge and insurance collected for others. */
export function saleTurnover(sale: {
  totalAmount: number
  advanceDeducted: number | null
  rmvCharge: number | null
  thirdPartyInsurance: number | null
  insurancePremium: number | null
}): number {
  return sale.totalAmount + (sale.advanceDeducted || 0) - (sale.rmvCharge || 0) - (sale.thirdPartyInsurance || 0) - (sale.insurancePremium || 0)
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
