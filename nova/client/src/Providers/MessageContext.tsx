import { createContext, useContext } from 'react';
import type {
  SourceAnalysisEvidence,
  SourceAnalysisSource,
} from '~/components/Chat/Messages/Content/SourceAnalysisCitation';

type MessageContext = {
  messageId: string;
  nextType?: string;
  partIndex?: number;
  isExpanded: boolean;
  conversationId?: string | null;
  /** Submission state for cursor display - only true for latest message when submitting */
  isSubmitting?: boolean;
  /** Whether this is the latest message in the conversation */
  isLatestMessage?: boolean;
  /** Message-level default for expandable tool-call content rows. */
  toolCallsExpanded?: boolean;
  /** Incremented whenever a bulk expand/collapse action is triggered. */
  toolCallsExpandVersion?: number;
  /** Whether tool-call rows are currently hidden for this message block. */
  toolCallsHidden?: boolean;
  /** Source-restricted citation data for Protected B Source Analysis messages. */
  sourceAnalysisCitationsEnabled?: boolean;
  sourceAnalysisEvidence?: SourceAnalysisEvidence[];
  sourceAnalysisSources?: SourceAnalysisSource[];
};

export const MessageContext = createContext<MessageContext>({} as MessageContext);
export const useMessageContext = () => useContext(MessageContext);
