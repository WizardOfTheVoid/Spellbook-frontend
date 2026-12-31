<script lang="ts">
  import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
	import { unsavedChanges } from "$lib/utils/unsavedChanges"
	import TagTypesPanel from "./definitions/tagTypesPanel.svelte"
	import MaintenancePanel from './maintenance/maintenancePanel.svelte'
	import { getAdminName } from "@spellbook/shared/adminName.js"

  import ActionAdminPanel from "./actions/actionAdminPanel.svelte"
	import { navigation, rememberNavigation, navigationScroll } from "$lib/navigation/navigation"
	import type { AdminUserRecord, TickAction } from "$lib/core"
	import { authState, loadSession } from "$lib/auth/user"
	import { notifyError, notifySuccess } from "$lib/notifications/notificationEvents"
	import { unwrap } from "$lib/utils/apiResult"
	import PanelHeader from "$lib/components/ui/PanelHeader.svelte"
	import Tile from "$lib/components/ui/Tile.svelte"
	import TileGrid from "$lib/components/ui/TileGrid.svelte"
	import HealthPanel from "$lib/components/health/HealthPanel.svelte"
	import AdminDiscordPanel from "./AdminDiscordPanel.svelte"
	import DiscordQueuePanel from "./DiscordQueuePanel.svelte"
	import AdminUserDetail from "./AdminUserDetail.svelte"
	import AdminUsersPanel from "./AdminUsersPanel.svelte"
	import BanUserModal from "./BanUserModal.svelte"
	import { canBanAdminUser } from "./adminUserBan"
	import AuditLogsPanel from "./AuditLogsPanel.svelte"
	import IntegrationTestsPanel from "./IntegrationTestsPanel.svelte"
	import NotificationTestsPanel from "./NotificationTestsPanel.svelte"
	import UxUiPanel from './uxUiPanel.svelte'
	import TickActionsPanel from "./TickActionsPanel.svelte"
	import { adminBack, adminRootTiles, adminRoute, restoreAdminView, type AdminRootView, type AdminView, type AdminUserTab } from "./adminNavigation"
	import type { Component, Snippet } from "svelte"

	export let hidden = false
	export let isActive = false
	export let onOpenTeams: () => void = () => {}
	export let onOpenTeam: (teamId: number) => void = () => {}

	let view: AdminView = "root"
	let selectedUser: AdminUserRecord | null = null
	let selectedUserTab: AdminUserTab = `details`
	let userLoadRevision = 0
	let selectedTeamId: number | null = null
	let selectedTickAction: TickAction | null = null
	let saving = false
	let banTarget: AdminUserRecord | null = null
	let usersPanel: AdminUsersPanel | undefined
	let usersHeaderActions: Snippet | null = null
	let referencePanel: Component | null = null

	$: rootTiles = adminRootTiles()
	$: if (isActive && (view === "teams" || view === "team")) { view = "root"; onOpenTeams() }
	$: title = view === "root" ? "Admin"
		: view === `definitions` ? `Definitions`
		: view === `tag-types` ? `Tag: Types`
		: view === `actions` ? `Actions`
		: view === `maintenance` ? `Maintenance`
		: view === "users" ? "Users"
		: view === "teams" ? "Teams"
		: view === `discord` ? `Discord`
		: view === `discord-queue` ? `Message queues`
		: view === "team" ? "Team"
		: view === "audit-logs" ? "Audit Logs"
		: view === "integration-tests" ? "Integration tests"
		: view === "notification-tests" ? "Notifications"
		: view === `ux-ui` ? `UX & UI`
		: view === `components` ? `Components`
		: view === `grid` ? `GRID`
		: view === "tick-actions" ? "Tick Actions"
		: getAdminName(selectedUser, `User`)

	async function openRootView(nextView: AdminRootView): Promise<void> {
		if (nextView === "teams") { onOpenTeams(); return }
		await navigation.visit(async () => {
			view = nextView
		})
	}

	async function loadReferencePanel(nextView: `components` | `grid`): Promise<Component> {
		return nextView === `components`
			? (await import(`$lib/components/dev/UiGalleryPanel.svelte`)).default
			: (await import(`$lib/components/dev/gridReferencePanel.svelte`)).default
	}

	async function openReference(nextView: `components` | `grid`): Promise<void> {
		await navigation.visit(async () => {
			referencePanel = await loadReferencePanel(nextView)
			view = nextView
		})
	}

	async function openUser(userId: number): Promise<void> {
		const revision = ++userLoadRevision
		const accountId = $authState.user?.id
		try {
			const loaded = await unwrap<AdminUserRecord>(
				await window.chivServer.admin.users.get(userId),
				"User request failed.",
			)
			if (revision !== userLoadRevision || accountId !== $authState.user?.id) return
			if (selectedUser?.id !== userId) selectedUserTab = `details`
			selectedUser = loaded
			view = "user"
		} catch (error) {
			notifyError(message(error, "User request failed."))
		}
	}

	function openTeam(teamId: number): void {
        onOpenTeam(teamId)
	}

	async function setCreationPermission(kind: `wanted` | `release`, enabled: boolean): Promise<void> {
    if (!selectedUser || saving) return
    const userId = selectedUser.id
    const actorId = $authState.user?.id
    saving = true
    try {
      const set = kind === `wanted` ? window.chivServer.admin.users.setWantedPermission : window.chivServer.admin.users.setReleasePermission
      await unwrap(await set(userId, enabled), `Permission could not be updated.`)
      const refreshed = await unwrap<AdminUserRecord>(await window.chivServer.admin.users.get(userId), `User could not be refreshed.`)
      if (selectedUser?.id === userId && actorId === $authState.user?.id) selectedUser = refreshed
      if (userId === actorId) await loadSession()
      notifySuccess(`Permission updated.`)
    } catch (error) { notifyError(message(error, `Permission could not be updated.`)) }
    finally { saving = false }
  }

	async function setAccountEnabled(enabled: boolean): Promise<void> {
		if (!selectedUser || selectedUser.id === $authState.user?.id) return
		const userId = selectedUser.id
		const accountName = getAdminName(selectedUser)
		const action = selectedUser.bannedAt ? `unbanned` : `approved`
		saving = true
		try {
			await unwrap<unknown>(
				await window.chivServer.admin.users.setAccountEnabled(userId, enabled),
				"Account access update failed.",
			)
			await openUser(userId)
			notifySuccess(`${accountName} ${enabled ? action : `suspended`}.`)
		} catch (error) {
			notifyError(message(error, "Account access update failed."))
		} finally {
			saving = false
		}
	}

  async function savePlayfabId(playfabId: string): Promise<void> {
    if (!selectedUser || saving) throw new PublicError(`Wait for the current change to finish, then try again.`)
    const userId = selectedUser.id
    const actorId = $authState.user?.id
    saving = true
    try {
      await unwrap(await window.chivServer.admin.users.setPlayfabId(userId, playfabId), `The PlayFab ID could not be saved.`)
      const refreshed = await unwrap<AdminUserRecord>(await window.chivServer.admin.users.get(userId), `User could not be refreshed.`)
      if (selectedUser?.id === userId && actorId === $authState.user?.id) selectedUser = refreshed
      if (userId === actorId) await loadSession()
      notifySuccess(`PlayFab ID updated.`)
    } finally { saving = false }
  }

	function openBanUser(user: AdminUserRecord): void {
		if (canBanAdminUser($authState.user, user)) banTarget = user
	}

	function userBanned(user: AdminUserRecord): void {
		banTarget = null
		if (view === `users`) usersPanel?.refresh()
		if (view === `user` && selectedUser?.id === user.id) void openUser(user.id)
	}

	async function leaveDefinitions(): Promise<void> {
		if (await unsavedChanges.canLeave()) await navigation.visit(() => { view = `definitions` })
	}

	async function back(): Promise<void> {
		if (view === `tag-types`) { await leaveDefinitions(); return }
		if (view === `components` || view === `grid`) { view = `ux-ui`; return }
		if (view === `discord-queue`) {
			view = `discord`
			return
		}
		if (view === "tick-actions") {
			const state = adminBack({ view, selectedAction: selectedTickAction })
			view = state.view
			selectedTickAction = state.selectedAction
			return
		}
		if (view === "user") {
			view = "users"
			selectedUser = null
			return
		}
		if (view === "team") {
			view = "teams"
			selectedTeamId = null
			return
		}
		if (view === `maintenance` && !(await unsavedChanges.canLeave())) return
		view = "root"
		referencePanel = null
		selectedTeamId = null
	}

	function message(error: unknown, fallback: string): string {
		return publicErrorMessage(error, fallback)
	}
	rememberNavigation(`admin`, () => ({ view, selectedUser, selectedUserTab, selectedTeamId, selectedTickAction }), async state => {
		({ view, selectedUser, selectedUserTab = `details`, selectedTeamId, selectedTickAction } = state)
		view = restoreAdminView(state.view)
		if (view === `components` || view === `grid`) referencePanel = await loadReferencePanel(view)
	}, adminRoute)
</script>

{#if view === "health"}
	<HealthPanel {hidden} isActive={isActive} onBack={back} />
{:else}
	<section {hidden} class="panel-view admin-panel" class:admin-panel--user={view === `user`} class:admin-panel--components={view === `components`} aria-label="Admin">
		<PanelHeader
			{title}
			eyebrow={view === "root" ? "System" : view === "user" ? "User" : "Admin"}
			leadingIcon={view === "root" ? null : "fa-arrow-left"}
			leadingLabel={view === "user" ? "Back to users"
				: view === `tag-types` ? `Back to definitions`
				: view === `discord-queue` ? `Back to Discord`
				: view === "team" ? "Back to teams"
				: view === "tick-actions" && selectedTickAction ? "Back to tick actions"
				: view === `components` || view === `grid` ? `Back to UX & UI`
				: "Back to admin"}
			onLeading={view === "root" ? null : back}
		><svelte:fragment slot="trailing">{#if view === `users`}{@render usersHeaderActions?.()}{/if}</svelte:fragment></PanelHeader>

		{#if view === "root"}
			<div class="admin-root panel-subview" use:navigationScroll={`admin-root`}>
				<TileGrid columns={1}>
					{#each rootTiles as tile (tile.view)}
						<Tile
							title={tile.title}
							subtitle={tile.subtitle}
							icon={tile.icon}
							iconTone={tile.iconTone ?? "default"}
							onClick={() => void openRootView(tile.view)}
						/>
					{/each}
				</TileGrid>
			</div>
		{:else if view === `maintenance`}
			<div class="panel-subview" use:navigationScroll={`admin-maintenance`}><MaintenancePanel /></div>
		{:else if view === "users"}
			<div class="admin-users panel-subview" use:navigationScroll={`admin-users`}>
				<AdminUsersPanel onHeaderActions={value => usersHeaderActions = value} bind:this={usersPanel} active={isActive} onOpenUser={(userId) => void navigation.visit(() => openUser(userId))} onBanUser={openBanUser} />
			</div>
		{:else if view === `definitions`}
      <div class="admin-definitions panel-subview" use:navigationScroll={`admin-definitions`}><TileGrid columns={1}><Tile title="Tag: Types" subtitle="Tag names, variants and message wording" icon="fa-tags" onClick={() => void navigation.visit(() => { view = `tag-types` })} /></TileGrid></div>
    {:else if view === `tag-types`}
      <div class="admin-definitions panel-subview" use:navigationScroll={`admin-tag-types`}><TagTypesPanel /></div>
    {:else if view === `actions`}<ActionAdminPanel />
		{:else if view === "teams" || view === "team"}
          <p>Opening Teams...</p>
		{:else if view === "audit-logs"}
			<div class="admin-audit-logs panel-subview" use:navigationScroll={`admin-audit-logs`}><AuditLogsPanel active={isActive} /></div>
		{:else if view === `discord`}
			<div class="admin-discord panel-subview" use:navigationScroll={`admin-discord`}><AdminDiscordPanel onOpenQueue={() => void navigation.visit(() => { view = `discord-queue` })} /></div>
		{:else if view === `discord-queue`}
			<div class="admin-discord panel-subview" use:navigationScroll={`admin-discord`}><DiscordQueuePanel active={isActive && !hidden} /></div>
		{:else if view === "integration-tests"}
			<div class="admin-integration-tests panel-subview" use:navigationScroll={`admin-integration-tests`}><IntegrationTestsPanel active={isActive && !hidden} /></div>
		{:else if view === "notification-tests"}
			<div class="admin-notification-tests panel-subview" use:navigationScroll={`admin-notification-tests`}><NotificationTestsPanel /></div>
		{:else if view === "tick-actions"}
			<div class="admin-tick-actions panel-subview" use:navigationScroll={`admin-tick-actions`}>
				<TickActionsPanel active={isActive} bind:selectedAction={selectedTickAction} />
			</div>
		{:else if view === `ux-ui`}
			<div class="admin-ux-ui panel-subview" use:navigationScroll={`admin-ux-ui`}>
				<UxUiPanel onOpenComponents={() => void openReference(`components`)} onOpenGrid={() => void openReference(`grid`)} />
			</div>
		{:else if view === `components` || view === `grid`}
			<div class="admin-reference panel-subview" use:navigationScroll={`admin-${view}`}>
				{#if referencePanel}<svelte:component this={referencePanel} embedded />{/if}
			</div>
		{:else if selectedUser}
			<div class="admin-user panel-subview" use:navigationScroll={`admin-user`}>
				<AdminUserDetail
					user={selectedUser}
					tab={selectedUserTab}
					active={isActive}
					onTab={value => void navigation.visit(() => { selectedUserTab = value })}
					{saving}
					accountControlDisabled={!$authState.user?.isSuperadmin || selectedUser.id === $authState.user?.id}
					onWantedPermission={enabled => void setCreationPermission(`wanted`, enabled)}
					onReleasePermission={enabled => void setCreationPermission(`release`, enabled)}
					onAccountEnabled={(enabled) => void setAccountEnabled(enabled)}
					onBanUser={() => selectedUser && openBanUser(selectedUser)}
					onOpenTeam={openTeam}
          onSavePlayfab={savePlayfabId}
				/>
			</div>
		{/if}
	</section>
{/if}

{#if banTarget}
	<BanUserModal user={banTarget} onBanned={userBanned} onCancel={() => banTarget = null} />
{/if}

<style lang="scss">
	.admin-panel {
		box-sizing: border-box;
		height: 100%;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		gap: var(--gutter-lg);
		padding-top: var(--gutter-lg);
	}
	.admin-root,
	.admin-definitions,
	.admin-users,
	.admin-user,
	.admin-discord,
	.admin-audit-logs,
	.admin-integration-tests,
	.admin-notification-tests,
	.admin-ux-ui,
	.admin-reference,
	.admin-tick-actions {
		min-height: 0;
		padding: 0 var(--gutter-lg) var(--gutter-lg);
		overflow: auto;
	}
</style>
