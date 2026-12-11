import { redirect } from "next/navigation"
import { getExpensesData } from "@/app/actions/expenses"
import { ExpensesView } from "@/components/finance/expenses-view"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Expenses | Ev Sale Pos",
  description: "Record and review the dealership's running costs",
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; branch?: string; category?: string }>
}) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/finance/expenses")
  // Owner only: this is the dealership's own running costs.
  if (!isOwner(session.user)) redirect("/dashboard")

  const params = await searchParams
  const data = await getExpensesData({ month: params.month, branch: params.branch, categoryId: params.category, includeVoided: true })
  return <ExpensesView data={data} filters={{ branch: params.branch ?? "", categoryId: params.category ?? "" }} />
}
