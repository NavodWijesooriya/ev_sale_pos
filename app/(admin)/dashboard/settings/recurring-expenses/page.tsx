import { redirect } from "next/navigation"
import { getExpensesData } from "@/app/actions/expenses"
import { RecurringExpensesManager } from "@/components/settings/recurring-expenses-manager"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Recurring Expenses | Ev Sale Pos",
  description: "Set up monthly costs such as rent",
}

export default async function RecurringExpensesPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/settings/recurring-expenses")
  if (!isOwner(session.user)) redirect("/dashboard")

  const data = await getExpensesData()
  return <RecurringExpensesManager recurring={data.recurring} categories={data.categories} branches={data.branches} />
}
