<script lang="ts">
  import type { ActionEvent, ActionEventsPlayer } from './actionEventsTypes'
  import DateStamp from '../ui/dateStamp.svelte'

  export let value: NonNullable<ActionEvent[`console`]>
  export let onOpenPlayer: (player: ActionEventsPlayer) => void
</script>

<div class="console-event">
  <code class="console-event__command">{value.command}</code>
  <details>
    <summary>Details{value.context.length ? ` · Saved context (${value.context.length})` : ``}</summary>
    <div class="console-event__details">
      <div class="console-event__received">Received <DateStamp value={value.receivedAt} format="dateTime" styled={false} /></div>
      {#if value.context.length}
        <p>Nearby commands saved with this observation. Their execution times are unknown.</p>
        <ol>
          {#each value.context as item}
            <li>
              <code>{item.command}</code>
              {#if item.player}
                <button type="button" disabled={!item.player.canOpen} title={item.player.playfabId} on:click={() => item.player && onOpenPlayer(item.player)}>{item.player.name}</button>
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
    </div>
  </details>
</div>

<style lang="scss">
  .console-event { margin-top: var(--gutter-md); font-size: var(--font-size-caption); color: var(--color-light-secondary); }
  code { white-space: pre-wrap; overflow-wrap: anywhere; font-size: inherit; }
  .console-event__command { display: block; padding: var(--gutter-sm); border-radius: var(--radius); background: var(--color-dark-primary); }
  details { margin-top: var(--gutter-sm); }
  summary { cursor: pointer; color: var(--color-accent-secondary); }
  .console-event__details { padding-top: var(--gutter-sm); }
  .console-event__received { display: flex; gap: var(--gutter-sm); color: var(--color-light-tertiary); }
  p { margin: var(--gutter-sm) 0; color: var(--color-light-tertiary); }
  ol { padding-left: var(--gutter-lg); margin: var(--gutter-sm) 0 0; }
  li { padding: var(--gutter-sm) 0; }
  button { margin-left: var(--gutter-sm); padding: 0; border: 0; background: transparent; color: var(--color-accent-secondary); text-decoration: underline; font: inherit; cursor: pointer; }
  button:disabled { color: var(--color-light-tertiary); cursor: default; }
</style>
