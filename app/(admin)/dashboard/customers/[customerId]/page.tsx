import { notFound, redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { isOwner } from "@/lib/permissions"
import { loadFreeServiceCards } from "@/lib/free-services-server"
import { getAuthSession } from "@/lib/auth"
import { getCustomerProfile } from "@/app/actions/customers"
import { getCustomerDeliveryOrders } from "@/app/actions/documents"
import { getCustomerOwnership } from "@/app/actions/ownership-transfer"
import { CustomerOwnershipCard } from "@/components/customers/customer-ownership-card"
import {
  CustomerProfile,
  type CustomerProfileData,
} from "@/components/customers/customer-profile"

export const instant = false

export const metadata = {
  title: "Customer Profile & CRM Dossier | Ev Sale Pos",
  description: "View customer details, electric vehicle purchase history, and after-sales service logs",
}

interface CustomerProfilePageProps {
  params: Promise<{
    customerId: string
  }>
  searchParams: Promise<{ tab?: string }>
}

export default async function CustomerDetailPage({ params, searchParams }: CustomerProfilePageProps) {
  const session = await getAuthSession()

  if (!session?.user?.organizationId) {
    redirect("/login?callbackUrl=/dashboard/customers")
  }

  const { customerId } = await params

  if (!customerId) {
    notFound()
  }

  const res = await getCustomerProfile(customerId)

  if (!res.success || !res.data) {
    notFound()
  }

  const { tab } = await searchParams
  const ownership = await getCustomerOwnership(customerId)
  // Null when this user may not see Received Documents: the profile then hides the Delivery Orders tab and the links.
  const doResult = await getCustomerDeliveryOrders(customerId)
  const deliveryOrders = doResult.success ? doResult.data : null

  const profile = res.data as CustomerProfileData
  const vehicleIds = Array.from(new Set(profile.sales.flatMap((sale) => sale.items.map((item) => item.vehicle.id))))
  const freeServiceCards = await loadFreeServiceCards(prisma, session.user.organizationId, vehicleIds)

  return (
    <div className="space-y-6">
      <CustomerProfile
        customer={res.data as CustomerProfileData}
        canManageFreeServiceEntitlement={isOwner(session.user)}
        freeServiceCards={freeServiceCards}
        initialTab={tab}
        deliveryOrders={deliveryOrders}
      />
      <CustomerOwnershipCard ownership={ownership} />
    </div>
  )
}
