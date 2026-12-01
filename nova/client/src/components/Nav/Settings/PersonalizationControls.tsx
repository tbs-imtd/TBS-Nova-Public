import Personalization from '../SettingsTabs/Personalization';
import usePersonalizationAccess from '~/hooks/usePersonalizationAccess';

export default function PersonalizationControls() {
  const { hasAnyPersonalizationFeature, hasMemoryOptOut } = usePersonalizationAccess();

  return (
    <Personalization
      hasMemoryOptOut={hasMemoryOptOut}
      hasAnyPersonalizationFeature={hasAnyPersonalizationFeature}
    />
  );
}
