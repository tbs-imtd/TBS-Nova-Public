import { useState } from 'react';
import { Button, Switch } from '@librechat/client';
import {
  useUsageEmailPreferenceQuery,
  useUpdateUsageEmailPreferenceMutation,
} from '~/data-provider';
import { useLocalize } from '~/hooks';

export default function UsageEmailToggle() {
  const localize = useLocalize();
  const query = useUsageEmailPreferenceQuery();
  const mutation = useUpdateUsageEmailPreferenceMutation();
  const [saved, setSaved] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <label id="usage-email-label" htmlFor="usage-email-enabled">
            {localize('com_ui_usage_email_setting')}
          </label>
          <p id="usage-email-description" className="mt-1 text-sm text-text-secondary">
            {localize('com_ui_usage_email_setting_description')}
          </p>
        </div>
        <Switch
          id="usage-email-enabled"
          aria-labelledby="usage-email-label"
          aria-describedby="usage-email-description"
          checked={query.data?.enabled ?? false}
          disabled={!query.data || query.isError || mutation.isLoading}
          onCheckedChange={(enabled) => {
            setSaved(false);
            mutation.mutate({ enabled }, { onSuccess: () => setSaved(true) });
          }}
        />
      </div>
      {(query.isError || mutation.isError) && (
        <p role="alert">{localize('com_ui_usage_email_setting_error')}</p>
      )}
      {query.isError && (
        <Button variant="outline" onClick={() => query.refetch()}>
          {localize('com_ui_retry')}
        </Button>
      )}
      {(query.isInitialLoading || mutation.isLoading) && (
        <p role="status">{localize('com_ui_loading')}</p>
      )}
      {saved && !mutation.isLoading && (
        <p role="status">{localize('com_ui_preferences_updated')}</p>
      )}
    </div>
  );
}
