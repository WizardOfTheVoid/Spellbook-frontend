<script lang="ts">
  import Input from '$lib/components/ui/Input.svelte'
  import Button from '$lib/components/ui/Button.svelte'
  export let disabled = false
  export let onLink: (url: string) => Promise<void>
  export let onFiles: () => void
  export let initialLink = ``
  export let linkAction = `Add link`
  export let fileAction = `Choose files`
  let link = initialLink
  async function add(): Promise<void> {
    if (!link.trim() || disabled) return
    await onLink(link)
  }
</script>

<form on:submit|preventDefault={() => void add()}>
  <Input label="Video or image link" type="url" value={link} onChange={value => link = value} placeholder="YouTube, Medal, or a public media link" {disabled} />
  <div class="source-actions"><Button label={linkAction} disabled={disabled || !link.trim()} onClick={() => void add()} /><Button label={fileAction} icon="fa-upload" {disabled} onClick={onFiles} /></div>
</form>

<style>
  form { display: grid; gap: var(--gutter-md); }
  .source-actions { display: flex; gap: var(--gutter-sm); }
</style>
