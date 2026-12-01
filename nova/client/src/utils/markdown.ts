const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

export const isSafeUrl = (url: string): boolean => {
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('//')) {
    return false;
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('.')) {
    return true;
  }
  try {
    return SAFE_PROTOCOLS.has(new URL(trimmed).protocol);
  } catch {
    return false;
  }
};

const blockStarts = [/^-\s+(#{1,6}\s.+)$/, /^-\s+(```.*)$/];

export function normalizeChatMarkdown(content: string): string {
  const lines = content.split('\n');
  const firstContentLine = lines.find((line) => line.trim().length > 0);

  if (!firstContentLine || !blockStarts.some((pattern) => pattern.test(firstContentLine))) {
    return content;
  }

  return lines
    .map((line) => {
      for (const pattern of blockStarts) {
        const match = line.match(pattern);
        if (match?.[1]) {
          return match[1];
        }
      }
      return line.startsWith('  ') ? line.slice(2) : line;
    })
    .join('\n');
}
