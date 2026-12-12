import { redirect } from "next/navigation"

/** Old address, kept so bookmarks and links still work. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) if (value) params.set(key, value)
  params.set("tab", "categories")
  const query = params.toString()
  redirect(`/dashboard/settings/expenses${query ? `?${query}` : ""}`)
}
