import { redirect } from "next/navigation"
import { getPartsUsed } from "@/app/actions/sales-reports"
import { PartsUsedView } from "@/components/reports/parts-used-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Parts used | Ev Sale Pos" }

export default async function ReportPageRoute({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/parts-used")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const p = await searchParams
  const report = await getPartsUsed({ from: p.from, to: p.to, branchId: p.branch })
  return <PartsUsedView report={report} />
}
