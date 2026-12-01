// client/src/a11y/Announcer.tsx
import React from 'react';

interface AnnouncerProps {
  statusMessage: string;
  logMessage: string;
  assertiveMessage: string;
}

const Announcer: React.FC<AnnouncerProps> = ({ statusMessage, logMessage, assertiveMessage }) => {
  return (
    <div className="sr-only">
      <div aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {logMessage}
      </div>
      <div aria-live="assertive" aria-atomic="true">
        {assertiveMessage}
      </div>
    </div>
  );
};

export default Announcer;
