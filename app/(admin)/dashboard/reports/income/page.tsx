import { redirect } from "next/navigation"
import { getIncomeReport } from "@/app/actions/income-report"
import { IncomeReportView } from "@/components/reports/income-report-view"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Income Report | Ev Sale Pos",
  description: "Supplier, finance and insurance commission: expected and received",
}

export default async function IncomeReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; branch?: string }>
}) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/income")
  // Owner only: this is dealership income.
  if (!isOwner(session.user)) redirect("/dashboard")

  const params = await searchParams
  const report = await getIncomeReport({ from: params.from, to: params.to, branchId: params.branch })
  return <IncomeReportView report={report} />
}
