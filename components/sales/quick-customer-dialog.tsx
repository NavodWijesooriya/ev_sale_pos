"use client"

import * as React from "react"
import { toast } from "sonner"
import { LoaderCircle, UserPlus } from "lucide-react"
import { createCustomerForPos, type PosCustomer } from "@/app/actions/customers"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface QuickCustomerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the new customer, or with the existing one the cashier chose to use. */
  onCustomer: (customer: PosCustomer) => void | Promise<void>
}

const empty = { name: "", nic: "", phone: "", address: "", tin: "", email: "" }

/**
 * "+ New customer" in New Sale. The NIC is unique per dealership: if it already belongs to someone, nothing is created and the
 * cashier can use that customer instead.
 */
export function QuickCustomerDialog({ open, onOpenChange, onCustomer }: QuickCustomerDialogProps) {
  const [values, setValues] = React.useState(empty)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [existing, setExisting] = React.useState<PosCustomer | null>(null)

  const set = (key: keyof typeof empty) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues((current) => ({ ...current, [key]: event.target.value }))
    setError(null)
    if (key === "nic") setExisting(null)
  }

  function close(next: boolean) {
    if (saving) return
    if (!next) {
      setValues(empty)
      setError(null)
      setExisting(null)
    }
    onOpenChange(next)
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    event.stopPropagation() // this form sits inside the sale form (React bubbles through portals): never submit the sale
    setSaving(true)
    setError(null)
    setExisting(null)
    try {
      const result = await createCustomerForPos({
        name: values.name,
        nic: values.nic,
        phone: values.phone,
        address: values.address,
        tinNumber: values.tin,
        email: values.email,
      })
      if (result.success) {
        toast.success(`${result.customer.name} added.`)
        await onCustomer(result.customer)
        setValues(empty)
        onOpenChange(false)
      } else if (result.existing) {
        setExisting(result.existing)
      } else {
        setError(result.error)
        toast.error(result.error)
      }
    } catch (caught) {
      const text = caught instanceof Error ? caught.message : "Could not create the customer."
      setError(text)
      toast.error(text)
    } finally {
      setSaving(false)
    }
  }

  async function useExisting() {
    if (!existing) return
    await onCustomer(existing)
    setValues(empty)
    setExisting(null)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-5" /> New customer
          </DialogTitle>
          <DialogDescription>Added to your customers as usual, and selected for this sale.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3" data-testid="quick-customer-form">
          <div className="space-y-1.5">
            <Label htmlFor="qc-name">Name *</Label>
            <Input id="qc-name" value={values.name} onChange={set("name")} maxLength={120} autoComplete="off" required />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="qc-nic">NIC / Passport *</Label>
              <Input id="qc-nic" value={values.nic} onChange={set("nic")} maxLength={64} autoComplete="off" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qc-phone">Phone *</Label>
              <Input id="qc-phone" type="tel" value={values.phone} onChange={set("phone")} maxLength={32} autoComplete="off" required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qc-address">Address *</Label>
            <Input id="qc-address" value={values.address} onChange={set("address")} maxLength={500} autoComplete="off" required />
            <p className="text-xs text-muted-foreground">Needed for the RMV registration.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="qc-tin">
                TIN <span className="text-xs font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id="qc-tin" value={values.tin} onChange={set("tin")} maxLength={20} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qc-email">
                Email <span className="text-xs font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id="qc-email" type="email" value={values.email} onChange={set("email")} maxLength={254} autoComplete="off" />
            </div>
          </div>

          {existing && (
            <div role="alert" data-testid="quick-customer-exists" className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p className="font-semibold text-amber-800 dark:text-amber-300">Customer already exists</p>
              <p>
                This NIC / passport belongs to <strong>{existing.name}</strong> ({existing.phone}). No new customer was created.
              </p>
              <Button type="button" size="sm" onClick={useExisting} data-testid="use-existing-customer">
                Use this customer
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" data-testid="quick-customer-error" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} data-testid="save-quick-customer">
              {saving && <LoaderCircle className="size-4 animate-spin" />} Save customer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
