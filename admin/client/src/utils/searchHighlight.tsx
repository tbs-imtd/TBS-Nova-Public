import React from 'react';
import type { Plugin } from 'unified';

export const searchHighlightClassName =
  'rounded-[3px] bg-amber-300/60 px-0.5 text-inherit ring-1 ring-amber-500/30 dark:bg-amber-300/30 dark:ring-amber-300/30';

type HastText = {
  type: 'text';
  value: string;
};

type HastElement = {
  type: 'element';
  tagName: string;
  properties?: Record<string, string | string[] | boolean>;
  children?: HastNode[];
};

type HastRoot = {
  type: 'root';
  children?: HastNode[];
};

type HastNode =
  | HastText
  | HastElement
  | HastRoot
  | {
      type: string;
      children?: HastNode[];
    };

const ignoredHighlightTags = new Set(['code', 'pre', 'script', 'style', 'textarea']);

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getSearchTerms(query?: string): string[] {
  if (!query) {
    return [];
  }

  const terms = query
    .trim()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length > 0);

  return Array.from(new Set(terms))
    .sort((a, b) => b.length - a.length)
    .slice(0, 8);
}

export function createSearchRegex(query?: string): RegExp | null {
  const terms = getSearchTerms(query);

  if (terms.length === 0) {
    return null;
  }

  return new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
}

export function renderHighlightedText(text: string, query?: string): React.ReactNode {
  const regex = createSearchRegex(query);

  if (!regex) {
    return text;
  }

  const parts = text.split(regex);

  return parts.map((part, index) => {
    if (!part) {
      return null;
    }

    regex.lastIndex = 0;
    if (regex.test(part)) {
      return (
        <mark key={`${part}-${index}`} className={searchHighlightClassName}>
          {part}
        </mark>
      );
    }

    return <React.Fragment key={`${part}-${index}`}>{part}</React.Fragment>;
  });
}

const isTextNode = (node: HastNode): node is HastText =>
  node.type === 'text' && 'value' in node && typeof node.value === 'string';

const isElementNode = (node: HastNode): node is HastElement =>
  node.type === 'element' && 'tagName' in node && typeof node.tagName === 'string';

const hasChildren = (node: HastNode): node is HastNode & { children: HastNode[] } =>
  'children' in node && Array.isArray(node.children);

const createHighlightedTextNodes = (value: string, regex: RegExp): HastNode[] => {
  const parts = value.split(regex);

  return parts
    .map((part): HastNode | null => {
      if (!part) {
        return null;
      }

      regex.lastIndex = 0;
      if (!regex.test(part)) {
        return { type: 'text', value: part };
      }

      return {
        type: 'element',
        tagName: 'mark',
        properties: {
          className: searchHighlightClassName.split(' '),
        },
        children: [{ type: 'text', value: part }],
      };
    })
    .filter((node): node is HastNode => node != null);
};

export function createSearchHighlightPlugin(query?: string): Plugin<[], HastRoot> {
  return () => {
    const regex = createSearchRegex(query);

    if (!regex) {
      return;
    }

    return (tree) => {
      const visit = (node: HastNode): void => {
        if (!hasChildren(node)) {
          return;
        }

        if (isElementNode(node) && ignoredHighlightTags.has(node.tagName)) {
          return;
        }

        node.children = node.children.flatMap((child) => {
          if (isTextNode(child)) {
            return createHighlightedTextNodes(child.value, regex);
          }

          visit(child);
          return [child];
        });
      };

      visit(tree);
    };
  };
}
