import { redirect } from "next/navigation"
import { getGRNReport } from "@/app/actions/grn"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { GRNReportTable } from "@/components/grn/grn-report-table"
import { getAuthSession } from "@/lib/auth"
import { hasAnyPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "GRN Report | Ev Sale Pos",
  description: "Review Goods Received Notes and received bike counts",
}

export default async function GRNReportPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    redirect("/login?callbackUrl=/dashboard/grn/report")
  }

  if (!hasAnyPermission(session.user, ["CREATE_GRN", "TRANSFER_STOCK", "VIEW_INVENTORY_COST", "VIEW_REPORTS"])) redirect("/dashboard")

  const result = await getGRNReport()
  if (!result.success) throw new Error(result.error)

  return (
    <div className="report-print-root">
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle>GRN Report</CardTitle>
            <CardDescription>Goods received notes for {session.user.organizationName || "your dealership"}.</CardDescription>
          </div>
          <Badge variant="secondary">{result.data.length} GRNs</Badge>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <GRNReportTable grns={result.data} />
      </CardContent>
    </Card>
    </div>
  )
}
