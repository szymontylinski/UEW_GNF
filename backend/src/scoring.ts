export const limit = 20_000
export function points(correct: boolean, elapsed: number) {
  if (!correct || elapsed < 0 || elapsed >= limit) return 0
  return 100 + Math.floor((limit - elapsed) / 1000)
}
