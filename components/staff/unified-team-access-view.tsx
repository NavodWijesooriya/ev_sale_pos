"use client"

import * as React from "react"
import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  Users,
  Building2,
  Mail,
  UserCheck,
  UserX,
  Loader2,
  UserPlus,
  ShieldCheck,
  MoreHorizontal,
  KeyRound,
  Trash2,
  RotateCcw,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { PasswordField } from "@/components/staff/password-field"
import { StaffActionDialogs, type StaffDialogMode } from "@/components/staff/staff-action-dialogs"
import { MIN_PASSWORD_LENGTH } from "@/lib/staff-password"
import { updateStaffAccess, addNewStaff, type BranchOption, type StaffUserItem } from "@/app/actions/staff"
import Link from "next/link"
import { StaffPermissionsDialog } from "@/components/staff/staff-permissions-dialog"
import { EMPTY_PAY_FORM, PayFields, payFormToRates, type PayFormState } from "@/components/staff/pay-fields"
import { ALL_PERMISSIONS, isOwner } from "@/lib/permissions"
import { UserRole } from "@prisma/client"
import { SettingsPageHeader } from "@/components/settings/settings-page-header"

interface UnifiedTeamAccessViewProps {
  initialStaff: StaffUserItem[]
  currentUserId: string
  branches?: BranchOption[]
  /** Only the owner sees salary and staff commission. */
  canManagePay?: boolean
}

const roleOptions: Array<{ value: UserRole; label: string; description: string }> = [
  { value: UserRole.OrgAdmin, label: "Admin (Owner)", description: "Full dealership access & control" },
  { value: UserRole.BranchManager, label: "Manager", description: "Branch operations & reports" },
  { value: UserRole.Cashier, label: "Cashier", description: "POS sales & payment processing" },
  { value: UserRole.SalesRep, label: "Staff (Sales)", description: "Sales representative & customer CRM" },
  { value: UserRole.Technician, label: "Technician", description: "After-sales services & job cards" },
]

export function UnifiedTeamAccessView({ initialStaff, currentUserId, branches = [], canManagePay = false }: UnifiedTeamAccessViewProps) {
  const router = useRouter()
  /** canManagePay is the owner-only flag; reactivating a removed staff member is owner-only too. */
  const isOwnerViewer = canManagePay
  const [isPending, startTransition] = useTransition()
  const [staffList, setStaffList] = React.useState<StaffUserItem[]>(initialStaff)
  const [pendingUserIds, setPendingUserIds] = React.useState<Record<string, boolean>>({})
  const [permissionsUserId, setPermissionsUserId] = React.useState<string | null>(null)
  const [actionDialog, setActionDialog] = React.useState<{ mode: StaffDialogMode; userId: string } | null>(null)
  const actionUser = actionDialog ? staffList.find((u) => u.id === actionDialog.userId) ?? null : null

  // Add Staff Dialog State
  const [isAddStaffOpen, setIsAddStaffOpen] = React.useState(false)
  const [isSubmittingNewStaff, setIsSubmittingNewStaff] = React.useState(false)
  const [addForm, setAddForm] = React.useState({
    name: "",
    email: "",
    password: "",
    role: UserRole.SalesRep as UserRole,
  })
  const [addPay, setAddPay] = React.useState<PayFormState>(EMPTY_PAY_FORM)

  // Sync state if props update from server
  React.useEffect(() => {
    setStaffList(initialStaff)
  }, [initialStaff])

  function handleRoleChange(userId: string, newRole: string) {
    const user = staffList.find((u) => u.id === userId)
    if (!user) return

    setPendingUserIds((prev) => ({ ...prev, [userId]: true }))

    // Optimistic update
    setStaffList((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, role: newRole as UserRole } : u))
    )

    startTransition(async () => {
      try {
        const res = await updateStaffAccess(userId, newRole, user.isActive)
        if (!res.success) {
          toast.error(res.error || "Failed to update role.")
          setStaffList(initialStaff)
          return
        }

        toast.success(`Role updated to ${newRole} for ${user.name}.`)
        router.refresh()
      } catch (err: any) {
        toast.error(err.message || "An error occurred while updating role.")
        setStaffList(initialStaff)
      } finally {
        setPendingUserIds((prev) => ({ ...prev, [userId]: false }))
      }
    })
  }

  function handleStatusToggle(userId: string, newActiveState: boolean) {
    const user = staffList.find((u) => u.id === userId)
    if (!user) return

    setPendingUserIds((prev) => ({ ...prev, [userId]: true }))

    // Optimistic update
    setStaffList((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, isActive: newActiveState } : u))
    )

    startTransition(async () => {
      try {
        const res = await updateStaffAccess(userId, user.role, newActiveState)
        if (!res.success) {
          toast.error(res.error || "Failed to update access status.")
          setStaffList(initialStaff)
          return
        }

        toast.success(
          newActiveState
            ? `Access unblocked for ${user.name}.`
            : `Access blocked for ${user.name}.`
        )
        router.refresh()
      } catch (err: any) {
        toast.error(err.message || "An error occurred while updating status.")
        setStaffList(initialStaff)
      } finally {
        setPendingUserIds((prev) => ({ ...prev, [userId]: false }))
      }
    })
  }

  async function handleAddStaffSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!addForm.name.trim()) {
      toast.error("Please enter a name.")
      return
    }
    if (!addForm.email.trim()) {
      toast.error("Please enter an email address.")
      return
    }
    if (!addForm.password || addForm.password.length < MIN_PASSWORD_LENGTH) {
      toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }

    setIsSubmittingNewStaff(true)

    try {
      const res = await addNewStaff({
        name: addForm.name.trim(),
        email: addForm.email.trim(),
        password: addForm.password,
        role: addForm.role,
        // The server ignores this unless the signed-in user is the owner.
        ...(canManagePay ? { pay: payFormToRates(addPay) } : {}),
      })

      if (!res.success) {
        toast.error(res.error || "Failed to add staff member.")
        return
      }

      toast.success(`Staff member "${addForm.name.trim()}" added successfully!`)
      setIsAddStaffOpen(false)
      setAddForm({
        name: "",
        email: "",
        password: "",
        role: UserRole.SalesRep,
      })
      setAddPay(EMPTY_PAY_FORM)

      startTransition(() => {
        router.refresh()
      })
    } catch (err: any) {
      toast.error(err.message || "Failed to create staff member.")
    } finally {
      setIsSubmittingNewStaff(false)
    }
  }

  const activeCount = staffList.filter((u) => u.isActive).length
  const blockedCount = staffList.length - activeCount

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        page="users"
        actions={
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-muted-foreground shadow-xs">
              <UserCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Active: <strong className="text-foreground">{activeCount}</strong></span>
            </div>
            {blockedCount > 0 && (
              <div className="flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-muted-foreground shadow-xs">
                <UserX className="size-3.5 text-destructive" />
                <span>Blocked: <strong className="text-foreground">{blockedCount}</strong></span>
              </div>
            )}
          </div>

          {canManagePay && (
            <Link
              href="/dashboard/settings/payroll"
              className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium shadow-xs hover:bg-muted"
            >
              Staff payroll
            </Link>
          )}

          <Button
            onClick={() => setIsAddStaffOpen(true)}
            className="gap-2 shadow-xs"
            size="sm"
          >
            <UserPlus className="size-4" />
            <span>Add Staff</span>
          </Button>
        </div>
        }
      />

      {/* Staff Table Card */}
      <Card className="rounded-2xl border-border/70 shadow-sm overflow-hidden">
        <CardHeader className="border-b bg-muted/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Users className="size-4.5" />
              </span>
              <div>
                <CardTitle className="text-base font-semibold">Staff Directory &amp; Access Control</CardTitle>
                <CardDescription>
                  {staffList.length} registered {staffList.length === 1 ? "team member" : "team members"}
                </CardDescription>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="w-[24%]">Name</TableHead>
                  <TableHead className="w-[20%]">Email Address</TableHead>
                  <TableHead className="w-[19%]">Role</TableHead>
                  <TableHead className="w-[13%]">Permissions</TableHead>
                  <TableHead className="w-[17%] text-right">Status</TableHead>
                  <TableHead className="w-[7%] text-right"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staffList.map((user) => {
                  const isCurrent = user.id === currentUserId
                  const isUserBusy = !!pendingUserIds[user.id] || isPending
                  const isRemoved = !!user.removedAt
                  const canDelete = !isCurrent && !isOwner(user) && !isRemoved

                  return (
                    <TableRow key={user.id} className="hover:bg-muted/30">
                      {/* Name & Branch */}
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-sm text-foreground">
                              {canManagePay ? (
                                <Link
                                  href={`/dashboard/settings/users/${user.id}`}
                                  className="text-primary hover:underline"
                                  data-testid="staff-profile-link"
                                >
                                  {user.name}
                                </Link>
                              ) : (
                                <span>{user.name}</span>
                              )}
                              {isCurrent && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                                  You
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                              <Building2 className="size-3 shrink-0" />
                              <span>{user.branchName || "All Branches (HQ)"}</span>
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      {/* Email */}
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                          <Mail className="size-3.5 text-muted-foreground/70 shrink-0" />
                          <span className="truncate">{user.email}</span>
                        </div>
                      </TableCell>

                      {/* Role Dropdown */}
                      <TableCell>
                        <div className="w-48">
                          <Select
                            value={user.role}
                            onValueChange={(val) => {
                              if (val) handleRoleChange(user.id, val)
                            }}
                            disabled={isCurrent || isUserBusy}
                          >
                            <SelectTrigger className="h-8 text-xs bg-background">
                              <SelectValue placeholder="Select role" />
                            </SelectTrigger>
                            <SelectContent align="start">
                              {roleOptions.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value} label={opt.label} className="text-xs">
                                  <div className="flex flex-col">
                                    <span className="font-medium">{opt.label}</span>
                                    <span className="text-[10px] text-muted-foreground">{opt.description}</span>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </TableCell>

                      {/* Permissions & branch */}
                      <TableCell>
                        {isOwner(user) ? (
                          <span className="text-xs text-muted-foreground">Full access</span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setPermissionsUserId(user.id)}
                            disabled={isUserBusy}
                          >
                            <ShieldCheck className="size-3.5" />
                            {user.permissions.length}/{ALL_PERMISSIONS.length}
                          </Button>
                        )}
                      </TableCell>

                      {/* Status Toggle Switch */}
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          {isUserBusy && (
                            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                          )}
                          <span className="text-xs font-medium text-muted-foreground">
                            {isRemoved ? (
                              <span className="text-destructive">Removed</span>
                            ) : user.isActive ? (
                              <span className="text-emerald-600 dark:text-emerald-400">Active</span>
                            ) : (
                              <span className="text-destructive">Blocked</span>
                            )}
                          </span>
                          <Switch
                            id={`status-${user.id}`}
                            checked={user.isActive}
                            onCheckedChange={(checked) => handleStatusToggle(user.id, checked)}
                            disabled={isCurrent || isUserBusy || isRemoved}
                            aria-label={`Toggle access for ${user.name}`}
                          />
                        </div>
                      </TableCell>

                      {/* Row actions */}
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${user.name}`} />}
                          >
                            <MoreHorizontal className="size-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {!isRemoved && (
                              <DropdownMenuItem onClick={() => setActionDialog({ mode: "reset", userId: user.id })}>
                                <KeyRound className="size-4" />
                                Reset password
                              </DropdownMenuItem>
                            )}
                            {isRemoved && isOwnerViewer && (
                              <DropdownMenuItem onClick={() => setActionDialog({ mode: "reactivate", userId: user.id })}>
                                <RotateCcw className="size-4" />
                                Reactivate
                              </DropdownMenuItem>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onClick={() => setActionDialog({ mode: "delete", userId: user.id })}>
                                  <Trash2 className="size-4" />
                                  Delete
                                </DropdownMenuItem>
                              </>
                            )}
                            {isRemoved && !isOwnerViewer && (
                              <DropdownMenuItem disabled>Only the owner can reactivate</DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  )
                })}

                {staffList.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-sm text-muted-foreground">
                      No staff accounts found in this organization.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <StaffActionDialogs
        mode={actionDialog?.mode ?? null}
        user={actionUser}
        onClose={() => setActionDialog(null)}
        onDone={() => router.refresh()}
      />

      <StaffPermissionsDialog
        user={staffList.find((u) => u.id === permissionsUserId) ?? null}
        branches={branches}
        onClose={() => setPermissionsUserId(null)}
      />

      {/* Add Staff Modal Dialog */}
      <Dialog open={isAddStaffOpen} onOpenChange={setIsAddStaffOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="size-5 text-primary" />
              <span>Add New Staff Member</span>
            </DialogTitle>
            <DialogDescription>
              Create system login credentials and assign an operational role for a new team member.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddStaffSubmit} className="space-y-4 pt-1">
            <div className="space-y-2">
              <Label htmlFor="staff-name">Full Name *</Label>
              <Input
                id="staff-name"
                required
                placeholder="e.g. Ruwan Silva"
                value={addForm.name}
                onChange={(e) => setAddForm((prev) => ({ ...prev, name: e.target.value }))}
                disabled={isSubmittingNewStaff}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="staff-email">Email Address *</Label>
              <Input
                id="staff-email"
                type="email"
                required
                placeholder="ruwan@dealership.com"
                value={addForm.email}
                onChange={(e) => setAddForm((prev) => ({ ...prev, email: e.target.value }))}
                disabled={isSubmittingNewStaff}
              />
            </div>

            <PasswordField
              id="staff-password"
              label="Password *"
              value={addForm.password}
              onChange={(password) => setAddForm((prev) => ({ ...prev, password }))}
              disabled={isSubmittingNewStaff}
              required
            />

            <div className="space-y-2">
              <Label htmlFor="staff-role">Role *</Label>
              <Select
                value={addForm.role}
                onValueChange={(val) => {
                  if (val) setAddForm((prev) => ({ ...prev, role: val as UserRole }))
                }}
                disabled={isSubmittingNewStaff}
              >
                <SelectTrigger id="staff-role">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {roleOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} label={opt.label}>
                      <div className="flex flex-col text-left">
                        <span className="font-medium text-xs">{opt.label}</span>
                        <span className="text-[10px] text-muted-foreground">{opt.description}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {canManagePay && (
              <div className="space-y-3 rounded-lg border p-3">
                <p className="text-sm font-medium">Salary &amp; staff commission (optional)</p>
                <PayFields idPrefix="add-pay" form={addPay} onChange={setAddPay} disabled={isSubmittingNewStaff} />
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddStaffOpen(false)}
                disabled={isSubmittingNewStaff}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingNewStaff} className="gap-2">
                {isSubmittingNewStaff && <Loader2 className="size-4 animate-spin" />}
                Create Staff Account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
