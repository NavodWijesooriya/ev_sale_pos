import { notFound, redirect } from "next/navigation"
import { getGrnFormData } from "@/app/actions/parts-grn"
import { PartsGrnForm } from "@/components/parts/grn-form"
import { getAuthSession } from "@/lib/auth"
import { kindOf } from "@/lib/parts"
import { hasPermission } from "@/lib/permissions"

export const instant = false

export const metadata = { title: "New Parts GRN | Ev Sale Pos" }

export default async function NewPartsGrnPage({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  if (!kind) notFound()
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login")
  if (!hasPermission(session.user, "MANAGE_PARTS_STOCK")) redirect(`/dashboard/parts/${kind}/grn`)
  const data = await getGrnFormData(kind)
  return (
    <div className="w-full">
      <PartsGrnForm kind={kind} data={data} />
    </div>
  )
}
