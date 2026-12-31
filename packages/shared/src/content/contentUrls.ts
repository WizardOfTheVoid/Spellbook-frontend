import type { ContentPublicUrlMode, PublicContentKind } from './contentPublic.js'

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
export const validPublicContentId = (id: unknown): id is string => typeof id === `string` && /^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 4294967295
export function contentArticlePath(article: { kind: PublicContentKind, slug: string, publicId?: string | null }): string {
  if (!slugPattern.test(article.slug) || article.slug.length > 200 || !validPublicContentId(article.publicId)
    || ![`news`, `release`].includes(article.kind)) throw new TypeError(`Invalid public article address.`)
  return `/${article.kind === `release` ? `releases` : `news`}/${article.slug}-${article.publicId}`
}
export function canonicalContentPath(article: { kind: PublicContentKind, slug: string, publicId?: string | null }, mode: ContentPublicUrlMode = `id`) {
  const path = contentArticlePath(article)
  return mode === `legacy` ? `/news/${article.slug}` : path
}
export function contentAuthoringAddress(article: { kind: PublicContentKind, publicId?: string, publicSlug?: string | null, liveRevisionId?: string | null }, mode: ContentPublicUrlMode) {
  return {
    canonicalPath: article.liveRevisionId && article.publicSlug ? article.publicId
      ? canonicalContentPath({ ...article, slug: article.publicSlug }, mode) : `/news/${article.publicSlug}` : null,
    slugEditable: mode === `id` || !article.publicSlug
  }
}

export function publishedContentUrl(article: Parameters<typeof contentAuthoringAddress>[0], mode: ContentPublicUrlMode, siteOrigin?: string): string | null {
  try {
    const path = contentAuthoringAddress(article, mode).canonicalPath
    if (!path || !siteOrigin) return null
    const site = new URL(siteOrigin)
    const loopback = [`localhost`, `127.0.0.1`, `[::1]`].includes(site.hostname)
    if (site.username || site.password || site.protocol !== `https:` && !(site.protocol === `http:` && loopback)) return null
    return new URL(path, site.origin).href
  } catch { return null }
}
export function parseContentPath(path: unknown) {
  if (typeof path !== `string` || path.length > 224) return null
  const match = /^\/(news|releases)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/u.exec(path)
  if (!match || match[2].length > 211) return null
  const candidate = /-([0-9]+)$/u.exec(match[2])?.[1]
  return { path, section: match[1], segment: match[2], publicId: validPublicContentId(candidate) ? candidate : null }
}
