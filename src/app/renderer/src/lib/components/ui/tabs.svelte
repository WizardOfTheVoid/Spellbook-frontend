<script lang="ts">
	import Icon from "./Icon.svelte";
	import Tag from "./Tag.svelte"
	import BadgeBubble from './badgeBubble.svelte'
	import { createControlId } from "$lib/utils/controlIds";
	import { tooltip } from "$lib/utils/tooltip"
	import { selectTabValue } from './tabSelection'

	export let items: { value: string, label: string, icon?: string, count?: string, countIcon?: string, countTag?: boolean, countBubble?: number, suffixIcon?: string, disabled?: boolean, tooltip?: string }[]
	export let value: string;
	export let label: string;
	export let disabled = false;
	export let fill = false
	export let compact = false
	export let panel = true
	export let onChange: (value: string) => void;
	export let onReselect: ((value: string) => void) | null = null

	const id = createControlId(`tabs`);
	let buttons: HTMLButtonElement[] = [];

	function handleKeydown(event: KeyboardEvent, index: number) {
		let next = index;
		if (event.key === `ArrowRight`) next = (index + 1) % items.length;
		else if (event.key === `ArrowLeft`)
			next = (index - 1 + items.length) % items.length;
		else if (event.key === `Home`) next = 0;
		else if (event.key === `End`) next = items.length - 1;
		else return;
		event.preventDefault();
		buttons[next]?.focus();
		if (!items[next].disabled && items[next].value !== value) onChange(items[next].value)
	}
</script>

<div class="tabs" class:tabs--fill={fill} class:tabs--compact={compact} class:tabs--strip={!panel}>
	<div class="tabs__list" role="tablist" aria-label={label}>
		{#each items as item, index (item.value)}
			<button
				bind:this={buttons[index]}
				id={`${id}-${item.value}`}
				type="button"
				role="tab"
				class:tabs__tab--counted={item.countBubble !== undefined}
				aria-selected={value === item.value}
				aria-label={item.countBubble !== undefined ? `${item.label} (${item.countBubble})` : undefined}
				aria-controls={panel ? `${id}-panel` : undefined}
				tabindex={value === item.value ? 0 : -1}
				{disabled}
				aria-disabled={item.disabled || undefined}
				aria-describedby={item.tooltip ? `${id}-${item.value}-description` : undefined}
				use:tooltip={item.tooltip ?? ``}
				data-uisfx="select"
				on:click={() => {
					if (!item.disabled) selectTabValue(item.value, value, onChange, onReselect)
				}}
				on:keydown={(event) => handleKeydown(event, index)}
			>
				{#if item.icon}<Icon name={item.icon} size="sm" />{/if}
				<span>{item.label}</span>
				{#if item.suffixIcon}<Icon name={item.suffixIcon} size="xs" />{/if}
				{#if item.countBubble !== undefined}
					<BadgeBubble count={item.countBubble} showZero />
				{:else if (item.countTag || item.countIcon) && item.count}
					<Tag label={item.count} icon={item.countIcon ?? null} {compact} />
				{:else if item.count}<small class="tabs__count">{item.count}</small>{/if}
			</button>
			{#if item.tooltip}<span id={`${id}-${item.value}-description`} hidden>{item.tooltip}</span>{/if}
		{/each}
	</div>
	{#if panel}<div
		class="tabs__panel"
		id={`${id}-panel`}
		role="tabpanel"
		aria-labelledby={`${id}-${value}`}
		tabindex="0"
	>
		<slot />
	</div>{/if}
</div>

<style lang="scss">
	.tabs.tabs--strip { display: block; }
	.tabs--strip.tabs--compact button { padding-inline: var(--gutter-sm); }
	.tabs--strip button { white-space: nowrap; }
	.tabs--strip button > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.tabs--fill {
		min-height: 0;
		grid-template-rows: auto minmax(0, 1fr);
	}
	.tabs--fill > .tabs__panel {
		min-height: 0;
		grid-template-rows: minmax(0, 1fr);
	}
	.tabs,
	.tabs__panel {
		min-width: 0;
		display: grid;
		align-content: start;
		gap: var(--gutter-lg);
	}

	.tabs__list {
		position: relative;
		z-index: 1;
		display: flex;
		min-width: 0;
		border: 1px solid var(--color-dark-tertiary);
		border-radius: var(--radius-xl);
		background: rgbaa(var(--color-dark-primary), 0.4);
	}

	button {
		flex: 1 1 0;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--gutter-sm);
		margin: -1px;
		padding: var(--gutter) var(--gutter-md);
		border: 1px solid transparent;
		border-radius: var(--radius-xl);
		background: transparent;
		color: var(--color-light-secondary);
		font-weight: var(--font-weight-medium);
		font-size: var(--font-size-md);
		cursor: pointer;
	}

	.tabs--compact button {
		padding: var(--gutter-sm) var(--gutter-md);
		font-size: var(--font-size-label);
	}

	.tabs__count { padding: 1px 5px; border-radius: 4px; background: rgbaa(var(--color-dark-tertiary), 0.5); font-size: var(--font-size-xs); white-space: nowrap; }
	.tabs__tab--counted { flex-wrap: wrap; }
	.tabs__tab--counted :global(.badge-bubble) { flex-shrink: 0; white-space: nowrap; }

	button:hover:not(:disabled):not([aria-disabled="true"]):not([aria-selected="true"]) {
		color: var(--color-light-primary);
		border-color: transparent;
	}

	button[aria-selected="true"] {
		color: var(--color-light-primary);
		border-color: var(--color-accent-primary);
		background: rgbaa(var(--color-accent-primary), 0.12);
		box-shadow: inset 0 0 16px rgbaa(var(--color-accent-primary), 0.08);
	}

	button[aria-selected="true"] :global(.icon) {
		color: var(--color-accent-primary);
	}

	button:focus-visible,
	.tabs__panel:focus-visible {
		border: 2px solid var(--color-accent-primary);
		outline-offset: 2px;
	}

	button:disabled,
	button[aria-disabled="true"] {
		cursor: not-allowed;
		opacity: 0.5;
	}
</style>
