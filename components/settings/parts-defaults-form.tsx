"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { savePartsDefaults, type PartsDefaults } from "@/app/actions/parts-vendors"
import { SettingsPageHeader } from "@/components/settings/settings-page-header"
import { nativeSelectClass } from "@/components/suppliers/shared"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { PartsCommissionBasisKey, PartsMarginRuleKey } from "@/lib/parts"

export function PartsDefaultsForm({ defaults }: { defaults: PartsDefaults }) {
  const router = useRouter()
  const [creditDays, setCreditDays] = React.useState(String(defaults.creditDays))
  const [margin, setMargin] = React.useState(String(defaults.marginPercent))
  const [rule, setRule] = React.useState<PartsMarginRuleKey>(defaults.marginRule === "DISCOUNT_OFF_LIST" ? "SUPPLIER_COMMISSION" : defaults.marginRule)
  const [basis, setBasis] = React.useState<PartsCommissionBasisKey>(defaults.commissionBasis)
  const [saving, setSaving] = React.useState(false)

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await savePartsDefaults({ creditDays: Number(creditDays), marginPercent: Number(margin), marginRule: rule as "SUPPLIER_COMMISSION" | "MARKUP_ON_COST", commissionBasis: basis })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <SettingsPageHeader page="parts" description="Used for every supplier that has no value of its own. Each supplier can override them in Supplier Management." />
      <Card>
        <CardHeader>
          <CardTitle>Spare parts &amp; accessories from suppliers</CardTitle>
          <CardDescription>
            Supplier commission: the supplier is paid the full list price and parts are sold at it; the supplier pays you a commission (the %) on the parts sold or purchased, monthly. Markup on cost: selling price = cost x (1 + %).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Label htmlFor="pd-days">Credit days</Label>
            <Input id="pd-days" type="number" min={0} max={365} step={1} value={creditDays} onChange={(e) => setCreditDays(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pd-rule">Pricing rule</Label>
            <select id="pd-rule" className={nativeSelectClass} value={rule} onChange={(e) => setRule(e.target.value as PartsMarginRuleKey)}>
              <option value="SUPPLIER_COMMISSION">Supplier commission</option>
              <option value="MARKUP_ON_COST">Markup on cost</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pd-margin">{rule === "MARKUP_ON_COST" ? "Markup %" : "Parts commission %"}</Label>
            <Input id="pd-margin" type="number" min={0} max={94} step="0.1" value={margin} onChange={(e) => setMargin(e.target.value)} required />
          </div>
          {rule === "SUPPLIER_COMMISSION" && (
            <div className="space-y-2">
              <Label htmlFor="pd-basis">Commission based on</Label>
              <select id="pd-basis" className={nativeSelectClass} value={basis} onChange={(e) => setBasis(e.target.value as PartsCommissionBasisKey)}>
                <option value="SOLD">Parts sold (default)</option>
                <option value="PURCHASED">Parts purchased (GRN)</option>
              </select>
            </div>
          )}
        </CardContent>
      </Card>
      <Button type="submit" disabled={saving}>
        {saving && <LoaderCircle className="size-4 animate-spin" />} Save defaults
      </Button>
    </form>
  )
}
