import { redirect } from "next/navigation"
import { getCommissionStatement } from "@/app/actions/supplier-commission"
import { SupplierCommissionView } from "@/components/suppliers/supplier-commission-view"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Supplier Commission | Ev Sale Pos",
  description: "Monthly supplier target commission owed to the dealership, and what has been received",
}

export default async function SupplierCommissionPage({
  searchParams,
}: {
  searchParams: Promise<{ supplier?: string; status?: string; from?: string; to?: string }>
}) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/commission")
  // Owner only: this is dealership income.
  if (!isOwner(session.user)) redirect("/dashboard")

  const params = await searchParams
  const statement = await getCommissionStatement({ supplierId: params.supplier, status: params.status, from: params.from, to: params.to })
  return <SupplierCommissionView statement={statement} filters={{ supplierId: params.supplier ?? "", status: params.status ?? "" }} />
}
