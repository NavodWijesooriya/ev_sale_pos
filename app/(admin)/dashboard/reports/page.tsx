import Link from "next/link"
import { redirect } from "next/navigation"
import { getAuthSession } from "@/lib/auth"
import { hasPermission, isOwner } from "@/lib/permissions"
import { getUnifiedReportsData } from "@/app/actions/reports"
import { AdvancedReportsDashboard } from "@/components/reports/advanced-reports-dashboard"

export const instant = false

export const metadata = {
  title: "Reports & Analytics | Ev Sale Pos",
  description: "Comprehensive dealership intelligence covering sales, commissions, advances, services, and GRN stock",
}

export default async function ReportsPage() {
  const session = await getAuthSession()

  if (!session?.user?.organizationId) {
    redirect("/login")
  }
  if (!hasPermission(session.user, "VIEW_REPORTS")) {
    redirect("/dashboard")
  }

  // Fetch unified reports data spanning sales, commissions, advances, service, and GRN batches
  const data = await getUnifiedReportsData()

  return (
    <div className="space-y-4">
      <nav aria-label="Parts and service reports" className="flex flex-wrap gap-2 text-sm print:hidden">
        {[
          ["/dashboard/reports/parts-sales", "Parts & accessories sales"],
          ["/dashboard/reports/service-income", "Service income"],
          ["/dashboard/reports/parts-stock", "Parts & accessories stock"],
          ["/dashboard/reports/sales-by-model", "Sales by model"],
          ...(isOwner(session.user) ? [["/dashboard/settings/profit-loss", "Profit & Loss"]] : []),
        ].map(([href, label]) => (
          <Link key={href} href={href} className="rounded-md border px-3 py-1.5 font-medium text-primary hover:bg-muted">
            {label}
          </Link>
        ))}
      </nav>
      <AdvancedReportsDashboard initialData={data} />
    </div>
  )
}

