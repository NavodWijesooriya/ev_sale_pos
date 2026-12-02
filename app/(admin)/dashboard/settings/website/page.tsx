import { redirect } from "next/navigation"
import { getWebsiteSettings } from "@/app/actions/website-settings"
import { WebsiteSettings } from "@/components/settings/website-settings"
import { getAuthSession } from "@/lib/auth"
import { isOwner } from "@/lib/permissions"

export const instant = false

export const metadata = {
  title: "Website | Ev Sale Pos",
  description: "Hero slides, models, showrooms and branding of your public website",
}

export default async function WebsiteSettingsPage() {
  const session = await getAuthSession()
  if (!session?.user) redirect("/login?callbackUrl=/dashboard/settings/website")
  if (!isOwner(session.user)) redirect("/dashboard")

  const initial = await getWebsiteSettings()
  return <WebsiteSettings initial={initial} />
}
