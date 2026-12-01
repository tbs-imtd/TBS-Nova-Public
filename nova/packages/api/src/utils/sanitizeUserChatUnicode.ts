const BIDI_START = 0x202a;
const BIDI_END = 0x202e;
const ISOLATE_START = 0x2066;
const ISOLATE_END = 0x2069;

function isDisallowedCodePoint(cp: number): boolean {
  if (cp === 0x09 || cp === 0x0a || cp === 0x0d) {
    return false;
  }
  if (cp >= 0x00 && cp <= 0x1f) {
    return true;
  }
  if (cp === 0x7f) {
    return true;
  }
  if (cp >= 0x80 && cp <= 0x9f) {
    return true;
  }
  if (cp === 0x061c || cp === 0x200e || cp === 0x200f) {
    return true;
  }
  if (cp >= BIDI_START && cp <= BIDI_END) {
    return true;
  }
  if (cp >= ISOLATE_START && cp <= ISOLATE_END) {
    return true;
  }
  return false;
}

/**
 * Normalizes user-authored chat text (NFKC) and removes C0/C1 controls (except tab, LF, CR)
 * plus bidirectional formatting characters that can spoof direction or bypass filters.
 */
export function sanitizeUserChatUnicode(text: string): string {
  const normalized = text.normalize('NFKC');
  let out = '';
  for (const unit of normalized) {
    const cp = unit.codePointAt(0);
    if (cp === undefined) {
      continue;
    }
    if (!isDisallowedCodePoint(cp)) {
      out += unit;
    }
  }
  return out;
}
