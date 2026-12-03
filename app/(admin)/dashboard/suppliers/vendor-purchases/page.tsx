import { redirect } from "next/navigation"
import { getVendorPurchases } from "@/app/actions/parts-vendors"
import { VendorPurchasesView } from "@/components/parts/vendor-purchases-view"
import { getAuthSession } from "@/lib/auth"
import { hasAnyPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Vendor Purchases | Ev Sale Pos",
  description: "What was bought from outside vendors",
}

export default async function VendorPurchasesPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/vendor-purchases")
  if (!hasAnyPermission(session.user, ["MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK", "MANAGE_SUPPLIER_PAYMENTS"])) redirect("/dashboard")
  const initial = await getVendorPurchases()
  return (
    <div className="w-full">
      <VendorPurchasesView initial={initial} />
    </div>
  )
}
