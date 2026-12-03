"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import {
  saveBranchWebsite,
  saveModelWebsite,
  saveWebsiteContent,
  type WebsiteSettingsData,
} from "@/app/actions/website-settings"
import { SettingsPageHeader } from "@/components/settings/settings-page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ImageUploader } from "@/components/ui/image-uploader"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  MAX_GALLERY_IMAGES,
  MAX_HERO_INTERVAL_SECONDS,
  MAX_HERO_SLIDES,
  MIN_HERO_INTERVAL_SECONDS,
  MAX_WHY_US,
  WHY_US_ICONS,
  estimateMonthlyInstalment,
  formatRs,
  isHexColor,
  type HeroSlide,
  type StorefrontContent,
  type WhyUsPoint,
} from "@/lib/storefront-content"

const newId = () => crypto.randomUUID().slice(0, 12)
const ICON_LABELS: Record<(typeof WHY_US_ICONS)[number], string> = {
  finance: "Finance",
  rmv: "RMV registration",
  service: "Service centre",
  gift: "Free items",
  shield: "Warranty / trust",
  bolt: "Performance",
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function WebsiteSettings({ initial }: { initial: WebsiteSettingsData }) {
  const [logoUrl, setLogoUrl] = React.useState(initial.logoUrl)
  const [content, setContent] = React.useState<StorefrontContent>(initial.content)
  const [saving, setSaving] = React.useState(false)

  const patch = (changes: Partial<StorefrontContent>) => setContent((c) => ({ ...c, ...changes }))
  const setSlide = (index: number, changes: Partial<HeroSlide>) =>
    patch({ heroSlides: content.heroSlides.map((s, i) => (i === index ? { ...s, ...changes } : s)) })
  const setPoint = (index: number, changes: Partial<WhyUsPoint>) =>
    patch({ whyUs: content.whyUs.map((p, i) => (i === index ? { ...p, ...changes } : p)) })

  async function save() {
    if (!isHexColor(content.accentColor)) {
      toast.error("Pick a valid accent colour.")
      return
    }
    setSaving(true)
    const result = await saveWebsiteContent({ logoUrl, content })
    setSaving(false)
    if (result.success) toast.success(result.message)
    else toast.error(result.error)
  }

  const sampleEmi = estimateMonthlyInstalment(1_000_000, 0, content.emiRatePercent, content.emiTermMonths)

  const saveBar = (
    <Button type="button" onClick={save} disabled={saving} className="gap-2">
      {saving && <Loader2 className="size-4 animate-spin" />}
      Save website
    </Button>
  )

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        page="website"
        actions={
          <div className="flex items-center gap-2">
            {initial.siteUrl && (
              <Link href={initial.siteUrl} target="_blank" className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted">
                <ExternalLink className="size-4" /> View site
              </Link>
            )}
            {saveBar}
          </div>
        }
      />

      <Tabs defaultValue="brand">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="brand" className="px-3 py-2 text-xs">Brand & finance</TabsTrigger>
          <TabsTrigger value="hero" className="px-3 py-2 text-xs">Hero slides</TabsTrigger>
          <TabsTrigger value="content" className="px-3 py-2 text-xs">Spotlight & Why us</TabsTrigger>
          <TabsTrigger value="models" className="px-3 py-2 text-xs">Models</TabsTrigger>
          <TabsTrigger value="showrooms" className="px-3 py-2 text-xs">Showrooms</TabsTrigger>
        </TabsList>

        {/* ---------- Brand & finance ---------- */}
        <TabsContent value="brand" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Logo and colour</CardTitle>
              <CardDescription>Shown in the site header. The accent colour is used for buttons and highlights.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
              <ImageUploader type="website" recordId="logo" value={logoUrl} onChange={setLogoUrl} label="Logo" helperText="A wide logo on a transparent or white background works best." />
              <div className="space-y-4">
                <Field label="Accent colour" hint="Text on buttons switches between black and white automatically.">
                  <div className="flex items-center gap-3">
                    <input type="color" aria-label="Accent colour" value={content.accentColor} onChange={(e) => patch({ accentColor: e.target.value })} className="h-10 w-14 cursor-pointer rounded-md border bg-transparent p-1" />
                    <Input value={content.accentColor} onChange={(e) => patch({ accentColor: e.target.value })} className="w-32 font-mono" maxLength={7} />
                  </div>
                </Field>
                <Field label="Tagline" hint="One short line under your name in the footer and in search results.">
                  <Input value={content.tagline} maxLength={160} onChange={(e) => patch({ tagline: e.target.value })} placeholder="Sri Lanka's trusted EV dealer" />
                </Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Monthly payment estimate</CardTitle>
              <CardDescription>Shown on every model as &quot;From Rs. X/month&quot; and labelled as an estimate. It uses the model price minus its minimum down payment.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <Field label="Interest rate (% a year)">
                <Input type="number" min={0} max={60} step={0.1} value={content.emiRatePercent} onChange={(e) => patch({ emiRatePercent: Number(e.target.value) })} />
              </Field>
              <Field label="Term (months)">
                <Input type="number" min={6} max={120} step={1} value={content.emiTermMonths} onChange={(e) => patch({ emiTermMonths: Number(e.target.value) })} />
              </Field>
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                <p className="text-xs text-muted-foreground">Example: Rs. 1,000,000 bike</p>
                <p className="mt-1 font-semibold">{sampleEmi ? `${formatRs(sampleEmi)} / month` : "Check the values"}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Social links</CardTitle>
              <CardDescription>Full links starting with https://. Leave blank to hide.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {(["facebook", "instagram", "tiktok", "youtube"] as const).map((key) => (
                <Field key={key} label={key.charAt(0).toUpperCase() + key.slice(1)}>
                  <Input value={content.socialLinks[key]} placeholder="https://" onChange={(e) => patch({ socialLinks: { ...content.socialLinks, [key]: e.target.value } })} />
                </Field>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- Hero slides ---------- */}
        <TabsContent value="hero" className="mt-4 space-y-4">
          <p className="text-sm text-muted-foreground">
            Full-width slides at the top of your site (up to {MAX_HERO_SLIDES}). Use a wide photo for desktop (about 2400 x 1200) and a tall one for phones (about 1000 x 1400). Large photos are compressed when uploaded. Until you add a slide a neutral placeholder is shown.
          </p>
          <Card>
            <CardContent className="grid gap-4 pt-6 sm:grid-cols-[14rem_1fr] sm:items-end">
              <Field label="Seconds per slide" hint={`${MIN_HERO_INTERVAL_SECONDS} to ${MAX_HERO_INTERVAL_SECONDS}. Slides fade over 0.6 seconds and pause while a visitor hovers.`}>
                <Input type="number" min={MIN_HERO_INTERVAL_SECONDS} max={MAX_HERO_INTERVAL_SECONDS} step={1} value={content.heroIntervalSeconds} onChange={(e) => patch({ heroIntervalSeconds: Number(e.target.value) })} />
              </Field>
            </CardContent>
          </Card>
          {content.heroSlides.map((slide, i) => (
            <Card key={slide.id}>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Slide {i + 1}</CardTitle>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="icon" aria-label="Move up" disabled={i === 0} onClick={() => patch({ heroSlides: move(content.heroSlides, i, i - 1) })}><ArrowUp className="size-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" aria-label="Move down" disabled={i === content.heroSlides.length - 1} onClick={() => patch({ heroSlides: move(content.heroSlides, i, i + 1) })}><ArrowDown className="size-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove slide" className="text-destructive" onClick={() => patch({ heroSlides: content.heroSlides.filter((_, n) => n !== i) })}><Trash2 className="size-4" /></Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <ImageUploader type="website" recordId={`hero-${slide.id}`} value={slide.imageUrl} onChange={(url) => setSlide(i, { imageUrl: url })} label="Desktop image" helperText="" />
                  <ImageUploader type="website" recordId={`hero-m-${slide.id}`} value={slide.mobileImageUrl} onChange={(url) => setSlide(i, { mobileImageUrl: url })} label="Mobile image (optional)" helperText="If empty, the desktop image is used on phones." />
                </div>
                <Field label="Image description (alt text)" hint="Describe the scene for people using screen readers, e.g. a rider on a coastal road at sunset."><Input value={slide.alt} maxLength={160} onChange={(e) => setSlide(i, { alt: e.target.value })} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Vehicle position, left to right (%)" hint="Focus point of the photo (default 70). 0 = left edge, 100 = right edge. On wide screens the photo is cropped top and bottom around this point so the vehicle stays in view."><Input type="number" min={0} max={100} value={slide.focalX} onChange={(e) => setSlide(i, { focalX: Math.min(100, Math.max(0, Number(e.target.value))) })} /></Field>
                  <Field label="Vehicle position, top to bottom (%)" hint="Default 60. 0 = top, 100 = bottom."><Input type="number" min={0} max={100} value={slide.focalY} onChange={(e) => setSlide(i, { focalY: Math.min(100, Math.max(0, Number(e.target.value))) })} /></Field>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Headline"><Input value={slide.headline} maxLength={90} onChange={(e) => setSlide(i, { headline: e.target.value })} /></Field>
                  <Field label="Sub-line"><Input value={slide.subline} maxLength={200} onChange={(e) => setSlide(i, { subline: e.target.value })} /></Field>
                  <Field label="Button 1 text" hint="Leave the link empty to open the test ride form."><Input value={slide.cta1Label} maxLength={30} onChange={(e) => setSlide(i, { cta1Label: e.target.value })} /></Field>
                  <Field label="Button 1 link" hint="e.g. #models or https://..."><Input value={slide.cta1Href} onChange={(e) => setSlide(i, { cta1Href: e.target.value })} /></Field>
                  <Field label="Button 2 text (optional)"><Input value={slide.cta2Label} maxLength={30} onChange={(e) => setSlide(i, { cta2Label: e.target.value })} /></Field>
                  <Field label="Button 2 link"><Input value={slide.cta2Href} onChange={(e) => setSlide(i, { cta2Href: e.target.value })} /></Field>
                </div>
              </CardContent>
            </Card>
          ))}
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            disabled={content.heroSlides.length >= MAX_HERO_SLIDES}
            onClick={() => patch({ heroSlides: [...content.heroSlides, { id: newId(), imageUrl: "", mobileImageUrl: "", alt: "", focalX: 70, focalY: 60, headline: "", subline: "", cta1Label: "Book a test ride", cta1Href: "", cta2Label: "", cta2Href: "" }] })}
          >
            <Plus className="size-4" /> Add slide
          </Button>
        </TabsContent>

        {/* ---------- Spotlight & Why us ---------- */}
        <TabsContent value="content" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Feature spotlight</CardTitle>
                <CardDescription>A big image (or short looping video) with a headline, between the models and &quot;why us&quot;.</CardDescription>
              </div>
              <Switch checked={content.spotlight.enabled} onCheckedChange={(enabled) => patch({ spotlight: { ...content.spotlight, enabled } })} aria-label="Show the spotlight" />
            </CardHeader>
            <CardContent className="space-y-4">
              <ImageUploader type="website" recordId="spotlight" value={content.spotlight.imageUrl} onChange={(url) => patch({ spotlight: { ...content.spotlight, imageUrl: url } })} label="Spotlight image" helperText="" />
              <Field label="Image description (alt text)"><Input value={content.spotlight.imageAlt} maxLength={160} onChange={(e) => patch({ spotlight: { ...content.spotlight, imageAlt: e.target.value } })} /></Field>
              <Field label="Looping video link (optional)" hint="A direct https link to a short .mp4 or .webm. It plays muted; the image is its poster.">
                <Input value={content.spotlight.videoUrl} placeholder="https://.../clip.mp4" onChange={(e) => patch({ spotlight: { ...content.spotlight, videoUrl: e.target.value } })} />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Headline"><Input value={content.spotlight.headline} maxLength={90} onChange={(e) => patch({ spotlight: { ...content.spotlight, headline: e.target.value } })} /></Field>
                <Field label="Button text (optional)"><Input value={content.spotlight.ctaLabel} maxLength={30} onChange={(e) => patch({ spotlight: { ...content.spotlight, ctaLabel: e.target.value } })} /></Field>
                <Field label="Text"><Textarea rows={3} value={content.spotlight.text} maxLength={400} onChange={(e) => patch({ spotlight: { ...content.spotlight, text: e.target.value } })} /></Field>
                <Field label="Button link"><Input value={content.spotlight.ctaHref} placeholder="#models" onChange={(e) => patch({ spotlight: { ...content.spotlight, ctaHref: e.target.value } })} /></Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Section photos</CardTitle>
              <CardDescription>A wide photo shown under the heading of the &quot;Why buy from us&quot; and &quot;Our showrooms&quot; sections. Leave empty to hide.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
              {([["whyUs", "Why buy from us photo"], ["showroom", "Showrooms photo"]] as const).map(([key, label]) => (
                <div key={key} className="space-y-3">
                  <ImageUploader type="website" recordId={`section-${key}`} value={content.sectionImages[key].url} onChange={(url) => patch({ sectionImages: { ...content.sectionImages, [key]: { ...content.sectionImages[key], url } } })} label={label} helperText="" />
                  <Field label="Image description (alt text)"><Input value={content.sectionImages[key].alt} maxLength={160} onChange={(e) => patch({ sectionImages: { ...content.sectionImages, [key]: { ...content.sectionImages[key], alt: e.target.value } } })} /></Field>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Why buy from us</CardTitle>
              <CardDescription>Up to {MAX_WHY_US} points. The &quot;Finance&quot; and &quot;Service&quot; links in the menu jump to the points that use those icons.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {content.whyUs.map((point, i) => (
                <div key={point.id} className="grid gap-3 rounded-xl border p-4 md:grid-cols-[10rem_1fr_auto]">
                  <Field label="Icon">
                    <select value={point.icon} onChange={(e) => setPoint(i, { icon: e.target.value as WhyUsPoint["icon"] })} className="h-9 w-full rounded-lg border bg-background px-2 text-sm">
                      {WHY_US_ICONS.map((icon) => <option key={icon} value={icon}>{ICON_LABELS[icon]}</option>)}
                    </select>
                  </Field>
                  <div className="space-y-3">
                    <Field label="Title"><Input value={point.title} maxLength={60} onChange={(e) => setPoint(i, { title: e.target.value })} /></Field>
                    <Field label="Text"><Textarea rows={2} value={point.text} maxLength={220} onChange={(e) => setPoint(i, { text: e.target.value })} /></Field>
                  </div>
                  <div className="flex gap-1 md:flex-col">
                    <Button type="button" variant="ghost" size="icon" aria-label="Move up" disabled={i === 0} onClick={() => patch({ whyUs: move(content.whyUs, i, i - 1) })}><ArrowUp className="size-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Move down" disabled={i === content.whyUs.length - 1} onClick={() => patch({ whyUs: move(content.whyUs, i, i + 1) })}><ArrowDown className="size-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove point" className="text-destructive" onClick={() => patch({ whyUs: content.whyUs.filter((_, n) => n !== i) })}><Trash2 className="size-4" /></Button>
                  </div>
                </div>
              ))}
              <Button type="button" variant="outline" className="gap-2" disabled={content.whyUs.length >= MAX_WHY_US} onClick={() => patch({ whyUs: [...content.whyUs, { id: newId(), icon: "shield", title: "", text: "" }] })}>
                <Plus className="size-4" /> Add point
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- Models ---------- */}
        <TabsContent value="models" className="mt-4 space-y-4">
          <p className="text-sm text-muted-foreground">
            A model appears on the site when it has bikes in stock, or when &quot;Always show&quot; is on. Each model saves on its own. The main photo, range, top speed, charging time and battery are edited under{" "}
            <Link href="/dashboard/settings/vehicle-models" className="underline">Vehicle Models</Link>.
          </p>
          {initial.models.length === 0 && <p className="text-sm text-muted-foreground">No vehicle models yet.</p>}
          {initial.models.map((model) => (
            <ModelCard key={model.id} model={model} />
          ))}
        </TabsContent>

        {/* ---------- Showrooms ---------- */}
        <TabsContent value="showrooms" className="mt-4 space-y-4">
          <p className="text-sm text-muted-foreground">
            Your branches appear as showrooms. Name, address and phone come from{" "}
            <Link href="/dashboard/settings/branches" className="underline">Branches</Link>; add the website details here.
          </p>
          {initial.branches.map((branch) => (
            <BranchCard key={branch.id} branch={branch} />
          ))}
        </TabsContent>
      </Tabs>

      <div className="flex justify-end">{saveBar}</div>
    </div>
  )
}

function ModelCard({ model }: { model: WebsiteSettingsData["models"][number] }) {
  const [state, setState] = React.useState({ showOnWebsite: model.showOnWebsite, tagline: model.tagline, description: model.description, colors: model.colors, galleryUrls: model.galleryUrls })
  const [saving, setSaving] = React.useState(false)
  const set = (changes: Partial<typeof state>) => setState((s) => ({ ...s, ...changes }))

  async function save() {
    setSaving(true)
    const result = await saveModelWebsite(model.id, state)
    setSaving(false)
    if (result.success) toast.success(`${model.name} saved.`)
    else toast.error(result.error)
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">{model.name}</CardTitle>
          <CardDescription>{formatRs(model.price)} · {model.inStock} in stock</CardDescription>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium">
          Always show
          <Switch checked={state.showOnWebsite} onCheckedChange={(showOnWebsite) => set({ showOnWebsite })} aria-label={`Always show ${model.name}`} />
        </label>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Tagline"><Input value={state.tagline} maxLength={100} placeholder="Smart. Quiet. Ready for the city." onChange={(e) => set({ tagline: e.target.value })} /></Field>
          <Field label="Colours available" hint="Separate with commas, e.g. Black, White, Teal. Colours of bikes in stock are added automatically."><Input value={state.colors} maxLength={200} onChange={(e) => set({ colors: e.target.value })} /></Field>
        </div>
        <Field label="Description"><Textarea rows={3} value={state.description} maxLength={1500} onChange={(e) => set({ description: e.target.value })} /></Field>
        <div className="space-y-2">
          <Label className="text-xs font-medium">Extra gallery photos ({state.galleryUrls.length}/{MAX_GALLERY_IMAGES})</Label>
          {state.galleryUrls.length > 0 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {state.galleryUrls.map((url, i) => (
                <li key={url} className="space-y-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`${model.name} gallery ${i + 1}`} className="aspect-[4/3] w-full rounded-lg border object-cover" />
                  <div className="flex justify-between">
                    <Button type="button" variant="ghost" size="icon" aria-label="Move earlier" disabled={i === 0} onClick={() => set({ galleryUrls: move(state.galleryUrls, i, i - 1) })}><ArrowUp className="size-4 -rotate-90" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Move later" disabled={i === state.galleryUrls.length - 1} onClick={() => set({ galleryUrls: move(state.galleryUrls, i, i + 1) })}><ArrowDown className="size-4 -rotate-90" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove photo" className="text-destructive" onClick={() => set({ galleryUrls: state.galleryUrls.filter((_, n) => n !== i) })}><Trash2 className="size-4" /></Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {state.galleryUrls.length < MAX_GALLERY_IMAGES && (
            <ImageUploader type="website" recordId={`model-${model.id}`} value={null} onChange={(url) => url && set({ galleryUrls: [...state.galleryUrls, url] })} label="" helperText="Add one photo at a time." />
          )}
        </div>
        <div className="flex justify-end">
          <Button type="button" onClick={save} disabled={saving} className="gap-2">
            {saving && <Loader2 className="size-4 animate-spin" />} Save model
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function BranchCard({ branch }: { branch: WebsiteSettingsData["branches"][number] }) {
  const [state, setState] = React.useState({ whatsappNumber: branch.whatsappNumber, mapUrl: branch.mapUrl, openingHours: branch.openingHours, showOnWebsite: branch.showOnWebsite })
  const [saving, setSaving] = React.useState(false)
  const set = (changes: Partial<typeof state>) => setState((s) => ({ ...s, ...changes }))

  async function save() {
    setSaving(true)
    const result = await saveBranchWebsite(branch.id, state)
    setSaving(false)
    if (result.success) toast.success(`${branch.name} saved.`)
    else toast.error(result.error)
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">{branch.name}</CardTitle>
          <CardDescription>{[branch.location, branch.contactNumber].filter(Boolean).join(" · ") || "No address or phone yet"}</CardDescription>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium">
          Show on website
          <Switch checked={state.showOnWebsite} onCheckedChange={(showOnWebsite) => set({ showOnWebsite })} aria-label={`Show ${branch.name} on the website`} />
        </label>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="WhatsApp number" hint="e.g. 0771234567. Adds a WhatsApp button."><Input value={state.whatsappNumber} maxLength={32} onChange={(e) => set({ whatsappNumber: e.target.value })} /></Field>
          <Field label="Map link" hint="Open the place in Google Maps, press Share and paste the link."><Input value={state.mapUrl} placeholder="https://maps.google.com/..." onChange={(e) => set({ mapUrl: e.target.value })} /></Field>
        </div>
        <Field label="Opening hours" hint="e.g. Mon-Sat 9am - 6pm. Press Enter for a new line."><Textarea rows={2} value={state.openingHours} maxLength={200} onChange={(e) => set({ openingHours: e.target.value })} /></Field>
        <div className="flex justify-end">
          <Button type="button" onClick={save} disabled={saving} className="gap-2">
            {saving && <Loader2 className="size-4 animate-spin" />} Save showroom
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
