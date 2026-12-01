import { Headset, MessageCircle } from 'lucide-react';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';

const SUPPORT_PLACEHOLDERS = {
  teams: '{{SUPPORT_TEAMS_CHANNEL}}',
};

function ContactDescription({
  description,
  teamsUrl,
}: {
  description: string;
  teamsUrl?: string;
}) {
  const localize = useLocalize();
  const parts = description.split(SUPPORT_PLACEHOLDERS.teams);

  if (parts.length <= 1) {
    return <>{description}</>;
  }

  return (
    <>
      {parts.map((part, index) => (
        <span key={`part-${index}`}>
          {part}
          {index < parts.length - 1 && (
            <a
              href={teamsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-gc-navy underline-offset-2 hover:underline dark:text-gc-navy-light"
            >
              {localize('com_ui_support_teams_channel_label')}
            </a>
          )}
        </span>
      ))}
    </>
  );
}

export default function FAQContactBanner({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const teamsUrl = startupConfig?.supportTeamsChannelURL;
  const serviceDeskUrl = startupConfig?.tbsServiceDeskURL;

  return (
    <section className="mt-6 rounded-xl border border-border-light bg-surface-secondary p-5">
      <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
      <p className="mt-1 text-xs text-text-secondary">
        <ContactDescription description={description} teamsUrl={teamsUrl} />
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <a
          href={teamsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg border border-border-light bg-surface-primary px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:border-border-medium hover:bg-surface-hover"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          <span>{localize('com_ui_support_teams_channel_label')}</span>
        </a>
        <a
          href={serviceDeskUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg border border-border-light bg-surface-primary px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:border-border-medium hover:bg-surface-hover"
        >
          <Headset className="h-4 w-4" aria-hidden="true" />
          <span>{localize('com_ui_faq_service_desk')}</span>
        </a>
      </div>
    </section>
  );
}
