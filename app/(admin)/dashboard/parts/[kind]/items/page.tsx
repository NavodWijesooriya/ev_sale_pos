import { notFound } from "next/navigation"
import { getPartsCatalogue } from "@/app/actions/parts-catalogue"
import { PartsItemsView } from "@/components/parts/items-view"
import { PART_KINDS, kindOf } from "@/lib/parts"

export const instant = false

export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  return { title: `${kind ? PART_KINDS[kind].title : "Parts"} Items | Ev Sale Pos` }
}

export default async function PartsItemsPage({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  if (!kind) notFound()
  const initial = await getPartsCatalogue(kind)
  return (
    <div className="w-full">
      <PartsItemsView kind={kind} initial={initial} />
    </div>
  )
}
