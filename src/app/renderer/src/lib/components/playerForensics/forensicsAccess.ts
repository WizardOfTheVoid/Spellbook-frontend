import type { UserSession } from '../../core'

export const forensicsPages = [
  { id: `player`, label: `Player`, icon: `fa-user` },
  { id: `rankAbuse`, label: `XP / Rank abuse`, icon: `fa-chart-line` },
  { id: `incidents`, label: `Incidents`, icon: `fa-triangle-exclamation` },
  { id: `chat`, label: `Chat`, icon: `fa-comments` },
  { id: `settings`, label: `Settings`, icon: `fa-gear` }
] as const

export type ForensicsPage = typeof forensicsPages[number][`id`]

export function canOpenPlayerForensics(user: Pick<UserSession, `isSuperadmin`> | null | undefined): boolean {
  return user?.isSuperadmin === true
}
