import { useLocalize } from '~/hooks';
import TermsAndConditionsModal from './TermsAndConditionsModal';

export default function DataHandlingNoticeModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const localize = useLocalize();
  const title = localize('com_ui_data_handling_notice_title');

  return (
    <TermsAndConditionsModal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      ariaLabel={title}
      modalContent={localize('com_ui_data_handling_notice_content')}
      isTermsAcceptance={false}
    />
  );
}
