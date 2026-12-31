import type { PendingPlayerLink } from '@spellbook/shared/appLinks'
import type { EvidenceDraft } from '@spellbook/shared/evidenceSubmission'

export async function openPendingEvidenceDraftLink(link: PendingPlayerLink, ports: {
  userId(): number | null
  current(): Promise<PendingPlayerLink | null>
  fetch(token: string): Promise<EvidenceDraft>
  canReplace(): Promise<boolean>
  open(draft: EvidenceDraft): Promise<boolean>
  acknowledge(sequence: number): Promise<boolean>
}): Promise<boolean> {
  const userId = ports.userId()
  if (userId === null || link.kind !== `evidenceAdd` || !link.token) return false
  const current = async () => ports.userId() === userId && (await ports.current())?.sequence === link.sequence && ports.userId() === userId
  const draft = await ports.fetch(link.token)
  if (!await current() || !await ports.canReplace() || !await current()) return false
  if (!await ports.open(draft) || !await current()) return false
  return ports.acknowledge(link.sequence)
}
