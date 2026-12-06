import { writable } from 'svelte/store'

type UnsavedChangesCopy = { title: string, message: string, confirmLabel: string, confirmTone?: `primary` | `danger` }
export type UnsavedChangesPrompt = Partial<UnsavedChangesCopy> & {
  returnFocus: HTMLButtonElement | null
  respond: (discard: boolean) => void
}

export const unsavedChangesPrompt = writable<UnsavedChangesPrompt | null>(null)

export function createUnsavedChangesGuard(confirmDiscard: (copy?: UnsavedChangesCopy) => Promise<boolean>) {
  const checks = new Map<() => boolean, UnsavedChangesCopy | undefined>()
  let confirming = false
  return {
    register(check: () => boolean, copy?: UnsavedChangesCopy): () => void {
      checks.set(check, copy)
      return () => { checks.delete(check) }
    },
    async canLeave(): Promise<boolean> {
      if (confirming) return false
      const dirty = Array.from(checks).filter(([check]) => check())
      if (dirty.length === 0) return true
      confirming = true
      try {
        return await confirmDiscard(dirty.length === 1 ? dirty[0][1] : undefined) && dirty.every(([check]) => checks.has(check))
      } finally {
        confirming = false
      }
    },
  }
}

export const unsavedChanges = createUnsavedChangesGuard(copy => new Promise<boolean>(resolve => {
  let settled = false
  unsavedChangesPrompt.set({
    ...copy,
    returnFocus: document.activeElement instanceof HTMLButtonElement ? document.activeElement : null,
    respond(discard) {
      if (settled) return
      settled = true
      unsavedChangesPrompt.set(null)
      resolve(discard)
    },
  })
}))
