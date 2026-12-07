import assert from 'node:assert/strict'
import test from 'node:test'
import type { CoreCallResult, WantedCreateInput } from '$lib/core'
import {
	createWantedPlayer,
	getWantedPlayer,
	parseWantedDetail,
	removeWantedPlayer,
	revertWantedPlayer,
} from './wantedActionsApi'

test(`maps Wanted mutations through the focused bridge and strictly parses returned detail`, async () => {
	const calls: unknown[][] = []
	const detail = wantedDetail()
	const restore = installWantedApi({
		get: async playerId => {
			calls.push([`get`, playerId])
			return result(detail)
		},
		create: async input => {
			calls.push([`create`, input])
			return result(detail, 201)
		},
		revert: async (playerId, sourceActionId) => {
			calls.push([`revert`, playerId, sourceActionId])
			return result({ ...detail, sourceAction: action({ id: 10, actionType: `unban`, relatedActionId: 9 }) }, 201)
		},
		remove: async playerId => {
			calls.push([`remove`, playerId])
			return result(null, 204)
		},
	})

	try {
		assert.deepEqual(await getWantedPlayer(42), {
			...detail,
			presence: null,
			player: {
				...detail.player,
				lastLogin: null,
				playtimeHours: null,
				activeBanKind: null,
				evidenceCount: 0,
			},
		})
		assert.equal((await createWantedPlayer({ playfabId: `P1`, mock: true })).wanted.id, 4)
		assert.equal((await revertWantedPlayer(42, 9)).sourceAction?.actionType, `unban`)
		await removeWantedPlayer(42)
		assert.deepEqual(calls, [
			[`get`, 42],
			[`create`, { playfabId: `P1`, mock: true }],
			[`revert`, 42, 9],
			[`remove`, 42],
		])
	} finally {
		restore()
	}
})

test(`preserves an explicit detail 404 as inactive while other failures throw`, async () => {
	let response = failure(404, `WANTED_NOT_FOUND`, `Player is not currently Wanted.`)
	const restore = installWantedApi({ get: async () => response })

	try {
		assert.equal(await getWantedPlayer(42), null)
		response = failure(401, `AUTH_REQUIRED`, `Session expired.`)
		await assert.rejects(() => getWantedPlayer(42), /Session expired\./)
	} finally {
		restore()
	}
})

test(`rejects malformed detail actions instead of losing lineage`, () => {
	const detail = wantedDetail()
	assert.throws(
		() => parseWantedDetail({
			...detail,
			targetActions: [{ ...action(), originalActionId: undefined }],
		}),
		/Invalid wanted detail data\./,
	)
	assert.throws(
		() => parseWantedDetail({ ...detail, canRemove: `true` }),
		/Invalid wanted detail data\./,
	)
})

test(`preserves a superadmin source and accepts its absence for other viewers`, () => {
	assert.equal(parseWantedDetail({ ...wantedDetail(), source: `Community report` }).source, `Community report`)
	assert.equal(Object.hasOwn(parseWantedDetail(wantedDetail()), `source`), false)
	assert.throws(() => parseWantedDetail({ ...wantedDetail(), source: 3 }), /Invalid wanted detail data/u)
})

test(`preserves the evidence total supplied with Wanted detail`, () => {
	const detail = wantedDetail()
	assert.equal(parseWantedDetail({ ...detail, player: { ...detail.player, evidenceCount: 12 } }).player.evidenceCount, 12)
})

test(`defaults an absent legacy evidence total to zero`, () => {
	assert.equal(parseWantedDetail(wantedDetail()).player.evidenceCount, 0)
})

test(`rejects malformed evidence totals instead of presenting a false count`, () => {
	const detail = wantedDetail()
	for (const evidenceCount of [-1, 1.5, NaN, Infinity, `12`, null]) {
		assert.throws(() => parseWantedDetail({ ...detail, player: { ...detail.player, evidenceCount } }), /Invalid wanted detail data/u)
	}
})

type WantedApi = {
	get: (playerId: number) => Promise<CoreCallResult>
	create: (input: WantedCreateInput) => Promise<CoreCallResult>
	revert: (playerId: number, sourceActionId: number) => Promise<CoreCallResult>
	remove: (playerId: number) => Promise<CoreCallResult>
}

function installWantedApi(overrides: Partial<WantedApi>): () => void {
	const original = Object.getOwnPropertyDescriptor(globalThis, `window`)
	const api: WantedApi = {
		get: async () => result(wantedDetail()),
		create: async () => result(wantedDetail(), 201),
		revert: async () => result(wantedDetail(), 201),
		remove: async () => result(null, 204),
		...overrides,
	}
	Object.defineProperty(globalThis, `window`, {
		configurable: true,
		value: { chivServer: { wanted: api } },
	})
	return () => {
		if (original) Object.defineProperty(globalThis, `window`, original)
		else delete (globalThis as { window?: unknown }).window
	}
}

test(`Wanted presence preserves permitted details and clears missing or hidden locations`, () => {
	const presence = {
		isOnline: true, observedAt: `2026-09-06T12:00:00.000Z`,
		server: { id: 7, name: `Duel`, durationSeconds: 123, durationObservedAt: `2026-09-06T12:00:00.000Z` }
	}
	assert.deepEqual(parseWantedDetail({ ...wantedDetail(), presence }).presence, presence)
	assert.deepEqual(parseWantedDetail({ ...wantedDetail(), presence: { ...presence, server: null } }).presence, {
		...presence, server: null
	})
	assert.equal(parseWantedDetail(wantedDetail()).presence, null)
})

function wantedDetail() {
	return {
		wanted: { id: 4, playerId: 42, originalActionId: 9, deletedAt: null },
		player: {
			id: 42,
			playfabId: `P1`,
			latestName: `Samwise`,
			latestNormalizedName: `Samwise`,
			isOnline: false,
			lastSeen: `2026-08-31T11:00:00.000Z`,
			createdAt: `2026-08-01T00:00:00.000Z`,
			updatedAt: `2026-08-31T11:00:00.000Z`,
		},
		sourceAction: action(),
		automaticActions: [],
		targetActions: [action()],
		targetServerIds: [7],
		noteCount: 3,
		canRevert: true,
		canRemove: false,
	}
}

function action(overrides: Record<string, unknown> = {}) {
	return {
		id: 9,
		playerId: 42,
		gameServerId: 7,
		authorId: 3,
		actionType: `ban`,
		offenseType: `hacker`,
		duration: null,
		reason: `Evidence`,
		scope: `global`,
		relatedActionId: null,
		autoban: false,
		creationType: `auto`,
		originalActionId: null,
		expiresAt: null,
		createdAt: `2026-08-31T10:00:00.000Z`,
		updatedAt: `2026-08-31T10:00:00.000Z`,
		author: { id: 3, username: `Admin`, playfabId: `ADMIN_1` },
		gameServer: { id: 7, name: `Duel`, displayName: null },
		...overrides,
	}
}

function result(data: unknown, status = 200): CoreCallResult {
	return { ok: true, status, statusText: `OK`, data: { ok: true, data } }
}

function failure(status: number, code: string, message: string): CoreCallResult {
	return {
		ok: false,
		status,
		statusText: `Error`,
		data: { ok: false, error: { code, message, public: status >= 400 && status < 500 } },
	}
}
