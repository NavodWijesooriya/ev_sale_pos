import Link from "next/link"
import { redirect } from "next/navigation"
import { getPartsCommissionStatement } from "@/app/actions/parts-commission"
import { getCommissionStatement } from "@/app/actions/supplier-commission"
import { PartsCommissionView } from "@/components/suppliers/parts-commission-view"
import { SupplierCommissionView } from "@/components/suppliers/supplier-commission-view"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Supplier Commission | Ev Sale Pos",
  description: "Monthly supplier commission owed to the dealership (bike targets and parts), and what has been received",
}

const tabClass = (active: boolean) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`

export default async function SupplierCommissionPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; supplier?: string; status?: string; from?: string; to?: string }>
}) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/commission")
  // Owner only: this is dealership income.
  if (!isOwner(session.user)) redirect("/dashboard")

  const params = await searchParams
  const parts = params.tab === "parts"
  const tabs = (
    <div className="inline-flex gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Commission type">
      <Link href="/dashboard/suppliers/commission" role="tab" aria-selected={!parts} className={tabClass(!parts)} data-testid="tab-bikes">Bikes (targets)</Link>
      <Link href="/dashboard/suppliers/commission?tab=parts" role="tab" aria-selected={parts} className={tabClass(parts)} data-testid="tab-parts">Parts</Link>
    </div>
  )

  if (parts) {
    const statement = await getPartsCommissionStatement({ supplierId: params.supplier, status: params.status, from: params.from, to: params.to })
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Supplier Commission</h1>
          <div className="mt-3">{tabs}</div>
        </div>
        <PartsCommissionView statement={statement} filters={{ supplierId: params.supplier ?? "", status: params.status ?? "" }} />
      </div>
    )
  }

  const statement = await getCommissionStatement({ supplierId: params.supplier, status: params.status, from: params.from, to: params.to })
  return (
    <div className="space-y-4">
      <div>{tabs}</div>
      <SupplierCommissionView statement={statement} filters={{ supplierId: params.supplier ?? "", status: params.status ?? "" }} />
    </div>
  )
}
