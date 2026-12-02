import { redirect } from "next/navigation"
import { getPartsSalesList } from "@/app/actions/parts-reports"
import { PartsSalesList } from "@/components/sales/parts-sales-list"
import { getAuthSession } from "@/lib/auth"

export const instant = false

export const metadata = { title: "Parts & Accessories Sales | Ev Sale Pos" }

export default async function PartsSalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) redirect("/login?callbackUrl=/dashboard/sales/parts")
  const p = await searchParams
  const data = await getPartsSalesList({ from: p.from, to: p.to })
  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PartsSalesList data={data} />
    </div>
  )
}
