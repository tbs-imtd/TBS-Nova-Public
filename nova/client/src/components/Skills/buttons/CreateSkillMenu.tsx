import { useCallback, useMemo, useState } from 'react';
import { Plus, PenLine, Upload } from 'lucide-react';
import { Dropdown } from '@librechat/client';
import type { Option } from '~/common';
import { SKILLS_LIBRARY_ANCHORS } from '~/components/Tour/registry/skillsLibrary';
import { CreateSkillDialog, UploadSkillDialog } from '../dialogs';
import { useLocalize } from '~/hooks';

const WRITE = 'write';
const UPLOAD_SKILL = 'upload';

export default function CreateSkillMenu() {
  const localize = useLocalize();
  const [writeOpen, setWriteOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const options = useMemo<Option[]>(
    () => [
      {
        value: WRITE,
        label: localize('com_ui_skill_write_instructions'),
        icon: <PenLine className="size-4 text-text-primary" />,
      },
      {
        value: UPLOAD_SKILL,
        label: localize('com_ui_skill_upload'),
        icon: <Upload className="size-4 text-text-primary" />,
      },
    ],
    [localize],
  );

  const handleSelect = useCallback((value: string) => {
    if (value === WRITE) {
      setWriteOpen(true);
    } else if (value === UPLOAD_SKILL) {
      setUploadOpen(true);
    }
  }, []);

  return (
    <>
      <span data-tour-anchor={SKILLS_LIBRARY_ANCHORS.create} className="shrink-0">
        <Dropdown
          value=""
          onChange={handleSelect}
          options={options}
          className="shrink-0 rounded-lg border-border-medium bg-surface-primary p-0 shadow-[0_2px_6px_rgba(0,0,0,0.08)] transition-all hover:-translate-y-px hover:border-border-heavy hover:bg-surface-primary hover:shadow-md [&>button]:size-9 [&>div]:justify-center"
          icon={<Plus className="size-5" />}
          ariaLabel={localize('com_ui_create_skill')}
          iconOnly
        />
      </span>
      <CreateSkillDialog isOpen={writeOpen} setIsOpen={setWriteOpen} />
      <UploadSkillDialog isOpen={uploadOpen} setIsOpen={setUploadOpen} />
    </>
  );
}
