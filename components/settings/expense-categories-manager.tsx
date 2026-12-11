"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { addExpenseCategory, renameExpenseCategory, setExpenseCategoryActive } from "@/app/actions/expenses"
import { SettingsPageHeader } from "@/components/settings/settings-page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import type { ExpenseCategoryRow } from "@/lib/expenses"

/** Owner only: add, rename and switch expense categories on or off. Old expenses keep a category that is switched off. */
export function ExpenseCategoriesManager({ initial }: { initial: ExpenseCategoryRow[] }) {
  const router = useRouter()
  const [newName, setNewName] = React.useState("")
  const [editing, setEditing] = React.useState<{ id: string; name: string } | null>(null)
  const [busy, setBusy] = React.useState(false)

  async function run(task: () => Promise<{ success: boolean; error?: string; message?: string }>, done?: () => void) {
    setBusy(true)
    try {
      const result = await task()
      if (result.success) {
        if (result.message) toast.success(result.message)
        done?.()
        router.refresh()
      } else {
        toast.error(result.error ?? "Something went wrong.")
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader page="expense-categories" />
      <Card>
        <CardHeader>
          <CardTitle>Categories</CardTitle>
          <CardDescription>Switch a category off to hide it from new expenses. Expenses already recorded keep it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="flex max-w-md gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void run(() => addExpenseCategory({ name: newName }), () => setNewName(""))
            }}
          >
            <Input aria-label="New category name" placeholder="New category" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
            <Button type="submit" disabled={busy || !newName.trim()}>Add</Button>
          </form>
          <ul className="divide-y rounded-lg border">
            {initial.map((category) => (
              <li key={category.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                {editing?.id === category.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void run(() => renameExpenseCategory(editing), () => setEditing(null))
                    }}
                  >
                    <Input aria-label="Category name" value={editing.name} onChange={(e) => setEditing({ id: category.id, name: e.target.value })} maxLength={60} />
                    <Button type="submit" size="sm" disabled={busy}>Save</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </form>
                ) : (
                  <>
                    <span className={category.isActive ? "font-medium" : "text-muted-foreground line-through"}>{category.name}</span>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing({ id: category.id, name: category.name })}>Rename</Button>
                      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => setExpenseCategoryActive({ id: category.id, isActive: !category.isActive }))}>
                        {category.isActive ? "Switch off" : "Switch on"}
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
