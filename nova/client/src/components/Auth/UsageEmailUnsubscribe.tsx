import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@librechat/client';
import { QueryKeys, dataService, usageEmailUnsubscribeSchema } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

export default function UsageEmailUnsubscribe() {
  const localize = useLocalize();
  const client = useQueryClient();
  const [token] = useState(() => window.location.hash.slice(1));
  const [status, setStatus] = useState<'pending' | 'success' | 'error'>('pending');
  const started = useRef(false);
  const unsubscribe = useCallback(async () => {
    setStatus('pending');
    if (!usageEmailUnsubscribeSchema.safeParse({ token }).success) {
      setStatus('error');
      return;
    }
    try {
      await dataService.unsubscribeUsageEmail(token);
      // The link's recipient may differ from the signed-in user; refetch their own setting.
      await client.invalidateQueries([QueryKeys.usageEmailPreference]);
      setStatus('success');
    } catch {
      setStatus('error');
    }
  }, [client, token]);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Keep the capability out of subsequent browser history and copied URLs.
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
    void unsubscribe();
  }, [unsubscribe]);
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-primary p-6 text-text-primary">
      <section
        aria-labelledby="unsubscribe-heading"
        className="w-full max-w-lg space-y-5 rounded-xl border border-border-light p-6"
      >
        <h1 id="unsubscribe-heading" className="text-2xl font-semibold">
          {localize('com_ui_usage_email_unsubscribe_title')}
        </h1>
        {status === 'pending' && (
          <p role="status">{localize('com_ui_usage_email_unsubscribe_pending')}</p>
        )}
        {status === 'success' && (
          <p role="status">{localize('com_ui_usage_email_unsubscribe_success')}</p>
        )}
        {status === 'error' && (
          <>
            <p role="alert">{localize('com_ui_usage_email_unsubscribe_error')}</p>
            <Button onClick={() => void unsubscribe()}>{localize('com_ui_retry')}</Button>
          </>
        )}
        <Link
          to="/c/new"
          className="inline-block rounded text-gc-navy underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 dark:text-gc-navy-light"
        >
          {localize('com_ui_usage_email_open_nova')}
        </Link>
      </section>
    </main>
  );
}
