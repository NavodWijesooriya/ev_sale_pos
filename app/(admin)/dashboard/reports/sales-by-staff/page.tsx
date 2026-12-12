import { redirect } from "next/navigation"
import { getSalesByStaff } from "@/app/actions/sales-reports"
import { SalesByStaffView } from "@/components/reports/sales-by-staff-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Sales by staff | Ev Sale Pos" }

export default async function ReportPageRoute({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/sales-by-staff")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const p = await searchParams
  const report = await getSalesByStaff({ from: p.from, to: p.to, branchId: p.branch })
  return <SalesByStaffView report={report} />
}
