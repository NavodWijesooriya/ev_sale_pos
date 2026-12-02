import { redirect } from "next/navigation"
import { getServiceIncomeReport } from "@/app/actions/parts-reports"
import { ServiceIncomeReportView } from "@/components/reports/service-income-report-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Service Income | Ev Sale Pos" }

export default async function ServiceIncomeReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/service-income")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const p = await searchParams
  const report = await getServiceIncomeReport({ from: p.from, to: p.to, branchId: p.branch })
  return <ServiceIncomeReportView report={report} />
}
