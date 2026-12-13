"use server"

import { requirePermission } from "@/lib/authorize"
import { branchFilter } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

export interface FreeServicesReport {
  issued: number
  used: number
  remaining: number
  bikes: number
  expiring30Bikes: number
  expiring30Remaining: number
  byBranch: Array<{ name: string; bikes: number; issued: number; used: number; remaining: number }>
  byModel: Array<{ name: string; bikes: number; issued: number; used: number; remaining: number }>
  expiring: Array<{ vehicleId: string; chassisNumber: string; model: string; customer: string; branch: string; remaining: number; expiresAt: string }>
}

/** Free services issued, used, remaining and expiring in the next 30 days (live entitlements only). */
export async function getFreeServicesReport(): Promise<FreeServicesReport> {
  const user = await requirePermission("VIEW_REPORTS")
  const rows = await prisma.freeServiceEntitlement.findMany({
    where: { organizationId: user.organizationId, status: "ACTIVE", ...branchFilter(user) },
    select: {
      total: true,
      used: true,
      expiresAt: true,
      vehicleId: true,
      branchId: true,
      vehicle: { select: { chassisNumber: true, vehicleModel: { select: { brand: true, modelName: true } } } },
      customer: { select: { name: true } },
    },
  })
  const branches = await prisma.branch.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true } })
  const branchName = new Map(branches.map((b) => [b.id, b.name]))
  const now = Date.now()
  const in30 = now + 30 * 24 * 60 * 60 * 1000

  const report: FreeServicesReport = { issued: 0, used: 0, remaining: 0, bikes: rows.length, expiring30Bikes: 0, expiring30Remaining: 0, byBranch: [], byModel: [], expiring: [] }
  const byBranch = new Map<string, FreeServicesReport["byBranch"][number]>()
  const byModel = new Map<string, FreeServicesReport["byModel"][number]>()
  const add = (map: Map<string, FreeServicesReport["byBranch"][number]>, name: string, total: number, used: number, remaining: number) => {
    const g = map.get(name) ?? { name, bikes: 0, issued: 0, used: 0, remaining: 0 }
    g.bikes += 1
    g.issued += total
    g.used += used
    g.remaining += remaining
    map.set(name, g)
  }
  for (const r of rows) {
    const expired = r.expiresAt ? r.expiresAt.getTime() < now : false
    // Expired balances are not "remaining": they can no longer be used.
    const remaining = expired ? 0 : Math.max(0, r.total - r.used)
    report.issued += r.total
    report.used += r.used
    report.remaining += remaining
    add(byBranch, r.branchId ? (branchName.get(r.branchId) ?? "Unknown branch") : "Unknown branch", r.total, r.used, remaining)
    const model = `${r.vehicle.vehicleModel.brand} ${r.vehicle.vehicleModel.modelName}`
    add(byModel, model, r.total, r.used, remaining)
    if (r.expiresAt && !expired && r.expiresAt.getTime() <= in30 && remaining > 0) {
      report.expiring30Bikes += 1
      report.expiring30Remaining += remaining
      report.expiring.push({
        vehicleId: r.vehicleId,
        chassisNumber: r.vehicle.chassisNumber,
        model,
        customer: r.customer.name,
        branch: r.branchId ? (branchName.get(r.branchId) ?? "—") : "—",
        remaining,
        expiresAt: r.expiresAt.toISOString(),
      })
    }
  }
  report.byBranch = [...byBranch.values()].sort((a, b) => a.name.localeCompare(b.name))
  report.byModel = [...byModel.values()].sort((a, b) => a.name.localeCompare(b.name))
  report.expiring.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
  return report
}
