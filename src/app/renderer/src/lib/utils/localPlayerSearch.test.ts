import assert from 'node:assert/strict'
import test from 'node:test'
import Fuse from 'fuse.js'
import type { DbPlayerListItem, PlayerEntry } from '$lib/core'
import { createDbPlayerState, mergePlayerState } from './playerStateData'
import { prepareLocalPlayerSearch } from './localPlayerSearch'
import { createFuzzyNameFilter } from './localPlayerFuzzyFilter'

const player = (id: number, name: string, names: string[] = []) => createDbPlayerState({
  id, playfabId: `${id.toString(16).toUpperCase().padStart(16, `0`)}`, latestName: name, names,
  lastLogin: null, playtimeHours: null, activeBanKind: null, isOnline: true
} as DbPlayerListItem)

test(`local search matches exact IDs without fuzzying an unknown ID into another player`, () => {
  const players = [player(0xabc, `Magic`), player(0xabd, `Gilgamesh`)]
  const search = prepareLocalPlayerSearch(players)
  assert.deepEqual(search.search(`0000000000000abc`).map(row => row.playfabId), [players[0]!.playfabId])
  assert.deepEqual(search.search(`0000000000000abe`), [])
})

test(`an ID-shaped miss matches current names and historical aliases while a real ID hit stays authoritative`, () => {
  const players = [player(1, `abcdef1234567`), player(2, `Current`, [`feedface12345`]), player(3, `0000000000000001`)]
  const search = prepareLocalPlayerSearch(players)
  assert.deepEqual(search.search(`ABCDEF1234567`).map(row => row.dbId), [1])
  assert.deepEqual(search.search(`FEEDFACE12345`).map(row => row.dbId), [2])
  assert.equal(search.search(`feedface12345`)[0]?.dbPlayer?.matchedAlias, `feedface12345`)
  assert.deepEqual(search.search(`0000000000000001`).map(row => row.dbId), [1])
  assert.deepEqual(search.search(`feedface12346`), [])
})

test(`local names use exact then prefix then substring matches across all aliases`, () => {
  const players = [player(1, `Old Magic`), player(2, `Magician`), player(3, `Magic`), player(4, `Current`, [`Magic Castle`])]
  const found = prepareLocalPlayerSearch(players).search(`magic`)
  assert.deepEqual(found.map(row => row.dbId), [3, 2, 4, 1])
  assert.equal(found[2]!.dbPlayer?.matchedAlias, `Magic Castle`)
  assert.equal(players[3]!.dbPlayer?.matchedAlias, undefined)
})

test(`local typo fallback and stylized normalization preserve action target identity`, () => {
  const players = [player(1, `Gilgamesh`), player(2, `𝕄𝔸𝔾𝕀ℂ`, [`Former Alias`]), player(3, `Other`)]
  const search = prepareLocalPlayerSearch(players)
  assert.deepEqual(search.search(`Gilgamseh`).map(row => row.playfabId), [players[0]!.playfabId])
  assert.deepEqual(search.search(`magic`).map(row => row.playfabId), [players[1]!.playfabId])
  assert.deepEqual(search.search(`Former Alias`).map(row => row.dbId), [2])
})

test(`local search treats regex punctuation as literal text and retains unknown live players`, () => {
  const unknown = mergePlayerState({ index: 7, name: `Guest [a+b]`, playfabId: ``, rawLine: `Guest [a+b]` } as PlayerEntry, null)
  const known = player(1, `Guest aaaaab`)
  const search = prepareLocalPlayerSearch([known, unknown])
  assert.deepEqual(search.search(`[a+b]`).map(row => row.name), [`Guest [a+b]`])
  assert.equal(search.search(`Guest [a+b]`)[0]!.index, 7)
  assert.deepEqual(search.search(``).map(row => row.name), [known.name, unknown.name])
})

test(`local fuzzy matching preserves alias-weighted ranking, Unicode and chunk-boundary results`, () => {
  const players = [
    player(1, `Gilgamesh`, [`Old Gilgamesh`, `Gilgamesh Guild`]),
    player(2, `Gilmagesh`),
    player(3, `Current`, [`Gilgamesh Old`, `Gilgamash`, `Gilgameh`]),
    player(4, `Magic`, [`東京遊人`, `Παίκτης`]),
    player(5, `Other`, [`${`x`.repeat(31)}y`, `${`x`.repeat(32)}y`])
  ]
  players[2]!.dbPlayer!.matchedAlias = `Caller alias`
  const original = structuredClone(players)
  const search = prepareLocalPlayerSearch(players)
  for (const [query, expected] of [
    [`Gilgamseh`, [3, 1]], [`Gilganesh`, [1, 3, 2]], [`東京遊客`, [4]], [`Παίκτηζ`, [4]],
    [`${`x`.repeat(31)}z`, [5]], [`${`x`.repeat(32)}z`, [5]]
  ] as const) {
    const found = search.search(query)
    assert.deepEqual(found.map(row => row.dbId), expected, query)
    for (const row of found) assert.equal(row, players[row.dbId! - 1], query)
  }
  assert.deepEqual(players, original)
})

test(`preparing a refreshed search observes in-place name and alias changes without retaining old hits`, () => {
  const aliases = [`Old Dragon`]
  const players = [player(1, `Original`, aliases)]
  const first = prepareLocalPlayerSearch(players)
  assert.equal(first.search(`Origina`)[0]?.dbId, 1)
  assert.equal(first.search(`Old Dragon`)[0]?.dbPlayer?.matchedAlias, `Old Dragon`)
  players[0]!.name = `Changed`
  players[0]!.dbLatestName = `Changed`
  aliases.splice(0, 1, `New Phoenix`)
  const refreshed = prepareLocalPlayerSearch(players)
  assert.deepEqual(refreshed.search(`Original`), [])
  assert.deepEqual(refreshed.search(`Old Dragon`), [])
  assert.equal(refreshed.search(`Changed`)[0], players[0])
  assert.equal(refreshed.search(`New Phoenix`)[0]?.dbPlayer?.matchedAlias, `New Phoenix`)
})

test(`fuzzy pruning preserves Fuse scores and stable order across edit boundaries and UTF-16 query lengths`, () => {
  let seed = 0x12345678
  const random = (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed % limit
  }
  const characters = [`a`, `b`, `c`, `x`, `y`, `z`, ` `, `東`, `京`, `α`, `β`, `\ud83d`, `\ude00`]
  const text = (length: number) => Array.from({ length }, () => characters[random(characters.length)]!).join(``)
  const options = { keys: [`names.value`], threshold: 0.3, ignoreLocation: true, location: 17,
    minMatchCharLength: 1, isCaseSensitive: true, ignoreFieldNorm: true, includeScore: true }
  for (let length = 1; length <= 32; length++) {
    for (const term of [text(length), `a`.repeat(length), `😀東京`.repeat(8).slice(0, length)]) {
      const budget = Math.floor(length * options.threshold)
      const boundary = `${`?`.repeat(budget)}${term.slice(budget)}`
      const documents = [
        { id: 1, names: [term, term] },
        { id: 2, names: [term, term] },
        { id: 3, names: [boundary] },
        { id: 4, names: [`?${boundary.slice(0, -1)}`] },
        ...Array.from({ length: 12 }, (_, index) => ({ id: index + 5, names: [text(40), text(40)] }))
      ].map(document => ({ ...document, names: document.names.map(value => ({ value })) }))
      const possible = createFuzzyNameFilter(term, options.threshold)!
      const filtered = documents.map(document => ({ ...document, names: document.names.filter(name => possible(name.value)) }))
        .filter(document => document.names.length)
      const hits = (source: typeof documents) => new Fuse(source, options).search(term).map(({ item, score }) => ({ id: item.id, score }))
      assert.deepEqual(hits(filtered), hits(documents), JSON.stringify({ term, length, budget }))
    }
  }
  assert.equal(createFuzzyNameFilter(`x`.repeat(33), options.threshold), undefined)
})
