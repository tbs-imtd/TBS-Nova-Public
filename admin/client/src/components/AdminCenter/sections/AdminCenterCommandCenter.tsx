import { Label, Switch } from '@librechat/client';
import {
  useAdminUpdateCommandCenterMutation,
  useGetAdminCommandCenterQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';

export default function AdminCenterCommandCenter() {
  const localize = useLocalize();
  const settings = useGetAdminCommandCenterQuery();
  const update = useAdminUpdateCommandCenterMutation();
  const error = settings.isError || update.isError;
  let statusMessage = '';
  if (settings.isLoading) {
    statusMessage = localize('com_ui_loading');
  } else if (update.isLoading) {
    statusMessage = localize('com_ui_admin_command_center_saving');
  } else if (update.isSuccess) {
    statusMessage = localize('com_ui_admin_command_center_saved');
  }

  return (
    <section aria-labelledby="command-center-heading" className="space-y-6">
      <h1 id="command-center-heading" className="text-2xl font-semibold text-text-primary">
        {localize('com_ui_admin_command_center')}
      </h1>
      <div className="flex items-center justify-between gap-6 rounded-xl border border-border-light bg-surface-primary p-5">
        <div className="space-y-2">
          <Label
            id="command-center-toggle-label"
            htmlFor="command-center-enabled"
            className="text-base font-medium text-text-primary"
          >
            {localize('com_ui_admin_command_center_enabled')}
          </Label>
          <p id="command-center-description" className="text-sm text-text-secondary">
            {localize('com_ui_admin_command_center_description')}
          </p>
        </div>
        <Switch
          id="command-center-enabled"
          aria-labelledby="command-center-toggle-label"
          aria-describedby="command-center-description"
          checked={settings.data?.enabled === true}
          disabled={!settings.data || settings.isError || update.isLoading}
          onCheckedChange={(enabled) => update.mutate({ enabled })}
        />
      </div>
      <p role="status" className="text-sm text-text-secondary">
        {statusMessage}
      </p>
      {error && (
        <p role="alert" className="text-sm text-text-primary">
          {localize('com_ui_admin_command_center_error')}
        </p>
      )}
    </section>
  );
}
