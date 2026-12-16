import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
import { adminDisplayNameMinLength } from '@spellbook/shared/adminName.js'
import { writable } from 'svelte/store';
import { serverStore } from '$lib/serverStore/serverStore'
import {
  extractEnvelope,
  getCoreErrorMessage,
  type CoreCallResult,
  type ProfileOwner,
  type ProfileOwnerOption,
  type TeamRecord,
  type UserSession
} from '$lib/core';
import { unwrap } from '$lib/utils/apiResult';
import { loadSettings } from '$lib/settings/settings-store';
import {
  initialStartupState,
  reduceStartup,
  type StartupEvent,
  type StartupState,
} from './startupState';

export type AbilityAction = 'read' | 'create' | 'edit' | 'delete' | 'admin';
export type UserRole = 'superadmin'
export type AuthState = { loading: boolean; user: UserSession | null };

class UserAbility {
  private user: UserSession | null = null;
  private readonly teamPermissions = new Map<number, Set<string>>();

  setUser(user: UserSession | null): void {
    serverStore.clear()
    this.user = user?.isActive ? user : null
    this.teamPermissions.clear();
  }

  setTeams(teams: readonly TeamRecord[]): void {
    const previous = JSON.stringify([...this.teamPermissions].map(([id, permissions]) => [id, [...permissions]]))
    this.teamPermissions.clear();
    for (const team of teams) if (team.isMember !== false) this.teamPermissions.set(team.id, new Set(team.permissions));
    if (previous !== JSON.stringify([...this.teamPermissions].map(([id, permissions]) => [id, [...permissions]]))) serverStore.clear()
  }

  setOwners(owners: readonly ProfileOwnerOption[]): void {
    const previous = JSON.stringify([...this.teamPermissions].map(([id, permissions]) => [id, [...permissions]]))
    this.teamPermissions.clear();
    for (const owner of owners) {
      if (owner.type === 'team' && owner.isMember !== false) this.teamPermissions.set(owner.id, new Set(owner.permissions));
    }
    if (previous !== JSON.stringify([...this.teamPermissions].map(([id, permissions]) => [id, [...permissions]]))) serverStore.clear()
  }

  is(role: UserRole): boolean {
    return role === 'superadmin' && this.user?.isSuperadmin === true
  }

  can(_action: AbilityAction, owner: ProfileOwner): boolean {
    if (this.user?.isSuperadmin || owner.type === 'user' && owner.id === this.user?.id) return true;
    const permissions = owner.type === 'team' ? this.teamPermissions.get(owner.id) : null;
    return Boolean(permissions?.has('admin') || permissions?.has(_action));
  }
}

const ability = new UserAbility()

export const User = {
  Ability: ability,
  is: (role: UserRole) => ability.is(role)
}
export const authState = writable<AuthState>({ loading: true, user: null });
export const startupState = writable<StartupState>(initialStartupState)
let authRevision = 0

export function needsPlayfabId(user: UserSession | null): boolean {
  return Boolean(user && !user.playfabId?.trim())
}

export async function loadSession(): Promise<void> {
  const revision = ++authRevision
  transitionStartup({ type: 'restore-started' })
  authState.update(state => ({ ...state, loading: true }))
  let result: CoreCallResult | null = null
  try {
    result = await window.chivAuth.session()
    if (revision !== authRevision) return
    setSession(await unwrap<UserSession>(result, `Couldn't check your sign-in. Try again shortly.`));
  } catch (error) {
    if (revision === authRevision) {
      setSession(
        null,
        publicErrorMessage(error, `Couldn't check your sign-in. Try again shortly.`),
        authErrorCode(result)
      )
    }
  }
}

export async function loginWithDiscord(): Promise<void> {
  await unwrap<unknown>(await window.chivAuth.login(), `Couldn't sign in with Discord. Try again shortly.`);
}

export async function completeOnboarding(displayName: string, playfabId: string): Promise<void> {
  if (displayName.trim().length < adminDisplayNameMinLength) {
    throw new PublicError(`Display name must be at least ${adminDisplayNameMinLength} characters.`)
  }
  const revision = ++authRevision
  const result = await window.chivAuth.updateProfile({ displayName, playfabId })
  if (revision !== authRevision) return
  setSession(await unwrap<UserSession>(
    result,
    `Couldn't save your profile. Check your details and try again.`
  ));
}

export async function logout(): Promise<void> {
  const revision = ++authRevision
  let result: Awaited<ReturnType<typeof window.chivAuth.logout>> | null = null
  let failure: unknown = null
  try {
    result = await window.chivAuth.logout()
    if (result.status !== 401) await unwrap<unknown>(result, `Couldn't finish signing out. Restart SpellBook and check your sign-in.`)
  } catch (error) {
    failure = error
  }

  if (revision !== authRevision || result?.status === 409) return
  setSession(null)
  if (failure) throw failure
}

export function listenForSessionChanges(): () => void {
  return window.chivAuth.onSessionChange(async (result) => {
    const revision = ++authRevision
    try {
      const user = await unwrap<UserSession>(result, `Couldn't sign in with Discord. Try again shortly.`)
      if (revision === authRevision) setSession(user);
    } catch {
      if (revision === authRevision) {
        setSession(null, getCoreErrorMessage(result, `Couldn't sign in with Discord. Try again shortly.`), authErrorCode(result))
      }
    }
  });
}

function setSession(
  user: UserSession | null,
  startupError: string | null = null,
  startupErrorCode: string | null = null
): void {
  User.Ability.setUser(user);
  authState.set({ loading: false, user });
  transitionStartup(user
    ? { type: 'authenticated' }
    : startupError
      ? { type: 'restore-failed', message: startupError, code: startupErrorCode }
      : { type: 'signed-out' })
  if (user?.isActive && user.onboardingComplete) void loadSettings()
}

function authErrorCode(result: CoreCallResult | null): string | null {
  const code = extractEnvelope<unknown>(result)?.error?.code ?? result?.error?.code
  return typeof code === `string` && code.trim() ? code : null
}

function transitionStartup(event: StartupEvent): void {
  startupState.update(state => reduceStartup(state, event))
}
