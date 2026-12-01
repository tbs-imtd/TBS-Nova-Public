import type { TFile } from 'librechat-data-provider';
import { useGetFiles } from '~/data-provider';
import { columns } from './PanelColumns';
import DataTable from './PanelTable';

export default function FilesPanel() {
  const { data: files = [] } = useGetFiles<TFile[]>();

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden px-3 pb-3 pt-2">
      <DataTable columns={columns} data={files} />
    </div>
  );
}
