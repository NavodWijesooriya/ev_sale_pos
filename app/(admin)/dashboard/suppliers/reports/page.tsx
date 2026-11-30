import { redirect } from "next/navigation"
import { getLedgerSuppliers, getSupplierLedger } from "@/app/actions/supplier-ledger"
import { SupplierLedgerView } from "@/components/suppliers/supplier-ledger-view"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Supplier Reports | Ev Sale Pos",
  description: "Supplier ledger from bike payables",
}

export default async function SupplierReportsPage({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/suppliers/reports")
  if (!hasPermission(session.user, "MANAGE_SUPPLIER_PAYMENTS")) redirect("/dashboard")

  const { supplier } = await searchParams
  const suppliers = await getLedgerSuppliers()
  if (suppliers.length === 0) {
    return <p className="text-sm text-muted-foreground">No suppliers yet. Add one under Supplier Management.</p>
  }
  const chosen = suppliers.find((s) => s.id === supplier) ?? suppliers[0]
  const ledger = await getSupplierLedger({ supplierId: chosen.id })
  return (
    <div className="w-full space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Supplier Reports</h1>
        <p className="mt-1 text-sm text-muted-foreground">Ledger per supplier, built from the bikes bought and the payments made.</p>
      </div>
      <SupplierLedgerView initial={ledger} suppliers={suppliers} />
    </div>
  )
}
