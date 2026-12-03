"use client"

import * as React from "react"
import Image from "next/image"
import { ModelPlaceholder } from "@/components/site/sections"

/** Large image with a thumbnail strip. Falls back to a neutral placeholder when there are no photos yet. */
export function ModelGallery({ images, name }: { images: string[]; name: string }) {
  const [active, setActive] = React.useState(0)
  if (images.length === 0) return <ModelPlaceholder name={name} className="aspect-[4/3] w-full rounded-3xl" />
  return (
    <div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-neutral-100">
        <Image key={images[active]} src={images[active]} alt={`${name}, photo ${active + 1} of ${images.length}`} fill priority={active === 0} sizes="(min-width: 1024px) 55vw, 100vw" className="object-cover" />
      </div>
      {images.length > 1 && (
        <ul className="mt-3 grid grid-cols-5 gap-3 sm:grid-cols-6" aria-label="Photos">
          {images.map((src, i) => (
            <li key={src}>
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === active}
                className={`relative block aspect-square w-full overflow-hidden rounded-xl border-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sf-accent)] ${i === active ? "border-[var(--sf-accent)]" : "border-transparent opacity-70 hover:opacity-100"}`}
              >
                <Image src={src} alt="" fill sizes="120px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
