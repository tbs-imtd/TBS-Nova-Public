import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import store from '~/store';

export default function StandardChatRetentionNotice() {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const isTemporary = useRecoilValue(store.isTemporary);

  const retentionDays = useMemo(() => {
    const value = startupConfig?.retention?.standardConversationRetentionDays;
    return Number.isFinite(value) ? Number(value) : null;
  }, [startupConfig?.retention?.standardConversationRetentionDays]);

  if (isTemporary || retentionDays == null || retentionDays <= 0) {
    return null;
  }

  return (
    <div className="border-b border-border-light bg-[#f7f7f8] px-4 py-2 text-xs text-text-secondary transition-colors dark:bg-surface-primary">
      {localize('com_ui_standard_chat_retention_notice', {
        defaultValue:
          'Conversations are available for {{days}} days only and are automatically deleted after that.',
        days: retentionDays,
      })}
    </div>
  );
}
