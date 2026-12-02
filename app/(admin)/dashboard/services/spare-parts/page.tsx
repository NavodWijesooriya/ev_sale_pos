import { redirect } from "next/navigation"

// The service spare-parts list moved into the Spare Parts section (items, stock, GRNs).
export default function LegacySparePartsPage() {
  redirect("/dashboard/parts/spare-parts/stock")
}
