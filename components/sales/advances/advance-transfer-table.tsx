"use client"

import * as React from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { ArrowRightLeft, Replace } from "lucide-react"
import { useRouter } from "next/navigation"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"
import {
  transferAdvancePayment,
  type AdvanceVehicleModelOption,
  type AvailableVehicleOption,
  type AdvanceTransferCustomerOption,
  type AdvanceTransferVehicleOption,
  type PendingAdvanceTransferRecord,
} from "@/app/actions/advances"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ChangeVehicleDialog } from "@/components/sales/advances/change-vehicle-dialog"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { formatLKR } from "@/lib/currency"
import { nicEquals } from "@/lib/nic"
import {
  transferAdvancePaymentSchema,
  type TransferAdvancePaymentInput,
} from "@/lib/validations/advance-payment"

interface AdvanceTransferTableProps {
  advances: PendingAdvanceTransferRecord[]
  customers: AdvanceTransferCustomerOption[]
  vehicles: AdvanceTransferVehicleOption[]
  /** Stock for the Change bike dialog (with the showroom and who holds each bike). */
  stock: AvailableVehicleOption[]
  models: AdvanceVehicleModelOption[]
}

function TransferAdvanceDialog({
  advance,
  customers,
  vehicles,
  open,
  onOpenChange,
}: {
  advance: PendingAdvanceTransferRecord | null
  customers: AdvanceTransferCustomerOption[]
  vehicles: AdvanceTransferVehicleOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [serverError, setServerError] = React.useState<string | null>(null)
  const form = useForm<TransferAdvancePaymentInput>({
    resolver: zodResolver(transferAdvancePaymentSchema),
    defaultValues: {
      targetCustomerId: "",
      // Empty keeps the advance's current bike.
      targetVehicleId: "",
      sourceNic: "",
      targetNic: "",
    },
  })
  // The money only moves when the full NIC of both people is typed (not prefilled: it is the verification).
  const targetCustomer = customers.find((c) => c.id === form.watch("targetCustomerId"))
  const sourceVerified = nicEquals(advance?.nicNumber, form.watch("sourceNic"))
  const targetVerified = nicEquals(targetCustomer?.nic, form.watch("targetNic"))

  async function onSubmit(values: TransferAdvancePaymentInput) {
    if (!advance) return
    setServerError(null)

    try {
      const result = await transferAdvancePayment(advance.id, {
        ...values,
        sourceNic: values.sourceNic ?? "",
        targetNic: values.targetNic ?? "",
      })
      if (!result.success) {
        setServerError(result.error)
        toast.error(result.error)
        return
      }

      toast.success("Advance transferred. A new pending advance was created for the destination.")
      onOpenChange(false)
      router.refresh()
    } catch (error) {
      console.error("Advance transfer failed:", error)
      setServerError("Unable to transfer this advance. Please try again.")
      toast.error("Unable to transfer this advance. Please try again.")
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!form.formState.isSubmitting) onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Transfer advance</DialogTitle>
          <DialogDescription>
            Transfer {formatLKR(advance?.amount)} from {advance?.customerName} ({advance?.bikeModel}).
            The current advance is kept as transferred and a new pending advance is created for the other customer.
            To switch the bike for the same customer, use Change bike.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="advance-transfer-customer">Destination customer</Label>
            <Controller
              name="targetCustomerId"
              control={form.control}
              render={({ field, fieldState }) => (
                <>
                  <Select
                    value={field.value}
                    onValueChange={(value) => field.onChange(value ?? "")}
                  >
                    <SelectTrigger
                      id="advance-transfer-customer"
                      className="w-full"
                      aria-invalid={Boolean(fieldState.error)}
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Choose a customer" />
                    </SelectTrigger>
                    <SelectContent>
                      {customers
                        .filter((customer) => customer.id !== advance?.customerId)
                        .map((customer) => (
                          <SelectItem key={customer.id} value={customer.id}>
                            {customer.name}{customer.nic ? ` · ${customer.nic}` : ""}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {fieldState.error && (
                    <p role="alert" className="text-xs text-destructive">
                      {fieldState.error.message}
                    </p>
                  )}
                </>
              )}
            />
          </div>

          <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
            <p className="text-xs font-medium">
              NIC verification: type the full NIC of each customer to confirm who the money moves between.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="advance-transfer-source-nic">
                Advance holder&apos;s NIC (full) to confirm — {advance?.customerName}
              </Label>
              <Input
                id="advance-transfer-source-nic"
                autoComplete="off"
                aria-invalid={Boolean(form.watch("sourceNic")) && !sourceVerified}
                {...form.register("sourceNic")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="advance-transfer-target-nic">
                Receiving customer&apos;s NIC (full) to confirm{targetCustomer ? ` — ${targetCustomer.name}` : ""}
              </Label>
              <Input
                id="advance-transfer-target-nic"
                autoComplete="off"
                disabled={!targetCustomer}
                aria-invalid={Boolean(form.watch("targetNic")) && !targetVerified}
                {...form.register("targetNic")}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="advance-transfer-vehicle">Also change bike (optional)</Label>
            <Controller
              name="targetVehicleId"
              control={form.control}
              render={({ field, fieldState }) => (
                <>
                  <Select
                    value={field.value || "__keep__"}
                    onValueChange={(value) => field.onChange(!value || value === "__keep__" ? "" : value)}
                  >
                    <SelectTrigger
                      id="advance-transfer-vehicle"
                      className="w-full"
                      aria-invalid={Boolean(fieldState.error)}
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Keep the same bike" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__keep__">Keep the same bike</SelectItem>
                      {vehicles.map((vehicle) => (
                        <SelectItem key={vehicle.id} value={vehicle.id}>
                          {vehicle.vehicleModel.brand} {vehicle.vehicleModel.modelName}
                          {vehicle.color ? ` · ${vehicle.color}` : ""} · {vehicle.chassisNumber}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldState.error && (
                    <p role="alert" className="text-xs text-destructive">
                      {fieldState.error.message}
                    </p>
                  )}
                </>
              )}
            />
          </div>

          {serverError && (
            <p role="alert" data-testid="transfer-error" className="text-sm font-medium text-destructive">
              {serverError}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={form.formState.isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                form.formState.isSubmitting ||
                !advance ||
                !sourceVerified ||
                !targetVerified ||
                customers.length === 0
              }
            >
              {form.formState.isSubmitting ? "Transferring..." : "Confirm Transfer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function AdvanceTransferTable({
  advances,
  customers,
  vehicles,
  stock,
  models,
}: AdvanceTransferTableProps) {
  const [selectedAdvance, setSelectedAdvance] =
    React.useState<PendingAdvanceTransferRecord | null>(null)
  const [changingAdvance, setChangingAdvance] =
    React.useState<PendingAdvanceTransferRecord | null>(null)

  return (
    <>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Allocated vehicle</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {advances.length ? (
              advances.map((advance) => (
                <TableRow key={advance.id}>
                  <TableCell>
                    {new Date(advance.advanceDate).toLocaleDateString("en-LK", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                      timeZone: "UTC",
                    })}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{advance.customerName}</div>
                    <div className="text-xs text-muted-foreground">{advance.nicNumber}</div>
                  </TableCell>
                  <TableCell>{advance.bikeModel}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatLKR(advance.amount)}
                  </TableCell>
                  <TableCell className="space-x-2 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => setChangingAdvance(advance)}
                    >
                      <Replace className="size-4" />
                      Change bike
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => setSelectedAdvance(advance)}
                    >
                      <ArrowRightLeft className="size-4" />
                      Transfer
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="h-28 text-center text-muted-foreground">
                  No pending advances are available to transfer.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <ChangeVehicleDialog
        advance={changingAdvance}
        vehicles={stock}
        models={models}
        open={Boolean(changingAdvance)}
        onOpenChange={(open) => {
          if (!open) setChangingAdvance(null)
        }}
      />
      <TransferAdvanceDialog
        key={selectedAdvance?.id ?? "no-transfer"}
        advance={selectedAdvance}
        customers={customers}
        vehicles={vehicles}
        open={Boolean(selectedAdvance)}
        onOpenChange={(open) => {
          if (!open) setSelectedAdvance(null)
        }}
      />
    </>
  )
}
