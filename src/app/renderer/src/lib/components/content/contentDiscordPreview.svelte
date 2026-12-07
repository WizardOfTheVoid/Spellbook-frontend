<script lang="ts">
  import Icon from '../ui/Icon.svelte'
  import logoUrl from '$lib/resources/logo.svg?url'
  import { contentDiscordCredit } from '@spellbook/shared/content/contentDiscordCredit'
  import Markdown from '../players/notes/playerNoteMarkdown.svelte'
  import { parsePlayerNoteDisplay } from '$lib/utils/playerNoteDisplay'
  export let title = ``
  export let summary = ``
  export let imageUrl: string | null = null
  $: nodes = parsePlayerNoteDisplay(summary)
</script>

<div class="content-discord-card">
  <img class="content-discord-avatar" src={logoUrl} alt="" />
  <div class="content-discord-message">
    <div class="content-discord-brand"><strong>SpellBook</strong><span class="content-app-badge">APP</span><small>Preview</small></div>
    <div class="content-discord-post">
      <div class="content-discord-credit">{contentDiscordCredit.name}</div>
      <strong class="content-discord-title">{title || `Untitled article`}</strong>
      <div class="content-discord-copy"><Markdown {nodes}>{#snippet reference(node)}@{node.kind}:{node.id}{/snippet}</Markdown></div>
      {#if imageUrl}<img src={imageUrl} alt="Announcement cover" />{/if}
    </div>
    <span class="content-read-more">Read the article <Icon name="fa-arrow-up-right-from-square" size="sm" /></span>
  </div>
</div>
