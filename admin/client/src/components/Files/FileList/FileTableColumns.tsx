/* eslint-disable react-hooks/rules-of-hooks */
import { PlusIcon } from 'lucide-react';
import { Button, Checkbox, DotsIcon, FileIcon } from '@librechat/client';
import type { ColumnDef } from '@tanstack/react-table';
import type { TFile } from 'librechat-data-provider';
import { formatDate, getFileType } from '~/utils';
import { useLocalize } from '~/hooks';

export const fileTableColumns: ColumnDef<TFile>[] = [
  {
    id: 'select',
    header: ({ table }) => {
      const localize = useLocalize();

      return (
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && 'indeterminate')
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label={localize('com_ui_select_all')}
          className="flex"
        />
      );
    },
    cell: ({ row }) => {
      const localize = useLocalize();

      return (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label={localize('com_ui_select_row')}
          className="flex"
        />
      );
    },
    enableSorting: false,
    enableHiding: false,
  },
  {
    meta: {
      size: '50px',
    },
    accessorKey: 'icon',
    header: () => {
      const localize = useLocalize();
      return localize('com_ui_icon');
    },
    cell: ({ row }) => {
      const file = row.original;
      return <FileIcon file={file} fileType={getFileType(file.type)} />;
    },
  },
  {
    meta: {
      size: '150px',
    },
    accessorKey: 'filename',
    header: () => {
      const localize = useLocalize();
      return <>{localize('com_ui_name')}</>;
    },
    cell: ({ row }) => {
      const file = row.original;
      return <span className="self-center truncate">{file.filename}</span>;
    },
  },
  {
    accessorKey: 'vectorStores',
    header: () => {
      const localize = useLocalize();
      return localize('com_ui_vector_stores');
    },
    cell: ({ row }) => {
      const localize = useLocalize();
      const attachedVectorStores = row.original.vectorsAttached ?? [];
      return (
        <>
          {attachedVectorStores.map((vectorStore, index) => {
            if (index === 4) {
              return (
                <span
                  key={index}
                  className="ml-2 mt-2 flex w-fit flex-row items-center rounded-full bg-surface-secondary px-2 text-text-secondary"
                >
                  <PlusIcon className="h-3 w-3" />
                  &nbsp;
                  {localize('com_ui_more_items', { 0: attachedVectorStores.length - index })}
                </span>
              );
            }
            if (index > 4) {
              return null;
            }
            return (
              <span key={index} className="ml-2 mt-2 rounded-full bg-[#f2f8ec] px-2 text-[#91c561]">
                {vectorStore.name}
              </span>
            );
          })}
        </>
      );
    },
  },
  {
    accessorKey: 'updatedAt',
    header: () => {
      const localize = useLocalize();
      return localize('com_ui_modified');
    },
    cell: ({ row }) =>
      row.original.updatedAt != null ? formatDate(String(row.original.updatedAt)) : '',
  },
  {
    accessorKey: 'actions',
    header: () => {
      const localize = useLocalize();
      return localize('com_assistants_actions');
    },
    cell: () => {
      const localize = useLocalize();

      return (
        <>
          <Button
            aria-label={localize('com_assistants_actions')}
            className="w-min content-center bg-transparent text-text-secondary hover:bg-surface-hover"
          >
            <DotsIcon className="text-grey-100 m-0 size-5 p-0" />
          </Button>
        </>
      );
    },
  },
];
