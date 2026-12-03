import { redirect } from "next/navigation"
import { getPartsPayables } from "@/app/actions/parts-payments"
import { PartsPaymentsView } from "@/components/parts/parts-payments-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Parts Supplier Payments | Ev Sale Pos",
  description: "Credit GRNs for spare parts and accessories",
}

export default async function PartsPaymentsPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/parts-payments")
  if (!hasPermission(session.user, "MANAGE_SUPPLIER_PAYMENTS")) redirect("/dashboard")
  const initial = await getPartsPayables({ status: "OPEN" })
  return (
    <div className="w-full">
      <PartsPaymentsView initial={initial} />
    </div>
  )
}
