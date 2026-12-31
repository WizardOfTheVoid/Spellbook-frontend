<script lang="ts">
  import '@spellbook/shared/content/contentDownload.css'
  export let url: string
  export let placement: `top` | `bottom`
  let opening = false
  let error = ``

  async function openDownload(event: MouseEvent) {
    if (!window.chivOverlay?.openUpdatePage) return
    event.preventDefault()
    if (opening) return
    opening = true
    error = ``
    try { await window.chivOverlay.openUpdatePage() }
    catch { error = `Could not open the download. Try again.` }
    finally { opening = false }
  }
</script>

<section class="content-download-cta" class:content-download-cta-bottom={placement === `bottom`} aria-label={placement === `top` ? `Download before article` : `Download after article`}>
  <div class="content-download-copy">
    <span class="content-download-symbol" aria-hidden="true"><i class="fa-solid fa-book-open"></i></span>
    <div><strong>Get the latest SpellBook</strong><span>For Windows · Free to download</span></div>
  </div>
  <a href={url} target="_blank" rel="noopener noreferrer" aria-busy={opening} on:click={openDownload}><i class="fa-solid fa-download" aria-hidden="true"></i>Download SpellBook</a>
  {#if error}<p role="alert">{error}</p>{/if}
</section>
