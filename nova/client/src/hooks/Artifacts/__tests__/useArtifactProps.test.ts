import { renderHook } from '@testing-library/react';
import type { Artifact } from '~/common';
import useArtifactProps from '../useArtifactProps';

const artifact = (type: string, language?: string): Artifact => ({
  id: 'artifact-1',
  lastUpdateTime: 1,
  type,
  language,
  title: 'Preview',
  content: 'content',
});

describe('useArtifactProps', () => {
  test.each([
    ['text/markdown', undefined, 'content.md'],
    ['application/vnd.mermaid', undefined, 'diagram.mmd'],
    ['application/vnd.react', undefined, 'App.tsx'],
    ['application/vnd.librechat.docx-preview', undefined, 'index.html'],
  ])('returns a download filename for %s', (type, language, expected) => {
    const { result } = renderHook(() => useArtifactProps({ artifact: artifact(type, language) }));
    expect(result.current.fileKey).toBe(expected);
  });
});
