"use client"

import * as React from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ImageUploader } from "@/components/ui/image-uploader"
import {
  Palette,
  Sparkles,
  Building2,
  Phone,
  ImageIcon,
  CheckCircle2,
  Bike,
  Zap,
  Gauge,
  BatteryCharging,
  Loader2,
  ExternalLink,
  Eye,
} from "lucide-react"
import { toast } from "sonner"
import { updateDealershipAppearance } from "@/app/actions/dealership"
import Link from "next/link"
import { SettingsPageHeader } from "@/components/settings/settings-page-header"

interface AppearanceSettingsProps {
  initialData: {
    businessName: string
    subdomain: string | null
    domain: string | null
    phone: string | null
    logoUrl: string | null
    legalName: string | null
    brNumber: string | null
    vatNumber: string | null
    email: string | null
    website: string | null
    invoiceTerms: string | null
    phone2: string | null
    address: string | null
    tagline: string | null
    primaryColor: string | null
    secondaryColor: string | null
  }
}

const themeColors = [
  { id: "cyan", name: "Electric Cyan", primary: "bg-cyan-500", text: "text-cyan-600 dark:text-cyan-400", border: "border-cyan-500/30", ring: "ring-cyan-500" },
  { id: "emerald", name: "Emerald Eco", primary: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400", border: "border-emerald-500/30", ring: "ring-emerald-500" },
  { id: "indigo", name: "Royal Indigo", primary: "bg-indigo-600", text: "text-indigo-600 dark:text-indigo-400", border: "border-indigo-500/30", ring: "ring-indigo-500" },
  { id: "blue", name: "Volt Blue", primary: "bg-blue-600", text: "text-blue-600 dark:text-blue-400", border: "border-blue-500/30", ring: "ring-blue-500" },
]

export function AppearanceSettings({ initialData }: AppearanceSettingsProps) {
  const [businessName, setBusinessName] = React.useState(initialData.businessName || "")
  const [phone, setPhone] = React.useState(initialData.phone || "")
  const [logoUrl, setLogoUrl] = React.useState(initialData.logoUrl || "")
  const [legalName, setLegalName] = React.useState(initialData.legalName || "")
  const [brNumber, setBrNumber] = React.useState(initialData.brNumber || "")
  const [vatNumber, setVatNumber] = React.useState(initialData.vatNumber || "")
  const [orgEmail, setOrgEmail] = React.useState(initialData.email || "")
  const [website, setWebsite] = React.useState(initialData.website || "")
  const [invoiceTerms, setInvoiceTerms] = React.useState(initialData.invoiceTerms || "")
  const [phone2, setPhone2] = React.useState(initialData.phone2 || "")
  const [address, setAddress] = React.useState(initialData.address || "")
  const [letterheadTagline, setLetterheadTagline] = React.useState(initialData.tagline || "")
  const [primaryColor, setPrimaryColor] = React.useState(initialData.primaryColor || "#123a7a")
  const [secondaryColor, setSecondaryColor] = React.useState(initialData.secondaryColor || "#d4a72c")
  const [selectedTheme, setSelectedTheme] = React.useState("cyan")
  const [headline, setHeadline] = React.useState("Electrify Your Ride With Zero Emissions")
  const [tagline, setTagline] = React.useState("Explore live electric bike and scooter stock with transparent prices and instant lease quotes.")
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  const activeTheme = themeColors.find((t) => t.id === selectedTheme) || themeColors[0]

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)

    try {
      const res = await updateDealershipAppearance({
        businessName,
        phone,
        logoUrl,
        legalName,
        brNumber,
        vatNumber,
        email: orgEmail,
        website,
        invoiceTerms,
        phone2,
        address,
        tagline: letterheadTagline,
        primaryColor,
        secondaryColor,
      })

      if (res.success) {
        toast.success(res.message)
      } else {
        toast.error(res.message || "Failed to update appearance.")
      }
    } catch {
      toast.error("An unexpected error occurred.")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        page="appearance"
        actions={
          initialData.subdomain ? (
            <Link
              href={`/site/${initialData.subdomain}`}
              target="_blank"
              className="inline-flex items-center gap-1.5 text-xs text-primary font-semibold hover:underline"
            >
              <span>Preview Live Showroom</span>
              <ExternalLink className="size-3.5" />
            </Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Settings Form (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          <form onSubmit={handleSave} className="space-y-6">
            {/* Card 1: Brand Identity */}
            <Card className="border border-border/80 shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Building2 className="size-4 text-primary" />
                  Brand Identity & Contact
                </CardTitle>
                <CardDescription className="text-xs">
                  Your official trade name and phone number rendered across your public website.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5 pt-0">
                <div className="space-y-1">
                  <Label htmlFor="bizName" className="text-xs font-semibold">
                    Dealership Brand Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="bizName"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Apex EV Motors"
                    required
                    className="h-9 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="contactPhone" className="text-xs font-semibold">
                      Public Inquiries Phone
                    </Label>
                    <Input
                      id="contactPhone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. +94 11 234 5678"
                      className="h-9 text-xs"
                    />
                  </div>

                  <ImageUploader
                    type="branding"
                    value={logoUrl}
                    onChange={setLogoUrl}
                    label="Dealership logo"
                    helperText="PNG, JPG or WebP up to 10MB. Shown on your public showroom."
                  />
                </div>
              </CardContent>
            </Card>

            {/* Invoice & legal details */}
            <Card className="border border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle className="text-sm font-bold">Invoice &amp; legal details</CardTitle>
                <CardDescription className="text-xs">
                  Printed on invoices. With a VAT number the sale document is titled TAX INVOICE; without one it is titled
                  INVOICE. Anything left empty is simply not printed.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="legalName" className="text-xs font-semibold">Legal / trading name</Label>
                  <Input id="legalName" value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Defaults to the dealership name" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brNumber" className="text-xs font-semibold">Business registration (BR) no.</Label>
                  <Input id="brNumber" value={brNumber} onChange={(e) => setBrNumber(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="vatNumber" className="text-xs font-semibold">VAT registration / TIN no.</Label>
                  <Input id="vatNumber" value={vatNumber} onChange={(e) => setVatNumber(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="orgEmail" className="text-xs font-semibold">Email</Label>
                  <Input id="orgEmail" type="email" value={orgEmail} onChange={(e) => setOrgEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone2" className="text-xs font-semibold">Second phone number</Label>
                  <Input id="phone2" value={phone2} onChange={(e) => setPhone2(e.target.value)} placeholder="The first number is the dealership phone above" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="letterheadTagline" className="text-xs font-semibold">Tagline</Label>
                  <Input id="letterheadTagline" value={letterheadTagline} onChange={(e) => setLetterheadTagline(e.target.value)} placeholder="e.g. Authorized EV Dealership" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="orgAddress" className="text-xs font-semibold">Address</Label>
                  <Input id="orgAddress" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Shown on the invoice letterhead" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="primaryColor" className="text-xs font-semibold">Letterhead primary colour</Label>
                  <div className="flex items-center gap-2">
                    <input id="primaryColor" type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border bg-background p-1" />
                    <Input value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} maxLength={7} className="font-mono" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="secondaryColor" className="text-xs font-semibold">Letterhead secondary (accent) colour</Label>
                  <div className="flex items-center gap-2">
                    <input id="secondaryColor" type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border bg-background p-1" />
                    <Input value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} maxLength={7} className="font-mono" />
                  </div>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="orgWebsite" className="text-xs font-semibold">Website</Label>
                  <Input id="orgWebsite" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="e.g. jayakodigroup.lk (defaults to your custom domain)" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="invoiceTerms" className="text-xs font-semibold">Terms &amp; conditions</Label>
                  <textarea
                    id="invoiceTerms"
                    rows={3}
                    maxLength={2000}
                    value={invoiceTerms}
                    onChange={(e) => setInvoiceTerms(e.target.value)}
                    placeholder="One term per line. Leave empty to use the standard terms."
                    className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Card 2: Hero Banner Content */}
            <Card className="border border-border/80 shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="size-4 text-amber-500" />
                  Storefront Hero Banner Content
                </CardTitle>
                <CardDescription className="text-xs">
                  Catch your customers' attention with compelling headlines on your homepage.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5 pt-0">
                <div className="space-y-1">
                  <Label htmlFor="headline" className="text-xs font-semibold">
                    Hero Headline
                  </Label>
                  <Input
                    id="headline"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="e.g. Electrify Your Ride With Zero Emissions"
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="tagline" className="text-xs font-semibold">
                    Promotional Tagline
                  </Label>
                  <Input
                    id="tagline"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="e.g. Explore live electric bike stock..."
                    className="h-9 text-xs"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Card 3: Theme Color Palette */}
            <Card className="border border-border/80 shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Palette className="size-4 text-cyan-500" />
                  Storefront Accent Theme
                </CardTitle>
                <CardDescription className="text-xs">
                  Pick the electric color palette for storefront badges, CTA buttons, and specs highlights.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {themeColors.map((theme) => {
                    const isSelected = selectedTheme === theme.id
                    return (
                      <button
                        type="button"
                        key={theme.id}
                        onClick={() => setSelectedTheme(theme.id)}
                        className={`p-3 rounded-xl border flex flex-col items-center gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? `border-primary bg-primary/5 shadow-xs ring-1 ${theme.ring}`
                            : "border-border/70 hover:border-primary/40 hover:bg-muted/30"
                        }`}
                      >
                        <div className={`size-6 rounded-full ${theme.primary} shadow-xs`} />
                        <span className="text-xs font-bold text-foreground">{theme.name}</span>
                        {isSelected && (
                          <Badge variant="outline" className="text-[9px] py-0 px-1 font-semibold">
                            Active
                          </Badge>
                        )}
                      </button>
                    )
                  })}
                </div>
              </CardContent>
              <CardFooter className="pt-2 border-t">
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto h-9 text-xs bg-primary text-primary-foreground font-semibold"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                      Saving Appearance...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-1.5 size-3.5" />
                      Save Appearance Settings
                    </>
                  )}
                </Button>
              </CardFooter>
            </Card>
          </form>
        </div>

        {/* Right Column: Live Interactive Preview (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-muted-foreground">
            <Eye className="size-3.5" />
            <span>Storefront Live Preview</span>
          </div>

          {/* Mini Storefront Preview Box */}
          <div className="rounded-2xl border border-border/80 bg-background overflow-hidden shadow-md">
            {/* Browser top-bar mockup */}
            <div className="bg-muted/70 px-3.5 py-2 border-b flex items-center justify-between text-[11px] text-muted-foreground font-mono">
              <div className="flex items-center gap-1.5">
                <div className="size-2 rounded-full bg-red-400" />
                <div className="size-2 rounded-full bg-amber-400" />
                <div className="size-2 rounded-full bg-emerald-400" />
              </div>
              <span className="truncate max-w-[200px]">
                https://{initialData.subdomain || "dealership"}.evsalepos.com
              </span>
              <div className="size-3" />
            </div>

            {/* Mini Showroom Hero Preview */}
            <div className="p-4 bg-gradient-to-b from-card via-card/90 to-background border-b text-center space-y-2">
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${activeTheme.border} ${activeTheme.text}`}>
                <Sparkles className="size-2.5" />
                Certified EV Bike Dealer
              </span>
              <h3 className="text-sm font-black text-foreground">
                {headline || "Electrify Your Ride With Zero Emissions"}
              </h3>
              <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">
                {tagline}
              </p>
              <div className="pt-1">
                <span className={`inline-block text-[10px] text-white font-bold px-3 py-1 rounded-lg ${activeTheme.primary}`}>
                  Explore Available EV Bikes
                </span>
              </div>
            </div>

            {/* Mini EV Bike Card Preview */}
            <div className="p-3 bg-muted/20 space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Sample Card Preview
              </div>

              <div className="rounded-xl border bg-card p-3 shadow-xs space-y-2.5">
                <div className="relative h-24 rounded-lg bg-gradient-to-br from-slate-900 to-indigo-950 flex flex-col items-center justify-center text-white">
                  <Bike className="size-8 text-cyan-400" />
                  <span className="text-[9px] font-mono text-slate-300 mt-1">Apex 2000W Scooter</span>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-muted-foreground">Volt Motors</span>
                    <h4 className="text-xs font-bold text-foreground">Apex 2000W GT</h4>
                  </div>
                  <span className="text-xs font-black text-foreground">Rs. 2,450</span>
                </div>

                {/* 3-Col EV Bike Specs Preview */}
                <div className="grid grid-cols-3 gap-1 p-1.5 rounded-lg bg-muted/50 border text-center text-[10px]">
                  <div>
                    <span className="text-muted-foreground text-[9px] flex items-center justify-center gap-0.5">
                      <Zap className="size-2.5 text-amber-500" /> Motor
                    </span>
                    <span className="font-bold text-foreground">2000W</span>
                  </div>
                  <div className="border-x border-border/60">
                    <span className="text-muted-foreground text-[9px] flex items-center justify-center gap-0.5">
                      <Gauge className="size-2.5 text-cyan-500" /> Range
                    </span>
                    <span className="font-bold text-foreground">120km</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground text-[9px] flex items-center justify-center gap-0.5">
                      <BatteryCharging className="size-2.5 text-emerald-500" /> Battery
                    </span>
                    <span className="font-bold text-foreground">60V 32Ah</span>
                  </div>
                </div>

                <Button size="sm" className={`w-full h-7 text-[10px] font-bold text-white ${activeTheme.primary}`}>
                  Reserve / Inquire EV Bike
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
