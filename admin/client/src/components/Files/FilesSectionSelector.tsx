import React from 'react';
import { Button } from '@librechat/client';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocalize } from '~/hooks';

export default function FilesSectionSelector() {
  const navigate = useNavigate();
  const location = useLocation();
  const localize = useLocalize();
  let selectedPage = '/vector-stores';

  if (location.pathname.includes('vector-stores')) {
    selectedPage = '/vector-stores';
  }
  if (location.pathname.includes('files')) {
    selectedPage = '/files';
  }

  const selectedButtonClasses =
    'bg-gc-navy text-white border-gc-navy hover:bg-gc-navy-dark dark:bg-gc-navy-light dark:border-gc-navy-light dark:hover:bg-gc-navy';
  const unselectedButtonClasses =
    'bg-surface-secondary text-text-primary border-border-light hover:bg-surface-hover';

  return (
    <div className="flex h-12 w-52 flex-row justify-center rounded border border-border-light bg-surface-primary p-1">
      <div className="flex w-2/3 items-center pr-1">
        <Button
          className={`w-full rounded rounded-lg border ${selectedPage === '/vector-stores' ? selectedButtonClasses : unselectedButtonClasses}`}
          onClick={() => {
            selectedPage = '/vector-stores';
            navigate('/d/vector-stores');
          }}
        >
          {localize('com_ui_vector_stores')}
        </Button>
      </div>
      <div className="flex w-1/3 items-center">
        <Button
          className={`w-full rounded rounded-lg border ${selectedPage === '/files' ? selectedButtonClasses : unselectedButtonClasses}`}
          onClick={() => {
            selectedPage = '/files';
            navigate('/d/files');
          }}
        >
          {localize('com_ui_files')}
        </Button>
      </div>
    </div>
  );
}
