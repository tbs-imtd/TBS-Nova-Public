import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type t from 'librechat-data-provider';
import {
  getAgentAvatarUrl,
  getContactDisplayName,
  renderAgentAvatar,
  resolveAgentVisual,
} from '../agents';

const makeAgent = (overrides: Partial<t.Agent> = {}): t.Agent => ({
  id: '1',
  name: 'Test Agent',
  description: null,
  created_at: 0,
  avatar: null,
  provider: 'openAI',
  model: 'gpt-4.1',
  model_parameters: {
    temperature: null,
    maxContextTokens: null,
    max_context_tokens: null,
    max_output_tokens: null,
    top_p: null,
    frequency_penalty: null,
    presence_penalty: null,
  },
  ...overrides,
});

describe('Agent Utilities', () => {
  describe('getAgentAvatarUrl', () => {
    it('returns null when the agent is missing', () => {
      expect(getAgentAvatarUrl(null)).toBeNull();
      expect(getAgentAvatarUrl(undefined)).toBeNull();
    });

    it('returns a legacy string avatar directly', () => {
      const agent = {
        ...makeAgent(),
        avatar: '/path/to/avatar.png',
      };

      expect(getAgentAvatarUrl(agent)).toBe('/path/to/avatar.png');
    });

    it('extracts filepath from object avatars', () => {
      const agent = makeAgent({
        avatar: { filepath: '/path/to/object-avatar.png' },
      });

      expect(getAgentAvatarUrl(agent)).toBe('/path/to/object-avatar.png');
    });
  });

  describe('resolveAgentVisual', () => {
    const categories = [{ value: 'finance', iconKey: 'wallet' }] as const;

    it('prioritizes the official Nova star', () => {
      const agent = makeAgent({
        name: 'Official Agent',
        governance: { status: 'published', isOfficial: true },
        visualMode: 'icon',
        iconKey: 'wallet',
      });

      expect(resolveAgentVisual(agent)).toEqual({
        kind: 'image',
        imageUrl: '/assets/tbs-nova_star.svg',
        isOfficial: true,
        source: 'official',
      });
    });

    it('uses uploaded images when image mode is selected', () => {
      const agent = makeAgent({
        name: 'Image Agent',
        visualMode: 'image',
        avatar: { filepath: '/avatar.png' },
      });

      expect(resolveAgentVisual(agent)).toEqual({
        kind: 'image',
        imageUrl: '/avatar.png',
        isOfficial: false,
        source: 'image',
      });
    });

    it('uses custom icons when icon mode is selected', () => {
      const agent = makeAgent({
        name: 'Icon Agent',
        visualMode: 'icon',
        iconKey: 'wallet',
      });

      expect(resolveAgentVisual(agent)).toEqual({
        kind: 'icon',
        iconKey: 'wallet',
        isOfficial: false,
        source: 'icon',
      });
    });

    it('falls back to the category icon when category mode is active', () => {
      const agent = makeAgent({
        name: 'Category Agent',
        category: 'finance',
        visualMode: 'category',
      });

      expect(resolveAgentVisual(agent, [...categories])).toEqual({
        kind: 'icon',
        iconKey: 'wallet',
        isOfficial: false,
        source: 'category',
      });
    });

    it('falls back to the generic bot when nothing else is available', () => {
      const agent = makeAgent({
        name: 'Fallback Agent',
        category: 'unknown',
      });

      expect(resolveAgentVisual(agent)).toEqual({
        kind: 'icon',
        iconKey: 'bot',
        isOfficial: false,
        source: 'category',
      });
    });
  });

  describe('renderAgentAvatar', () => {
    it('renders uploaded images in the shared frame', () => {
      const agent = makeAgent({
        name: 'Test Agent',
        visualMode: 'image',
        avatar: { filepath: '/test-avatar.png' },
      });

      render(<div>{renderAgentAvatar(agent)}</div>);

      const img = screen.getByAltText('Test Agent visual');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', '/test-avatar.png');
      expect(img).toHaveClass('object-contain');
    });

    it('renders the official Nova star for official agents', () => {
      const agent = makeAgent({
        name: 'Official Agent',
        governance: { status: 'published', isOfficial: true },
      });

      render(<div>{renderAgentAvatar(agent)}</div>);

      expect(screen.getByAltText('Official Agent visual')).toHaveAttribute(
        'src',
        '/assets/tbs-nova_star.svg',
      );
    });

    it('renders an icon when no image is available', () => {
      const agent = makeAgent({
        name: 'Icon Agent',
        visualMode: 'icon',
        iconKey: 'wallet',
      });

      const { container } = render(<div>{renderAgentAvatar(agent)}</div>);
      expect(container.querySelector('img')).not.toBeInTheDocument();
      expect(container.querySelector('svg')).toBeInTheDocument();
    });

    it('applies different size classes', () => {
      const agent = makeAgent({
        name: 'Test Agent',
        visualMode: 'image',
        avatar: { filepath: '/test-avatar.png' },
      });

      const { rerender } = render(<div>{renderAgentAvatar(agent, { size: 'sm' })}</div>);
      expect(screen.getByAltText('Test Agent visual').parentElement).toHaveClass('h-8', 'w-8');

      rerender(<div>{renderAgentAvatar(agent, { size: 'lg' })}</div>);
      expect(screen.getByAltText('Test Agent visual').parentElement).toHaveClass('h-14', 'w-14');

      rerender(<div>{renderAgentAvatar(agent, { size: 'xl' })}</div>);
      expect(screen.getByAltText('Test Agent visual').parentElement).toHaveClass('h-20', 'w-20');
    });
  });

  describe('getContactDisplayName', () => {
    it('prioritizes support contact name, then author, then support email', () => {
      expect(
        getContactDisplayName({
          authorName: 'Author',
          support_contact: { name: 'Support Team', email: 'support@example.com' },
        }),
      ).toBe('Support Team');
      expect(
        getContactDisplayName({
          authorName: 'Author',
          support_contact: { email: 'support@example.com' },
        }),
      ).toBe('Author');
      expect(
        getContactDisplayName({
          support_contact: { email: 'support@example.com' },
        }),
      ).toBe('support@example.com');
    });

    it('returns null when no contact information exists', () => {
      expect(getContactDisplayName(null)).toBeNull();
      expect(getContactDisplayName({})).toBeNull();
    });
  });
});
