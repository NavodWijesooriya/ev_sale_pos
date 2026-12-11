import { redirect } from "next/navigation"
import { getExpenseCategories } from "@/app/actions/expenses"
import { ExpenseCategoriesManager } from "@/components/settings/expense-categories-manager"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Expense Categories | Ev Sale Pos",
  description: "Categories used when recording expenses",
}

export default async function ExpenseCategoriesPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/settings/expense-categories")
  if (!isOwner(session.user)) redirect("/dashboard")

  const categories = await getExpenseCategories()
  return <ExpenseCategoriesManager initial={categories} />
}
