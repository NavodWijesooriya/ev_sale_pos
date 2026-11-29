import { redirect } from "next/navigation"
import { getAuthSession } from "@/lib/auth"
import { hasPermission } from "@/lib/permissions"

export default async function SuppliersIndexPage() {
  const session = await getAuthSession()
  if (session?.user && hasPermission(session.user, "MANAGE_SUPPLIER_PAYMENTS")) redirect("/dashboard/suppliers/bike-payments")
  redirect("/dashboard/suppliers/payments")
}
