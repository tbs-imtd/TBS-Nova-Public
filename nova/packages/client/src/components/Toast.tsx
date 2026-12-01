import { JSX } from 'react/jsx-runtime';
import * as RadixToast from '@radix-ui/react-toast';
import { NotificationSeverity } from '~/common';
import { useToast } from '~/hooks';

export function Toast(): JSX.Element {
  const { toast, onOpenChange } = useToast();
  const severityClassName = {
    // Colors are tuned for contrast and readability (especially on light backgrounds).
    [NotificationSeverity.INFO]: 'border-gc-navy bg-gc-navy text-white',
    [NotificationSeverity.SUCCESS]: 'border-gc-navy bg-gc-navy text-white',
    [NotificationSeverity.WARNING]: 'border-[#b45309] bg-[#f59e0b] text-black',
    [NotificationSeverity.ERROR]: 'border-[#E02F1F] bg-[#E02F1F] text-white',
  };

  return (
    <RadixToast.Root
      open={toast.open}
      onOpenChange={onOpenChange}
      duration={toast.duration}
      className="toast-root"
      style={{
        height: '74px',
        marginBottom: '0px',
      }}
    >
      <div className="w-full p-1 text-center md:w-auto md:text-justify">
        <div
          className={`alert-root pointer-events-auto inline-flex flex-row gap-2 rounded-md border px-4 py-3 text-sm font-semibold shadow-lg md:text-base ${
            severityClassName[toast.severity]
          }`}
        >
          {toast.showIcon && (
            <div className="mt-1 flex-shrink-0 flex-grow-0">
              <svg
                stroke="currentColor"
                fill="none"
                strokeWidth="2"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="icon-sm"
                height="1em"
                width="1em"
                xmlns="http://www.w3.org/2000/svg"
              >
                <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
          )}
          <RadixToast.Description className="flex-1 justify-center gap-2">
            <div className="whitespace-pre-wrap text-left">{toast.message}</div>
          </RadixToast.Description>
          {toast.action && (
            <RadixToast.Action asChild altText={toast.action.label}>
              <button
                type="button"
                className="rounded border border-current px-2 py-1 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                onClick={toast.action.onClick}
              >
                {toast.action.label}
              </button>
            </RadixToast.Action>
          )}
        </div>
      </div>
    </RadixToast.Root>
  );
}
