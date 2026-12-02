import { notFound } from "next/navigation"
import { getPartsStock } from "@/app/actions/parts-stock"
import { PartsStockView } from "@/components/parts/stock-view"
import { PART_KINDS, kindOf } from "@/lib/parts"

export const instant = false

export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  return { title: `${kind ? PART_KINDS[kind].title : "Parts"} Stock | Ev Sale Pos` }
}

export default async function PartsStockPage({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  if (!kind) notFound()
  const initial = await getPartsStock(kind)
  return (
    <div className="w-full">
      <PartsStockView kind={kind} initial={initial} />
    </div>
  )
}
