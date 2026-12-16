<script lang="ts">
  import { publicErrorMessage } from '@spellbook/shared/publicErrors'
	import { getServerApi, type PlayerSearchRequest } from "$lib/core"
	import { navigation, rememberNavigation } from "$lib/navigation/navigation"
	import { onDestroy, tick } from "svelte"
	import { get } from 'svelte/store'
	import { maintenanceSession } from '$lib/maintenance/maintenanceSession'
	import type { CandidatePlayerListItem, PlayerEntry, WantedPlayerListItem } from "$lib/core";
	import { authState } from "$lib/auth/user";
	import type { PlayerState } from "$lib/types/playerState";
	import type { LoadState } from "$lib/types/ui";
	import {
		createPlayerQuery,
		createDefaultPlayerFilters,
		createPlayerArchiveSession,
		createPlayerArchiveSessionState,
		defaultPlayerFilters,
		effectivePlayerArchiveSort,
		hidePlayersWhileLoading,
		type PreparedPlayerRoster,
		type PlayerArchiveResult,
		type PlayerArchiveSession,
		type PlayerArchiveRow,
		type PlayerFilterState,
	} from "$lib/utils/playerArchive";
	import { createLatestRequestTracker, createQueryDebouncer } from "$lib/utils/archiveRequests";
	import { availablePlayerFilterIds, getPlayerFilterChips, togglePlayerFilter } from "$lib/utils/playerFilters";
	import { activePlayerFilterTags, clearPlayerArchiveFilters, effectivePlayerFilterIds, playerViewPresets, removeAdvancedPlayerFilter, removePlayerFilterTag, shouldHidePlayerFilterTags, togglePlayerView, type ActivePlayerViewId, type PlayerFilterTag } from "$lib/utils/playerArchiveControls"
	import { closeInfinityMenu, infinityMenuSeparator, infinityMenuState, openInfinityMenu, type InfinityMenuItem } from "$lib/components/ui/infinityMenu"
	import { createDbPlayerState, mergeLivePlayersWithDb } from "$lib/utils/playerStateData";
	import { hasKnownPlayfabId } from '@spellbook/shared/playerIdentity'
	import { isPlayerSearchTooShort, playerSearchMinimumLength } from '@spellbook/shared/playerListQuery'
	import { getPlayerKey } from '$lib/core'
	import { getPlayers, type PlayerListMeta } from "$lib/utils/playersApi";
	import { createLocalPlayerRoster, prepareLocalPlayerRoster, type LocalPlayerRoster } from '$lib/utils/localPlayerRoster'
	import { canSearchPlayerHistory, type PlayerSearchMode } from '$lib/utils/playerSearchSource'
	import { getWantedPlayers } from "$lib/utils/wantedPlayersApi";
	import { getWantedCandidates } from "$lib/utils/wantedCandidateApi";
	import PlayerFiltersModal from "./playerFiltersModal.svelte"
	import PlayerArchiveEmpty from "./playerArchiveEmpty.svelte"
	import PlayerRow from "./PlayerRow.svelte";
	import WantedPlayerRow from "./WantedPlayerRow.svelte";
	import EmptyState from "$lib/components/ui/EmptyState.svelte";
	import Icon from "$lib/components/ui/Icon.svelte"
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import BadgeBubble from "$lib/components/ui/badgeBubble.svelte"
	import SearchField from "$lib/components/ui/SearchField.svelte";
	import Button from '$lib/components/ui/Button.svelte'
	import { createPlayerFiltersInteraction } from './playerFiltersInteraction'
	import { createPlayerResultBatches } from './playerResultBatches'
	import PlayerVirtualList from './playerVirtualList.svelte'
	import type { PlayerScrollAnchor } from './playerVirtualWindow'

	export let active = true;
	export let searchOnly = false
	export let searchMode: PlayerSearchMode = `normal`
	export let showHistoricSearchButton = true
	export let onSelectPlayfabId: ((playfabId: string) => void) | null = null
	export let source: "players" | "wanted" | "candidates" = "players";
	export let livePlayers: PlayerEntry[] | null = null;
	export let preparedRoster: PreparedPlayerRoster | null = null
	export let rosterScope: string | number | null = null
	export let refreshRevision = 0;
	export let silentRefresh = false
	export let onSelect: (player: PlayerState) => void;
	export let onOpenProfile: (player: PlayerState) => void = onSelect
	export let onResult: (result: PlayerArchiveResult) => void = () => {};
	export let onRequestPendingChange: (pending: boolean) => void = () => {}
	export let onWantedMutated: () => void = () => {}
	export let onSelectCandidate: (candidate: CandidatePlayerListItem) => void = () => {}
	export let session: PlayerArchiveSession | null = null

	const initialNavigationState = session?.bind($authState.user)
	let page = initialNavigationState?.page ?? 1;
	let sessionPage = page
	let searchInput = initialNavigationState?.search ?? "";
	let search = initialNavigationState?.search ?? "";
	searchMode = initialNavigationState?.searchMode ?? searchMode
	let filters: PlayerFilterState = initialNavigationState?.filters ?? createDefaultPlayerFilters(source, livePlayers === null ? `database` : `live`)
	let queryFilters: PlayerFilterState = initialNavigationState
		? { ...initialNavigationState.filters }
		: { ...filters }
	let activeChipIds: string[] = initialNavigationState?.activeChipIds ?? [];
	let viewIds: ActivePlayerViewId[] = initialNavigationState?.viewIds ?? (initialNavigationState?.viewId && initialNavigationState.viewId !== `all` ? [initialNavigationState.viewId] : [])
	let advancedFiltersOpen = initialNavigationState?.advancedFiltersOpen ?? false;
	let tagsHidden = false
	let previousScrollPosition = { top: 0, maxTop: 0 }
	let menuOwner: HTMLElement | null = null
	let viewButton: HTMLButtonElement
	let sortButton: HTMLButtonElement
	let filtersButton: HTMLButtonElement | undefined
	const filtersInteraction = createPlayerFiltersInteraction(
		() => advancedFiltersOpen, value => advancedFiltersOpen = value, () => filtersButton
	)
	let sourcePlayers: PlayerState[] = [];
	let wantedByPlayerId = new Map<number, WantedPlayerListItem>();
	let candidatesByPlayerId = new Map<number, CandidatePlayerListItem>()
	let rosterPlayers: PlayerState[] | null = null;
	let meta = emptyMeta(page);
	let state: LoadState = "idle";
	let error: string | null = null;
	let refreshedAt: string | null = null;
	let lastRequestKey = "";
	let loadedQueryKey: string | null = null
	let lastIncludeKey: string | null = null;
	let lastResultKey = "";
	let mode: "database" | "live";
	let archiveUser = $authState.user
	let activeSession = session
	let queryPending = false
	let localPending = false
	let databasePending = false
	let localRoster: LocalPlayerRoster | null = null
	let localRosterKey = ``
	let localRosterVersion = 0
	let localRosterScope = rosterScope
	let body: HTMLDivElement
	let sentinel: HTMLDivElement | undefined
	let restoring = false
	let restoreRevision = 0
	let virtualList: { getAnchor(): PlayerScrollAnchor | null, restoreAnchor(anchor: PlayerScrollAnchor | null, fallbackTop: number): Promise<void> } | undefined
	let focusedPlayerKey: string | null = null
	let busyPlayerKeys = new Set<string>()
	let appendLoading = false
	let appendError: string | null = null
	let windowReached = false
	let nearEnd = false
	const batches = createPlayerResultBatches<PlayerArchiveRow>()
	const queryDebouncer = createQueryDebouncer<{ search: string; filters: PlayerFilterState }>(({ search: nextSearch, filters: nextFilters }) => {
		queryPending = false
		page = 1;
		sessionPage = 1
		search = nextSearch;
		queryFilters = nextFilters;
	}, 160)
	const searchScopeId = crypto.randomUUID()
	let activeSearchRequest: PlayerSearchRequest | undefined
	const cancelSearch = (request: PlayerSearchRequest) => {
		void getServerApi().cancelPlayerSearch?.(request).catch(() => {})
	}
	const rosterRequest = createLocalPlayerRoster(getPlayers, cancelSearch)
	const requestTracker = createLatestRequestTracker(
		(pending) => databasePending = pending,
		() => {
			if (activeSearchRequest) cancelSearch(activeSearchRequest)
		},
	)

	$: mode = livePlayers === null ? "database" : "live";
	$: if (source !== `players` && searchMode === `historic`) searchMode = `normal`
	$: maintenanceEnabled = $maintenanceSession.maintenance?.enabled === true
	$: if (maintenanceEnabled) clearMaintenanceResults()
	$: onRequestPendingChange(localPending || databasePending)
	$: if ($authState.user !== archiveUser || session !== activeSession) {
		archiveUser = $authState.user
		activeSession = session
		rosterRequest.reset()
		localRosterVersion++
		localRosterKey = ``
		localRoster = null
		localPending = false
		rebindSession(session?.bind(archiveUser))
	}
	$: if (rosterScope !== localRosterScope) {
		localRosterScope = rosterScope
		rosterRequest.reset()
		localRosterVersion++
		localRosterKey = ``
		localRoster = null
		localPending = false
		sourcePlayers = []
		rosterPlayers = null
		meta = emptyMeta(page)
		state = `idle`
		error = null
		refreshedAt = null
	}
	$: if (!active) {
		rosterRequest.reset()
		localRosterVersion++
		localRosterKey = ``
		localRoster = null
		localPending = false
	}
	$: include = livePlayers === null
		? undefined
		: [...new Set(livePlayers.map(({ playfabId }) => playfabId).filter(hasKnownPlayfabId))].sort();
	$: includeKey = include?.join("|") ?? "database";
	$: if (includeKey !== lastIncludeKey) {
		if (lastIncludeKey !== null) {
			page = 1;
			sessionPage = 1
		}
		lastIncludeKey = includeKey;
	}
	$: chips = getPlayerFilterChips(mode)
	$: effectiveChipIds = effectivePlayerFilterIds(viewIds, activeChipIds)
	$: activeTags = activePlayerFilterTags(filters, viewIds, activeChipIds)
	$: advancedFilterCount = activePlayerFilterTags(filters, [], activeChipIds).length
	$: viewName = viewIds.length === 0 ? `All players` : viewIds.length === 1 ? playerViewPresets.find(view => view.id === viewIds[0])?.name ?? viewIds[0] : `${viewIds.length} views selected`
	$: displayedSort = effectivePlayerArchiveSort(filters, searchInput, mode === `live`, meta.searchSource === `historic` ? `historic` : searchMode)
	$: sortName = displayedSort === `relevance` ? `Best match` : displayedSort === `kills` ? `Kills` : displayedSort === `wantedAt` ? `Last added` : displayedSort === `candidateAt` ? `Last evidence` : displayedSort === `lastSeen` ? `Last seen` : displayedSort === `accountCreated` ? `Account created` : `Rank`
	$: sortIcon = filters.sortOrder === `asc` ? `fa-arrow-up-wide-short` : `fa-arrow-down-wide-short`
	$: archiveFilters = queryFilters
	$: query = createPlayerQuery({ page: 1, search, searchMode, include, activeChipIds: effectiveChipIds, filters: archiveFilters });
	$: isSearch = Boolean(query.search)
	$: searchTooShort = isPlayerSearchTooShort(searchInput, include)
	$: canSearch = !maintenanceEnabled && !searchTooShort && !queryPending && (!searchOnly || Boolean(query.search && query.search === searchInput.trim()))
	$: queryKey = JSON.stringify(query);
	$: requestKey = `${source}:${refreshRevision}:${queryKey}`;
	$: visiblePlayers = searchTooShort ? [] : hidePlayersWhileLoading(sourcePlayers, state)
	$: menuPlayerKey = $infinityMenuState?.owner?.closest(`[data-player-key]`)?.getAttribute(`data-player-key`) ?? null
	$: pinnedPlayerKeys = [...new Set([...busyPlayerKeys, focusedPlayerKey, menuPlayerKey].filter((key): key is string => key !== null))]
	$: searchResultCount = isSearch && state === `ok` && !queryPending && !searchTooShort ? meta.totalResults : null
	$: playerCount = visiblePlayers.length.toLocaleString()
	$: resultTotal = state === `ok` && !queryPending ? meta.totalResults : null
	$: playerCountLabel = isSearch && resultTotal !== null ? `${resultTotal.toLocaleString()} players found` : `${playerCount} players showing`
	$: summaryCount = resultTotal === null ? `${playerCount} players` : `${playerCount}/${resultTotal.toLocaleString()} players`
	$: showHistoricSearch = showHistoricSearchButton && source === `players` && mode === `database` && isSearch && state === `ok` && !queryPending && canSearchPlayerHistory(meta)
	$: baseRoster = livePlayers === null ? null : preparedRoster ?? {
		players: mergeLivePlayersWithDb(livePlayers, []), state: `ok` as const, error: null, refreshedAt: null
	}
	$: preparationKey = baseRoster ? JSON.stringify([rosterScope, includeKey, refreshRevision, baseRoster.refreshedAt, baseRoster.state, baseRoster.error]) : ``
	$: if (active && !maintenanceEnabled && baseRoster && preparationKey !== localRosterKey) {
		localRosterKey = preparationKey
		if (silentRefresh && localRoster) localRoster = localRoster.refresh(baseRoster)
		else {
			localRoster = null
			sourcePlayers = []
			rosterPlayers = baseRoster.players
			state = `loading`
		}
		localPending = true
		void loadLocalRoster(baseRoster, refreshRevision)
	}
	$: session?.save(createPlayerArchiveSessionState({
		page: sessionPage,
		searchInput,
		searchMode,
		filters,
		activeChipIds,
		viewIds,
		advancedFiltersOpen
	}))
	$: if (active && canSearch) {
		if (mode === `live`) {
			requestTracker.cancel()
			lastRequestKey = requestKey
			loadedQueryKey = `${source}:${queryKey}`
			if (localRoster) {
				const result = localRoster.query(search, effectiveChipIds, archiveFilters, 1)
				sourcePlayers = result.players
				rosterPlayers = result.rosterPlayers
				meta = result.meta
				state = result.state
				error = result.error
				refreshedAt = result.refreshedAt
			}
		} else if (requestKey !== lastRequestKey) {
			lastRequestKey = requestKey;
			void loadFirstPlayers(query, requestKey)
		}
	} else {
		if (databasePending) lastRequestKey = ``
		requestTracker.cancel()
		batches.cancel()
		appendLoading = false
		if (searchOnly || searchTooShort) {
			loadedQueryKey = null
			sourcePlayers = []
			meta = emptyMeta(1)
			state = `idle`
			error = null
		}
	}
	$: {
		const resultKey = JSON.stringify({
			isSearch,
			state,
			meta,
			refreshedAt,
			error,
			rosterPlayers: rosterPlayers?.map(({ playfabId, name }) => [playfabId, name]),
			players: visiblePlayers.map(({ playfabId, kills, pingMs }) => [playfabId, kills, pingMs]),
		});
		if (resultKey !== lastResultKey) {
			lastResultKey = resultKey;
			onResult({ players: visiblePlayers, meta, state, refreshedAt, error, rosterPlayers, isSearch });
		}
	}

	onDestroy(() => {
		if (get(maintenanceSession).maintenance?.enabled === true) clearMaintenanceResults()
		else persistResults()
		localRosterVersion++
		rosterRequest.reset()
		cancelDebouncedQuery()
		requestTracker.cancel()
		onRequestPendingChange(false)
		if (menuOwner && $infinityMenuState?.owner === menuOwner) closeInfinityMenu()
	})

	async function loadLocalRoster(roster: PreparedPlayerRoster, revision: number): Promise<void> {
		const version = ++localRosterVersion
		try {
			const result = await rosterRequest.read(roster, revision)
			if (version === localRosterVersion) localRoster = result
		} catch (reason) {
			if (version !== localRosterVersion) return
			const failed = { ...roster, state: `error` as const, error: publicErrorMessage(reason, `Couldn't load previous player names. Try again shortly.`) }
			localRoster = localRoster?.refresh(failed) ?? prepareLocalPlayerRoster(failed)
		} finally {
			if (version === localRosterVersion) localPending = false
		}
	}

	async function loadFirstPlayers(currentQuery: typeof query, key: string): Promise<void> {
		requestTracker.cancel()
		appendLoading = false
		appendError = null
		const saved = session?.loadResults(`${source}:${JSON.stringify(currentQuery)}`)
		const cache = saved?.refreshRevision === refreshRevision ? saved : null
		batches.reset(key, cache ? { ...cache, key } : undefined)
		if (cache?.meta) {
			applyBatches()
			refreshedAt = cache.refreshedAt
			await restoreArchiveScroll(cache.scrollTop, cache.anchor)
			return
		}
		if (body) body.scrollTop = 0
		page = 1
		sessionPage = 1
		sourcePlayers = []
		wantedByPlayerId = new Map()
		candidatesByPlayerId = new Map()
		meta = emptyMeta(1)
		windowReached = false
		state = `loading`
		error = null
		session?.saveResults(null)
		await loadPlayers(currentQuery, key)
	}

	async function loadPlayers(currentQuery: typeof query, key: string, retry = false): Promise<void> {
		const nextPage = batches.begin(key, retry)
		if (nextPage === null) return
		const appending = nextPage > 1
		appendLoading = appending
		appendError = null
		const version = requestTracker.start()
		const searchRequest = { scopeId: searchScopeId, requestId: crypto.randomUUID() }
		activeSearchRequest = searchRequest
		const requestedQuery = { ...currentQuery, page: nextPage,
			...(batches.snapshot().meta?.searchSource === `historic` ? { searchMode: `historic` as const, sortBy: displayedSort === `relevance` ? `lastSeen` as const : currentQuery.sortBy } : {}) }

		try {
			const result = await (source === "wanted" ? getWantedPlayers(requestedQuery, searchRequest) : source === `candidates` ? getWantedCandidates(requestedQuery, searchRequest) : getPlayers(requestedQuery, searchRequest))
			if (!requestTracker.isCurrent(version)) return;
			if (!batches.accept(key, result)) return
			const scrollTop = body?.scrollTop ?? 0
			applyBatches()
			refreshedAt = new Date().toISOString()
			if (appending) {
				await tick()
				if (!requestTracker.isCurrent(version)) return
				if (body) body.scrollTop = scrollTop
			}
			persistResults()
		} catch (reason) {
			if (!requestTracker.isCurrent(version)) return;
			const message = publicErrorMessage(reason, `Players request failed.`)
			batches.fail(key, message)
			if (appending) appendError = message
			else { error = message; state = `error` }
		} finally {
			if (requestTracker.isCurrent(version)) {
				appendLoading = false
				requestTracker.settle(version)
				await tick()
				if (sentinel && body && sentinel.getBoundingClientRect().top <= body.getBoundingClientRect().bottom + 200 && !appendError && state === `ok`) void loadMore()
			}
		}
	}

	function applyBatches(): void {
		const result = batches.snapshot()
		wantedByPlayerId = new Map(result.players.filter((row): row is WantedPlayerListItem => `wanted` in row).map(row => [row.id, row]))
		candidatesByPlayerId = new Map(result.players.filter((row): row is CandidatePlayerListItem => `candidateId` in row).map(row => [row.id, row]))
		sourcePlayers = result.players.map(createDbPlayerState)
		meta = result.meta ?? emptyMeta(1)
		page = meta.currentPage
		sessionPage = page
		windowReached = result.windowReached
		rosterPlayers = null
		state = `ok`
		error = null
	}

	function persistResults(): void {
		const saved = batches.snapshot()
		if (!body?.isConnected || get(maintenanceSession).maintenance?.enabled === true || mode !== `database` || !saved.meta || queryPending || restoring) return
		session?.saveResults({ ...saved, key: `${source}:${queryKey}`, refreshedAt, scrollTop: body?.scrollTop ?? 0, refreshRevision, anchor: virtualList?.getAnchor() ?? null })
	}

	function setMutationPending(key: string, pending: boolean): void {
		if (busyPlayerKeys.has(key) === pending) return
		const next = new Set(busyPlayerKeys)
		if (pending) next.add(key)
		else next.delete(key)
		busyPlayerKeys = next
	}

	function focusedRow(target: EventTarget | null): string | null {
		return target instanceof Element ? target.closest(`[data-player-key]`)?.getAttribute(`data-player-key`) ?? null : null
	}

	async function restoreArchiveScroll(top: number, anchor?: PlayerScrollAnchor | null): Promise<void> {
		const revision = ++restoreRevision
		const key = lastRequestKey
		restoring = true
		try {
			await tick()
			if (revision !== restoreRevision || key !== lastRequestKey) return
			if (mode === `database` && virtualList && batches.snapshot().meta) {
				const saved = session?.loadResults(`${source}:${queryKey}`)
				await virtualList.restoreAnchor(anchor ?? saved?.anchor ?? null, top)
			} else if (body) body.scrollTop = mode === `live` || batches.snapshot().meta ? top : 0
		} finally {
			if (revision === restoreRevision) restoring = false
		}
	}

	async function loadMore(retry = false): Promise<void> {
		if (!active || maintenanceEnabled || mode !== `database` || restoring || queryPending || state !== `ok` && !retry || appendLoading || databasePending || appendError && !retry || !meta.hasNext || windowReached) return
		await loadPlayers(query, lastRequestKey, retry)
	}

	function observeMore(node: HTMLElement): { destroy(): void } {
		const observer = new IntersectionObserver(entries => {
			nearEnd = entries.some(entry => entry.isIntersecting)
			if (nearEnd) void loadMore()
		}, { root: body, rootMargin: `0px 0px 200px 0px` })
		observer.observe(node)
		return { destroy: () => { nearEnd = false; observer.disconnect() } }
	}

	function cancelDebouncedQuery(): void {
		queryDebouncer.cancel()
		queryPending = false
	}

	function clearMaintenanceResults(): void {
		cancelDebouncedQuery()
		requestTracker.cancel()
		rosterRequest.reset()
		localRosterVersion++
		localRoster = null
		localRosterKey = ``
		localPending = false
		batches.reset(``)
		session?.saveResults(null)
		appendLoading = false
		appendError = null
		sourcePlayers = []
		wantedByPlayerId = new Map()
		candidatesByPlayerId = new Map()
		rosterPlayers = null
		lastRequestKey = ``
		page = 1
		sessionPage = 1
		search = searchInput
		queryFilters = { ...filters }
		meta = emptyMeta(1)
		state = `idle`
		error = null
		refreshedAt = null
		if (body) body.scrollTop = 0
	}

	function handleSearchInput(): void {
		requestTracker.cancel()
		batches.reset(``)
		lastRequestKey = ``
		appendLoading = false
		appendError = null
		session?.saveResults(null)
		sourcePlayers = []
		if (body) body.scrollTop = 0
		if (showHistoricSearchButton) searchMode = `normal`
		queryPending = true
		sessionPage = 1
		queryDebouncer.schedule({ search: searchInput, filters })
	}

	function handleFilters(next: PlayerFilterState, deliberateSort = false): void {
		if (next.minRank !== filters.minRank || next.maxRank !== filters.maxRank) {
			activeChipIds = activeChipIds.filter(id => id !== `no-rank`)
		}
		filters = deliberateSort ? { ...next, sortExplicit: true, ...(next.sortBy === `relevance` ? { sortOrder: `desc` } : {}) } : next
		handleSearchInput()
	}

	function handleChip(id: string): void {
		if (showHistoricSearchButton) searchMode = `normal`
		if (id === `no-rank`) viewIds = viewIds.filter(viewId => viewId !== `low-rank`)
		activeChipIds = togglePlayerFilter(activeChipIds, id);
		page = 1
		sessionPage = 1
	}

	function selectView(next: ActivePlayerViewId | `all`): void {
		if (showHistoricSearchButton) searchMode = `normal`
		viewIds = togglePlayerView(viewIds, next)
		if (next === `low-rank` && viewIds.includes(`low-rank`)) activeChipIds = activeChipIds.filter(id => id !== `no-rank`)
		page = 1
		sessionPage = 1
	}

	function openViewMenu(event: MouseEvent): void {
		const trigger = event.currentTarget as HTMLElement
		menuOwner = trigger
		const items: InfinityMenuItem[] = [{ name: `All players`, subtitle: `Clear selected views`, icon: `fa-users`, action: () => selectView(`all`) }, ...playerViewPresets.map(preset => ({
			name: preset.name, subtitle: preset.subtitle, icon: preset.icon,
			iconType: preset.id === `online` ? `solid` as const : undefined,
			iconColor: preset.id === `online` ? `var(--color-accent-secondary)` : undefined,
			toggle: { checked: viewIds.includes(preset.id), onChange: () => selectView(preset.id) }
		}))]
		openInfinityMenu({ name: `Select views`, subtitle: `Combine presets to narrow the list.`, icon: `fa-users`, placement: `bottom`, items }, { x: event.clientX, y: event.clientY }, trigger)
	}

	function openSortMenu(event: MouseEvent): void {
		const trigger = event.currentTarget as HTMLElement
		menuOwner = trigger
		const fields: { value: PlayerFilterState[`sortBy`], name: string, icon: string }[] = [
			...(mode === `database` && isSearch && meta.searchSource !== `historic` ? [{ value: `relevance` as const, name: `Best match`, icon: `fa-magnifying-glass` }] : []),
			...(mode === `live` ? [{ value: `kills` as const, name: `Kills`, icon: `fa-swords` }] : []),
			...(source === `wanted` ? [{ value: `wantedAt` as const, name: `Last added to Wanted`, icon: `fa-clock` }] : []),
			...(source === `candidates` ? [{ value: `candidateAt` as const, name: `Last evidence`, icon: `fa-clock` }] : []),
			{ value: `lastSeen`, name: `Last seen`, icon: `fa-clock` },
			{ value: `rank`, name: `Rank`, icon: `fa-chart-simple` },
			{ value: `accountCreated`, name: `Account created`, icon: `fa-calendar` }
		]
		const items: InfinityMenuItem[] = [
			...fields.map(field => ({ name: field.name, icon: field.icon, toggle: { checked: displayedSort === field.value, group: `sort-field`, onChange: () => handleFilters({ ...filters, sortBy: field.value }, true) } })),
			infinityMenuSeparator,
			{ name: `Descending`, icon: `fa-arrow-down-wide-short`, toggle: { checked: filters.sortOrder === `desc` || displayedSort === `relevance`, group: `sort-direction`, onChange: () => handleFilters({ ...filters, sortBy: displayedSort, sortOrder: `desc` }, true) } },
			...(displayedSort === `relevance` ? [] : [{ name: `Ascending`, icon: `fa-arrow-up-wide-short`, toggle: { checked: filters.sortOrder === `asc`, group: `sort-direction`, onChange: () => handleFilters({ ...filters, sortBy: displayedSort, sortOrder: `asc` }, true) } }])
		]
		openInfinityMenu({ name: `Sort players`, subtitle: `Choose a field and direction.`, icon: sortIcon, placement: `bottom`, items }, { x: event.clientX, y: event.clientY }, trigger)
	}

	function clearFilters(): void {
		if (showHistoricSearchButton) searchMode = `normal`
		const cleared = clearPlayerArchiveFilters(filters, source)
		cancelDebouncedQuery()
		viewIds = cleared.viewIds
		activeChipIds = cleared.chipIds
		filters = cleared.filters
		queryFilters = cleared.filters
		page = 1
		sessionPage = 1
	}

	function removeTag(tag: PlayerFilterTag): void {
		if (showHistoricSearchButton) searchMode = `normal`
		const isChip = activeChipIds.includes(tag.id)
		const next = removePlayerFilterTag({ viewIds, chipIds: activeChipIds }, tag.key)
		viewIds = next.viewIds
		activeChipIds = next.chipIds
		if (tag.origin === `filter` && !isChip) {
			cancelDebouncedQuery()
			filters = removeAdvancedPlayerFilter(filters, tag.id)
			queryFilters = filters
		}
		page = 1
		sessionPage = 1
	}

	function handleArchiveScroll(event: Event): void {
		const body = event.currentTarget as HTMLElement
		const position = { top: body.scrollTop, maxTop: Math.max(0, body.scrollHeight - body.clientHeight) }
		tagsHidden = shouldHidePlayerFilterTags(position, previousScrollPosition, tagsHidden)
		previousScrollPosition = position
		persistResults()
		if (sentinel && sentinel.getBoundingClientRect().top <= body.getBoundingClientRect().bottom + 200) void loadMore()
	}

	function resetSearch(): void {
		searchInput = ``
		handleSearchInput()
	}

	function rebindSession(next: ReturnType<PlayerArchiveSession["load"]> | undefined): void {
		cancelDebouncedQuery()
		requestTracker.cancel()
		batches.reset(``)
		appendLoading = false
		appendError = null
		const navigation = next ?? createPlayerArchiveSession(source).load()
		page = navigation.page
		sessionPage = navigation.page
		searchInput = navigation.search
		search = navigation.search
		searchMode = navigation.searchMode ?? `normal`
		filters = next ? { ...defaultPlayerFilters, ...next.filters } : createDefaultPlayerFilters(source, mode)
		queryFilters = { ...filters }
		activeChipIds = availablePlayerFilterIds(navigation.activeChipIds)
		viewIds = navigation.viewIds ?? (navigation.viewId && navigation.viewId !== `all` ? [navigation.viewId] : [])
		advancedFiltersOpen = navigation.advancedFiltersOpen
		tagsHidden = false
		previousScrollPosition = { top: 0, maxTop: 0 }
		sourcePlayers = []
		wantedByPlayerId = new Map()
		candidatesByPlayerId = new Map()
		rosterPlayers = null
		meta = emptyMeta(page)
		state = "idle"
		error = null
		refreshedAt = null
		lastRequestKey = ""
		loadedQueryKey = null
		lastResultKey = ""
	}

	function emptyMeta(currentPage: number): PlayerListMeta {
		return {
			currentPage,
			pageSize: 100,
			totalPages: 0,
			totalResults: 0,
			hasPrevious: currentPage > 1,
			hasNext: false,
		};
	}

	export function setHistoricSearch(enabled: boolean): void {
		const nextMode = enabled ? `historic` : `normal`
		if (searchMode === nextMode) return
		cancelDebouncedQuery()
		requestTracker.cancel()
		search = searchInput
		queryFilters = { ...filters }
		searchMode = nextMode
		page = 1
		sessionPage = 1
	}
	rememberNavigation(searchOnly ? `playerArchiveSearch` : `playerArchive`, () => {
		persistResults()
		return { page, sessionPage, searchInput, search, searchMode, filters, queryFilters, activeChipIds, advancedFiltersOpen, viewIds }
	}, value => {
		({ page, sessionPage, searchInput, search, searchMode = `normal`, filters, queryFilters, activeChipIds, advancedFiltersOpen, viewIds } = value)
		filters = { ...defaultPlayerFilters, ...filters }
		queryFilters = { ...defaultPlayerFilters, ...queryFilters }
		activeChipIds = availablePlayerFilterIds(activeChipIds)
		cancelDebouncedQuery()
	}, () => null)

	function archiveScroll(node: HTMLElement): { destroy(): void } {
		return { destroy: navigation.register(`scroll:${searchOnly ? `playerArchiveSearch` : `playerArchive`}`, () => node.scrollTop, top => restoreArchiveScroll(top), () => null) }
	}
</script>

{#snippet archiveRow(player: PlayerState)}
	{#if source === `wanted` && player.dbId && wantedByPlayerId.has(player.dbId)}
		{@const wantedPlayer = wantedByPlayerId.get(player.dbId) as WantedPlayerListItem}
		<WantedPlayerRow {player} wanted={wantedPlayer.wanted} banCount={wantedPlayer.banCount} noteCount={wantedPlayer.noteCount} evidenceCount={wantedPlayer.evidenceCount ?? 0} {onSelect} {onOpenProfile} onMutated={onWantedMutated} onPendingChange={pending => setMutationPending(getPlayerKey(player), pending)} />
	{:else if source === `candidates` && player.dbId && candidatesByPlayerId.has(player.dbId)}
		{@const candidate = candidatesByPlayerId.get(player.dbId) as CandidatePlayerListItem}
		<PlayerRow {player} {mode} onSelect={() => onSelectCandidate(candidate)} onViewEvidence={() => onSelectCandidate(candidate)} showEvidenceCount {search} />
	{:else}
		<PlayerRow {player} {mode} {onSelect} {search} />
	{/if}
{/snippet}

<div class="player-archive">
	<div class="player-archive__filters">
		<SearchField
			bind:value={searchInput}
			label={searchOnly ? `Find a player` : undefined}
			placeholder="Search for ID, clan, name, etc ..."
			tooltip="Search PlayFab IDs and current or previous player names."
			onInput={handleSearchInput}
		>
			<svelte:fragment slot="trailing">
				{#if !searchOnly}
				<IconButton
					bind:element={filtersButton}
					icon="fa-sliders"
					size="md"
					shape="rounded"
					position="absolute"
					ariaLabel={`Advanced filters${advancedFilterCount ? ` (${advancedFilterCount} active)` : ``}`}
					expanded={advancedFiltersOpen}
					controls="player-filters-dialog"
					hasPopup="dialog"
					tooltip="Open additional player filters."
					badge={advancedFilterCount || null}
					accentColor="var(--color-accent-secondary)"
					active={advancedFiltersOpen || advancedFilterCount > 0}
					onClick={filtersInteraction.toggle}
				/>
				{/if}
			</svelte:fragment>
		</SearchField>

		{#if !searchOnly}
		<div class="player-archive__controls" class:player-archive__controls--hidden={tagsHidden} inert={tagsHidden}>
			<div class="player-archive__toolbar">
				{#if source !== `wanted`}
					<button bind:this={viewButton} type="button" class="player-archive__toolbar-button player-archive__toolbar-button--view" class:player-archive__toolbar-button--active={Boolean(viewButton && $infinityMenuState?.owner === viewButton)} aria-haspopup="menu" aria-expanded={Boolean(viewButton && $infinityMenuState?.owner === viewButton)} data-uisfx-ignore="true" on:click={openViewMenu}>
						<span class="player-archive__toolbar-icon"><Icon name="fa-users" size="sm" /></span><span class="player-archive__toolbar-copy"><strong>View</strong><small>{viewName}</small></span><BadgeBubble count={viewIds.length} />
					</button>
				{/if}
				<button bind:this={sortButton} type="button" class="player-archive__toolbar-button player-archive__toolbar-button--sort" class:player-archive__toolbar-button--active={Boolean(sortButton && $infinityMenuState?.owner === sortButton)} aria-haspopup="menu" aria-expanded={Boolean(sortButton && $infinityMenuState?.owner === sortButton)} aria-label={`Sort: ${sortName}, ${filters.sortOrder === `asc` ? `ascending` : `descending`}`} data-uisfx-ignore="true" on:click={openSortMenu}>
					<span class="player-archive__toolbar-icon"><Icon name={sortIcon} size="sm" /></span><span class="player-archive__toolbar-copy"><strong>Sort</strong><small>{sortName}</small></span>
				</button>
			</div>
		</div>
		{/if}
	</div>

	<div class="player-archive__content">
		{#if !searchOnly}
		<div class="player-archive__tag-collapse" class:player-archive__tag-collapse--hidden={tagsHidden || activeTags.length === 0} inert={tagsHidden || activeTags.length === 0}>
			<div class="player-archive__tags" role="group" aria-label="Active filters">
				{#each activeTags as tag (tag.key)}
					<button type="button" class="player-archive__tag" class:player-archive__tag--view={tag.origin === `view`} class:player-archive__tag--filter={tag.origin === `filter`} aria-label={`Remove ${tag.label} ${tag.origin}`} on:click={() => removeTag(tag)}>
						<Icon name={tag.icon} size="xs" /><span>{tag.label}</span><Icon name="fa-xmark" size="xs" />
					</button>
				{/each}
				{#if activeTags.length}<button type="button" class="player-archive__clear" on:click={clearFilters}>Clear</button>{/if}
			</div>
		</div>
		{/if}
		{#if !searchTooShort}
		<div class="player-archive__summary">
			<strong>{playerCountLabel}</strong>
			<span><Icon name="fa-users" size="xs" />{summaryCount}</span>
		</div>
		{#if showHistoricSearch}
			<div class="player-archive__historic"><Button label="Search all historic players (slow)" icon="fa-clock-rotate-left" onClick={() => setHistoricSearch(true)} /></div>
		{/if}
		{/if}

	<div bind:this={body} class="player-archive__body" use:archiveScroll on:scroll={handleArchiveScroll} on:focusin={event => focusedPlayerKey = focusedRow(event.target)} on:focusout={event => focusedPlayerKey = focusedRow(event.relatedTarget)} aria-busy={state === `loading` || appendLoading}>
		{#if state === "loading"}
			<div class="player-archive__loader" role="status" aria-live="polite">
				<span class="player-archive__loader-target" aria-hidden="true"><i></i></span>
				<strong>{searchMode === `historic` ? `Searching all historic players` : `Loading players`}</strong>
				<span class="player-archive__loader-dots" aria-hidden="true"><i></i><i></i><i></i></span>
			</div>
		{/if}
		{#if mode === `live` && state === `error` && visiblePlayers.length > 0}
			<p role="alert">{error} Current server names are still searchable; historical aliases may be incomplete.</p>
		{/if}

		{#if visiblePlayers.length > 0}
			{#if mode === `database`}
				<PlayerVirtualList bind:this={virtualList} players={visiblePlayers} scrollElement={body} getKey={getPlayerKey} pinnedKeys={pinnedPlayerKeys} let:player>
					{@render archiveRow(player)}
				</PlayerVirtualList>
			{:else}
				{#each visiblePlayers as player (getPlayerKey(player))}
					<div data-player-key={getPlayerKey(player)}>{@render archiveRow(player)}</div>
				{/each}
			{/if}
		{:else}
			{#if searchTooShort}
				<EmptyState title={`Enter at least ${playerSearchMinimumLength} characters`} message="Type one more character to search for players." />
			{:else if state === "error"}
				<EmptyState
					title={source === "wanted" ? "Wanted list unavailable" : "Player archive unavailable"}
					message={error ?? (source === "wanted" ? "Wanted players request failed." : "Players request failed.")}
				/>
			{:else if state !== `loading` && searchOnly}
				<EmptyState title={canSearch ? `No players found` : `Find a player`} message={canSearch ? `Try another name or PlayFab ID.` : `Search by name or PlayFab ID to choose a player.`} />
			{:else if state !== "loading" && source !== `wanted` && (search || activeTags.length > 0)}
				<PlayerArchiveEmpty onClearFilters={clearFilters} onResetSearch={resetSearch} />
			{:else if state !== "loading"}
				<EmptyState
					title={source === "wanted" ? "No wanted players" : "No players"}
					message={search || activeChipIds.length > 0
						? `No ${source === "wanted" ? "wanted " : ""}players match the current search and filters.`
						: source === "wanted"
							? "No players are currently wanted."
							: "No player records are available."}
				/>
			{/if}
		{/if}
		{#if searchOnly && onSelectPlayfabId && state === `ok` && /^[A-F0-9]{13,17}$/u.test(search.trim()) && !visiblePlayers.some(player => player.playfabId === search.trim())}
			<Button label={`Use PlayFab ID ${search.trim()}`} icon="fa-user-plus" onClick={() => onSelectPlayfabId?.(search.trim())} />
		{/if}
		{#if mode === `database` && state === `ok` && meta.hasNext && !windowReached}
			<div bind:this={sentinel} use:observeMore class="player-archive__more">
				{#if appendError}<p role="alert">{appendError}</p>{/if}
				<Button label={appendLoading ? `Loading more players` : appendError ? `Retry` : `Load more`} disabled={appendLoading || queryPending || !active} onClick={() => void loadMore(Boolean(appendError))} />
			</div>
		{:else if mode === `database` && state === `error`}
			<Button label="Retry" disabled={!active || queryPending || databasePending} onClick={() => { state = `loading`; void loadPlayers(query, lastRequestKey, true) }} />
		{:else if windowReached && meta.hasNext}
			<p role="status">Refine your search to see more matching players.</p>
		{/if}

	</div>

	{#if !searchOnly && advancedFiltersOpen}
		<PlayerFiltersModal {filters} chips={source === `wanted` ? [] : chips} selectedChipIds={activeChipIds} count={advancedFilterCount} onChange={handleFilters} onToggleChip={handleChip} interaction={filtersInteraction} onClose={() => (advancedFiltersOpen = false)} />
	{/if}
	</div>
</div>

<style lang="scss">
	.player-archive {
		min-height: 0;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
	}

	.player-archive__filters {
		display: flex;
		flex-direction: column;
		margin: 0 var(--gutter-lg);
	}

	.player-archive__controls { display: grid; grid-template-rows: 1fr; margin-top: var(--gutter); opacity: 1; transform: translateY(0); transition: grid-template-rows var(--motion-slow) var(--motion-ease), margin-top var(--motion-slow) var(--motion-ease), opacity var(--motion-slow) var(--motion-ease), transform var(--motion-slow) var(--motion-ease); }
	.player-archive__controls--hidden { grid-template-rows: 0fr; margin-top: 0; opacity: 0; transform: translateY(-20px); }
	.player-archive__toolbar { min-height: 0; display: flex; gap: var(--gutter-sm); overflow: hidden; }
	.player-archive__toolbar-button { min-width: 0; flex: 1 1 0; min-height: 56px; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; justify-items: start; gap: var(--gutter-sm); border: 1px solid var(--color-dark-tertiary); border-radius: var(--radius); padding: var(--gutter-sm) var(--gutter-md); background: transparent; color: var(--color-light-primary); font-size: var(--font-size-xs); font-weight: var(--font-weight-medium); text-align: left; }
	.player-archive__toolbar-button--view { --toolbar-color: var(--color-accent-primary); }
	.player-archive__toolbar-button--sort { --toolbar-color: var(--color-accent-tertiary); }
	.player-archive__toolbar-button:hover, .player-archive__toolbar-button:focus-visible, .player-archive__toolbar-button--active { border-color: var(--toolbar-color); }
	.player-archive__toolbar-icon { color: var(--toolbar-color); }
	.player-archive__toolbar-copy { min-width: 0; display: grid; gap: 3px; text-align: left; }
	.player-archive__toolbar-copy strong { font-size: var(--font-size-xs); }
	.player-archive__toolbar-copy small { min-width: 0; overflow: hidden; color: var(--color-light-tertiary); font-size: var(--font-size-xs); font-weight: var(--font-weight); line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
	.player-archive__content { position: relative; min-height: 0; display: flex; flex-direction: column; }
	.player-archive__tag-collapse { display: grid; grid-template-rows: 1fr; margin: var(--gutter) var(--gutter-lg) 0; opacity: 1; transform: translateY(0); transition: grid-template-rows var(--motion-slow) var(--motion-ease), margin-top var(--motion-slow) var(--motion-ease), opacity var(--motion-slow) var(--motion-ease), transform var(--motion-slow) var(--motion-ease); }
	.player-archive__tag-collapse--hidden { grid-template-rows: 0fr; margin-top: 0; opacity: 0; transform: translateY(-20px); }
	.player-archive__tags { min-height: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--gutter-sm); overflow: hidden; }
	.player-archive__tag { --tag-color: var(--color-accent-secondary); display: inline-flex; align-items: center; gap: var(--gutter-sm); min-height: var(--control-height-sm); border: 1px solid rgbaa(var(--tag-color), 0.35); border-radius: 999px; padding: 0 var(--gutter-md); background: rgbaa(var(--tag-color), 0.025); color: var(--color-light-primary); font-size: var(--font-size-xs); transition: border-color var(--motion-fast) var(--motion-ease), background var(--motion-fast) var(--motion-ease); }
	.player-archive__tag--view { --tag-color: var(--color-accent-primary); }
	.player-archive__tag :global(.icon:first-child) { color: var(--tag-color); }
	.player-archive__tag:hover, .player-archive__tag:focus-visible { border-color: var(--tag-color); background: rgbaa(var(--tag-color), 0.1); }
	.player-archive__clear { margin-left: var(--gutter-sm); border: 0; background: transparent; color: var(--color-light-tertiary); font-size: var(--font-size-xs); text-decoration: underline; }
	.player-archive__clear:hover, .player-archive__clear:focus-visible { color: var(--color-light-primary); }
	.player-archive__summary { display: flex; justify-content: space-between; align-items: center; gap: var(--gutter-md); margin: var(--gutter) var(--gutter-lg) 0; border-top: 1px solid var(--color-dark-secondary); padding-top: var(--gutter-md); }
	.player-archive__summary strong { font-size: var(--font-size-md); }
	.player-archive__summary span { display: inline-flex; align-items: center; gap: var(--gutter-sm); color: var(--color-light-tertiary); font-size: var(--font-size-xs); }

	.player-archive__body {
		flex: 1;
		min-height: 0;
		display: grid;
		align-content: start;
		overflow: hidden auto;
		gap: var(--gutter-md);
		margin-top: var(--gutter);
		padding: 0 var(--gutter-lg) var(--gutter-lg);
	}

	.player-archive__historic { margin: var(--gutter-sm) var(--gutter-lg) 0; }
	.player-archive__more { overflow-anchor: none; }

	.player-archive__loader {
		min-height: 76px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--gutter-md);
		border: 1px solid var(--color-dark-secondary);
		border-radius: var(--radius);
		color: var(--color-light-secondary);
		background: transparent;
		font-size: var(--font-size-sm);
		letter-spacing: 0.06em;
	}

	.player-archive__loader-target {
		position: relative;
		width: var(--icon-size-xxl);
		aspect-ratio: 1;
		border: 2px solid var(--color-dark-tertiary);
		border-top-color: var(--color-accent-primary);
		border-right-color: var(--color-accent-secondary);
		border-radius: 50%;
		animation: player-archive-spin 800ms linear infinite;
	}

	.player-archive__loader-target i {
		position: absolute;
		inset: 7px;
		border-radius: 50%;
		background: var(--color-accent-secondary);
		animation: player-archive-pulse 700ms ease-in-out infinite alternate;
	}

	.player-archive__loader-dots {
		display: inline-flex;
		gap: 4px;
	}

	.player-archive__loader-dots i {
		width: 4px;
		aspect-ratio: 1;
		border-radius: 50%;
		background: var(--color-accent-primary);
		animation: player-archive-pulse 700ms ease-in-out infinite alternate;
	}

	.player-archive__loader-dots i:nth-child(2) { animation-delay: 140ms; }
	.player-archive__loader-dots i:nth-child(3) { animation-delay: 280ms; }

	@keyframes player-archive-spin {
		to { transform: rotate(1turn); }
	}

	@keyframes player-archive-pulse {
		to { opacity: 0.25; transform: scale(0.65); }
	}

	@media (prefers-reduced-motion: reduce) {
		.player-archive__controls, .player-archive__tag { transition: none; }
		.player-archive__tag-collapse { transition: none; }
		.player-archive__loader i,
		.player-archive__loader-target { animation: none; }
	}
</style>
