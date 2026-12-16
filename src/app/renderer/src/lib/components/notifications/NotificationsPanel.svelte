<script lang="ts">
  import { publicErrorMessage } from '@spellbook/shared/publicErrors'
	import { navigationScroll } from "$lib/navigation/navigation"
	import { observeNotificationRead } from "$lib/notifications/notificationReadObserver"
	import { clickedRequestCancels, requestCancelId } from "$lib/notifications/cancelNotificationRequest"
	import Button from "$lib/components/ui/Button.svelte"
	import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte"
	import EmptyState from "$lib/components/ui/EmptyState.svelte"
	import NotificationIcon from "./notificationIcon.svelte"
	import TeamInvitationActions from "./teamInvitationActions.svelte"
	import IconButton from "$lib/components/ui/IconButton.svelte"
	import PanelHeader from "$lib/components/ui/PanelHeader.svelte"
	import type { NotificationInboxState } from "$lib/notifications/notificationInbox"
	import { notificationPresentation } from "$lib/notifications/notificationPresentation"
	import type { NotificationRecord, NotificationTone, NotificationVisibility, TeamInvitationDecision } from "@spellbook/shared/notifications"

	export let state: NotificationInboxState
	export let deletedState: NotificationInboxState
	export let isActive = false
	export let onRefresh: (visibility: NotificationVisibility) => Promise<void>
	export let onLoadMore: (visibility: NotificationVisibility) => Promise<void>
	export let onRestore: (id: number) => Promise<void>
	export let onDecideInvitation: (notification: NotificationRecord, decision: TeamInvitationDecision) => Promise<void>
	export let onSetRead: (id: number, read: boolean) => Promise<void>
	export let onMarkAllRead: () => Promise<void>
	export let onRemove: (id: number) => Promise<void>
	export let onRemoveAll: () => Promise<void>
	export let onOpen: (notification: NotificationRecord) => Promise<void>

	let pendingIds = new Set<number>()
	let manuallyUnreadIds = new Set<number>()
	let showDeleteAll = false
	let deletingAll = false
	let deleteError: string | null = null
	let visibility: NotificationVisibility = `active`
	$: currentState = visibility === `deleted` ? deletedState : state
	$: notifications = [...currentState.notifications].sort((left, right) => right.id - left.id)
	$: if (isActive) void refresh(visibility)

	async function refresh(view: NotificationVisibility = visibility): Promise<void> {
		try {
			await onRefresh(view)
		} catch {
			// The inbox state carries the request error.
		}
	}

	async function loadMore(): Promise<void> {
		if (currentState.loading || currentState.loadingMore || !currentState.hasMore) return
		try {
			await onLoadMore(visibility)
		} catch {
			// The inbox state carries the request error.
		}
	}

	function observeMore(node: HTMLElement): { destroy(): void } {
		const observer = new IntersectionObserver(entries => {
			if (!currentState.error && entries.some(entry => entry.isIntersecting)) void loadMore()
		}, { root: node.closest(`.notifications-view__body`), rootMargin: `100px 0px` })
		observer.observe(node)
		return { destroy: () => observer.disconnect() }
	}

	async function removeAll(): Promise<void> {
		if (deletingAll) return
		deletingAll = true
		deleteError = null
		try {
			await onRemoveAll()
			showDeleteAll = false
		} catch (error) {
			deleteError = publicErrorMessage(error, `Couldn't confirm the notifications were deleted. Refresh your inbox to check.`)
		} finally {
			deletingAll = false
		}
	}

	async function markAllRead(): Promise<void> {
		try {
			await onMarkAllRead()
		} catch {
			// The inbox state carries the mutation error.
		}
	}

	async function remove(notification: NotificationRecord): Promise<void> {
		await mutate(notification.id, () => onRemove(notification.id))
	}

	async function toggleRead(notification: NotificationRecord): Promise<void> {
		await mutate(notification.id, async () => {
			const read = !notification.readAt
			const wasManuallyUnread = manuallyUnreadIds.has(notification.id)
			const next = new Set(manuallyUnreadIds)
			if (read) next.delete(notification.id)
			else next.add(notification.id)
			manuallyUnreadIds = next
			try {
				await onSetRead(notification.id, read)
			} catch (error) {
				const restored = new Set(manuallyUnreadIds)
				if (wasManuallyUnread) restored.add(notification.id)
				else restored.delete(notification.id)
				manuallyUnreadIds = restored
				throw error
			}
		})
	}

	async function open(notification: NotificationRecord): Promise<void> {
		await mutate(notification.id, async () => {
			if (!notification.readAt) await onSetRead(notification.id, true)
			await onOpen(notification)
		})
	}

	async function mutate(id: number, operation: () => Promise<void>): Promise<void> {
		if (pendingIds.has(id)) return
		pendingIds = new Set(pendingIds).add(id)
		try {
			await operation()
		} catch {
			// The inbox state carries the mutation error.
		} finally {
			const next = new Set(pendingIds)
			next.delete(id)
			pendingIds = next
		}
	}

	function fallbackIcon(tone: NotificationTone): string {
		if (tone === `success`) return `fa-circle-check`
		if (tone === `error`) return `fa-circle-xmark`
		if (tone === `warning`) return `fa-triangle-exclamation`
		return `fa-bell`
	}

	function formatDate(value: string): string {
		const date = new Date(value)
		return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
	}
</script>

<section class="panel-view notifications-view" aria-label="Notifications">
	<PanelHeader title="Notifications" eyebrow={visibility === `active` ? `Inbox (${state.unreadCount}/${state.totalCount})` : `Deleted`}>
		<svelte:fragment slot="trailing">
			{#if visibility === `active`}
			<IconButton
				icon="fa-envelope-open"
				ariaLabel="Mark all notifications as read"
				tooltip="Mark all as read"
				disabled={state.loading || state.unreadCount === 0}
				onClick={() => void markAllRead()}
			/>
			{/if}
			<IconButton
				icon="fa-rotate"
				ariaLabel="Refresh notifications"
				tooltip="Refresh notifications"
				disabled={currentState.loading}
				onClick={() => void refresh()}
			/>
			{#if visibility === `active`}
			<IconButton
				icon="fa-trash"
				ariaLabel="Delete all notifications"
				tooltip="Delete all notifications"
				tone="danger"
				disabled={deletingAll || state.totalCount === 0}
				onClick={() => {
					deleteError = null
					showDeleteAll = true
				}}
			/>
			{/if}
		</svelte:fragment>
	</PanelHeader>
	<div class="notifications-view__tabs" aria-label="Notification tabs">
		<Button label="Notifications" variant={visibility === `active` ? `primary` : `ghost`} onClick={() => visibility = `active`} />
		<Button label="Deleted" variant={visibility === `deleted` ? `primary` : `ghost`} onClick={() => visibility = `deleted`} />
	</div>
	<div class="notifications-view__body" use:navigationScroll={`notifications-view__body`}>
		{#if currentState.error}
			<p class="notifications-view__error" role="alert">{currentState.error}</p>
		{/if}
		{#if notifications.length}
			<div class="notification-inbox" aria-live="polite">
				{#each notifications as notification (notification.id)}
					{@const presentation = notificationPresentation(notification)}
					{@const cancelId = requestCancelId(notification)}
					<article
						use:observeNotificationRead={{ active: isActive && visibility === `active` && !manuallyUnreadIds.has(notification.id), read: presentation.read, markRead: () => onSetRead(notification.id, true) }}
						class={`notification-row notification-row--${notification.tone}`}
						class:notification-row--unread={!presentation.read}
					>
						<span class="notification-row__icon" aria-hidden={presentation.avatarUrl ? undefined : true}>
							<NotificationIcon
								name={presentation.icon ?? fallbackIcon(notification.tone)}
								type={presentation.iconType}
								avatarUrl={presentation.avatarUrl}
								avatarName={presentation.avatarName}
								size="lg"
							/>
						</span>
						<div class="notification-row__copy">
							<span class="notification-row__meta">
								<time datetime={presentation.createdAt}>{formatDate(presentation.createdAt)}</time>
								<span class:notification-row__state--unread={!presentation.read}>
									{presentation.read ? `Read` : `Unread`}
								</span>
							</span>
							<h2>{presentation.title}</h2>
							{#if presentation.description}<p>{presentation.description}</p>{/if}
							{#if visibility === `active` && notification.teamInvitation}
								<TeamInvitationActions invitation={notification.teamInvitation} onDecide={decision => onDecideInvitation(notification, decision)} />
							{/if}
							{#if visibility === `active` && presentation.callbackLabel}
								<span class="notification-row__action">
									<Button
										label={presentation.callbackLabel}
										icon={cancelId === null ? `fa-arrow-up-right-from-square` : `fa-xmark`}
										size="sm"
										disabled={pendingIds.has(notification.id) || (cancelId !== null && $clickedRequestCancels.has(cancelId))}
										onClick={() => void open(notification)}
									/>
								</span>
							{/if}
						</div>
						<span class="notification-row__controls">
							{#if visibility === `deleted`}
								<Button label="Restore" icon="fa-rotate-left" size="sm" disabled={pendingIds.has(notification.id)} onClick={() => void mutate(notification.id, () => onRestore(notification.id))} />
							{:else}
							<IconButton
								icon={presentation.read ? `fa-envelope` : `fa-envelope-open`}
								ariaLabel={presentation.read ? `Make notification unread` : `Mark notification as read`}
								tooltip={presentation.read ? `Make unread` : `Mark as read`}
								size="sm"
								disabled={pendingIds.has(notification.id)}
								onClick={() => void toggleRead(notification)}
							/>
							<IconButton
								icon="fa-trash"
								ariaLabel="Delete notification"
								tooltip="Delete notification"
								tone="danger"
								size="sm"
								disabled={pendingIds.has(notification.id)}
								onClick={() => void remove(notification)}
							/>
							{/if}
						</span>
					</article>
				{/each}
			</div>
		{:else if !currentState.hasMore}
			<EmptyState
				title={currentState.loading ? `Loading notifications` : visibility === `deleted` ? `No deleted notifications` : `No notifications`}
				message={currentState.loading ? `Fetching your notifications.` : visibility === `deleted` ? `Deleted notifications will appear here.` : `New notifications will appear here.`}
			/>
		{/if}
		{#if currentState.loadingMore}
			<p class="notifications-view__more" role="status">Loading more notifications...</p>
		{:else if currentState.hasMore && !currentState.loading}
			<div class="notifications-view__more" use:observeMore>
				<Button label={currentState.error ? `Retry loading` : `Load more`} size="sm" onClick={() => void loadMore()} />
			</div>
		{/if}
	</div>
</section>

{#if showDeleteAll}
	<ConfirmModal
		title="Delete all notifications?"
		message="This deletes every notification in your inbox, including older notifications that haven't loaded yet."
		confirmLabel="Delete all"
		cancelLabel="Cancel"
		busyLabel="Deleting..."
		icon="fa-trash"
		iconType="light"
		busy={deletingAll}
		manageOverlayState
		onConfirm={() => void removeAll()}
		onCancel={() => showDeleteAll = false}
	>
		{#if deleteError}<p class="notifications-view__error" role="alert">{deleteError}</p>{/if}
	</ConfirmModal>
{/if}

<style lang="scss">
	.notifications-view {
		box-sizing: border-box;
		height: 100%;
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr);
		gap: var(--gutter-lg);
		padding-top: var(--gutter-lg);
	}

	.notifications-view__body {
		min-height: 0;
		padding: 0 var(--gutter-lg) var(--gutter-lg);
		overflow: auto;
	}

	.notifications-view__tabs {
		display: flex;
		gap: var(--gutter-sm);
		padding: 0 var(--gutter-lg);
	}

	.notifications-view__error {
		margin: 0 0 var(--gutter-md);
		border: 1px solid var(--color-accent-quaternary);
		border-radius: var(--radius);
		padding: var(--gutter-md);
		color: var(--color-accent-quaternary);
		font-size: var(--font-size-xs);
	}

	.notifications-view__more {
		display: flex;
		justify-content: center;
		margin: var(--gutter-lg) 0 0;
		color: var(--color-light-secondary);
		font-size: var(--font-size-xs);
	}

	.notification-inbox {
		display: grid;
		gap: var(--gutter-md);
	}

	.notification-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--gutter-md);
		border: 1px solid var(--color-dark-secondary);
		border-radius: var(--radius);
		padding: var(--gutter-md);
		background: rgbaa(var(--color-dark-primary), 0.35);
	}

	.notification-row--unread {
		border-color: var(--color-accent-primary);
		background: rgbaa(var(--color-accent-primary), 0.06);
	}

	.notification-row__icon {
		width: var(--control-height-md);
		height: var(--control-height-md);
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--color-light-secondary);
		background: rgbaa(var(--color-dark-tertiary), 0.18);
	}

	.notification-row--success .notification-row__icon {
		color: var(--color-accent-secondary);
	}

	.notification-row--error .notification-row__icon {
		color: var(--color-accent-quaternary);
	}

	.notification-row--warning .notification-row__icon {
		color: var(--color-accent-tertiary);
	}

	.notification-row__copy {
		min-width: 0;
		display: grid;
		gap: var(--gutter-sm);
	}

	.notification-row__copy h2,
	.notification-row__copy p {
		margin: 0;
	}

	.notification-row__copy h2 {
		font-size: var(--font-size-md);
		font-weight: var(--font-weight-medium);
		line-height: 1.3;
		overflow-wrap: anywhere;
	}

	.notification-row__copy p {
		color: var(--color-light-secondary);
		font-size: var(--font-size-xs);
		line-height: 1.45;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.notification-row__meta {
		display: flex;
		align-items: center;
		gap: var(--gutter-sm);
		color: var(--color-light-tertiary);
		font-size: var(--font-size-xs);
	}

	.notification-row__state--unread {
		color: var(--color-accent-primary);
		font-weight: var(--font-weight-medium);
	}

	.notification-row__action {
		justify-self: start;
		margin-top: var(--gutter-sm);
	}

	.notification-row__controls {
		display: flex;
		gap: var(--gutter-sm);
	}
</style>
