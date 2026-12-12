import { redirect } from "next/navigation"
import { getPartsStockReport } from "@/app/actions/parts-reports"
import { PartsStockReportView } from "@/components/reports/parts-stock-report-view"
import { getAuthSession } from "@/lib/auth"
import { hasAnyPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Parts & Accessories Stock | Ev Sale Pos" }

export default async function PartsStockReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/parts-stock")
  if (!hasAnyPermission(session.user, ["VIEW_REPORTS", "MANAGE_PARTS_STOCK", "MANAGE_PARTS_CATALOGUE"])) redirect("/dashboard")
  const p = await searchParams
  const type = p.type === "SPARE_PART" || p.type === "ACCESSORY" ? p.type : ""
  const report = await getPartsStockReport({ branchId: p.branch, type, modelId: p.model })
  return <PartsStockReportView report={report} type={type} initialView={p.view === "LOW" || p.view === "SLOW" ? p.view : "ALL"} />
}
