import { redirect } from "next/navigation"
import { ModelSalesReport } from "@/components/reports/model-sales-report"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Sales by Model | Ev Sale Pos",
  description: "Units sold, revenue and stock for each bike model",
}

export default async function SalesByModelPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/reports/sales-by-model")
  if (!hasPermission(session.user, "VIEW_REPORTS")) redirect("/dashboard")

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Sales by model</h1>
        <p className="text-sm text-muted-foreground">Which bike models sell, how they are paid for and how much of each is left in stock.</p>
      </header>
      <ModelSalesReport />
    </div>
  )
}
