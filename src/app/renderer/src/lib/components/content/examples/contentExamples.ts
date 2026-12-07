import type { ContentDraftRepository } from '../contentTypes'
import { createContentExampleArticles, contentExampleArt, contentExampleAssetId, type ContentExampleArt } from './contentExampleArticles'
import { createContentStressArticle } from './contentStressArticle'
import { createContentToolsArticle } from './contentToolsArticle'
import { createContentCompareArticle } from './contentCompareArticle'

export async function ensureContentExamples(repository: ContentDraftRepository, accountId: number, loadImage: (art: ContentExampleArt) => Promise<Blob>, isCurrent = () => true) {
  const missing = []
  for (const article of [...createContentExampleArticles(accountId), createContentStressArticle(accountId), createContentToolsArticle(accountId), createContentCompareArticle(accountId)]) {
    if (!isCurrent()) return
    if (!await repository.get(accountId, article.id)) missing.push(article)
  }
  if (!missing.length) return
  for (const art of contentExampleArt) {
    if (!isCurrent()) return
    const id = contentExampleAssetId(art)
    if (await repository.getAsset(accountId, id)) continue
    const blob = await loadImage(art)
    if (!isCurrent()) return
    await repository.putAsset({ id, accountId, name: `${art}.png`, mimeType: blob.type, byteSize: blob.size, blob, createdAt: new Date().toISOString() })
  }
  for (const article of missing) {
    if (!isCurrent()) return
    try { await repository.save(article, 0) }
    catch (error) { if (!(error instanceof Error) || error.name !== `ContentConflictError`) throw error }
  }
}
