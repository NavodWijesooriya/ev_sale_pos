"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Menu, X } from "lucide-react"
import { LeadButton } from "@/components/site/lead-dialog"

/** Sticky header: transparent over the hero (home page), solid once the page is scrolled. Hamburger menu on mobile. */
export function SiteHeader({
  base,
  name,
  logoUrl,
}: {
  base: string
  name: string
  logoUrl: string | null
}) {
  const pathname = usePathname()
  // Only the home page has a full-bleed hero behind the header.
  const overHero = !pathname.includes("/models/")
  const [scrolled, setScrolled] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  React.useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false)
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [menuOpen])

  const solid = scrolled || !overHero || menuOpen
  const nav = [
    { label: "Models", href: `${base}/#models` },
    { label: "Finance", href: `${base}/#why-finance` },
    { label: "Service", href: `${base}/#why-service` },
    { label: "Contact", href: `${base}/#showrooms` },
  ]

  return (
    <header
      className={`fixed inset-x-0 top-0 z-40 transition-colors duration-300 motion-reduce:transition-none ${
        solid ? "bg-white/95 text-neutral-950 shadow-[0_1px_0_rgba(0,0,0,0.08)] backdrop-blur" : "bg-transparent text-white"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:h-20">
        <Link href={base || "/"} className="flex min-w-0 items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--sf-accent)]" aria-label={`${name} home`}>
          {logoUrl ? (
            <Image src={logoUrl} alt={`${name} logo`} width={160} height={48} priority className="h-9 w-auto max-w-[9rem] object-contain lg:h-11" />
          ) : (
            <span className="truncate text-lg font-semibold tracking-tight lg:text-xl">{name}</span>
          )}
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-8 lg:flex">
          {nav.map((item) => (
            <a key={item.label} href={item.href} className="rounded text-sm font-medium opacity-90 transition hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--sf-accent)]">
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <LeadButton
            kind="test-ride"
            className="hidden rounded-full bg-[var(--sf-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--sf-on-accent)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:inline-flex"
          >
            Book a test ride
          </LeadButton>
          <button
            type="button"
            className="rounded-full p-2.5 focus-visible:outline-2 focus-visible:outline-[var(--sf-accent)] lg:hidden"
            aria-expanded={menuOpen}
            aria-controls="sf-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X className="size-6" aria-hidden /> : <Menu className="size-6" aria-hidden />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav id="sf-mobile-menu" aria-label="Mobile" className="border-t border-neutral-200 bg-white px-5 pb-6 pt-2 text-neutral-950 lg:hidden">
          <ul className="divide-y divide-neutral-100">
            {nav.map((item) => (
              <li key={item.label}>
                <a href={item.href} onClick={() => setMenuOpen(false)} className="block py-4 text-lg font-medium">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
          <LeadButton
            kind="test-ride"
            className="mt-4 w-full rounded-full bg-[var(--sf-accent)] px-5 py-3 text-sm font-semibold text-[var(--sf-on-accent)]"
          >
            Book a test ride
          </LeadButton>
        </nav>
      )}
    </header>
  )
}
