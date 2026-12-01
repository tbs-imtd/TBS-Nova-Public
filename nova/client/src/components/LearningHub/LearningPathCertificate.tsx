import { ArrowLeft, Printer } from 'lucide-react';
import { useRecoilValue } from 'recoil';
import type { LearningPath } from '~/content/learning';
import { useLocalize } from '~/hooks';
import store from '~/store';

const NOVA_RED = '#EB2D37';

/**
 * Print-optimized completion certificate for a finished learning path. The
 * inline print rules isolate the certificate so "Print or save as PDF"
 * produces a clean single page without the app chrome.
 */
export default function LearningPathCertificate({
  path,
  contentVersion,
  learnerName,
  completedAt,
  onBack,
}: {
  path: LearningPath;
  contentVersion: string | null;
  learnerName: string;
  completedAt: string | null;
  onBack: () => void;
}) {
  const localize = useLocalize();
  const langcode = useRecoilValue(store.lang);
  const completionDate =
    completedAt == null
      ? null
      : new Intl.DateTimeFormat(langcode, { dateStyle: 'long' }).format(new Date(completedAt));

  return (
    <div className="mx-auto w-full max-w-3xl pb-10">
      <style>{`@media print {
        body * { visibility: hidden; }
        #learning-certificate, #learning-certificate * { visibility: visible; }
        #learning-certificate { position: absolute; inset: 0; margin: 0; border-width: 2px; }
      }`}</style>

      <div className="mb-5 flex items-center justify-between print:hidden">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {path.title}
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg bg-surface-submit px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          {localize('com_ui_learning_print_certificate')}
        </button>
      </div>

      <article
        id="learning-certificate"
        className="rounded-2xl border-4 border-double border-gc-navy bg-white px-8 py-12 text-center text-gray-900 dark:border-gc-navy-light"
      >
        <svg viewBox="0 0 50 50" className="mx-auto h-14 w-14" aria-hidden="true">
          <path d="M25 5 L30 20 L45 25 L30 30 L25 45 L20 30 L5 25 L20 20 Z" fill={NOVA_RED} />
        </svg>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.24em] text-gray-500">
          {localize('com_ui_learning_certificate_issuer')}
        </p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">
          {localize('com_ui_learning_certificate_title')}
        </h2>
        <p className="mt-8 text-sm text-gray-500">
          {localize('com_ui_learning_certificate_awarded_to')}
        </p>
        <p className="mt-2 text-2xl font-semibold">{learnerName}</p>
        <p className="mt-6 text-sm text-gray-500">
          {localize('com_ui_learning_certificate_for_completing')}
        </p>
        <p className="mt-2 text-xl font-semibold" style={{ color: NOVA_RED }}>
          {path.title}
        </p>
        <div className="mx-auto mt-10 max-w-md border-t border-gray-200 pt-4 text-xs text-gray-500">
          {completionDate != null ? (
            <p>{localize('com_ui_learning_certificate_completed_on', { date: completionDate })}</p>
          ) : null}
          {contentVersion != null ? (
            <p className="mt-1">
              {localize('com_ui_learning_certificate_content_version', {
                version: contentVersion,
              })}
            </p>
          ) : null}
        </div>
      </article>
    </div>
  );
}
