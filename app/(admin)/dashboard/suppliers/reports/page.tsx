import { redirect } from "next/navigation"

// Retired: suppliers are paid per bike now.
export default function RetiredGrnPayablesPage() {
  redirect("/dashboard/suppliers/bike-payments")
}
