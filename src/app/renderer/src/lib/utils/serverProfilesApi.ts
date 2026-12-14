import { getAllServers } from './gameServersApi'
import {
  getServerApi,
  type ActiveServerProfile,
  type ProfileOwner,
  type ProfileOwnerOption,
  type PlayerDbProfile,
  type RecordActionByPlayfabInput,
  type ServerProfileGraph,
  type ServerProfileGraphInput,
  type ServerProfileAssignment,
  type ServerProfileSummary,
  type ServerProfilePresetSummary,
  type ServerProfileSource,
} from "$lib/core";
import { unwrap } from "./apiResult";
import { parsePlayerPresence } from "./playerPresence"

export async function fetchProfileOwners(teamId?: number): Promise<ProfileOwnerOption[]> {
  return unwrap<ProfileOwnerOption[]>(await getServerApi().profileOwners(teamId), `Couldn't load profile owners. Try again shortly.`);
}

export async function fetchPlayerProfile(playfabId: string, visit = false): Promise<PlayerDbProfile> {
  const profile = await unwrap<PlayerDbProfile>(await (visit ? getServerApi().visitPlayerProfileByPlayfab(playfabId) : getServerApi().playerProfileByPlayfab(playfabId)), `Couldn't load this player's profile. Try again shortly.`)
  return { ...profile, presence: parsePlayerPresence(profile.presence) }
}

export async function refreshPlayerProfile(playfabId: string): Promise<PlayerDbProfile> {
  const profile = await unwrap<PlayerDbProfile>(await getServerApi().refreshPlayerProfileByPlayfab(playfabId), `Couldn't update this player's profile. Try again shortly.`)
  return { ...profile, presence: parsePlayerPresence(profile.presence) }
}

export async function fetchProfileServers(isSuperadmin: boolean) {
  return getAllServers({ official: isSuperadmin ? undefined : false, deleted: `active`, includeMainMenu: false })
}

export async function fetchProfileSummaries(owner: ProfileOwner): Promise<ServerProfileSummary[]> {
  return unwrap<ServerProfileSummary[]>(await getServerApi().serverProfiles.list(owner), `Couldn't load profiles. Try again shortly.`);
}

export async function fetchProfileAssignments(): Promise<ServerProfileAssignment[]> {
  return unwrap<ServerProfileAssignment[]>(await getServerApi().serverProfiles.assignments(), `Couldn't load the profiles for this server. Try again shortly.`);
}

export async function fetchActiveServerProfile(externalId?: string | null): Promise<ActiveServerProfile> {
  return unwrap<ActiveServerProfile>(await getServerApi().serverProfiles.active(externalId), `Couldn't load the current profile. Try again shortly.`);
}

export async function fetchServerProfile(owner: ProfileOwner, profileId: number): Promise<ServerProfileGraph> {
  return unwrap<ServerProfileGraph>(await getServerApi().serverProfiles.get(owner, profileId), `Couldn't load this profile. Try again shortly.`);
}

export async function fetchProfilePresets(): Promise<ServerProfilePresetSummary[]> {
  return unwrap<ServerProfilePresetSummary[]>(await getServerApi().serverProfiles.presets(), `Couldn't load presets. Try again shortly.`)
}

export async function fetchProfilePreset(profileId: number): Promise<ServerProfileSource> {
  return unwrap<ServerProfileSource>(await getServerApi().serverProfiles.preset(profileId), `Couldn't load this preset. Try again shortly.`)
}

export async function createServerProfile(owner: ProfileOwner, input: ServerProfileGraphInput): Promise<ServerProfileGraph> {
  return unwrap<ServerProfileGraph>(await getServerApi().serverProfiles.create(owner, input), `Couldn't confirm the profile was created. Refresh profiles before trying again.`);
}

export async function updateServerProfile(owner: ProfileOwner, profileId: number, input: ServerProfileGraphInput): Promise<ServerProfileGraph> {
  return unwrap<ServerProfileGraph>(await getServerApi().serverProfiles.update(owner, profileId, input), `Couldn't save this profile. Check the latest version before trying again.`);
}

export async function deleteServerProfile(owner: ProfileOwner, profileId: number): Promise<void> {
  await unwrap<unknown>(await getServerApi().serverProfiles.delete(owner, profileId), `Couldn't confirm the profile was deleted. Refresh profiles to check.`);
}

export async function setServerProfileEnabled(owner: ProfileOwner, profileId: number, isEnabled: boolean): Promise<boolean> {
  const result = await unwrap<{ isEnabledForUser: boolean }>(
    await getServerApi().serverProfiles.setEnabled(owner, profileId, isEnabled),
    `Couldn't save your profile choice. Try again shortly.`
  )
  return result.isEnabledForUser
}

export async function recordActionByPlayfab(input: RecordActionByPlayfabInput): Promise<unknown> {
  return unwrap<unknown>(await getServerApi().recordActionByPlayfab(input), "Player action record failed.");
}
