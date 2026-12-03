"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { getAuthSession } from "@/lib/auth"
import bcrypt from "bcrypt"
import { UserRole } from "@prisma/client"
import { recordAudit } from "@/lib/audit"
import { staffHistoryOf } from "@/lib/staff-history"
import { MIN_PASSWORD_LENGTH } from "@/lib/staff-password"
import { BAN_FOREVER, createSupabaseAdminClient as createAuthAdminClient, findAuthUserIdByEmail } from "@/lib/supabase/admin"
import { colomboDayStart } from "@/lib/staff-compensation"
import { describeRate, rateError } from "@/lib/staff-pay"
import {
  branchFilter,
  defaultPermissionsForRole,
  hasPermission,
  isOwner,
  sanitizePermissions,
  PERMISSION_DEFINITIONS,
} from "@/lib/permissions"

/**
 * Enforces session authentication and validates that the user is an OrgAdmin
 */
async function requireOrgAdmin() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }

  // Strictly enforce OrgAdmin role
  if (session.user.role !== "OrgAdmin" && session.user.role !== "SuperAdmin") {
    throw new Error("Forbidden. Only Dealership Administrators (OrgAdmin) can manage staff accounts.")
  }

  return {
    organizationId: session.user.organizationId,
    currentUserId: session.user.id,
    user: session.user,
  }
}

/**
 * User management: the owner, or staff holding the Manage users permission.
 * Non-owners can never create or edit owners, hand out the owner role, change
 * permissions, or move people outside their own branch (see assertCanManage).
 */
async function requireUserManager() {
  const session = await getAuthSession()
  if (!session?.user?.organizationId) {
    throw new Error("Unauthorized. Please log in to your dealership portal.")
  }
  if (!hasPermission(session.user, "MANAGE_USERS")) {
    throw new Error("Forbidden. You do not have permission to manage users.")
  }
  return {
    organizationId: session.user.organizationId,
    currentUserId: session.user.id,
    user: session.user,
  }
}

/** Records a staff-management event; a failure to log is reported but never undoes the change. */
async function auditStaff(
  actor: { id: string; name: string; branchId?: string | null },
  organizationId: string,
  entry: { action: "STAFF_CREATED" | "STAFF_UPDATED" | "STAFF_STATUS_CHANGED" | "STAFF_DELETED" | "STAFF_REMOVED" | "STAFF_REACTIVATED" | "STAFF_PASSWORD_RESET"; userId: string; description: string },
) {
  try {
    await recordAudit(
      prisma,
      { id: actor.id, name: actor.name, organizationId, branchId: actor.branchId },
      { action: entry.action, entityType: "User", entityId: entry.userId, description: entry.description },
    )
  } catch (error) {
    console.error("auditStaff error:", error)
  }
}

/** New users get their role's default permissions, but never more than the person creating them holds. */
function permissionsForNewUser(actor: { role: string; permissions?: readonly string[] | null }, role: string) {
  const defaults = defaultPermissionsForRole(role)
  return isOwner(actor) ? defaults : defaults.filter((permission) => hasPermission(actor, permission))
}

/** Escalation guard for non-owner user managers. Owners are unrestricted. */
function assertCanManage(
  actor: { role: string; branchId?: string | null },
  target: { role?: string | null; branchId?: string | null },
  newRole?: string | null,
  newBranchId?: string | null,
) {
  if (isOwner(actor)) return
  if (target.role && isOwner({ role: target.role })) {
    throw new Error("Only an owner can change an owner account.")
  }
  if (newRole && isOwner({ role: newRole })) {
    throw new Error("Only an owner can assign the owner role.")
  }
  const ownBranch = branchFilter(actor).branchId
  if (ownBranch) {
    if (target.branchId && target.branchId !== ownBranch) {
      throw new Error("You can only manage staff in your own branch.")
    }
    if (newBranchId !== undefined && newBranchId !== ownBranch) {
      throw new Error("You can only assign staff to your own branch.")
    }
  }
}

export interface StaffUserItem {
  id: string
  name: string
  email: string
  role: UserRole
  isActive: boolean
  /** Set when the account was removed but kept because it has history; such accounts cannot sign in. */
  removedAt?: string | null
  createdAt: string
  branchId?: string | null
  branchName?: string | null
  branchLocation?: string | null
  /** Granted permission keys (owners implicitly have all). */
  permissions: string[]
}

export interface BranchOption {
  id: string
  name: string
  location?: string | null
}

export interface StaffInitialData {
  users: StaffUserItem[]
  branches: BranchOption[]
  currentUserId: string
  staffCanManageCatalog: boolean
}

/**
 * Retrieves all staff members and available branches for the current organization
 */
export async function getStaffInitialData(): Promise<StaffInitialData> {
  const { organizationId, currentUserId, user } = await requireUserManager()
  const own = branchFilter(user).branchId

  const [usersRaw, branches, organization] = await Promise.all([
    prisma.user.findMany({
      // a branch-restricted manager only sees staff of their own branch
      where: { organizationId, ...(own ? { branchId: own } : {}) },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            location: true,
          },
        },
      },
      orderBy: [
        { role: "asc" },
        { createdAt: "desc" },
      ],
    }),
    prisma.branch.findMany({
      where: { organizationId },
      select: {
        id: true,
        name: true,
        location: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { staffCanManageCatalog: true },
    }),
  ])

  const users: StaffUserItem[] = usersRaw.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    isActive: u.isActive,
    removedAt: u.removedAt ? u.removedAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    branchId: u.branchId,
    branchName: u.branch ? u.branch.name : "All Branches (HQ)",
    branchLocation: u.branch?.location || null,
    permissions: u.permissions,
  }))

  return {
    users,
    branches,
    currentUserId,
    staffCanManageCatalog: organization.staffCanManageCatalog,
  }
}

export async function updateStaffCatalogPermission(enabled: boolean) {
  try {
    const { organizationId, user } = await requireOrgAdmin()
    if (user.role !== "OrgAdmin") {
      throw new Error("Forbidden. Only the dealership owner can change catalog permissions.")
    }
    if (typeof enabled !== "boolean") {
      throw new Error("Catalog permission must be enabled or disabled.")
    }

    await prisma.organization.update({
      where: { id: organizationId },
      data: { staffCanManageCatalog: enabled },
    })

    revalidatePath("/dashboard/settings/users")
    revalidatePath("/dashboard/settings/vehicle-models")
    return {
      success: true,
      message: enabled
        ? "Staff catalog management access enabled."
        : "Staff catalog management access restricted.",
    }
  } catch (error) {
    console.error("updateStaffCatalogPermission error:", error)
    return { success: false, error: (error as Error).message }
  }
}

export interface CreateStaffUserInput {
  name: string
  email: string
  password: string
  role: UserRole
  branchId?: string | null
}

/**
 * Creates a new staff member with a hashed password attached strictly to current organization
 */
export async function createStaffUser(input: CreateStaffUserInput) {
  try {
    const { organizationId, user: actor } = await requireUserManager()

    // 1. Validation
    const name = input.name?.trim()
    const email = input.email?.toLowerCase().trim()
    const password = input.password?.trim()
    const role = input.role
    const branchId = input.branchId || null

    if (!name || name.length < 2) {
      return { success: false, error: "Staff member name must be at least 2 characters." }
    }

    if (!email || !email.includes("@")) {
      return { success: false, error: "Please provide a valid email address." }
    }

    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      return { success: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` }
    }

    const validRoles: UserRole[] = [
      UserRole.BranchManager,
      UserRole.SalesRep,
      UserRole.Cashier,
      UserRole.Technician,
      UserRole.OrgAdmin,
    ]
    if (!validRoles.includes(role)) {
      return { success: false, error: "Invalid role selected." }
    }
    assertCanManage(actor, {}, role, branchId)

    // 2. Check email uniqueness across all users
    const existingUser = await prisma.user.findUnique({
      where: { email },
    })
    if (existingUser) {
      return { success: false, error: "A user account with this email address already exists." }
    }

    // 3. Verify branch belongs to organization if provided
    if (branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: branchId, organizationId },
      })
      if (!branch) {
        return { success: false, error: "Selected branch does not belong to your dealership." }
      }
    }

    // 4. Hash password securely using bcrypt
    const passwordHash = await bcrypt.hash(password, 10)

    // 5. Create user attached strictly to current organization
    const newUser = await prisma.user.create({
      data: {
        organizationId,
        name,
        email,
        passwordHash,
        role,
        branchId,
        permissions: permissionsForNewUser(actor, role),
        isActive: true,
      },
      include: {
        branch: {
          select: { id: true, name: true, location: true },
        },
      },
    })

    await auditStaff(actor, organizationId, {
      action: "STAFF_CREATED",
      userId: newUser.id,
      description: `Created ${newUser.role} account for ${newUser.name}`,
    })

    return {
      success: true,
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        isActive: newUser.isActive,
        createdAt: newUser.createdAt.toISOString(),
        branchId: newUser.branchId,
        branchName: newUser.branch?.name || "All Branches (HQ)",
        branchLocation: newUser.branch?.location || null,
        permissions: newUser.permissions,
      },
    }
  } catch (err: any) {
    console.error("Error creating staff user:", err)
    return { success: false, error: err.message || "Failed to create staff member." }
  }
}

export interface UpdateStaffUserInput {
  id: string
  name: string
  role: UserRole
  branchId?: string | null
  newPassword?: string
}

/**
 * Updates an existing staff member's profile, role, branch, or password
 */
export async function updateStaffUser(input: UpdateStaffUserInput) {
  try {
    const { organizationId, currentUserId, user: actor } = await requireUserManager()

    const targetUser = await prisma.user.findFirst({
      where: { id: input.id, organizationId },
    })
    if (!targetUser) {
      return { success: false, error: "User account not found." }
    }

    assertCanManage(actor, targetUser, input.role, input.branchId || null)

    // Prevent changing your own role away from OrgAdmin
    if (targetUser.id === currentUserId && input.role !== targetUser.role) {
      return { success: false, error: "You cannot change your own role from OrgAdmin." }
    }

    const updateData: any = {
      name: input.name.trim(),
      role: input.role,
      branchId: input.branchId || null,
    }

    if (input.newPassword && input.newPassword.trim().length >= MIN_PASSWORD_LENGTH) {
      updateData.passwordHash = await bcrypt.hash(input.newPassword.trim(), 10)
    }

    const updated = await prisma.user.update({
      where: { id: input.id },
      data: updateData,
      include: {
        branch: {
          select: { id: true, name: true, location: true },
        },
      },
    })

    await auditStaff(actor, organizationId, {
      action: "STAFF_UPDATED",
      userId: updated.id,
      description: `Updated ${updated.name}: role ${targetUser.role} -> ${updated.role}${
        updated.branchId !== targetUser.branchId ? ", branch changed" : ""
      }${updateData.passwordHash ? ", password reset" : ""}`,
    })

    return {
      success: true,
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        isActive: updated.isActive,
        createdAt: updated.createdAt.toISOString(),
        branchId: updated.branchId,
        branchName: updated.branch?.name || "All Branches (HQ)",
        branchLocation: updated.branch?.location || null,
      },
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update staff user." }
  }
}

/**
 * Enables or disables a staff member's login access
 */
export async function toggleStaffStatus(userId: string, isActive: boolean) {
  try {
    const { organizationId, currentUserId, user: actor } = await requireUserManager()

    if (userId === currentUserId) {
      return { success: false, error: "You cannot disable your own administrator account." }
    }

    const targetUser = await prisma.user.findFirst({
      where: { id: userId, organizationId },
    })
    if (!targetUser) {
      return { success: false, error: "User not found in your dealership." }
    }
    assertCanManage(actor, targetUser)
    if (isActive && targetUser.removedAt) {
      return { success: false, error: "This staff member was removed. Use Reactivate to restore them." }
    }

    await prisma.user.update({
      where: { id: userId },
      data: { isActive },
    })
    await auditStaff(actor, organizationId, {
      action: "STAFF_STATUS_CHANGED",
      userId,
      description: `${isActive ? "Unblocked" : "Blocked"} ${targetUser.name}`,
    })

    return { success: true, isActive }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to toggle staff status." }
  }
}

/**
 * Direct function to get staff list for Staff Management
 */
export async function getStaffList() {
  const data = await getStaffInitialData()
  return data.users
}

/**
 * Direct function to update a staff user's role and active access status
 */
export async function updateStaffAccess(userId: string, role: string, isActive: boolean) {
  try {
    const { organizationId, currentUserId, user: actor } = await requireUserManager()

    const targetUser = await prisma.user.findFirst({
      where: { id: userId, organizationId },
    })

    if (!targetUser) {
      return { success: false, error: "Staff member not found." }
    }

    // Role mapping / validation (supporting OrgAdmin, BranchManager, SalesRep, Cashier, Technician and aliases)
    let validatedRole: UserRole
    const normalizedRole = role.toUpperCase().trim()

    if (normalizedRole === "ADMIN" || normalizedRole === "ORGADMIN") {
      validatedRole = UserRole.OrgAdmin
    } else if (normalizedRole === "MANAGER" || normalizedRole === "BRANCHMANAGER") {
      validatedRole = UserRole.BranchManager
    } else if (normalizedRole === "CASHIER") {
      validatedRole = UserRole.Cashier
    } else if (normalizedRole === "STAFF" || normalizedRole === "SALESREP" || normalizedRole === "SALES") {
      validatedRole = UserRole.SalesRep
    } else if (normalizedRole === "TECHNICIAN") {
      validatedRole = UserRole.Technician
    } else if (Object.values(UserRole).includes(role as UserRole)) {
      validatedRole = role as UserRole
    } else {
      return { success: false, error: `Invalid role "${role}". Supported: OrgAdmin, BranchManager, SalesRep, Cashier, Technician.` }
    }

    assertCanManage(actor, targetUser, validatedRole)
    if (isActive && targetUser.removedAt) {
      return { success: false, error: "This staff member was removed. Use Reactivate to restore them." }
    }

    // Prevent changing your own role or deactivating your own account
    if (targetUser.id === currentUserId) {
      if (validatedRole !== targetUser.role) {
        return { success: false, error: "You cannot change your own administrator role." }
      }
      if (!isActive) {
        return { success: false, error: "You cannot disable your own administrator account." }
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        role: validatedRole,
        isActive,
      },
    })

    await auditStaff(actor, organizationId, {
      action: "STAFF_STATUS_CHANGED",
      userId,
      description: `${updated.name}: role ${targetUser.role} -> ${updated.role}, ${updated.isActive ? "active" : "blocked"}`,
    })

    revalidatePath("/dashboard/staff")
    revalidatePath("/dashboard/settings/users")
    return {
      success: true,
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        isActive: updated.isActive,
      },
    }
  } catch (err: any) {
    console.error("updateStaffAccess error:", err)
    return { success: false, error: err.message || "Failed to update staff access." }
  }
}

import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js"

export interface AddNewStaffInput {
  name: string
  email: string
  password: string
  role: string
  branchId?: string | null
  /** Salary and commission. Only an owner's value is used: anyone else's is ignored. */
  pay?: {
    basicSalary: number
    saleCommissionType: "FIXED" | "PERCENT"
    saleCommissionValue: number
    financeCommissionType: "FIXED" | "PERCENT"
    financeCommissionValue: number
  }
}

export async function addNewStaff(data: AddNewStaffInput) {
  try {
    const { organizationId, user: actor } = await requireUserManager()

    // Salary / commission is owner-only; checked before anything is created.
    const pay = isOwner(actor) && data.pay ? data.pay : null
    if (pay) {
      const problem =
        rateError("Basic salary", "FIXED", pay.basicSalary) ??
        rateError("Sale commission", pay.saleCommissionType, pay.saleCommissionValue) ??
        rateError("Finance commission", pay.financeCommissionType, pay.financeCommissionValue)
      if (problem) return { success: false, error: problem }
    }

    const name = data.name?.trim()
    const email = data.email?.toLowerCase().trim()
    const password = data.password?.trim()
    const rawRole = data.role?.trim() || "STAFF"
    const branchId = data.branchId || null

    if (!name || name.length < 2) {
      return { success: false, error: "Staff member name must be at least 2 characters." }
    }

    if (!email || !email.includes("@")) {
      return { success: false, error: "Please enter a valid email address." }
    }

    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      return { success: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }
    }

    let validatedRole: UserRole
    const normalizedRole = rawRole.toUpperCase()
    if (normalizedRole === "ADMIN" || normalizedRole === "ORGADMIN") {
      validatedRole = UserRole.OrgAdmin
    } else if (normalizedRole === "MANAGER" || normalizedRole === "BRANCHMANAGER") {
      validatedRole = UserRole.BranchManager
    } else if (normalizedRole === "CASHIER") {
      validatedRole = UserRole.Cashier
    } else if (normalizedRole === "STAFF" || normalizedRole === "SALESREP" || normalizedRole === "SALES") {
      validatedRole = UserRole.SalesRep
    } else if (normalizedRole === "TECHNICIAN") {
      validatedRole = UserRole.Technician
    } else if (Object.values(UserRole).includes(rawRole as UserRole)) {
      validatedRole = rawRole as UserRole
    } else {
      validatedRole = UserRole.SalesRep
    }

    assertCanManage(actor, {}, validatedRole, branchId)

    // Check if user exists in Prisma
    const existing = await prisma.user.findUnique({
      where: { email },
    })
    if (existing) {
      return { success: false, error: "A user account with this email address already exists." }
    }

    // Try creating user in Supabase Auth via admin client if service role key is available
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

    if (supabaseUrl && serviceRoleKey) {
      try {
        const supabaseAdmin = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
          auth: {
            autoRefreshToken: false,
            detectSessionInUrl: false,
            persistSession: false,
          },
        })

        const { error: sbError } = await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            name,
            role: validatedRole,
            organizationId,
          },
        })

        if (sbError && !sbError.message.toLowerCase().includes("already registered")) {
          console.warn("Supabase auth user creation warning:", sbError.message)
        }
      } catch (sbErr) {
        console.warn("Supabase admin auth creation skipped or failed:", sbErr)
      }
    }

    const passwordHash = await bcrypt.hash(password, 10)

    const newUser = await prisma.user.create({
      data: {
        organizationId,
        name,
        email,
        passwordHash,
        role: validatedRole,
        branchId,
        permissions: permissionsForNewUser(actor, validatedRole),
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    })

    await auditStaff(actor, organizationId, {
      action: "STAFF_CREATED",
      userId: newUser.id,
      description: `Created ${newUser.role} account for ${newUser.name}`,
    })

    // Pay history starts today; it applies to sales this person makes from now on.
    if (pay && (pay.basicSalary > 0 || pay.saleCommissionValue > 0 || pay.financeCommissionValue > 0)) {
      await prisma.staffCompensation.create({
        data: { organizationId, userId: newUser.id, effectiveFrom: colomboDayStart(new Date()), createdById: actor.id, ...pay },
      })
      await recordAudit(
        prisma,
        { id: actor.id, name: actor.name, organizationId, branchId: actor.branchId },
        {
          action: "STAFF_PAY_CHANGED",
          entityType: "User",
          entityId: newUser.id,
          description: `${newUser.name} set up: salary ${pay.basicSalary}, sale commission ${describeRate(pay.saleCommissionType, pay.saleCommissionValue, "bike")}, finance commission ${describeRate(pay.financeCommissionType, pay.financeCommissionValue, "finance")}`,
        },
      )
    }

    revalidatePath("/dashboard/settings/users")
    revalidatePath("/dashboard/staff")

    return {
      success: true,
      user: {
        ...newUser,
        createdAt: newUser.createdAt.toISOString(),
      },
    }
  } catch (err: any) {
    console.error("addNewStaff error:", err)
    return { success: false, error: err.message || "Failed to create staff member." }
  }
}
/**
 * Owner-only: set a staff member's fine-grained permissions and assigned branch.
 * A user with a branch only sees/manages that branch; no branch means all branches.
 */
export async function updateStaffPermissions(input: {
  userId: string
  permissions: string[]
  branchId: string | null
}) {
  try {
    const { organizationId, user: actingUser } = await requireOrgAdmin()
    const permissions = sanitizePermissions(input.permissions)
    const branchId = input.branchId?.trim() || null

    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: input.userId, organizationId },
        select: { id: true, name: true, role: true, permissions: true, branchId: true },
      })
      if (!target) throw new Error("Staff member not found.")
      if (isOwner(target)) {
        throw new Error("Owners always have every permission and access to all branches.")
      }

      let branchName = "all branches"
      if (branchId) {
        const branch = await tx.branch.findFirst({ where: { id: branchId, organizationId }, select: { name: true } })
        if (!branch) throw new Error("Selected branch does not belong to your dealership.")
        branchName = branch.name
      }

      await tx.user.update({ where: { id: target.id }, data: { permissions, branchId } })

      const before = new Set(target.permissions)
      const after = new Set<string>(permissions)
      const label = (key: string) =>
        PERMISSION_DEFINITIONS[key as keyof typeof PERMISSION_DEFINITIONS]?.label ?? key
      const granted = permissions.filter((p) => !before.has(p)).map(label)
      const revoked = target.permissions.filter((p) => !after.has(p)).map(label)
      const branchChanged = (target.branchId ?? null) !== branchId

      await recordAudit(
        tx,
        { id: actingUser.id, name: actingUser.name, organizationId, branchId: actingUser.branchId },
        {
          action: "STAFF_PERMISSIONS_CHANGED",
          entityType: "User",
          entityId: target.id,
          branchId,
          description: [
            `${target.name}:`,
            granted.length ? `granted [${granted.join(", ")}]` : "",
            revoked.length ? `revoked [${revoked.join(", ")}]` : "",
            branchChanged ? `branch set to ${branchName}` : "",
            !granted.length && !revoked.length && !branchChanged ? "no changes" : "",
          ]
            .filter(Boolean)
            .join(" "),
        },
      )

      return { permissions, branchId }
    })

    revalidatePath("/dashboard/settings/users")
    return { success: true as const, ...result }
  } catch (err) {
    console.error("updateStaffPermissions error:", err)
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to update permissions." }
  }
}


// ---------------------------------------------------------------------------
// Password reset, delete / remove, reactivate
// ---------------------------------------------------------------------------

/** Pay settings belong to the person and go with them; they are not "activity". */
const OWN_SETTINGS = [{ table: "StaffCompensation", column: "userId" }]

async function loadManagedTarget(userId: string) {
  const { organizationId, currentUserId, user: actor } = await requireUserManager()
  const target = await prisma.user.findFirst({
    where: { id: userId, organizationId },
    select: { id: true, name: true, email: true, role: true, branchId: true, isActive: true, removedAt: true },
  })
  if (!target) throw new Error("Staff member not found.")
  assertCanManage(actor, target)
  return { organizationId, currentUserId, actor, target }
}

/** Sets (or creates) the Supabase Auth login so the new password works on the next sign-in. */
async function setAuthPassword(email: string, password: string, name: string, role: string, organizationId: string, unban: boolean) {
  const admin = createAuthAdminClient()
  const authId = await findAuthUserIdByEmail(admin, email)
  if (authId) {
    const { error } = await admin.auth.admin.updateUserById(authId, {
      password,
      ...(unban ? { ban_duration: "none" } : {}),
    })
    if (error) throw new Error(`Could not update the login account: ${error.message}`)
    return
  }
  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name, role, organizationId },
  })
  if (error) throw new Error(`Could not create the login account: ${error.message}`)
}

/** Sets a new password for a staff member (database and Supabase login). */
export async function resetStaffPassword(userId: string, newPassword: string) {
  try {
    const { organizationId, actor, target } = await loadManagedTarget(userId)
    const password = newPassword?.trim()
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      return { success: false as const, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }
    }
    if (target.removedAt) {
      return { success: false as const, error: "This staff member was removed. Reactivate them to set a password." }
    }

    await setAuthPassword(target.email, password, target.name, target.role, organizationId, false)
    await prisma.user.update({ where: { id: target.id }, data: { passwordHash: await bcrypt.hash(password, 10) } })
    await auditStaff(actor, organizationId, {
      action: "STAFF_PASSWORD_RESET",
      userId: target.id,
      description: `Reset the password for ${target.name}`,
    })
    return { success: true as const }
  } catch (err) {
    console.error("resetStaffPassword error:", err)
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to reset the password." }
  }
}

export interface StaffDeletePreview {
  /** True when the account has records, so deleting it removes it but keeps it in history. */
  hasHistory: boolean
  /** Short plain-language list of what was found, e.g. "3 sales". */
  summary: string[]
}

const TABLE_LABELS: Record<string, string> = {
  Sale: "sales",
  AuditLog: "audit entries",
  AdvancePayment: "advance payments",
  AdvanceTransfer: "advance transfers",
  StaffSaleCommission: "commission records",
  StaffCompensation: "pay settings changes",
  ServiceRecord: "service jobs",
  StockTransfer: "stock transfers",
  PartsSale: "parts sales",
  SupplierPayment: "supplier payments",
  SupplierBikePayment: "supplier payments",
  DownPaymentPayment: "down payments",
  FinanceReceipt: "finance receipts",
  BankDeposit: "bank deposits",
}

function describeHistory(parts: Array<{ table: string; count: number }>) {
  const byLabel = new Map<string, number>()
  for (const { table, count } of parts) {
    const label = TABLE_LABELS[table] ?? "other records"
    byLabel.set(label, (byLabel.get(label) ?? 0) + count)
  }
  return [...byLabel.entries()].map(([label, count]) => `${count} ${label}`)
}

function assertDeletable(
  currentUserId: string,
  target: { id: string; role: string; removedAt: Date | null },
) {
  if (target.id === currentUserId) throw new Error("You cannot delete your own account.")
  if (isOwner({ role: target.role })) throw new Error("The dealership owner account cannot be deleted.")
  if (target.removedAt) throw new Error("This staff member has already been removed.")
}

/** What deleting this person would do: remove the account entirely, or keep it in history. */
export async function getStaffDeletePreview(userId: string): Promise<
  { success: true; preview: StaffDeletePreview } | { success: false; error: string }
> {
  try {
    const { currentUserId, target } = await loadManagedTarget(userId)
    assertDeletable(currentUserId, target)
    const history = await staffHistoryOf(target.id, OWN_SETTINGS)
    return { success: true, preview: { hasHistory: history.total > 0, summary: describeHistory(history.parts) } }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Could not check this staff member's records." }
  }
}

/**
 * Deletes a staff member. With no records the user and their Supabase login are deleted for good.
 * With records the account is removed instead: login blocked and the Auth user banned,
 * but the row (and the name on old records) stays.
 */
export async function deleteStaffMember(userId: string, typedName: string) {
  try {
    const { organizationId, currentUserId, actor, target } = await loadManagedTarget(userId)
    assertDeletable(currentUserId, target)

    if (typedName?.trim().toLowerCase() !== target.name.trim().toLowerCase()) {
      return { success: false as const, error: "The name you typed does not match this staff member." }
    }

    const history = await staffHistoryOf(target.id, OWN_SETTINGS)
    const admin = createAuthAdminClient()

    if (history.total === 0) {
      // Database first: nothing references this user, so it cannot half-fail on a foreign key.
      await prisma.user.delete({ where: { id: target.id } })
      let authWarning = ""
      try {
        const authId = await findAuthUserIdByEmail(admin, target.email)
        if (authId) {
          const { error } = await admin.auth.admin.deleteUser(authId)
          if (error) throw new Error(error.message)
        }
      } catch (authErr) {
        console.error("deleteStaffMember auth cleanup error:", authErr)
        authWarning = " Their login account could not be deleted automatically; remove it in Supabase Auth."
      }
      await auditStaff(actor, organizationId, {
        action: "STAFF_DELETED",
        userId: target.id,
        description: `Deleted ${target.role} account for ${target.name} (${target.email}); no records`,
      })
      revalidatePath("/dashboard/settings/users")
      return { success: true as const, outcome: "deleted" as const, message: `${target.name} was deleted.${authWarning}` }
    }

    // Has history: block sign-in at the Auth level first; if that fails nothing else changes.
    const authId = await findAuthUserIdByEmail(admin, target.email)
    if (authId) {
      const { error } = await admin.auth.admin.updateUserById(authId, { ban_duration: BAN_FOREVER })
      if (error) throw new Error(`Could not block the login account: ${error.message}`)
    }
    await prisma.user.update({ where: { id: target.id }, data: { isActive: false, removedAt: new Date() } })
    await auditStaff(actor, organizationId, {
      action: "STAFF_REMOVED",
      userId: target.id,
      description: `Removed ${target.name} (${target.email}); kept in history (${describeHistory(history.parts).join(", ")})`,
    })
    revalidatePath("/dashboard/settings/users")
    return {
      success: true as const,
      outcome: "removed" as const,
      message: `${target.name} was removed. Their records are kept in history.`,
    }
  } catch (err) {
    console.error("deleteStaffMember error:", err)
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to delete the staff member." }
  }
}

/** Owner only: restores a removed staff member with a new password (unbans or recreates their login). */
export async function reactivateStaffMember(userId: string, newPassword: string) {
  try {
    const { organizationId, actor, target } = await loadManagedTarget(userId)
    if (!isOwner(actor)) throw new Error("Only the dealership owner can reactivate a staff member.")
    if (!target.removedAt) throw new Error("This staff member has not been removed.")
    const password = newPassword?.trim()
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      return { success: false as const, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }
    }

    await setAuthPassword(target.email, password, target.name, target.role, organizationId, true)
    await prisma.user.update({
      where: { id: target.id },
      data: { isActive: true, removedAt: null, passwordHash: await bcrypt.hash(password, 10) },
    })
    await auditStaff(actor, organizationId, {
      action: "STAFF_REACTIVATED",
      userId: target.id,
      description: `Reactivated ${target.name} (${target.email}) with a new password`,
    })
    revalidatePath("/dashboard/settings/users")
    return { success: true as const }
  } catch (err) {
    console.error("reactivateStaffMember error:", err)
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to reactivate the staff member." }
  }
}
