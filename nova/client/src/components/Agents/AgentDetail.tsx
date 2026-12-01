import React, { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link, Pin, PinOff } from 'lucide-react';
import { OGDialog, OGDialogContent, Button, useToastContext } from '@librechat/client';
import type t from 'librechat-data-provider';
import { useLocalize, useFavorites } from '~/hooks';
import { renderAgentAvatar } from '~/utils';
import { getAgentChatUrl, launchAgentChat } from './agentChat';

interface SupportContact {
  name?: string;
  email?: string;
}

interface AgentWithSupport extends t.Agent {
  support_contact?: SupportContact;
}
interface AgentDetailProps {
  agent: AgentWithSupport; // The agent data to display
  isOpen: boolean; // Whether the detail dialog is open
  onClose: () => void; // Callback when dialog is closed
}

/**
 * Dialog for displaying agent details
 */
const AgentDetail: React.FC<AgentDetailProps> = ({ agent, isOpen, onClose }) => {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { showToast } = useToastContext();
  const dialogRef = useRef<HTMLDivElement>(null);
  const { isFavoriteAgent, toggleFavoriteAgent } = useFavorites();
  const isFavorite = isFavoriteAgent(agent?.id);

  const handleFavoriteClick = () => {
    if (agent) {
      toggleFavoriteAgent(agent.id);
    }
  };

  /**
   * Navigate to chat with the selected agent
   */
  const handleStartChat = () => {
    if (agent) {
      launchAgentChat({
        agent,
        navigate,
      });
    }
  };

  /**
   * Copy the agent's shareable link to clipboard
   */
  const handleCopyLink = () => {
    navigator.clipboard
      .writeText(getAgentChatUrl(agent.id))
      .then(() => {
        showToast({
          message: localize('com_agents_link_copied'),
        });
      })
      .catch(() => {
        showToast({
          message: localize('com_agents_link_copy_failed'),
        });
      });
  };

  /**
   * Format contact information with mailto links when appropriate
   */
  const formatContact = () => {
    if (!agent?.support_contact) return null;

    const { name, email } = agent.support_contact;

    if (name && email) {
      return (
        <a href={`mailto:${email}`} className="text-primary hover:underline">
          {name}
        </a>
      );
    }

    if (email) {
      return (
        <a href={`mailto:${email}`} className="text-primary hover:underline">
          {email}
        </a>
      );
    }

    if (name) {
      return <span>{name}</span>;
    }

    return null;
  };

  return (
    <OGDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <OGDialogContent ref={dialogRef} className="max-h-[90vh] w-11/12 max-w-lg overflow-y-auto">
        {/* Agent avatar */}
        <div className="mt-6 flex justify-center">{renderAgentAvatar(agent, { size: 'xl' })}</div>

        {/* Agent name */}
        <div className="mt-3 text-center">
          <h2 className="text-2xl font-bold text-text-primary">
            {agent?.name || localize('com_agents_loading')}
          </h2>
        </div>

        {/* Contact info */}
        {agent?.support_contact && formatContact() && (
          <div className="mt-1 text-center text-sm text-text-secondary">
            {localize('com_agents_contact')}: {formatContact()}
          </div>
        )}

        {/* Agent description */}
        <div className="mt-4 whitespace-pre-wrap px-6 text-center text-base text-text-primary">
          {agent?.description}
        </div>

        {/* Action button */}
        <div className="mb-4 mt-6 flex justify-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={handleFavoriteClick}
            title={isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}
            aria-label={isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}
          >
            {isFavorite ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={handleCopyLink}
            title={localize('com_agents_copy_link')}
            aria-label={localize('com_agents_copy_link')}
          >
            <Link className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="submit"
            className="w-full max-w-xs"
            onClick={handleStartChat}
            disabled={!agent}
          >
            {localize('com_agents_start_chat')}
          </Button>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
};

export default AgentDetail;
