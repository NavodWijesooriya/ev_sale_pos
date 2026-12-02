"use client"

import * as React from "react"
import { getImageProps } from "next/image"
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react"
import { DEFAULT_HERO_INTERVAL_SECONDS, type HeroSlide } from "@/lib/storefront-content"
import { LeadButton } from "@/components/site/lead-dialog"

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)")
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

const SWIPE_PX = 50

/** Desktop and mobile versions of a slide photo, chosen by the browser with <picture> (only the matching file downloads). */
function SlideImage({ slide, priority }: { slide: HeroSlide; priority: boolean }) {
  const desktopUrl = slide.imageUrl || slide.mobileImageUrl
  const mobileUrl = slide.mobileImageUrl || slide.imageUrl
  if (!desktopUrl) return null
  const common = { alt: slide.alt, fill: true, sizes: "100vw", quality: 80, priority } as const
  const desktop = getImageProps({ ...common, src: desktopUrl })
  const mobile = getImageProps({ ...common, src: mobileUrl })
  const { srcSet: mobileSrcSet, ...imgProps } = mobile.props
  return (
    <picture>
      <source media="(min-width: 1024px)" srcSet={desktop.props.srcSet} />
      <source media="(max-width: 1023px)" srcSet={mobileSrcSet} />
      {/* The browser picks the source above; this <img> carries next/image's lazy / priority attributes and the alt text. */}
      <img
        {...imgProps}
        alt={slide.alt}
        style={{ ...imgProps.style, objectPosition: `${slide.focalX}% ${slide.focalY}%` }}
        className="absolute inset-0 size-full object-cover"
      />
    </picture>
  )
}

/** A link target: a "#section" stays on the home page whatever page we are on. */
function resolve(base: string, href: string) {
  return href.startsWith("#") ? `${base}/${href}` : href
}

/** Where a slide button leads: the test ride form, or a link the owner typed. */
function SlideCta({ base, label, href, primary }: { base: string; label: string; href: string; primary: boolean }) {
  if (!label) return null
  const cls = primary ? "bg-white text-neutral-950 hover:bg-neutral-200" : "border border-white/70 text-white hover:bg-white/15"
  const shared = `inline-flex items-center justify-center rounded-full px-7 py-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${cls}`
  if (href === "" || href === "#test-ride") {
    return <LeadButton kind="test-ride" className={shared}>{label}</LeadButton>
  }
  return <a href={resolve(base, href)} className={shared}>{label}</a>
}

/**
 * Hero. On phones the photo sits on top (square, so the whole scooter shows) with the text underneath; from tablet up the
 * photo fills the screen with the text on the left over a soft dark gradient. All slides share one grid cell, so the hero
 * never changes height while it rotates. Auto-advances, pauses on hover / focus / when asked to, swipes on touch screens.
 */
export function HeroCarousel({
  slides,
  base,
  intervalSeconds = DEFAULT_HERO_INTERVAL_SECONDS,
  fallbackHeadline,
  fallbackSubline,
}: {
  slides: HeroSlide[]
  base: string
  /** Seconds each slide stays (Settings → Website). */
  intervalSeconds?: number
  fallbackHeadline: string
  fallbackSubline: string
}) {
  const items: HeroSlide[] =
    slides.length > 0
      ? slides
      : [{ id: "default", imageUrl: "", mobileImageUrl: "", alt: "", focalX: 70, focalY: 60, headline: fallbackHeadline, subline: fallbackSubline, cta1Label: "Book a test ride", cta1Href: "", cta2Label: "Explore models", cta2Href: "#models" }]

  const [index, setIndex] = React.useState(0)
  const [hovering, setHovering] = React.useState(false)
  const [userPaused, setUserPaused] = React.useState(false)
  const reduced = React.useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false)
  const touchStart = React.useRef<number | null>(null)
  const count = items.length
  const active = Math.min(index, count - 1)

  const paused = hovering || userPaused || reduced || count < 2
  React.useEffect(() => {
    if (paused) return
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % count), intervalSeconds * 1000)
    return () => window.clearTimeout(timer)
  }, [paused, index, count, intervalSeconds])

  const go = (next: number) => setIndex((next + count) % count)

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured"
      className="relative isolate grid w-full overflow-hidden bg-neutral-950 text-white"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setHovering(true)}
      onBlur={() => setHovering(false)}
      onTouchStart={(e) => {
        touchStart.current = e.touches[0].clientX
      }}
      onTouchEnd={(e) => {
        if (touchStart.current === null) return
        const delta = e.changedTouches[0].clientX - touchStart.current
        touchStart.current = null
        if (Math.abs(delta) > SWIPE_PX) go(active + (delta < 0 ? 1 : -1))
      }}
    >
      {items.map((slide, i) => {
        const isActive = i === active
        return (
          <div
            key={slide.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
            aria-hidden={!isActive}
            className={`col-start-1 row-start-1 flex flex-col transition-opacity duration-[600ms] ease-in-out motion-reduce:transition-none w-full lg:relative lg:block lg:h-[min(100svh,56.25vw)] lg:min-h-[32rem] ${isActive ? "z-10 opacity-100" : "pointer-events-none opacity-0"}`}
          >
            {/* Photo */}
            <div className="relative aspect-square w-full shrink-0 overflow-hidden lg:absolute lg:inset-0 lg:aspect-auto">
              {slide.imageUrl || slide.mobileImageUrl ? (
                <SlideImage slide={slide} priority={i === 0} />
              ) : (
                <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_80%_10%,color-mix(in_oklab,var(--sf-accent)_55%,#0a0a0a)_0%,#0a0a0a_62%)]" aria-hidden>
                  <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:56px_56px]" />
                </div>
              )}
              {/* Dark strip under the header, and (tablet up) the soft left gradient behind the text. */}
              <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/55 to-transparent" aria-hidden />
              <div className="absolute inset-0 hidden bg-gradient-to-r from-black/70 via-black/30 to-transparent lg:block" aria-hidden />
              <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-neutral-950 to-transparent lg:hidden" aria-hidden />
            </div>

            {/* Text */}
            <div className="relative flex-1 bg-neutral-950 px-5 pb-20 pt-2 sm:px-8 lg:absolute lg:inset-0 lg:flex lg:items-center lg:bg-transparent lg:p-0">
              <div className="mx-auto w-full max-w-7xl lg:px-8 min-[1700px]:mx-0 min-[1700px]:max-w-none min-[1700px]:pl-[6vw]!">
                <div className="max-w-xl lg:max-w-md xl:max-w-xl">
                  {slide.headline && (
                    <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl xl:text-6xl 2xl:text-7xl">{slide.headline}</h1>
                  )}
                  {slide.subline && <p className="mt-4 max-w-md text-pretty text-base text-white/90 sm:text-lg lg:mt-5">{slide.subline}</p>}
                  <div className="mt-7 flex flex-wrap gap-3 lg:mt-8">
                    <SlideCta base={base} label={slide.cta1Label} href={slide.cta1Href} primary />
                    <SlideCta base={base} label={slide.cta2Label} href={slide.cta2Href} primary={false} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      })}

      {count > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 mx-auto flex max-w-7xl items-center justify-between px-5 sm:px-8 lg:bottom-6">
          <div className="pointer-events-auto flex items-center gap-2">
            {items.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                aria-label={`Show slide ${i + 1}`}
                aria-current={i === active}
                onClick={() => go(i)}
                className="group flex h-8 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span className={`block h-1 rounded-full transition-all duration-300 ${i === active ? "w-10 bg-white" : "w-5 bg-white/45 group-hover:bg-white/70"}`} />
              </button>
            ))}
          </div>
          <div className="pointer-events-auto flex items-center gap-1">
            <button type="button" aria-label={userPaused ? "Play slideshow" : "Pause slideshow"} onClick={() => setUserPaused((v) => !v)} className="rounded-full p-2.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white">
              {userPaused ? <Play className="size-5" aria-hidden /> : <Pause className="size-5" aria-hidden />}
            </button>
            <button type="button" aria-label="Previous slide" onClick={() => go(active - 1)} className="hidden rounded-full p-2.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white sm:block">
              <ChevronLeft className="size-6" aria-hidden />
            </button>
            <button type="button" aria-label="Next slide" onClick={() => go(active + 1)} className="hidden rounded-full p-2.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white sm:block">
              <ChevronRight className="size-6" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
