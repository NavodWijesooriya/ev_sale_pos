import { redirect } from "next/navigation"
import { getSupplierBikeOverview } from "@/app/actions/supplier-bike-payments"
import { SupplierBikePaymentsView } from "@/components/suppliers/supplier-bike-payments-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Supplier Payments | Ev Sale Pos",
  description: "Pay suppliers per bike after the bike is sold",
}

export default async function SupplierBikePaymentsPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/bike-payments")
  if (!hasPermission(session.user, "MANAGE_SUPPLIER_PAYMENTS")) redirect("/dashboard")

  const overview = await getSupplierBikeOverview({ status: "OUTSTANDING" })
  return (
    <div className="w-full space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Supplier Payments</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          One row per bike received from a supplier. Pay for a bike after it is sold.
        </p>
      </div>
      <SupplierBikePaymentsView initial={overview} />
    </div>
  )
}
