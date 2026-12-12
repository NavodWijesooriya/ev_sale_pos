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

export default async function SupplierChequesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/cheques")
  if (!hasPermission(session.user, "MANAGE_SUPPLIER_PAYMENTS")) redirect("/dashboard")

  const { status } = await searchParams
  // Reports hub cards link here with ?status=OPEN (issued + presented) already applied.
  const initialStatus = status === "OPEN" || status === "ISSUED" || status === "PRESENTED" || status === "CLEARED" || status === "BOUNCED" || status === "CANCELLED" ? status : "ALL"
  const initial = await getBikeCheques({ status: initialStatus })
  return (
    <div className="w-full">
      <SupplierChequesView initial={initial} initialStatus={initialStatus} />
    </div>
  )
}
