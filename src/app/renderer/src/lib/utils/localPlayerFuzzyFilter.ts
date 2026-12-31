export function createFuzzyNameFilter(term: string, threshold: number): ((value: string) => boolean) | undefined {
  // Longer Fuse queries use multiple chunks with different matching rules.
  if (term.length > 32) return undefined
  const alphabet = new Map<number, number>()
  for (let index = 0; index < term.length; index++) {
    const character = term.charCodeAt(index)
    alphabet.set(character, (alphabet.get(character) ?? 0) | 1 << index)
  }
  const minimum = term.length - Math.floor(term.length * threshold)
  return value => {
    // A match must retain this many query characters in order, even with edits.
    let subsequence = 0
    for (let index = 0; index < value.length; index++) {
      const union = subsequence | (alphabet.get(value.charCodeAt(index)) ?? 0)
      subsequence = union & ~(union - ((subsequence << 1) | 1))
    }
    let length = 0
    for (let bits = subsequence; bits; bits &= bits - 1) length++
    return length >= minimum
  }
}
