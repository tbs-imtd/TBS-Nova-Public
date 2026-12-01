import { useAvatar as useAvatarBase } from '@librechat/client';
import type { TUser } from 'librechat-data-provider';

/**
 * `useAvatar` (Nova wrapper)
 *
 * We keep a local wrapper hook so app code can import from `~/hooks/Messages/useAvatar`
 * (matching the structure used in MyGCAssistant), while delegating the actual avatar
 * generation/caching logic to `@librechat/client`.
 *
 * @param user - Current authenticated user (or undefined)
 * @returns Avatar URL/data URI (or empty string)
 */
export default function useAvatar(user: TUser | undefined): string {
  return useAvatarBase(user);
}
