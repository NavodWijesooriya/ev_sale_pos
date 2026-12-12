import { redirect } from "next/navigation"
import { getSaleChargeSettings } from "@/app/actions/sale-charge-settings"
import { getFreeServiceSettings } from "@/app/actions/free-services"
import { FreeServiceSettingsCard } from "@/components/settings/free-service-settings-card"
import { getSupplierRmvDefault } from "@/app/actions/supplier-bike-payments"
import { SupplierRmvDefaultCard } from "@/components/settings/supplier-rmv-default-card"
import { SaleChargeSettingsForm } from "@/components/settings/sale-charge-settings-form"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Sale Charges | Ev Sale Pos",
  description: "Configure the RMV charge added to new sales",
}

export default async function SaleChargesPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/settings/sale-charges")
  // Owner / admin only
  if (!isOwner(session.user)) redirect("/dashboard")

  const [settings, supplierRmv, freeServiceSettings] = await Promise.all([getSaleChargeSettings(), getSupplierRmvDefault(), getFreeServiceSettings()])
  return (
    <div className="w-full">
      <SaleChargeSettingsForm settings={settings} />
      <SupplierRmvDefaultCard amount={supplierRmv} />
      <FreeServiceSettingsCard settings={freeServiceSettings} />
    </div>
  )
}
