import { redirect } from "next/navigation"
import { getDailySalesReport, getMonthlySalesReport } from "@/app/actions/reports"
import { DailyMonthlySalesTab } from "@/components/reports/daily-monthly-sales-tab"
import { ReportHeader } from "@/components/reports/report-kit"
import { getAuthSession } from "@/lib/auth"
import { allLimited } from "@/lib/db-concurrency"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "Daily & monthly sales | Ev Sale Pos" }

export default async function DailyMonthlySalesPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/daily-monthly")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")
  const [daily, monthly] = await allLimited([() => getDailySalesReport(), () => getMonthlySalesReport()])
  return (
    <>
      <ReportHeader title="Daily & monthly sales" description="Every sale of one day or one month, with payment and parts totals. Pick the day or month below." period="Daily and monthly sales" />
      <DailyMonthlySalesTab initialDaily={daily} initialMonthly={monthly} />
    </>
  )
}
