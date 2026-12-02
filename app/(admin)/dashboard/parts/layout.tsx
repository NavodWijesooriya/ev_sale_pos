import { guardRoute } from "@/lib/route-guard"

export default async function PartsLayout({ children }: { children: React.ReactNode }) {
  await guardRoute("MANAGE_PARTS_CATALOGUE", "MANAGE_PARTS_STOCK")
  return children
}
