import { redirect } from "next/navigation"
import { getPartsDefaults } from "@/app/actions/parts-vendors"
import { PartsDefaultsForm } from "@/components/settings/parts-defaults-form"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Parts Defaults | Ev Sale Pos",
  description: "Default credit days and margin for spare parts and accessories",
}

export default async function PartsDefaultsPage() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/settings/parts")
  if (!isOwner(session.user)) redirect("/dashboard")

  const defaults = await getPartsDefaults()
  return (
    <div className="w-full">
      <PartsDefaultsForm defaults={defaults} />
    </div>
  )
}
