import { redirect } from "next/navigation"
import { getProfitLoss } from "@/app/actions/profit-loss"
import { ProfitLossView } from "@/components/reports/profit-loss-view"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Profit & Loss | Ev Sale Pos",
  description: "Monthly income, expenses and net profit",
}

export default async function ProfitLossPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; branch?: string; basis?: string }>
}) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/settings/profit-loss")
  // Owner only: the dealership's profit.
  if (!isOwner(session.user)) redirect("/dashboard")

  const params = await searchParams
  const report = await getProfitLoss({
    from: params.from,
    to: params.to,
    branchId: params.branch,
    basis: params.basis === "received" ? "received" : "expected",
  })
  return <ProfitLossView report={report} />
}
