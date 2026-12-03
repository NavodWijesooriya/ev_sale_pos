import { redirect } from "next/navigation"
import { getPartsSalesReport } from "@/app/actions/parts-reports"
import { PartsSalesReportView } from "@/components/reports/parts-sales-report-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Parts & Accessories Sales | Ev Sale Pos" }

export default async function PartsSalesReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/parts-sales")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const p = await searchParams
  const report = await getPartsSalesReport({ from: p.from, to: p.to, branchId: p.branch, type: p.type as "SPARE_PART" | "ACCESSORY" | "" | undefined, category: p.category, itemId: p.item })
  return <PartsSalesReportView report={report} />
}
