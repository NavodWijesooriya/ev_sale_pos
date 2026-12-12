import { redirect } from "next/navigation"
import { getSalesOverview } from "@/app/actions/sales-reports"
import { SalesOverviewView } from "@/components/reports/sales-overview-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Sales overview | Ev Sale Pos" }

export default async function ReportPageRoute({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/sales-overview")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const p = await searchParams
  const report = await getSalesOverview({ from: p.from, to: p.to, branchId: p.branch })
  return <SalesOverviewView report={report} />
}
