import { redirect } from "next/navigation"
import { getStockAging } from "@/app/actions/sales-reports"
import { StockAgingView } from "@/components/reports/stock-aging-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Stock aging | Ev Sale Pos" }

export default async function ReportPageRoute({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/stock-aging")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const p = await searchParams
  const report = await getStockAging({ branchId: p.branch })
  return <StockAgingView report={report} />
}
