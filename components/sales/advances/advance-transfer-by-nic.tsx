"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowRightLeft, LoaderCircle, UserPlus } from "lucide-react"
import { toast } from "sonner"
import {
  searchAdvanceBalancesByNic,
  searchTransferReceivers,
  transferAdvancePayment,
  type AdvanceTransferHistoryRow,
  type AdvanceVehicleModelOption,
  type AvailableVehicleOption,
  type TransferReceiverOption,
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
import { isSriLankanNic, nicEquals, normalizeNic } from "@/lib/nic"
import { cn } from "@/lib/utils"

const money = (n: number) =>
  `Rs. ${new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`

/**
 * Runs `fetcher` for `key` after a pause in typing (or at once for `immediateKey`). A key that is no longer current
 * never updates the screen, so a slow answer cannot show beside a newer search. Results are derived from the key, so
 * nothing needs resetting when the input becomes invalid.
 */
function useDebouncedSearch<T>(
  key: string | null,
  fetcher: (value: string) => Promise<T>,
  options: { delay?: number; immediateKey?: string | null; onResult?: (data: T, value: string) => void } = {},
) {
  const { delay = 300, immediateKey = null, onResult } = options
  const [state, setState] = React.useState<{ key: string; data: T | null; error: string | null } | null>(null)
  const fetcherRef = React.useRef(fetcher)
  const onResultRef = React.useRef(onResult)
  React.useEffect(() => {
    fetcherRef.current = fetcher
    onResultRef.current = onResult
  })

  React.useEffect(() => {
    if (!key) return
    let stale = false
    const timer = setTimeout(
      async () => {
        const value = key.slice(key.indexOf("|") + 1)
        try {
          const data = await fetcherRef.current(value)
          if (stale) return
          setState({ key, data, error: null })
          onResultRef.current?.(data, value)
        } catch (error) {
          if (!stale) setState({ key, data: null, error: error instanceof Error ? error.message : "Search failed." })
        }
      },
      immediateKey === key ? 0 : delay,
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [key, delay, immediateKey])

  const current = key && state?.key === key ? state : null
  return { data: current?.data ?? null, error: current?.error ?? null, loading: Boolean(key) && !current }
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
  // Bumped after a transfer so a repeated search for the same NIC fetches fresh balances.
  const [version, setVersion] = React.useState(0)
  const [sourceTerm, setSourceTerm] = React.useState("")
  const [sourceEnterKey, setSourceEnterKey] = React.useState<string | null>(null)
  const [receiverTerm, setReceiverTerm] = React.useState("")
  const [receiver, setReceiver] = React.useState<TransferReceiverOption | null>(null)
  const [advanceId, setAdvanceId] = React.useState("")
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

  // Advance holder: searched automatically once a COMPLETE valid NIC is typed (no partial matching).
  const sourceNic = normalizeNic(sourceTerm)
  const sourceNicValid = Boolean(sourceNic && isSriLankanNic(sourceNic))
  const sourceKey = sourceNicValid ? `${version}|${sourceNic}` : null
  const sourceSearch = useDebouncedSearch(sourceKey, searchAdvanceBalancesByNic, { immediateKey: sourceEnterKey })
  const sourceResults = sourceSearch.data

  // Receiver: suggestions from 3 characters (name, phone or NIC). A full NIC with an exact match selects that customer.
  const receiverQuery = receiverTerm.trim()
  const receiverKey = !receiver && receiverQuery.length >= 3 ? `${version}|${receiverQuery}` : null
  const receiverSearch = useDebouncedSearch(receiverKey, searchTransferReceivers, {
    onResult: (found, query) => {
      const nic = normalizeNic(query)
      if (!nic || !isSriLankanNic(nic)) return
      const exact = found.filter((c) => nicEquals(c.nic, nic))
      if (exact.length === 1) pickReceiver(exact[0])
    },
  })
  const suggestions = receiverSearch.data

  const selectedAdvance = sourceResults?.flatMap((c) => c.advances).find((a) => a.id === advanceId) ?? null
  const sourceCustomer = sourceResults?.find((c) => c.advances.some((a) => a.id === advanceId)) ?? null
  const amountNumber = Number(amount)
  const amountValid = selectedAdvance !== null && amountNumber > 0 && amountNumber <= selectedAdvance.amount + 0.005
  // The money only moves for the advance holder whose FULL NIC was typed (checked again on the server).
  const sourceVerified = nicEquals(sourceCustomer?.nic, sourceTerm)
  const sameCustomer = Boolean(receiver && sourceCustomer && receiver.id === sourceCustomer.id)
  const bikeReady = !changeBike || isBikeChosen(bikeChoice)
  const canTransfer = sourceVerified && Boolean(selectedAdvance && receiver && !sameCustomer && amountValid && bikeReady)
  const fromBike = selectedAdvance?.bikeModel ?? ""
  const toBike = changeBike ? bikeChoiceLabel(bikeChoice, stock, models) : null

  function pickReceiver(customer: TransferReceiverOption) {
    setReceiver(customer)
    setReceiverTerm("")
  }

  function chooseAdvance(id: string, balance: number) {
    setAdvanceId(id)
    setAmount(String(balance))
    setChangeBike(false)
    setBikeChoice(emptyBikeChoice)
  }

  function openAddCustomer() {
    const typed = receiverTerm.trim()
    const asNic = normalizeNic(typed)
    const isNic = Boolean(asNic && isSriLankanNic(asNic))
    setNewNic(isNic ? (asNic as string) : "")
    setNewPhone(!isNic && /^[\d+\s-]{7,}$/.test(typed) ? typed : "")
    setNewName(!isNic && /[a-zA-Z]/.test(typed) ? typed : "")
    setNewAddress("")
    setAddOpen(true)
  }

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault()
    setAdding(true)
    try {
      const res = await createCustomerOnTheFly({
        name: newName.trim(),
        phone: newPhone.trim(),
        nic: newNic.trim() || null,
        address: newAddress.trim() || null,
      })
      if (!res.success || !res.customer) {
        toast.error(res.error || "Failed to create customer.")
        return
      }
      const created = res.customer
      if (res.alreadyExisted && newNic.trim() && !nicEquals(created.nic, newNic)) {
        toast.error(
          `A customer with this phone number already exists (${created.name}${created.nic ? `, NIC ${created.nic}` : ""}). Search them instead.`,
        )
        return
      }
      pickReceiver({ id: created.id, name: created.name, nic: created.nic, phone: created.phone })
      setAddOpen(false)
      toast.success(`${res.alreadyExisted ? "Found" : "Added"} ${created.name} and selected as the receiver.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create customer.")
    } finally {
      setAdding(false)
    }
  }

  async function transfer() {
    if (!selectedAdvance || !receiver) return
    setSaving(true)
    setServerError(null)
    try {
      const result = await transferAdvancePayment(selectedAdvance.id, {
        targetCustomerId: receiver.id,
        targetVehicleId: changeBike ? bikeChoice.vehicleId : "",
        targetVehicleModelId: changeBike ? bikeChoice.modelId : "",
        transferNote: note,
        transferAmount: amountNumber,
        // The advance holder's full NIC, as typed (normalised): the server checks it against the holder.
        sourceNic: sourceNic ?? "",
      })
      if (!result.success) {
        setServerError(result.error)
        toast.error(result.error)
        return
      }
      toast.success(
        `Transferred ${money(result.transferred)} to ${receiver.name}. ${money(result.remaining)} left on the source advance.`,
      )
      setChangeBike(false)
      setBikeChoice(emptyBikeChoice)
      setAdvanceId("")
      setAmount("")
      setNote("")
      // Clear the searches: the balances shown are stale after a transfer.
      setSourceTerm("")
      setReceiver(null)
      setReceiverTerm("")
      setVersion((v) => v + 1)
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
            Type the advance holder&apos;s full NIC (the search starts by itself), choose how much to move, then pick who receives it.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">1. From (advance holder)</h3>
            <div className="relative">
              <Input
                value={sourceTerm}
                onChange={(e) => {
                  setSourceTerm(e.target.value)
                  setAdvanceId("")
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    if (sourceKey) setSourceEnterKey(sourceKey)
                  }
                }}
                placeholder="Advance holder's full NIC"
                aria-label="Source customer NIC"
                autoComplete="off"
              />
              {sourceSearch.loading && (
                <LoaderCircle className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
              )}
            </div>
            {sourceTerm.trim() && !sourceNicValid && (
              <p className="text-xs text-muted-foreground">
                Type the full NIC (9 digits + V or X, or 12 digits). The search starts by itself.
              </p>
            )}
            {sourceSearch.loading && <p className="text-sm text-muted-foreground">Searching…</p>}
            {sourceSearch.error && <p className="text-sm text-destructive">{sourceSearch.error}</p>}
            {sourceResults?.length === 0 && <p className="text-sm text-muted-foreground">No customer with this NIC.</p>}
            {sourceResults?.map((customer) => (
              <div key={customer.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {customer.name} <span className="font-mono text-xs text-muted-foreground">{customer.nic}</span>
                  </p>
                  <p className="text-sm font-semibold">{money(customer.availableBalance)} available</p>
                </div>
                {customer.advances.length === 0 && (
                  <p className="text-xs text-muted-foreground">Customer found but has no pending advances.</p>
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
            {receiver ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary bg-primary/5 p-3 text-sm">
                <div>
                  <p className="font-medium">{receiver.name}</p>
                  <p className="text-xs text-muted-foreground" data-testid="receiver-nic">
                    NIC: <span className="font-mono">{receiver.nic ?? "not on file"}</span> · {receiver.phone}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setReceiver(null)}>
                  Change
                </Button>
              </div>
            ) : (
              <div className="relative">
                <Input
                  value={receiverTerm}
                  onChange={(e) => setReceiverTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return
                    e.preventDefault()
                    const nic = normalizeNic(receiverTerm)
                    const pick = suggestions?.find((c) => nicEquals(c.nic, nic)) ?? suggestions?.[0]
                    if (pick) pickReceiver(pick)
                  }}
                  placeholder="Receiving customer: name, phone or NIC"
                  aria-label="Receiving customer"
                  autoComplete="off"
                />
                {receiverSearch.loading && (
                  <LoaderCircle className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                )}
                {receiverQuery.length > 0 && receiverQuery.length < 3 && (
                  <p className="mt-1 text-xs text-muted-foreground">Type at least 3 characters.</p>
                )}
                {receiverKey && !receiverSearch.loading && (
                  <div role="listbox" aria-label="Customer suggestions" className="mt-1 rounded-lg border bg-popover p-1 shadow-sm">
                    {receiverSearch.error && <p className="p-2 text-xs text-destructive">{receiverSearch.error}</p>}
                    {suggestions?.map((customer) => (
                      <button
                        key={customer.id}
                        type="button"
                        role="option"
                        aria-selected={false}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent"
                        onClick={() => pickReceiver(customer)}
                      >
                        <span className="font-medium">{customer.name}</span>
                        <span className="text-xs text-muted-foreground">
                          <span className="font-mono">{customer.nic ?? "no NIC"}</span> · {customer.phone}
                        </span>
                      </button>
                    ))}
                    {suggestions?.length === 0 && (
                      <p className="p-2 text-xs text-muted-foreground">No customer matches.</p>
                    )}
                    {suggestions?.length === 0 && (
                      <Button type="button" variant="outline" size="sm" className="m-1 gap-2" onClick={openAddCustomer}>
                        <UserPlus className="size-4" /> Add new customer
                      </Button>
                    )}
                  </div>
                )}
              </div>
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
              {selectedAdvance && receiver && !sameCustomer && (
                <p className="rounded-md bg-muted/50 p-2 text-xs" data-testid="transfer-summary">
                  <span className="font-semibold">{sourceCustomer?.name}</span> →{" "}
                  <span className="font-semibold">{receiver.name}</span>,{" "}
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
              A NIC already used by another customer is refused.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={addCustomer} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="recv-name">Full name *</Label>
              <Input id="recv-name" required value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recv-nic">NIC</Label>
              <Input id="recv-nic" value={newNic} onChange={(e) => setNewNic(e.target.value)} />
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
