"use client"

import * as React from "react"
import { toast } from "sonner"
import { Check, Copy, Eye, EyeOff, Lock, Wand2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MIN_PASSWORD_LENGTH } from "@/lib/staff-password"

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
const LOWER = "abcdefghijkmnopqrstuvwxyz"
const DIGITS = "23456789"
const SYMBOLS = "!@#$%&*?"

/** A strong random password (14 characters: upper, lower, digit and symbol), from the browser's secure random source. */
export function generatePassword(length = 14): string {
  const all = UPPER + LOWER + DIGITS + SYMBOLS
  const pick = (set: string) => {
    const buf = new Uint32Array(1)
    // Rejection sampling avoids modulo bias.
    const limit = Math.floor(0x100000000 / set.length) * set.length
    do crypto.getRandomValues(buf)
    while (buf[0] >= limit)
    return set[buf[0] % set.length]
  }
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)]
  while (chars.length < length) chars.push(pick(all))
  // Fisher-Yates shuffle so the guaranteed characters are not always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    const j = buf[0] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join("")
}

interface PasswordFieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  required?: boolean
  placeholder?: string
}

/** Password input with show/hide, "Generate password", copy-to-clipboard and the password rule shown inline. */
export function PasswordField({ id, label, value, onChange, disabled, required, placeholder }: PasswordFieldProps) {
  const [visible, setVisible] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const longEnough = value.length >= MIN_PASSWORD_LENGTH

  function handleGenerate() {
    onChange(generatePassword())
    setVisible(true) // so the person can read it out or copy it
    setCopied(false)
  }

  async function handleCopy() {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success("Password copied.")
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Could not copy. Select the password and copy it by hand.")
    }
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Lock className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
        <Input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          required={required}
          minLength={required ? MIN_PASSWORD_LENGTH : undefined}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="pl-8 pr-10"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          disabled={disabled}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute right-1.5 top-1.5 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={handleGenerate} disabled={disabled}>
          <Wand2 className="size-3.5" />
          Generate password
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={handleCopy} disabled={disabled || !value}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className={`text-xs ${value && !longEnough ? "text-destructive" : "text-muted-foreground"}`}>
        {longEnough ? "✓ " : ""}At least {MIN_PASSWORD_LENGTH} characters. A mix of letters, numbers and symbols is safest.
      </p>
    </div>
  )
}
