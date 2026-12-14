export function isTrustedRendererUrl(actual: string, expected: string): boolean {
  try {
    const document = new URL(actual)
    const renderer = new URL(expected)
    return Boolean(renderer.host) && !document.username && !document.password && !renderer.username && !renderer.password
      && document.protocol === renderer.protocol && document.host === renderer.host
  } catch {
    return false
  }
}
