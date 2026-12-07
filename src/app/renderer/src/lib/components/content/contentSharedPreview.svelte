<script lang="ts">
  import { onMount } from 'svelte'
  import type { ContentShareInput } from '@spellbook/shared/contentSharing'
  import ContentPreview from './contentPreview.svelte'
  import { createSharedContentPreview } from './contentSharing'
  import type { ContentPreviewModel } from './contentPreviewModel'
  import { notifyError, notifySuccess } from '$lib/notifications/notificationEvents'
  import './contentEditor.scss'

  export let payload: ContentShareInput
  export let accountId: number
  export let url: string
  export let onClose: () => void
  let preview: ContentPreviewModel | null = null
  onMount(() => {
    let closed = false
    let dispose = () => {}
    async function load() {
      try { const result = await createSharedContentPreview(payload, accountId)
        if (closed) { result.dispose()
          return }
        dispose = result.dispose
        preview = result.preview
      } catch { if (!closed) { notifyError(`Could not open the shared article. Try again.`)
        onClose() } }
    }
    void load()
    return () => { closed = true
      dispose() }
  })
  async function share() { await navigator.clipboard.writeText(url)
    notifySuccess(`Article link copied.`) }
</script>

<div class="content-workspace content-shared-preview">
  {#if preview}<ContentPreview {preview} {onClose} onShare={share} />{/if}
</div>
