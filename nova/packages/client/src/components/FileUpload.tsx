import React, { forwardRef } from 'react';
import { useLocalize } from '~/hooks';

type FileUploadProps = {
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
  handleFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

const FileUpload = forwardRef<HTMLInputElement, FileUploadProps>(
  ({ children, handleFileChange }, ref) => {
    const localize = useLocalize();

    return (
      <>
        {children}
        {/* Hidden file input triggered programmatically; aria-label for screen reader discoverability */}
        <input
          ref={ref}
          multiple
          type="file"
          style={{ display: 'none' }}
          aria-label={localize('com_ui_upload_files')}
          onChange={handleFileChange}
        />
      </>
    );
  },
);

FileUpload.displayName = 'FileUpload';

export default FileUpload;
