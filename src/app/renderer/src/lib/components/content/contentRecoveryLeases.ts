// Each active editor owns its recovery key until the buffer is saved or the window closes.
export function createRecoveryLeases(namespace: string, accountId: number) {
  let closed = false
  const held = new Map<string, () => Promise<void>>()
  async function acquire(key: string, fresh = false) {
    if (closed) return false
    if (held.has(key)) return true
    const locks = globalThis.navigator?.locks
    if (!locks) {
      if (fresh) held.set(key, async () => {})
      return fresh
    }
    const acquired = Promise.withResolvers<boolean>()
    const released = Promise.withResolvers<void>()
    const holding = locks.request(JSON.stringify([namespace, accountId, key]), { ifAvailable: true }, async lock => {
      if (!lock || closed) { acquired.resolve(false)
        return }
      held.set(key, async () => { released.resolve()
        await holding })
      acquired.resolve(true)
      await released.promise
    })
    void holding.catch(acquired.reject)
    return acquired.promise
  }
  async function release(key: string) {
    const done = held.get(key)
    held.delete(key)
    await done?.()
  }
  return { acquire, release, owns: (key: string) => held.has(key), async close() { closed = true
    await Promise.all([...held.keys()].map(release)) } }
}
