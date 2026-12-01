import { useContext, useMemo, useState } from 'react';
import useSWR from 'swr';
import { Md5 } from 'ts-md5';
import { ThemeContext, isDark } from '@librechat/client';
import { sanitizeMermaidSvg } from '~/utils/mermaid';
import { renderMermaidInSandbox } from '~/utils/mermaidSandbox';

// Constants
const MD5_LENGTH_THRESHOLD = 10_000;
const DEFAULT_ID_PREFIX = 'mermaid-diagram';

interface UseMermaidOptions {
  /** Mermaid diagram content */
  content: string;
  /** Unique identifier for this diagram */
  id?: string;
  /** Custom mermaid theme */
  theme?: string;
}

interface UseMermaidReturn {
  /** The rendered SVG string */
  svg: string | undefined;
  /** Loading state */
  isLoading: boolean;
  /** Error object if rendering failed */
  error: Error | undefined;
  /** Whether content is being validated */
  isValidating: boolean;
}

export const useMermaid = ({
  content,
  id = DEFAULT_ID_PREFIX,
  theme: customTheme,
}: UseMermaidOptions): UseMermaidReturn => {
  const { theme } = useContext(ThemeContext);
  const isDarkMode = isDark(theme);

  // Store last valid SVG for fallback on errors
  const [validContent, setValidContent] = useState<string>('');

  // Generate cache key based on content, theme, and ID
  const cacheKey = useMemo((): string => {
    // For large diagrams, use MD5 hash instead of full content
    const contentHash = content.length < MD5_LENGTH_THRESHOLD ? content : Md5.hashStr(content);

    // Include theme mode in cache key to handle theme switches
    const themeKey = customTheme || (isDarkMode ? 'd' : 'l');

    return [id, themeKey, contentHash].filter(Boolean).join('-');
  }, [content, id, isDarkMode, customTheme]);

  // Fetch/render function
  const fetchSvg = async (): Promise<string> => {
    // SSR guard
    if (typeof window === 'undefined') {
      return '';
    }

    try {
      const mermaidTheme =
        customTheme === 'dark' || (!customTheme && isDarkMode) ? 'dark' : 'neutral';
      const svg = await renderMermaidInSandbox(content, mermaidTheme);
      const sanitizedSvg = sanitizeMermaidSvg(svg);

      // Store as last valid content
      setValidContent(sanitizedSvg);

      return sanitizedSvg;
    } catch (error) {
      console.error('Mermaid rendering error:', error);

      // Return last valid content if available (graceful degradation)
      if (validContent) {
        return validContent;
      }

      throw error;
    }
  };

  // Use SWR for caching and revalidation
  const { data, error, isLoading, isValidating } = useSWR<string, Error>(cacheKey, fetchSvg, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 3000,
    errorRetryCount: 2,
    errorRetryInterval: 1000,
    shouldRetryOnError: true,
  });

  return {
    svg: data,
    isLoading,
    error,
    isValidating,
  };
};

export default useMermaid;
