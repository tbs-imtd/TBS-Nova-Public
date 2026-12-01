import type { Dispatch, RefObject, SetStateAction } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import { useLocalize } from '~/hooks';
import BookmarkPanel from './BookmarkPanel';

type BookmarkManageDialogProps = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  triggerRef?: RefObject<HTMLButtonElement>;
};

export default function BookmarkManageDialog({
  open,
  setOpen,
  triggerRef,
}: BookmarkManageDialogProps) {
  const localize = useLocalize();

  return (
    <OGDialog open={open} onOpenChange={setOpen} triggerRef={triggerRef}>
      <OGDialogTemplate
        title={localize('com_ui_bookmarks_manage')}
        showCloseButton={true}
        showCancelButton={false}
        className="w-11/12 md:max-w-2xl"
        mainClassName="pt-1"
        footerClassName="hidden"
        main={<BookmarkPanel />}
      />
    </OGDialog>
  );
}
