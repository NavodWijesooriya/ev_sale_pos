import { redirect } from "next/navigation"
import { getBikeCheques } from "@/app/actions/supplier-bike-cheques"
import { SupplierChequesView } from "@/components/suppliers/supplier-cheques-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Cheque Management | Ev Sale Pos",
  description: "Cheques given to suppliers for bike payments",
}

export default async function SupplierChequesPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/cheques")
  if (!hasPermission(session.user, "MANAGE_SUPPLIER_PAYMENTS")) redirect("/dashboard")

  const initial = await getBikeCheques({ status: "ALL" })
  return (
    <div className="w-full">
      <SupplierChequesView initial={initial} />
    </div>
  )
}
