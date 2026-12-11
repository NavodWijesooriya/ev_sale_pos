import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getSupplierBikeOverview } from "@/app/actions/supplier-bike-payments"
import { getSupplierLedger } from "@/app/actions/supplier-ledger"
import { SupplierLedgerView } from "@/components/suppliers/supplier-ledger-view"
import { SupplierBikePaymentsView } from "@/components/suppliers/supplier-bike-payments-view"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { getAuthSession } from "@/lib/auth"
import { hasAnyPermission, hasPermission } from "@/lib/permissions"
import { prisma } from "@/lib/prisma"

export const instant = false

export const metadata = {
  title: "Supplier | Ev Sale Pos",
  description: "Supplier details and bike payments",
}

export default async function SupplierDetailPage({ params }: { params: Promise<{ supplierId: string }> }) {
  const { supplierId } = await params
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect(`/login?callbackUrl=/dashboard/suppliers/${supplierId}`)
  const user = session.user
  if (!hasAnyPermission(user, ["MANAGE_SUPPLIERS", "RECORD_PAYMENTS", "MANAGE_SUPPLIER_PAYMENTS"])) redirect("/dashboard")

  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, organizationId: user.organizationId },
    select: { id: true, name: true, contactPerson: true, phone: true, email: true },
  })
  if (!supplier) notFound()

  const canPay = hasPermission(user, "MANAGE_SUPPLIER_PAYMENTS")
  const [overview, ledger] = canPay
    ? await Promise.all([getSupplierBikeOverview({ status: "OUTSTANDING", supplierId: supplier.id, scopeSupplierId: supplier.id }), getSupplierLedger({ supplierId: supplier.id })])
    : [null, null]

  return (
    <div className="w-full space-y-6">
      <div>
        <Link href="/dashboard/suppliers/list" className="text-sm text-muted-foreground hover:underline">
          ← Suppliers
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">{supplier.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {[supplier.contactPerson, supplier.phone, supplier.email].filter(Boolean).join(" · ") || "No contact details"}
        </p>
      </div>
      <Tabs defaultValue={canPay ? "payments" : "details"}>
        <TabsList>
          {canPay && <TabsTrigger value="payments">Payments</TabsTrigger>}
          {canPay && <TabsTrigger value="ledger">Ledger</TabsTrigger>}
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>
        {canPay && overview && (
          <TabsContent value="payments" className="pt-4">
            <SupplierBikePaymentsView initial={overview} fixedSupplierId={supplier.id} />
          </TabsContent>
        )}
        {canPay && ledger && (
          <TabsContent value="ledger" className="pt-4">
            <SupplierLedgerView initial={ledger} />
          </TabsContent>
        )}
        <TabsContent value="details" className="space-y-1 pt-4 text-sm">
          <p><span className="text-muted-foreground">Contact person:</span> {supplier.contactPerson ?? "-"}</p>
          <p><span className="text-muted-foreground">Phone:</span> {supplier.phone ?? "-"}</p>
          <p><span className="text-muted-foreground">Email:</span> {supplier.email ?? "-"}</p>
        </TabsContent>
      </Tabs>
    </div>
  )
}
