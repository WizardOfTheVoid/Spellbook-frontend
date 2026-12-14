import assert from 'node:assert/strict'
import test from 'node:test'
import type { ArticleCommand } from '../../../../../shared/contentDeskBridge'
import type { ContentArticleRecord } from '@spellbook/shared/content/contentArticles'
import { createContentDraft } from './contentTemplates'
import { createPublicationActions } from './contentPublicationActions'

test(`retry of a lost approval keeps the original revision, teaser and key across newer private edits`, async () => {
  const draft = { ...createContentDraft(`news`, 9), title: `Original`, summary: `Approved teaser`, revision: 1, publicationVersion: 0 }
  const commands: ArticleCommand[] = []
  const actions = createPublicationActions(async <T>(cmd: ArticleCommand) => {
    commands.push(structuredClone(cmd))
    if (commands.length === 1) throw new Error(`Acknowledgment lost`)
    return { ...draft, revision: 1, publicationVersion: 1 } as T
  }, (row: ContentArticleRecord) => ({ ...row, schemaVersion: 1, accountId: 9 }))
  const approved = actions.prepare(draft, `publish`)
  await assert.rejects(approved.send(), /lost/)
  draft.title = `Later edit`
  draft.revision = 2
  await approved.send()
  assert.deepEqual(commands[1], commands[0])
  assert.equal(commands[0].action === `publication` && commands[0].input.expectedRevision, 1)
})

test(`a trashed article retries only the withdrawal delivery for its observed publication version`, async () => {
  const draft = { ...createContentDraft(`news`, 9), deletedAt: new Date().toISOString(), revision: 4, publicationVersion: 3 }
  const commands: ArticleCommand[] = []
  const actions = createPublicationActions(async <T>(cmd: ArticleCommand) => { commands.push(cmd)
    return { retried: 1 } as T }, () => draft)
  await actions.retry(draft)
  assert.equal(commands.length, 1)
  assert.equal(commands[0].action, `retryDelivery`)
  assert.equal(commands[0].action === `retryDelivery` && commands[0].input.expectedPublicationVersion, 3)
  assert.ok(draft.deletedAt)
})

test(`repairing a withdrawal sends the selected destination and Discord message link with the observed version`, async () => {
  const draft = { ...createContentDraft(`news`,9), deletedAt: new Date().toISOString(),publicationVersion:4 }
  const commands: ArticleCommand[] = []
  const actions = createPublicationActions(async <T>(cmd: ArticleCommand) => { commands.push(cmd)
    return {} as T }, () => draft)
  const link = `https://discord.com/channels/101/202/303`
  await actions.repair(draft,{ guildId: `101`,action: `locate` },link)
  const cmd = commands[0]
  assert.ok(cmd.action === `repairDelivery`)
  assert.deepEqual([cmd.id,cmd.input.expectedPublicationVersion,cmd.input.guildId,cmd.input.action,cmd.input.messageLink],
    [draft.id,4,`101`,`locate`,link])
  assert.ok(cmd.input.idempotencyKey)
})
