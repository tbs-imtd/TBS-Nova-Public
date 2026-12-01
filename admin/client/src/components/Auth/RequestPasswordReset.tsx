import { useForm } from 'react-hook-form';
import { useState, ReactNode } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useRequestPasswordResetMutation } from 'librechat-data-provider/react-query';
import { loginPage } from 'librechat-data-provider';
import type { TRequestPasswordReset, TRequestPasswordResetResponse } from 'librechat-data-provider';
import type { TLoginLayoutContext } from '~/common';
import type { FC } from 'react';
import { useLocalize } from '~/hooks';

const BodyTextWrapper: FC<{ children: ReactNode }> = ({ children }) => {
  return (
    <div
      className="relative mt-6 rounded-lg border border-gc-navy/20 bg-gc-navy/5 px-6 py-4 text-gc-navy shadow-sm transition-all dark:border-gc-navy-light/20 dark:bg-gc-navy-light/10 dark:text-gray-100"
      role="alert"
    >
      {children}
    </div>
  );
};

const ResetPasswordBodyText = () => {
  const localize = useLocalize();
  return (
    <div className="flex flex-col space-y-4">
      <p>{localize('com_auth_reset_password_if_email_exists')}</p>
      <a
        className="inline-flex rounded-md text-sm font-medium text-gc-navy transition-colors hover:text-gc-navy-dark focus:outline-none focus:ring-2 focus:ring-gc-navy-light focus:ring-offset-2 dark:text-gc-navy-light dark:hover:text-white"
        href={loginPage()}
      >
        {localize('com_auth_back_to_login')}
      </a>
    </div>
  );
};

function RequestPasswordReset() {
  const localize = useLocalize();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TRequestPasswordReset>();
  const [bodyText, setBodyText] = useState<ReactNode | undefined>(undefined);
  const { startupConfig, setHeaderText } = useOutletContext<TLoginLayoutContext>();

  const requestPasswordReset = useRequestPasswordResetMutation();
  const { isLoading } = requestPasswordReset;

  const onSubmit = (data: TRequestPasswordReset) => {
    requestPasswordReset.mutate(data, {
      onSuccess: (data: TRequestPasswordResetResponse) => {
        if (data.link && !startupConfig?.emailEnabled) {
          setHeaderText('com_auth_reset_password');
          setBodyText(
            <span>
              {localize('com_auth_click')}{' '}
              <a
                className="font-medium text-gc-navy hover:underline dark:text-gc-navy-light"
                href={data.link}
              >
                {localize('com_auth_here')}
              </a>{' '}
              {localize('com_auth_to_reset_your_password')}
            </span>,
          );
        } else {
          setHeaderText('com_auth_reset_password_link_sent');
          setBodyText(<ResetPasswordBodyText />);
        }
      },
      onError: () => {
        setHeaderText('com_auth_reset_password_link_sent');
        setBodyText(<ResetPasswordBodyText />);
      },
    });
  };

  if (bodyText) {
    return <BodyTextWrapper>{bodyText}</BodyTextWrapper>;
  }

  return (
    <form
      className="mt-8 space-y-6"
      aria-label={localize('com_auth_password_reset_form')}
      method="POST"
      onSubmit={handleSubmit(onSubmit)}
    >
      <div className="space-y-2">
        <div className="relative">
          <input
            type="email"
            id="email"
            autoComplete="off"
            aria-label={localize('com_auth_email')}
            {...register('email', {
              required: localize('com_auth_email_required'),
              minLength: {
                value: 3,
                message: localize('com_auth_email_min_length'),
              },
              maxLength: {
                value: 120,
                message: localize('com_auth_email_max_length'),
              },
              pattern: {
                value: /\S+@\S+\.\S+/,
                message: localize('com_auth_email_pattern'),
              },
            })}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className="peer w-full rounded-lg border border-gray-300 bg-transparent px-4 py-3 text-base text-gray-900 placeholder-transparent transition-all focus:border-gc-navy-light focus:outline-none focus:ring-2 focus:ring-gc-navy-light/20 dark:border-gray-700 dark:text-white dark:focus:border-gc-navy-light"
            placeholder="email@example.com"
          />
          <label
            htmlFor="email"
            className="absolute -top-2 left-2 z-10 bg-white px-2 text-sm text-gray-600 transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-base peer-placeholder-shown:text-gray-500 peer-focus:-top-2 peer-focus:text-sm peer-focus:text-gc-navy dark:bg-gray-900 dark:text-gray-400 dark:peer-focus:text-gc-navy-light"
          >
            {localize('com_auth_email_address')}
          </label>
        </div>
        {errors.email?.message && typeof errors.email.message === 'string' && (
          <span
            id="email-error"
            role="alert"
            className="mt-1 block text-sm text-red-600 dark:text-red-400"
          >
            {errors.email.message}
          </span>
        )}
      </div>
      <div className="space-y-4">
        <button
          aria-label={localize('com_auth_continue_password_reset')}
          type="submit"
          disabled={!!errors.email || isLoading}
          className="w-full rounded-2xl bg-gc-navy px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-gc-navy-dark focus:outline-none focus:ring-2 focus:ring-gc-navy-light focus:ring-offset-2 disabled:opacity-50 disabled:hover:bg-gc-navy-dark dark:bg-gc-navy-light dark:hover:bg-gc-navy-dark"
        >
          {localize('com_auth_continue')}
        </button>
        <a
          href={loginPage()}
          className="block rounded-md py-1 text-center text-sm font-medium text-gc-navy transition-colors hover:text-gc-navy-dark focus:outline-none focus:ring-2 focus:ring-gc-navy-light focus:ring-offset-2 dark:text-gc-navy-light dark:hover:text-white"
        >
          {localize('com_auth_back_to_login')}
        </a>
      </div>
    </form>
  );
}

export default RequestPasswordReset;
