import { Phone } from "lucide-react"
import type { SocialLinks } from "@/lib/storefront-content"

const SOCIAL_LABELS: Array<[keyof SocialLinks, string]> = [
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["youtube", "YouTube"],
]

export function SiteFooter({ name, phone, social, tagline }: { name: string; phone: string | null; social: SocialLinks; tagline: string | null }) {
  const links = SOCIAL_LABELS.filter(([key]) => social[key])
  return (
    <footer className="bg-neutral-950 text-neutral-300">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <p className="text-xl font-semibold text-white">{name}</p>
          {tagline && <p className="mt-3 max-w-sm text-sm text-neutral-400">{tagline}</p>}
        </div>
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-widest text-white">Contact</h2>
          {phone ? (
            <a href={`tel:${phone}`} className="mt-4 inline-flex items-center gap-2 text-sm hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              <Phone className="size-4" aria-hidden /> {phone}
            </a>
          ) : (
            <p className="mt-4 text-sm text-neutral-400">Visit a showroom near you.</p>
          )}
        </div>
        {links.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-widest text-white">Follow us</h2>
            <ul className="mt-4 space-y-2 text-sm">
              {links.map(([key, label]) => (
                <li key={key}>
                  <a href={social[key]} target="_blank" rel="noopener noreferrer" className="hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-6 text-xs text-neutral-400 sm:flex-row sm:justify-between sm:px-8">
          <p>© {new Date().getFullYear()} {name}. All rights reserved.</p>
          <p>Powered by Code GN</p>
        </div>
      </div>
    </footer>
  )
}
