"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowRightLeft, LoaderCircle, Search, UserPlus } from "lucide-react"
import { toast } from "sonner"
import {
  searchAdvanceBalancesByNic,
  transferAdvancePayment,
  type AdvanceTransferHistoryRow,
  type AdvanceVehicleModelOption,
  type AvailableVehicleOption,
  type NicAdvanceMatch,
} from "@/app/actions/advances"
import { createCustomerOnTheFly } from "@/app/actions/customers"
import {
  bikeChoiceLabel,
  emptyBikeChoice,
  isBikeChosen,
  VehiclePicker,
  type BikeChoice,
} from "@/components/sales/advances/vehicle-picker"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { colomboDateKey } from "@/lib/dates"
import { nicEquals, normalizeNic } from "@/lib/nic"
import { cn } from "@/lib/utils"

const money = (n: number) =>
  `Rs. ${new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`

function useNicSearch() {
  const [term, setTerm] = React.useState("")
  const [results, setResults] = React.useState<NicAdvanceMatch[] | null>(null)
  const [loading, setLoading] = React.useState(false)
  // Answers can arrive out of order on a slow connection; only the newest search may update the screen.
  const latestRequest = React.useRef(0)

  async function run() {
    if (term.trim().length < 4) {
      toast.error("Enter at least 4 characters of the NIC.")
      return
    }
    const requestId = ++latestRequest.current
    setLoading(true)
    try {
      const found = await searchAdvanceBalancesByNic(term)
      if (requestId === latestRequest.current) setResults(found)
    } catch (error) {
      if (requestId === latestRequest.current) toast.error(error instanceof Error ? error.message : "Search failed.")
    } finally {
      if (requestId === latestRequest.current) setLoading(false)
    }
  }
  function reset() {
    latestRequest.current++ // forget any search still on its way
    setTerm("")
    setResults(null)
    setLoading(false)
  }
  /** Typing a new NIC drops the old answer, so results never sit beside a NIC they were not searched for. */
  function changeTerm(value: string) {
    latestRequest.current++
    setTerm(value)
    setResults(null)
    setLoading(false)
  }
  /** Shows a customer that was just added, as if the NIC had been searched. */
  function seed(nextTerm: string, nextResults: NicAdvanceMatch[]) {
    latestRequest.current++
    setTerm(nextTerm)
    setResults(nextResults)
    setLoading(false)
  }
  return { term, setTerm: changeTerm, results, loading, run, reset, seed }
}

/** Search a customer by NIC, see their unallocated advance, and move part or all of it to another customer. */
export function AdvanceTransferByNic({
  history,
  stock,
  models,
}: {
  history: AdvanceTransferHistoryRow[]
  stock: AvailableVehicleOption[]
  models: AdvanceVehicleModelOption[]
}) {
  const router = useRouter()
  const source = useNicSearch()
  const target = useNicSearch()
  const [advanceId, setAdvanceId] = React.useState("")
  const [targetId, setTargetId] = React.useState("")
  const [amount, setAmount] = React.useState("")
  const [note, setNote] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [serverError, setServerError] = React.useState<string | null>(null)
  // Optional: move the advance to another bike at the same time (default: keep the same bike).
  const [changeBike, setChangeBike] = React.useState(false)
  const [bikeChoice, setBikeChoice] = React.useState<BikeChoice>(emptyBikeChoice)
  // Quick-add of a receiving customer that is not in the system yet.
  const [addOpen, setAddOpen] = React.useState(false)
  const [adding, setAdding] = React.useState(false)
  const [newName, setNewName] = React.useState("")
  const [newNic, setNewNic] = React.useState("")
  const [newPhone, setNewPhone] = React.useState("")
  const [newAddress, setNewAddress] = React.useState("")

  const selectedAdvance = source.results?.flatMap((c) => c.advances).find((a) => a.id === advanceId) ?? null
  const sourceCustomer = source.results?.find((c) => c.advances.some((a) => a.id === advanceId)) ?? null
  const targetCustomer = target.results?.find((c) => c.id === targetId) ?? null
  const amountNumber = Number(amount)
  const amountValid = selectedAdvance !== null && amountNumber > 0 && amountNumber <= selectedAdvance.amount + 0.005
  // The money only moves when the full NIC of both people was typed (a part of a NIC finds them but does not verify them).
  const sourceVerified = nicEquals(sourceCustomer?.nic, source.term)
  const targetVerified = nicEquals(targetCustomer?.nic, target.term)
  const sameCustomer = Boolean(targetCustomer && sourceCustomer && targetCustomer.id === sourceCustomer.id)
  const bikeReady = !changeBike || isBikeChosen(bikeChoice)
  const canTransfer =
    sourceVerified && targetVerified && Boolean(selectedAdvance && targetCustomer && !sameCustomer && amountValid && bikeReady)
  const fromBike = selectedAdvance?.bikeModel ?? ""
  const toBike = changeBike ? bikeChoiceLabel(bikeChoice, stock, models) : null

  function chooseAdvance(id: string, balance: number) {
    setAdvanceId(id)
    setAmount(String(balance))
    setChangeBike(false)
    setBikeChoice(emptyBikeChoice)
  }

  function openAddCustomer() {
    setNewName("")
    setNewNic(target.term.trim())
    setNewPhone("")
    setNewAddress("")
    setAddOpen(true)
  }

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault()
    if (!newNic.trim()) {
      toast.error("Enter the NIC: the transfer is verified with the receiving customer's full NIC.")
      return
    }
    setAdding(true)
    try {
      const res = await createCustomerOnTheFly({
        name: newName.trim(),
        phone: newPhone.trim(),
        nic: newNic.trim(),
        address: newAddress.trim() || null,
      })
      if (!res.success || !res.customer) {
        toast.error(res.error || "Failed to create customer.")
        return
      }
      const created = res.customer
      if (res.alreadyExisted && !nicEquals(created.nic, newNic)) {
        toast.error(
          `A customer with this phone number already exists (${created.name}${created.nic ? `, NIC ${created.nic}` : ""}). Search them by NIC instead.`,
        )
        return
      }
      target.seed(newNic.trim(), [
        { id: created.id, name: created.name, nic: created.nic, phone: created.phone, availableBalance: 0, advances: [] },
      ])
      setTargetId(created.id)
      setAddOpen(false)
      toast.success(`${res.alreadyExisted ? "Found" : "Added"} ${created.name} and selected as the receiver.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create customer.")
    } finally {
      setAdding(false)
    }
  }

  async function transfer() {
    if (!selectedAdvance || !targetCustomer) return
    setSaving(true)
    setServerError(null)
    try {
      const result = await transferAdvancePayment(selectedAdvance.id, {
        targetCustomerId: targetCustomer.id,
        targetVehicleId: changeBike ? bikeChoice.vehicleId : "",
        targetVehicleModelId: changeBike ? bikeChoice.modelId : "",
        transferNote: note,
        transferAmount: amountNumber,
        // What was typed in the two NIC searches: the server checks each against the customer found.
        sourceNic: normalizeNic(source.term) ?? "",
        targetNic: normalizeNic(target.term) ?? "",
      })
      if (!result.success) {
        setServerError(result.error)
        toast.error(result.error)
        return
      }
      toast.success(
        `Transferred ${money(result.transferred)} to ${targetCustomer.name}. ${money(result.remaining)} left on the source advance.`,
      )
      setChangeBike(false)
      setBikeChoice(emptyBikeChoice)
      setAdvanceId("")
      setTargetId("")
      setAmount("")
      setNote("")
      // Clear the results: the balances shown are stale after a transfer.
      source.reset()
      target.reset()
      router.refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transfer failed."
      setServerError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ArrowRightLeft className="size-4 text-primary" /> Transfer by NIC
          </CardTitle>
          <CardDescription>
            Find the customer holding the advance, choose how much to move, then find who receives it.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">1. From (advance holder)</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void source.run()
              }}
              className="flex gap-2"
            >
              <Input
                value={source.term}
                onChange={(e) => source.setTerm(e.target.value)}
                placeholder="Source customer NIC"
                aria-label="Source customer NIC"
              />
              <Button type="submit" variant="outline" aria-busy={source.loading}>
                {source.loading ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
              </Button>
            </form>
            {source.results?.length === 0 && <p className="text-sm text-muted-foreground">No customer found with that NIC.</p>}
            {source.results?.map((customer) => (
              <div key={customer.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {customer.name} <span className="font-mono text-xs text-muted-foreground">{customer.nic}</span>
                  </p>
                  <p className="text-sm font-semibold">{money(customer.availableBalance)} available</p>
                </div>
                {customer.advances.length === 0 && (
                  <p className="text-xs text-muted-foreground">No unallocated advance.</p>
                )}
                {customer.advances.map((advance) => (
                  <label
                    key={advance.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-md border p-2 text-sm",
                      advance.id === advanceId && "border-primary bg-primary/5",
                    )}
                  >
                    <input
                      type="radio"
                      name="source-advance"
                      className="accent-[var(--primary)]"
                      checked={advance.id === advanceId}
                      onChange={() => chooseAdvance(advance.id, advance.amount)}
                    />
                    <span className="flex-1">
                      {money(advance.amount)} · {advance.bikeModel}
                    </span>
                    <span className="text-xs text-muted-foreground">{colomboDateKey(new Date(advance.advanceDate))}</span>
                  </label>
                ))}
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">2. To (receiving customer)</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void target.run()
              }}
              className="flex gap-2"
            >
              <Input
                value={target.term}
                onChange={(e) => target.setTerm(e.target.value)}
                placeholder="Receiving customer NIC"
                aria-label="Receiving customer NIC"
              />
              <Button type="submit" variant="outline" aria-busy={target.loading}>
                {target.loading ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
              </Button>
            </form>
            {target.results?.length === 0 && <p className="text-sm text-muted-foreground">No customer found with that NIC.</p>}
            {target.results?.map((customer) => (
              <label
                key={customer.id}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm",
                  customer.id === targetId && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="target-customer"
                  className="accent-[var(--primary)]"
                  checked={customer.id === targetId}
                  onChange={() => setTargetId(customer.id)}
                />
                <span className="flex-1">
                  {customer.name} <span className="font-mono text-xs text-muted-foreground">{customer.nic}</span>
                </span>
                <span className="text-xs text-muted-foreground">holds {money(customer.availableBalance)}</span>
              </label>
            ))}
            {target.results?.length === 0 && (
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={openAddCustomer}>
                <UserPlus className="size-4" /> Add this customer
              </Button>
            )}

            <div className="space-y-2 pt-2">
              <Label htmlFor="transfer-amount">3. Amount to transfer (Rs.)</Label>
              <Input
                id="transfer-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                disabled={!selectedAdvance}
                onChange={(e) => setAmount(e.target.value)}
              />
              {selectedAdvance && (
                <p className={cn("text-xs", amountValid || !amount ? "text-muted-foreground" : "text-destructive")}>
                  Up to {money(selectedAdvance.amount)}. Remaining after transfer:{" "}
                  {money(Math.max(0, selectedAdvance.amount - (Number.isFinite(amountNumber) ? amountNumber : 0)))}
                </p>
              )}
              <Label htmlFor="transfer-note">Note (optional)</Label>
              <Input id="transfer-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
              {sameCustomer && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  Same customer — use Change bike instead. (Advance Payments → ⋯ → Change bike, or the table below.)
                </p>
              )}
              {selectedAdvance && targetCustomer && !sameCustomer && !(sourceVerified && targetVerified) && (
                <p className="text-xs text-amber-600">
                  Verify both customers: type the full NIC of the advance holder and of the receiving customer in the two
                  search boxes. A part of a NIC finds a customer but does not verify them.
                </p>
              )}
              {selectedAdvance && (
                <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-semibold">4. Bike (optional)</p>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="bike-mode"
                      className="accent-[var(--primary)]"
                      checked={!changeBike}
                      onChange={() => setChangeBike(false)}
                    />
                    Keep the same bike ({fromBike})
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="bike-mode"
                      className="accent-[var(--primary)]"
                      checked={changeBike}
                      onChange={() => setChangeBike(true)}
                    />
                    Also change bike
                  </label>
                  {changeBike && (
                    <VehiclePicker
                      vehicles={stock}
                      models={models}
                      value={bikeChoice}
                      onChange={setBikeChoice}
                      currentVehicleId={selectedAdvance.vehicleId}
                      idPrefix="transfer-bike"
                    />
                  )}
                </div>
              )}
              {selectedAdvance && targetCustomer && !sameCustomer && (
                <p className="rounded-md bg-muted/50 p-2 text-xs" data-testid="transfer-summary">
                  <span className="font-semibold">{sourceCustomer?.name}</span> →{" "}
                  <span className="font-semibold">{targetCustomer.name}</span>,{" "}
                  {toBike ? (
                    <>
                      {fromBike} → <span className="font-semibold">{toBike}</span>
                    </>
                  ) : (
                    <>same bike ({fromBike})</>
                  )}
                </p>
              )}
              {serverError && (
                <p role="alert" data-testid="transfer-error" className="text-xs font-medium text-destructive">
                  {serverError}
                </p>
              )}
              <Button type="button" onClick={transfer} disabled={!canTransfer || saving}>
                {saving && <LoaderCircle className="size-4 animate-spin" />} Transfer advance
              </Button>
            </div>
          </section>
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Transfer history</CardTitle>
          <CardDescription>Every transfer, newest first. Records can&apos;t be edited or deleted.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Vehicle</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>By</TableHead>
                <TableHead>Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    No transfers yet.
                  </TableCell>
                </TableRow>
              )}
              {history.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{colomboDateKey(new Date(row.transferDate))}</TableCell>
                  <TableCell>
                    {row.fromCustomer} <span className="font-mono text-xs text-muted-foreground">{row.fromNic}</span>
                  </TableCell>
                  <TableCell>
                    {row.toCustomer} <span className="font-mono text-xs text-muted-foreground">{row.toNic ?? ""}</span>
                  </TableCell>
                  <TableCell className="max-w-56 text-xs" data-testid="transfer-vehicle">
                    {!row.fromVehicle && !row.toVehicle ? (
                      "-"
                    ) : row.vehicleChanged ? (
                      <>
                        {row.fromVehicle} → <span className="font-semibold">{row.toVehicle}</span>
                      </>
                    ) : (
                      <>{row.toVehicle ?? row.fromVehicle} (same bike)</>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{money(row.amount)}</TableCell>
                  <TableCell>{row.transferredBy ?? "-"}</TableCell>
                  <TableCell className="max-w-56 truncate" title={row.note ?? ""}>
                    {row.note ?? "-"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={addOpen} onOpenChange={(next) => !adding && setAddOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add receiving customer</DialogTitle>
            <DialogDescription>
              The transfer is verified with the receiver&apos;s full NIC. A NIC already used by another customer is refused.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={addCustomer} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="recv-name">Full name *</Label>
              <Input id="recv-name" required value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recv-nic">NIC *</Label>
              <Input id="recv-nic" required value={newNic} onChange={(e) => setNewNic(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recv-phone">Phone *</Label>
              <Input id="recv-phone" type="tel" required value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recv-address">Address</Label>
              <Input id="recv-address" value={newAddress} onChange={(e) => setNewAddress(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)} disabled={adding}>
                Cancel
              </Button>
              <Button type="submit" disabled={adding}>
                {adding && <LoaderCircle className="size-4 animate-spin" />} Save &amp; select
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
