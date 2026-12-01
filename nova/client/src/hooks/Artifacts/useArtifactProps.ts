import { useMemo } from 'react';
import type { Artifact } from '~/common';
import { getArtifactFilename } from '~/utils/artifacts';

export default function useArtifactProps({ artifact }: { artifact: Artifact }) {
  const fileKey = useMemo(
    () => getArtifactFilename(artifact.type ?? '', artifact.language),
    [artifact.language, artifact.type],
  );
  return { fileKey };
}
