const SAFE_IMAGE_PROTOCOLS = new Set(['blob:', 'http:', 'https:']);
const SAFE_DATA_IMAGE_PATTERN = /^data:image\/(?:avif|gif|jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i;

const hasControlCharacter = (value: string): boolean => {
  for (let index = 0; index < value.length; index++) {
    const codePoint = value.charCodeAt(index);
    if (codePoint <= 31 || codePoint === 127) {
      return true;
    }
  }
  return false;
};

export const isSafeImageUrl = (value: string): boolean => {
  const url = value.trim();
  if (!url || hasControlCharacter(url) || url.includes('\\')) {
    return false;
  }

  if (url.startsWith('/') && !url.startsWith('//')) {
    return true;
  }

  if (url.startsWith('data:')) {
    return SAFE_DATA_IMAGE_PATTERN.test(url);
  }

  try {
    return SAFE_IMAGE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
};
