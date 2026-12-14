import { parseFragment } from 'parse5'

const inlineTags = new Set([`b`, `strong`, `i`, `em`, `u`, `s`, `strike`, `del`, `code`, `mark`, `br`, `a`])
const markerColor = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d.,%\s/+-]+\)|var\(--blok-color-[a-z]+-(?:text|bg)\))$/i

export function safeContentHref(value: unknown): boolean {
  if (typeof value !== `string` || !value || value.length > 2048 || value !== value.trim() || /[\u0000-\u001f\u007f\\]/.test(value)) return false
  try {
    const url = new URL(value, `https://spellbook.invalid/`)
    return [`http:`, `https:`, `mailto:`, `tel:`].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}

function supportedMarkerStyle(style: string) {
  return style.split(`;`).filter(part => part.trim()).every(part => {
    const [name, color, extra] = part.split(`:`)
    return !extra && [`color`, `background-color`].includes(name.trim().toLowerCase()) && markerColor.test(color?.trim() ?? ``)
  })
}

export function validateContentInline(html: string): void {
  if (!html.includes(`<`)) return
  const invalid = () => { throw new TypeError(`Remove unsupported formatting before publishing.`) }
  if ((html.match(/</g)?.length ?? 0) > 8192) return invalid()
  const pending = [...parseFragment(html).childNodes]
  while (pending.length) {
    const node = pending.pop()!
    if (`value` in node) continue
    if (!(`tagName` in node) || !inlineTags.has(node.tagName)) return invalid()
    for (const attr of node.attrs) {
      if (node.tagName === `a`) {
        if ([`target`, `rel`].includes(attr.name)) continue
        if (attr.name === `href` && safeContentHref(attr.value)) continue
      }
      if (node.tagName === `mark` && attr.name === `style` && supportedMarkerStyle(attr.value)) continue
      return invalid()
    }
    for (const child of node.childNodes) pending.push(child)
  }
}

export function validateContentRichText(value: unknown): void {
  if (typeof value === `string`) return validateContentInline(value)
  if (!Array.isArray(value)) throw new TypeError(`Check the article text.`)
  for (const segment of value) {
    if (typeof segment?.text !== `string`) {
      if (typeof segment?.embed?.html !== `string`) throw new TypeError(`Check the article text.`)
      validateContentInline(segment.embed.html)
    }
    for (const [name, mark] of Object.entries(segment.marks ?? {})) {
      if ([`bold`, `italic`, `underline`, `strikethrough`, `code`, `highlight`].includes(name) && mark === true) continue
      if (name === `link` && mark && typeof mark === `object` && `href` in mark && safeContentHref(mark.href)) continue
      if ([`color`, `background`].includes(name) && typeof mark === `string` && markerColor.test(mark)) continue
      throw new TypeError(`Remove unsupported formatting before publishing.`)
    }
  }
}

