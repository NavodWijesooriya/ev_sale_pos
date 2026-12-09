import { redirect } from "next/navigation"
import { getAuthSession } from "@/lib/auth"
import { canManageDocuments } from "@/lib/documents"
import { getRMVRegistry } from "@/app/actions/sales"
import { prisma } from "@/lib/prisma"
import { RMVRegistryTable } from "@/components/customers/rmv-registry-table"

export const instant = false

export const metadata = {
  title: "RMV Documents | Ev Sale Pos",
  description: "Track Sri Lanka RMV registration book, number plate, and insurance document status",
}

export default async function RMVRegistryPage({ searchParams }: { searchParams: Promise<{ tab?: string; sale?: string; from?: string }> }) {
  const session = await getAuthSession()

  if (!session?.user?.organizationId) {
    redirect("/login?callbackUrl=/dashboard/documents/rmv")
  }

  const { tab, sale, from } = await searchParams
  const result = await getRMVRegistry()
  const focusSaleId = sale && (result.data || []).some((s) => s.id === sale) ? sale : null
  const backTo = from
    ? await prisma.customer.findFirst({ where: { id: from, organizationId: session.user.organizationId }, select: { id: true, name: true } })
    : null

  return (
    <RMVRegistryTable
      sales={result.data || []}
      dealershipName={session.user.organizationName || "Dealership"}
      canManage={canManageDocuments(session.user)}
      focusSaleId={focusSaleId}
      backTo={backTo}
      initialFilter={["PENDING_AT_RMV", "RECEIVED_NOT_HANDED", "HANDED_OVER"].includes(tab ?? "") ? (tab as "PENDING_AT_RMV" | "RECEIVED_NOT_HANDED" | "HANDED_OVER") : "all"}
    />
  )
}
