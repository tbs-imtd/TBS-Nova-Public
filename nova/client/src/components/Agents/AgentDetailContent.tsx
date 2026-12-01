import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp, Link, Pin, PinOff, Pencil, Share2 } from 'lucide-react';
import { OGDialogContent, Button, useToastContext } from '@librechat/client';
import { PermissionBits, ResourceType, PrincipalType, SystemRoles } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import {
  useLocalize,
  useFavorites,
  useAuthContext,
  useAgentCategories,
  useResourcePermissions,
  TranslationKeys,
} from '~/hooks';
import { cn, renderAgentAvatar, getCategoryCardStyles } from '~/utils';
import { useAgentBuilderState } from '~/components/Agents/Builder';
import { GenericGrantAccessDialog } from '~/components/Sharing';
import store from '~/store';
import AgentMarketplaceStatusBadge from './AgentMarketplaceStatusBadge';
import AgentPublicationDialog from './AgentPublicationDialog';
import AgentVisibilityIndicator from './AgentVisibilityIndicator';
import { getAgentChatUrl, launchAgentChat } from './agentChat';

interface SupportContact {
  name?: string;
  email?: string;
}

interface AgentWithSupport extends t.Agent {
  support_contact?: SupportContact;
}

interface AuthUserWithIdentifiers {
  id?: string;
  _id?: string;
  role?: string;
}

const DESCRIPTION_MAX_LINES = 3;

/**
 * EditAgentButton – Opens the full-page Agent Builder in edit mode.
 * Only visible to users with agent creation/edit permissions. For official
 * agents, editing is restricted to administrators.
 */
function EditAgentButton({
  agentId,
  agentDbId,
  isOfficial,
  canEditAgent,
}: {
  agentId?: string;
  agentDbId?: string;
  isOfficial?: boolean;
  canEditAgent: boolean;
}) {
  const { openForEdit } = useAgentBuilderState();
  const localize = useLocalize();
  const { user } = useAuthContext();
  const isAdmin = user?.role === SystemRoles.ADMIN;

  if (!agentId || !agentDbId || !canEditAgent) {
    return null;
  }

  if (isOfficial && !isAdmin) {
    return null;
  }

  return (
    <Button
      variant="outline"
      onClick={() => openForEdit(agentId)}
      title={localize('com_agents_builder_edit_button')}
      aria-label={localize('com_agents_builder_edit_button')}
      className="h-11 w-full gap-2 px-4 text-sm"
    >
      <Pencil className="h-4 w-4 shrink-0" />
      <span>{localize('com_agents_builder_edit_button')}</span>
    </Button>
  );
}

interface AgentDetailContentProps {
  agent: AgentWithSupport;
}

/**
 * Dialog content for displaying agent details.
 *
 * Polished to match the marketplace card redesign with restrained category
 * styling and a shared avatar resolver.
 */
const AgentDetailContent: React.FC<AgentDetailContentProps> = ({ agent }) => {
  const localize = useLocalize();
  const navigate = useNavigate();
  const lang = useRecoilValue(store.lang);
  const isFrench = lang.toLowerCase().startsWith('fr');
  const { showToast } = useToastContext();
  const { user } = useAuthContext();
  const { isFavoriteAgent, toggleFavoriteAgent } = useFavorites();
  const { categories } = useAgentCategories();
  const {
    hasPermission: hasSharePermission,
    hasExplicitPermission,
    isAuthor,
    isLoading: sharePermissionLoading,
  } = useResourcePermissions(ResourceType.AGENT, agent?._id ?? '');
  const { openForEdit } = useAgentBuilderState();
  const isFavorite = isFavoriteAgent(agent?.id);
  const descriptionRef = useRef<HTMLParagraphElement | null>(null);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [canExpandDescription, setCanExpandDescription] = useState(false);
  const localizedName = isFrench
    ? agent?.name_fr || agent?.name_en || agent?.name
    : agent?.name_en || agent?.name_fr || agent?.name;
  const localizedDescription = isFrench
    ? agent?.description_fr?.trim() || ''
    : agent?.description_en || agent?.description_fr || agent?.description;

  useEffect(() => {
    setIsDescriptionExpanded(false);
  }, [agent?.id]);

  const measureDescription = useCallback(() => {
    const el = descriptionRef.current;
    if (!el || !localizedDescription) {
      setCanExpandDescription(false);
      return;
    }
    const lineHeightStr = window.getComputedStyle(el).lineHeight;
    const lineHeight = parseFloat(lineHeightStr);
    const maxHeight = (Number.isFinite(lineHeight) ? lineHeight : 24) * DESCRIPTION_MAX_LINES;
    setCanExpandDescription(el.scrollHeight > maxHeight + 1);
  }, [localizedDescription]);

  /**
   * Callback ref so the measurement runs when the paragraph attaches to the DOM.
   * The dialog content only mounts when opened, so a dependency-keyed effect would
   * never re-measure on open and the toggle would be lost for long descriptions.
   */
  const setDescriptionNode = useCallback(
    (node: HTMLParagraphElement | null) => {
      descriptionRef.current = node;
      if (node) {
        measureDescription();
      }
    },
    [measureDescription],
  );

  useLayoutEffect(() => {
    measureDescription();
  }, [measureDescription]);

  // Resolve human-readable category label
  const categoryLabel = useMemo(() => {
    if (!agent.category) return '';
    const cat = categories.find((c) => c.value === agent.category);
    if (cat?.label?.startsWith('com_')) {
      return localize(cat.label as TranslationKeys);
    }
    return cat?.label || agent.category.charAt(0).toUpperCase() + agent.category.slice(1);
  }, [agent.category, categories, localize]);

  const { border: borderStyles, pill: pillStyles } = getCategoryCardStyles(
    agent.category,
    categories,
  );
  const isOfficialAgent = agent?.governance?.isOfficial === true;
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const currentUser = user as AuthUserWithIdentifiers | undefined;
  const currentUserId = currentUser?.id ?? currentUser?._id;
  const agentAuthorId =
    typeof agent?.author === 'string' ? agent.author : agent?.author?.toString?.();
  const isOwner =
    isAuthor ||
    (Boolean(agentAuthorId) && Boolean(currentUserId) && agentAuthorId === currentUserId);
  const isAdminViewingUnownedAgent = isAdmin && !isOwner;
  const hasAgentActionPermission = (permission: PermissionBits) =>
    isAdminViewingUnownedAgent ? hasExplicitPermission(permission) : hasSharePermission(permission);
  const canManageAgent = isOwner || hasAgentActionPermission(PermissionBits.DELETE);
  const canShareAgent =
    !isOfficialAgent &&
    Boolean(agent?._id) &&
    (isOwner || hasAgentActionPermission(PermissionBits.SHARE));
  const canRequestPublication = canShareAgent;
  const canUnpublish = !isOfficialAgent && canManageAgent;
  const canEditAgent = hasAgentActionPermission(PermissionBits.EDIT);
  const publicShareRequiresApproval =
    agent?.governance?.status !== 'published' || agent?.visibility !== 'marketplace';

  const handleFavoriteClick = () => {
    if (agent) {
      toggleFavoriteAgent(agent.id);
    }
  };

  /** Navigate to chat with the selected agent */
  const handleStartChat = () => {
    if (agent) {
      launchAgentChat({
        agent,
        navigate,
      });
    }
  };

  /** Copy the agent's shareable link to clipboard */
  const handleCopyLink = () => {
    navigator.clipboard
      .writeText(getAgentChatUrl(agent.id))
      .then(() => {
        showToast({ message: localize('com_agents_link_copied') });
      })
      .catch(() => {
        showToast({ message: localize('com_agents_link_copy_failed') });
      });
  };

  /** Format contact information with mailto links when appropriate */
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
    <OGDialogContent
      className="max-h-[90vh] w-11/12 max-w-lg overflow-y-auto border-t-4"
      style={borderStyles}
    >
      {/* Avatar */}
      <div className="mt-6 flex justify-center">
        {renderAgentAvatar(agent, { size: 'xl', categories })}
      </div>

      {/* Name + category badge */}
      <div className="mt-4 text-center">
        <h2 className="text-2xl font-bold tracking-tight text-text-primary">
          {localizedName || localize('com_agents_loading')}
        </h2>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
          {categoryLabel && (
            <span className="marketplace-category-pill" style={pillStyles}>
              {categoryLabel}
            </span>
          )}
          <AgentVisibilityIndicator agent={agent} size="md" />
          <AgentMarketplaceStatusBadge agent={agent} size="md" />
        </div>
      </div>

      {/* Contact info */}
      {agent?.support_contact && formatContact() && (
        <div className="mt-2 text-center text-sm text-text-secondary">
          {localize('com_agents_contact')}: {formatContact()}
        </div>
      )}

      {/* Description with Show more / Show less toggle for long copy */}
      {localizedDescription && (
        <div className="mt-5 px-6 text-center">
          <p
            ref={setDescriptionNode}
            className={cn(
              'whitespace-pre-wrap text-base leading-relaxed text-text-primary',
              canExpandDescription && !isDescriptionExpanded && 'line-clamp-3',
            )}
          >
            {localizedDescription}
          </p>
          {canExpandDescription && (
            <button
              type="button"
              onClick={() => setIsDescriptionExpanded((v) => !v)}
              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-text-secondary hover:text-text-primary hover:underline"
              aria-expanded={isDescriptionExpanded}
            >
              {isDescriptionExpanded ? (
                <>
                  {localize('com_ui_show_less')}
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </>
              ) : (
                <>
                  {localize('com_ui_show_more')}
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* Action zone: primary CTA on its own row, secondary actions in a labeled toolbar */}
      <div className="mb-6 mt-7 space-y-3 px-6">
        {/* GC Navy primary "Start Chat" button */}
        <Button
          className="new-chat-btn-primary h-12 w-full text-base font-medium"
          onClick={handleStartChat}
          disabled={!agent}
        >
          {localize('com_agents_start_chat')}
        </Button>

        {/* Secondary action toolbar – 2x2 grid keeps things tidy regardless of available actions */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            onClick={handleFavoriteClick}
            title={isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}
            aria-label={isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}
            className="h-11 w-full gap-2 px-4 text-sm"
          >
            {isFavorite ? (
              <PinOff className="h-4 w-4 shrink-0" />
            ) : (
              <Pin className="h-4 w-4 shrink-0" />
            )}
            <span>{isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}</span>
          </Button>
          <Button
            variant="outline"
            onClick={handleCopyLink}
            title={localize('com_agents_copy_link')}
            aria-label={localize('com_agents_copy_link')}
            className="h-11 w-full gap-2 px-4 text-sm"
          >
            <Link className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{localize('com_agents_copy_link')}</span>
          </Button>
          {!sharePermissionLoading && canShareAgent && (
            <GenericGrantAccessDialog
              resourceDbId={agent?._id}
              resourceId={agent?.id}
              resourceName={localizedName ?? agent?.name ?? ''}
              resourceType={ResourceType.AGENT}
              typeFilter={[PrincipalType.USER]}
              publicShareRequiresApproval={publicShareRequiresApproval}
              showPeoplePickerAdminSettings={false}
              protectedPrincipalIds={agent?.author ? [agent.author] : []}
            >
              <Button
                variant="outline"
                title={localize('com_ui_agent_share_manage')}
                aria-label={localize('com_ui_agent_share_manage')}
                className="h-11 w-full gap-2 px-4 text-sm"
              >
                <Share2 className="h-4 w-4 shrink-0" />
                <span>{localize('com_ui_agent_share_manage')}</span>
              </Button>
            </GenericGrantAccessDialog>
          )}
          {/* Edit Agent button – opens the builder slide-over */}
          <EditAgentButton
            agentId={agent?.id}
            agentDbId={agent?._id}
            isOfficial={isOfficialAgent}
            canEditAgent={canEditAgent}
          />
        </div>
        {!sharePermissionLoading && (canRequestPublication || canUnpublish) && (
          <AgentPublicationDialog
            agent={agent}
            localizedName={localizedName ?? agent?.name ?? ''}
            canRequestPublication={canRequestPublication}
            canUnpublish={canUnpublish}
            onEditAgent={() => agent?.id && openForEdit(agent.id)}
          />
        )}
      </div>
    </OGDialogContent>
  );
};

export default AgentDetailContent;
