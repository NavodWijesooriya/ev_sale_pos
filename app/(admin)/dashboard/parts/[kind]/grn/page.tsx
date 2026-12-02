import { notFound } from "next/navigation"
import { getPartsGrns } from "@/app/actions/parts-grn"
import { PartsGrnListView } from "@/components/parts/grn-list-view"
import { PART_KINDS, kindOf } from "@/lib/parts"

export const instant = false

export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  return { title: `${kind ? PART_KINDS[kind].title : "Parts"} GRN | Ev Sale Pos` }
}

export default async function PartsGrnPage({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  if (!kind) notFound()
  const initial = await getPartsGrns(kind)
  return (
    <div className="w-full">
      <PartsGrnListView kind={kind} initial={initial} />
    </div>
  )
}
