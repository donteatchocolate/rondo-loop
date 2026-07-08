/**
 * Simple heuristic-based token estimation.
 * Not exact, but sufficient for context budget display.
 *
 * - CJK characters: ~1 token each
 * - ASCII characters: ~1 token per 4 characters
 * - Other Unicode: ~1 token per 2 characters
 */
export function estimateTokens(text: string): number {
  if (!text) return 0

  let cjk = 0
  let ascii = 0
  let other = 0

  for (const char of text) {
    const code = char.charCodeAt(0)
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||  // CJK Unified Ideographs
      (code >= 0x3400 && code <= 0x4dbf) ||  // CJK Extension A
      (code >= 0x3000 && code <= 0x303f) ||  // CJK Symbols and Punctuation
      (code >= 0xff00 && code <= 0xffef)     // Fullwidth Forms
    ) {
      cjk++
    } else if (code < 128) {
      ascii++
    } else {
      other++
    }
  }

  return Math.ceil(cjk * 1 + ascii / 4 + other / 2)
}

/** Estimate tokens for a chat message role + content pair */
export function estimateMessageTokens(role: string, content: string): number {
  // Role label and formatting overhead ~ 4 tokens
  return estimateTokens(role) + estimateTokens(content) + 4
}
