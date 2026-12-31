import { publicErrorMessage } from '@spellbook/shared/publicErrors'
import { writable } from "svelte/store";
import { getOverlayApi } from "$lib/core";
import type { AppSettingsSnapshot, AppSettingsUpdate } from "$lib/core";
import { notifyError } from "$lib/notifications/notificationEvents";

export const settingsSnapshot = writable<AppSettingsSnapshot | null>(null);
let pendingLoad: Promise<AppSettingsSnapshot> | null = null

export async function loadSettings(): Promise<AppSettingsSnapshot | null> {
	try {
		const snapshot = await (pendingLoad ??= getOverlayApi().getSettings())
		settingsSnapshot.set(snapshot);
		return snapshot;
	} catch (error) {
		notifyError(getErrorMessage(error), { dedupeKey: "settings:load" });
		return null;
	} finally {
		pendingLoad = null
	}
}

export async function updateSettings(
	update: AppSettingsUpdate,
): Promise<AppSettingsSnapshot | null> {
	try {
		const snapshot = await getOverlayApi().updateSettings(update);
		settingsSnapshot.set(snapshot);
		return snapshot;
	} catch (error) {
		notifyError(getErrorMessage(error), { dedupeKey: "settings:update" });
		return null;
	}
}

function getErrorMessage(error: unknown): string {
	return publicErrorMessage(error, `Couldn't update your settings. Reopen Settings and try again.`);
}
