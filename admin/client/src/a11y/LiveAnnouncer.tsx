import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import type { AnnounceOptions } from '~/common';
import AnnouncerContext from '~/Providers/AnnouncerContext';
import { useLocalize } from '~/hooks';
import Announcer from './Announcer';

interface LiveAnnouncerProps {
  children: React.ReactNode;
}

const LiveAnnouncer: React.FC<LiveAnnouncerProps> = ({ children }) => {
  const [statusMessage, setStatusMessage] = useState('');
  const [logMessage, setLogMessage] = useState('');
  const [assertiveMessage, setAssertiveMessage] = useState('');

  const statusTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const assertiveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const localize = useLocalize();

  const events: Record<string, string | undefined> = useMemo(
    () => ({
      start: localize('com_a11y_start'),
      end: localize('com_a11y_end'),
      composing: localize('com_a11y_ai_composing'),
      summarize_started: localize('com_a11y_summarize_started'),
      summarize_completed: localize('com_a11y_summarize_completed'),
      summarize_failed: localize('com_a11y_summarize_failed'),
    }),
    [localize],
  );

  const announceStatus = useCallback((message: string) => {
    if (statusTimeoutRef.current) {
      clearTimeout(statusTimeoutRef.current);
    }

    setStatusMessage(message);

    statusTimeoutRef.current = setTimeout(() => {
      setStatusMessage('');
    }, 1000);
  }, []);

  const announceLog = useCallback((message: string) => {
    setLogMessage(message);
  }, []);

  const resolveMessage = useCallback(
    (message: string) => (events[message] ?? message).replace(/[*`_]/g, ''),
    [events],
  );

  const announcePolite = useCallback(
    ({ message, isStatus = false }: AnnounceOptions) => {
      const finalMessage = resolveMessage(message);

      if (isStatus) {
        announceStatus(finalMessage);
      } else {
        announceLog(finalMessage);
      }
    },
    [announceStatus, announceLog, resolveMessage],
  );

  const announceAssertive = useCallback(
    ({ message }: AnnounceOptions) => {
      if (assertiveTimeoutRef.current) {
        clearTimeout(assertiveTimeoutRef.current);
      }

      setAssertiveMessage(resolveMessage(message));
      assertiveTimeoutRef.current = setTimeout(() => {
        setAssertiveMessage('');
      }, 1000);
    },
    [resolveMessage],
  );

  const contextValue = useMemo(
    () => ({
      announcePolite,
      announceAssertive,
    }),
    [announcePolite, announceAssertive],
  );

  useEffect(() => {
    return () => {
      if (statusTimeoutRef.current) {
        clearTimeout(statusTimeoutRef.current);
      }
      if (assertiveTimeoutRef.current) {
        clearTimeout(assertiveTimeoutRef.current);
      }
    };
  }, []);

  return (
    <AnnouncerContext.Provider value={contextValue}>
      {children}
      <Announcer
        statusMessage={statusMessage}
        logMessage={logMessage}
        assertiveMessage={assertiveMessage}
      />
    </AnnouncerContext.Provider>
  );
};

export default LiveAnnouncer;
