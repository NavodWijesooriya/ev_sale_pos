"use client"

import * as React from "react"
import { toast } from "sonner"
import { AlertTriangle, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PasswordField } from "@/components/staff/password-field"
import { MIN_PASSWORD_LENGTH } from "@/lib/staff-password"
import {
  deleteStaffMember,
  getStaffDeletePreview,
  reactivateStaffMember,
  resetStaffPassword,
  type StaffDeletePreview,
  type StaffUserItem,
} from "@/app/actions/staff"

export type StaffDialogMode = "reset" | "delete" | "reactivate"

interface StaffActionDialogsProps {
  mode: StaffDialogMode | null
  user: StaffUserItem | null
  onClose: () => void
  /** Called after a successful change so the list can refresh. */
  onDone: () => void
}

/** Reset password, delete and reactivate dialogs for one staff member. */
export function StaffActionDialogs({ mode, user, onClose, onDone }: StaffActionDialogsProps) {
  return (
    <>
      {/* Mounted only while open, so each opening starts with clean form state. */}
      {user && mode === "reset" && <PasswordDialog key={`reset-${user.id}`} mode="reset" user={user} onClose={onClose} onDone={onDone} />}
      {user && mode === "reactivate" && (
        <PasswordDialog key={`reactivate-${user.id}`} mode="reactivate" user={user} onClose={onClose} onDone={onDone} />
      )}
      {user && mode === "delete" && <DeleteDialog key={`delete-${user.id}`} user={user} onClose={onClose} onDone={onDone} />}
    </>
  )
}

interface InnerProps {
  user: StaffUserItem
  onClose: () => void
  onDone: () => void
}

function PasswordDialog({ mode, user, onClose, onDone }: InnerProps & { mode: "reset" | "reactivate" }) {
  const [password, setPassword] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const isReactivate = mode === "reactivate"

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH) {
      toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }
    setBusy(true)
    try {
      const res = isReactivate ? await reactivateStaffMember(user.id, password) : await resetStaffPassword(user.id, password)
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success(isReactivate ? `${user.name} was reactivated.` : `Password changed for ${user.name}.`)
      onDone()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{isReactivate ? "Reactivate staff member" : "Reset password"}</DialogTitle>
            <DialogDescription>
              {isReactivate
                ? `${user.name} was removed. Reactivating restores their login with the password you set here, and they appear in pickers again.`
                : `Set a new password for ${user.name}. Share it with them securely; they can sign in with it straight away.`}
            </DialogDescription>
          </DialogHeader>
          <PasswordField
            id={`${mode}-password`}
            label="New password *"
            value={password}
            onChange={setPassword}
            disabled={busy}
            required
          />
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || password.length < MIN_PASSWORD_LENGTH}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {isReactivate ? "Reactivate" : "Save password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteDialog({ user, onClose, onDone }: InnerProps) {
  const [preview, setPreview] = React.useState<StaffDeletePreview | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [typed, setTyped] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const userId = user.id

  React.useEffect(() => {
    let cancelled = false
    getStaffDeletePreview(userId).then((res) => {
      if (cancelled) return
      if (res.success) setPreview(res.preview)
      else setLoadError(res.error)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  const nameMatches = typed.trim().toLowerCase() === user.name.trim().toLowerCase()

  async function confirm() {
    if (!nameMatches) return
    setBusy(true)
    try {
      const res = await deleteStaffMember(user.id, typed)
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success(res.message)
      onDone()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {user.name}?</DialogTitle>
          <DialogDescription>This blocks their sign-in for good. Check what happens to their records first.</DialogDescription>
        </DialogHeader>

        {loadError ? (
          <p className="text-sm text-destructive">{loadError}</p>
        ) : !preview ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking their records...
          </p>
        ) : preview.hasHistory ? (
          <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <p>
              This staff member has records ({preview.summary.join(", ")}), so they&apos;ll be removed but kept in
              history. Their name stays on old sales, payments and logs, they can no longer sign in, and they&apos;re
              hidden from pickers. You can reactivate them later.
            </p>
          </div>
        ) : (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
            This staff member has no records. They and their login account will be permanently deleted. This cannot be undone.
          </p>
        )}

        {preview && (
          <div className="space-y-1.5">
            <Label htmlFor="delete-staff-name">
              Type <span className="font-semibold">{user.name}</span> to confirm
            </Label>
            <Input
              id="delete-staff-name"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              disabled={busy}
            />
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={confirm} disabled={busy || !preview || !nameMatches}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {preview?.hasHistory ? "Remove staff member" : "Delete permanently"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
