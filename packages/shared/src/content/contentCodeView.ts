import hljs from 'highlight.js/lib/common'
import powershell from 'highlight.js/lib/languages/powershell'
import { blocksToHtml, type ViewBlockRenderer } from '@bloklabs/core/view'
import { escapeContentHtml } from './contentHtml.js'

hljs.registerLanguage(`powershell`, powershell)

export function contentCodeLanguage(value: unknown): string | null {
  const language = typeof value === `string` ? value.trim().toLowerCase() : ``
  return language && ![`plain text`, `plaintext`, `text`, `none`].includes(language) && hljs.getLanguage(language) ? language : null
}

export function highlightContentCode(code: string, value: unknown): string {
  const language = contentCodeLanguage(value)
  return language ? hljs.highlight(code, { language, ignoreIllegals: true }).value : escapeContentHtml(code)
}

export const renderContentCode: ViewBlockRenderer = (data, context) => {
  const code = typeof data.code === `string` ? data.code : ``
  const html = blocksToHtml({ blocks: [{ type: `code`, data }] }, { classes: true, toolAttributes: true })
  return html.replace(/(<code(?:\s[^>]*)?>)[\s\S]*?(<\/code>)/u,
    (_match, open, close) => `${open}${highlightContentCode(code, data.language)}${close}`) + context.renderChildren()
}
