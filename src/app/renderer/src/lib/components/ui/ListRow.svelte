<script lang="ts">
	import { infinityMenuState } from "./infinityMenu";
	import { tooltip as tooltipAction } from "$lib/utils/tooltip"

	export let title: string;
	export let subtitle: string | null = null;
	export let selected = false;
	export let animateInteraction = false
	export let variant: `default` | `compact` = `default`
	export let tooltip = ``
	export let onClick: (() => void) | null = null;
	export let onContextMenu: ((event: MouseEvent) => void) | null = null;
	let rowNode: HTMLDivElement;

	function handleClick(event: MouseEvent): void {
		const target = event.target;
		if (
			target instanceof Element &&
			target.closest("button, a, input, select, textarea")
		) {
			return;
		}
		onClick?.();
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (!onClick || event.target !== event.currentTarget) return;
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		onClick();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Only rows with a button role enter the tab order.) -->
<div
	bind:this={rowNode}
	use:tooltipAction={tooltip}
	class="list-row"
	class:list-row--selected={selected || $infinityMenuState?.owner === rowNode}
	class:list-row--clickable={Boolean(onClick)}
	class:list-row--animated={animateInteraction && Boolean(onClick)}
	class:list-row--compact={variant === `compact`}
	role={onClick ? `button` : undefined}
	data-uisfx={onClick ? "select" : undefined}
	tabindex={onClick ? 0 : undefined}
	on:click={handleClick}
	on:contextmenu={onContextMenu}
	on:keydown={handleKeydown}
>
	<div class="list-row__leading">
		<slot name="leading" />
	</div>
	<div class="list-row__main">
		<span class="list-row__copy">
			{#if subtitle}<small class="list-row__id">{subtitle}</small>{/if}
			<span class="list-row__title">
				<strong title={tooltip ? undefined : title}><slot name="title">{title}</slot></strong>
				<slot name="titleTrailing" />
			</span>
			<slot name="meta" />
		</span>
	</div>
	<div class="list-row__trailing">
		<slot name="trailing" />
	</div>
</div>

<style lang="scss">
	@use "surfaceInteraction" as *;

	.list-row {
		min-height: 76px;
		display: flex;
		align-items: center;
		gap: var(--gutter-md);
		border: 1px var(--player-row-border-style, solid) var(--player-row-border, var(--color-dark-secondary));
		border-radius: var(--radius);
		padding: var(--gutter-md) var(--gutter-md);
		background: var(--player-row-background, transparent);

		&.list-row--clickable:hover:not(.list-row--animated) {
			background-color: var(--player-row-background, #{rgbaa(var(--color-dark-secondary), 0.05)});
		}
	}

	.list-row--animated {
		@include surfaceInteraction(var(--player-row-hover-border, #{rgbaa(var(--color-light-secondary), 0.25)}), rgbaa(var(--color-light-secondary), 0.05));

		&.list-row--selected {
			background-color: rgbaa(var(--color-light-secondary), 0.05);
			transition-duration: 0ms;
		}
	}

	.list-row--clickable {
		cursor: pointer;
	}

	.list-row--clickable:focus-visible {
		outline: 2px solid var(--color-accent-secondary);
		outline-offset: 2px;
	}

	.list-row--selected {
		background-color: rgbaa(var(--color-dark-secondary), 0.1);
	}

	.list-row__main {
		flex: 1 1 auto;
		align-self: stretch;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--gutter-md);
		border: 0;
		padding: 0;
		background: none;
		text-align: left;
	}

	.list-row__leading:empty {
		display: none;
	}

	.list-row__leading {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
	}

	.list-row__copy {
		min-width: 0;
		display: grid;
		gap: var(--gutter-sm);
	}

	.list-row__title {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--gutter-sm);
	}

	.list-row__title strong {
		min-width: 0;
		overflow: hidden;
		font-size: var(--font-size-lg);
		font-weight: var(--font-weight-medium);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.list-row__id {
		color: var(--color-light-tertiary);
		font-size: var(--font-size-xs);
		font-weight: var(--font-weight);
		letter-spacing: 0.04em;
	}

	.list-row__trailing {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--gutter-md);
	}

	.list-row--compact { min-height: 36px; padding: 2px 8px; gap: 8px; border-color: transparent; border-radius: 5px; }
	.list-row--compact .list-row__leading { gap: 8px; }
	.list-row--compact .list-row__title strong { font-size: 13px; }
	.list-row--compact.list-row--selected { border-color: rgbaa(var(--color-accent-primary), .25); background: rgbaa(var(--color-accent-primary), .1); }
</style>
