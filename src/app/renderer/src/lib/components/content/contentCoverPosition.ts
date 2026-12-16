export function coverPositionForDrag(start: number, deltaY: number, overflow: number): number {
  return overflow > 0 ? Math.max(0, Math.min(100, start - deltaY / overflow * 100)) : start
}
