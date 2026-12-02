import { redirect } from "next/navigation"
import { getVendors } from "@/app/actions/parts-vendors"
import { VendorsView } from "@/components/parts/vendors-view"
import { getAuthSession } from "@/lib/auth"
import { hasAnyPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Outside Vendors | Ev Sale Pos",
  description: "Local vendors you buy spare parts and accessories from",
}

export default async function VendorsPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/vendors")
  if (!hasAnyPermission(session.user, ["MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK"])) redirect("/dashboard")
  const { vendors, canEdit } = await getVendors()
  return (
    <div className="w-full">
      <VendorsView vendors={vendors} canEdit={canEdit} />
    </div>
  )
}
