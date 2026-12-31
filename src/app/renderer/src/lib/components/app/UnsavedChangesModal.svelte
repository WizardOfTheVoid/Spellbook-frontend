<script lang="ts">
  import { onMount } from 'svelte'
  import { get } from 'svelte/store'
  import { authState } from '$lib/auth/user'
  import { getOverlayApi } from '$lib/core'
  import { notifyError } from '$lib/notifications/notificationEvents'
  import { ModalStateCoordinator } from '$lib/utils/quickActionUi'
  import type { UnsavedChangesPrompt } from '$lib/utils/unsavedChanges'
  import ConfirmModal from '$lib/components/ui/ConfirmModal.svelte'

  export let prompt: UnsavedChangesPrompt

  const modalState = new ModalStateCoordinator(open => getOverlayApi().setModalOpen(open))

  onMount(() => {
    const userId = get(authState).user?.id
    const stopSession = authState.subscribe(state => {
      if (state.user?.id !== userId) prompt.respond(false)
    })
    const stopVisibility = getOverlayApi().onVisibilityChange(visible => {
      if (!visible) prompt.respond(false)
    })
    void syncModal(true)
    return () => {
      stopSession()
      stopVisibility()
      prompt.respond(false)
      void syncModal(false)
    }
  })

  async function syncModal(open: boolean): Promise<void> {
    try {
      await modalState.set(open)
    } catch {
      prompt.respond(false)
      if (open) notifyError(`Couldn't open the save prompt. Save your changes before leaving.`)
    }
  }
</script>

<ConfirmModal
  title={prompt.title ?? `Unsaved changes`}
  message={prompt.message ?? `You have unsaved changes. Discard them and leave this page?`}
  confirmLabel={prompt.confirmLabel ?? `Discard changes`}
  confirmTone={prompt.confirmTone ?? `danger`}
  cancelLabel="Keep editing"
  icon="fa-triangle-exclamation"
  iconType="light"
  returnFocus={prompt.returnFocus}
  onConfirm={() => prompt.respond(true)}
  onCancel={() => prompt.respond(false)}
/>
