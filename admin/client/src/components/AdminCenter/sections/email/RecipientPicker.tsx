import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  ADMIN_EMAIL_MAX_SELECTED_USERS,
  ADMIN_EMAIL_USER_SEARCH_MIN_LENGTH,
} from 'librechat-data-provider';
import type { TAdminEmailUserOption } from 'librechat-data-provider';
import { SearchPicker } from '~/components/Sharing/PeoplePicker/SearchPicker';
import { errorTextClassName, focusRingClassName, formatCount, getUserLabel } from './utils';
import { useSearchAdminEmailUsersQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type UserSearchOption = TAdminEmailUserOption & { key: string; value: string };

export type RecipientPickerHandle = { focus: () => void };

type RecipientPickerProps = {
  selectedUsers: TAdminEmailUserOption[];
  onChange: (users: TAdminEmailUserOption[]) => void;
  /** Ids of messages (help, validation error) that describe the search field. */
  describedBy?: string;
  invalid?: boolean;
  maxSelected?: number;
};

const RecipientPicker = forwardRef<RecipientPickerHandle, RecipientPickerProps>(
  function RecipientPicker(
    {
      selectedUsers,
      onChange,
      describedBy,
      invalid = false,
      maxSelected = ADMIN_EMAIL_MAX_SELECTED_USERS,
    },
    ref,
  ) {
    const localize = useLocalize();
    const [query, setQuery] = useState('');
    const searchRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLUListElement>(null);
    const pendingFocusIndex = useRef<number | null>(null);
    const searchQuery = useSearchAdminEmailUsersQuery(query);
    const atCapacity = selectedUsers.length >= maxSelected;
    const counterId = 'admin-email-recipient-counter';
    const searchErrorId = 'admin-email-user-search-error';

    const options = useMemo<UserSearchOption[]>(() => {
      const selectedIds = new Set(selectedUsers.map((user) => user.id));
      return (searchQuery.data?.users ?? []).reduce<UserSearchOption[]>((result, user) => {
        if (!selectedIds.has(user.id)) {
          result.push({ ...user, key: user.id, value: user.id });
        }
        return result;
      }, []);
    }, [searchQuery.data, selectedUsers]);

    const getSearchInput = () => searchRef.current?.querySelector('input') ?? null;

    useImperativeHandle(ref, () => ({ focus: () => getSearchInput()?.focus() }), []);

    /*
     * SearchPicker does not forward input attributes, so the counter, help and validation
     * messages are associated with its combobox input here.
     */
    useEffect(() => {
      const input = getSearchInput();
      if (!input) {
        return;
      }
      input.setAttribute(
        'aria-describedby',
        cn(counterId, describedBy, searchQuery.isError && searchErrorId),
      );
      if (invalid) {
        input.setAttribute('aria-invalid', 'true');
      } else {
        input.removeAttribute('aria-invalid');
      }
    }, [describedBy, invalid, searchQuery.isError]);

    useEffect(() => {
      const index = pendingFocusIndex.current;
      if (index == null) {
        return;
      }
      pendingFocusIndex.current = null;
      const removeButtons = listRef.current?.querySelectorAll('button');
      const nextButton = removeButtons?.[Math.min(index, removeButtons.length - 1)];
      (nextButton ?? getSearchInput())?.focus();
    }, [selectedUsers]);

    const handlePick = ({ id, name, username, email }: UserSearchOption) => {
      if (atCapacity) {
        return;
      }
      onChange([...selectedUsers, { id, name, username, email }]);
    };

    const handleRemove = (index: number) => {
      pendingFocusIndex.current = index;
      onChange(selectedUsers.filter((_user, userIndex) => userIndex !== index));
    };

    return (
      <div className="space-y-3">
        <div ref={searchRef} className="text-sm">
          <SearchPicker<UserSearchOption>
            options={options}
            query={query}
            onQueryChange={setQuery}
            onPick={handlePick}
            label={localize('com_ui_admin_emails_user_search')}
            placeholder={localize('com_ui_admin_emails_user_search_placeholder')}
            isLoading={searchQuery.isFetching && !searchQuery.data}
            minQueryLengthForNoResults={
              searchQuery.isSuccess ? ADMIN_EMAIL_USER_SEARCH_MIN_LENGTH : Infinity
            }
            renderOptions={(option) => (
              <div className="flex min-h-11 flex-col justify-center py-2">
                <span className="font-medium text-text-primary">{getUserLabel(option)}</span>
                <span className="text-xs text-text-secondary">{option.email}</span>
              </div>
            )}
          />
        </div>
        {searchQuery.isError && (
          <p id={searchErrorId} role="alert" className={errorTextClassName}>
            {localize('com_ui_admin_emails_user_search_error')}
          </p>
        )}
        <p id={counterId} className="text-xs text-text-secondary">
          {localize('com_ui_admin_emails_selected_count', {
            count: selectedUsers.length,
            max: formatCount(maxSelected),
          })}
        </p>
        <p role="status" className="text-sm font-medium text-text-primary">
          {atCapacity
            ? localize('com_ui_admin_emails_selected_limit', { max: formatCount(maxSelected) })
            : ''}
        </p>
        {selectedUsers.length > 0 && (
          <ul
            ref={listRef}
            aria-label={localize('com_ui_admin_emails_selected_users')}
            className="max-h-64 divide-y divide-border-light overflow-y-auto rounded-lg border border-border-light bg-surface-primary"
          >
            {selectedUsers.map((user, index) => {
              const label = getUserLabel(user);
              return (
                <li
                  key={user.id}
                  className="flex items-center justify-between gap-3 py-1 pl-3 pr-1"
                >
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium text-text-primary">{label}</span>
                    {label !== user.email && (
                      <span className="block truncate text-xs text-text-secondary">
                        {user.email}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemove(index)}
                    aria-label={localize('com_ui_admin_emails_remove_user', { name: label })}
                    className={cn(
                      'flex size-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                      focusRingClassName,
                    )}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  },
);

export default RecipientPicker;
