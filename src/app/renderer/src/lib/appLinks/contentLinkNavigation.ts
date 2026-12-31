import type { PendingPlayerLink } from '@spellbook/shared/appLinks'
import type { ContentShareInput } from '@spellbook/shared/contentSharing'

export async function openPendingContentLink(link: PendingPlayerLink, ports: {
  userId(): number | null
  current(): Promise<PendingPlayerLink | null>
  fetch(token: string): Promise<ContentShareInput>
  open(payload: ContentShareInput, token: string): void
  acknowledge(sequence: number): Promise<boolean>
}): Promise<boolean> {
  const userId = ports.userId()
  if (userId === null || link.kind !== `content` || !link.token) return false
  const payload = await ports.fetch(link.token)
  if (ports.userId() !== userId || (await ports.current())?.sequence !== link.sequence || ports.userId() !== userId) return false
  ports.open(payload, link.token)
  await ports.acknowledge(link.sequence)
  return true
}
