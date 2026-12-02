import { notFound, redirect } from "next/navigation"
import { kindOf } from "@/lib/parts"

export default async function PartsKindPage({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindOf((await params).kind)
  if (!kind) notFound()
  redirect(`/dashboard/parts/${kind}/items`)
}
