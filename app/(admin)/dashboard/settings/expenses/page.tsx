import Link from "next/link"
import { redirect } from "next/navigation"
import { getExpensesData } from "@/app/actions/expenses"
import { ExpensesView } from "@/components/finance/expenses-view"
import { ExpenseCategoriesManager } from "@/components/settings/expense-categories-manager"
import { RecurringExpensesManager } from "@/components/settings/recurring-expenses-manager"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Expenses | Ev Sale Pos",
  description: "Record expenses, manage categories and monthly expenses",
}

const TABS = [
  { key: "expenses", label: "Expenses" },
  { key: "categories", label: "Categories" },
  { key: "recurring", label: "Recurring (monthly)" },
] as const

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; month?: string; branch?: string; category?: string }>
}) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/settings/expenses")
  // Owner only: this is the dealership's own running costs.
  if (!isOwner(session.user)) redirect("/dashboard")

  const params = await searchParams
  const tab = TABS.some((t) => t.key === params.tab) ? (params.tab as (typeof TABS)[number]["key"]) : "expenses"
  const data = await getExpensesData({ month: params.month, branch: params.branch, categoryId: params.category, includeVoided: true })

  return (
    <div className="space-y-6">
      <nav aria-label="Expenses sections" className="flex flex-wrap gap-2 text-sm">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "expenses" ? "/dashboard/settings/expenses" : `/dashboard/settings/expenses?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={`rounded-md border px-3 py-1.5 font-medium ${tab === t.key ? "bg-primary text-primary-foreground" : "text-primary hover:bg-muted"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "expenses" && <ExpensesView data={data} filters={{ branch: params.branch ?? "", categoryId: params.category ?? "" }} />}
      {tab === "categories" && <ExpenseCategoriesManager initial={data.categories} />}
      {tab === "recurring" && <RecurringExpensesManager recurring={data.recurring} categories={data.categories} branches={data.branches} />}
    </div>
  )
}
