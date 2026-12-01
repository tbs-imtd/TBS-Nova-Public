import React, { memo, useMemo, useRef, useEffect } from 'react';
import { useRecoilValue } from 'recoil';
import { useToastContext } from '@librechat/client';
import { PermissionTypes, Permissions, apiBaseUrl } from 'librechat-data-provider';
import type { SearchResultData } from 'librechat-data-provider';
import Mermaid, { MermaidErrorBoundary } from '~/components/Messages/Content/Mermaid';
import CodeBlock from '~/components/Messages/Content/CodeBlock';
import useHasAccess from '~/hooks/Roles/useHasAccess';
import { SourceHovercard, getCleanDomain } from '~/components/Web/SourceHovercard';
import { useFileDownload } from '~/data-provider';
import { useCodeBlockContext, useSearchContext } from '~/Providers';
import { handleDoubleClick, triggerDownload } from '~/utils';
import { useLocalize } from '~/hooks';
import store from '~/store';

type TCodeProps = {
  inline?: boolean;
  className?: string;
  children: React.ReactNode;
};

const isSingleLineCode = (children: React.ReactNode): boolean => {
  if (typeof children === 'string') {
    return !children.includes('\n');
  }
  if (Array.isArray(children)) {
    return children.every((child) => typeof child === 'string' && !child.includes('\n'));
  }
  return false;
};

export const code: React.ElementType = memo(function MarkdownCode({
  className,
  children,
}: TCodeProps) {
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  const match = /language-(\w+)/.exec(className ?? '');
  const lang = match && match[1];
  const isMath = lang === 'math';
  const isMermaid = lang === 'mermaid';
  const isSingleLine = isSingleLineCode(children);

  const { getNextIndex, resetCounter } = useCodeBlockContext();
  const blockIndex = useRef(getNextIndex(isMath || isMermaid || isSingleLine)).current;

  useEffect(() => {
    resetCounter();
  }, [children, resetCounter]);

  if (isMath) {
    return <>{children}</>;
  } else if (isMermaid) {
    const content = typeof children === 'string' ? children : String(children);
    return (
      <MermaidErrorBoundary code={content}>
        <Mermaid id={`mermaid-${blockIndex}`}>{content}</Mermaid>
      </MermaidErrorBoundary>
    );
  } else if (isSingleLine) {
    return (
      <code onDoubleClick={handleDoubleClick} className={className}>
        {children}
      </code>
    );
  } else {
    return (
      <CodeBlock
        lang={lang ?? 'text'}
        codeChildren={children}
        blockIndex={blockIndex}
        allowExecution={canRunCode}
      />
    );
  }
});
code.displayName = 'MarkdownCode';

export const codeNoExecution: React.ElementType = memo(function MarkdownCodeNoExecution({
  className,
  children,
}: TCodeProps) {
  const match = /language-(\w+)/.exec(className ?? '');
  const lang = match && match[1];

  if (lang === 'math') {
    return children;
  } else if (lang === 'mermaid') {
    const content = typeof children === 'string' ? children : String(children);
    return <Mermaid>{content}</Mermaid>;
  } else if (isSingleLineCode(children)) {
    return (
      <code onDoubleClick={handleDoubleClick} className={className}>
        {children}
      </code>
    );
  } else {
    return <CodeBlock lang={lang ?? 'text'} codeChildren={children} allowExecution={false} />;
  }
});
codeNoExecution.displayName = 'MarkdownCodeNoExecution';

type TAnchorProps = {
  href: string;
  children: React.ReactNode;
};

type WebCitationSource = {
  link: string;
  title?: string;
  snippet?: string;
  attribution?: string;
  date?: string;
};

const isExternalLink = (href: string) => href.startsWith('http://') || href.startsWith('https://');

const normalizeLink = (href: string) => {
  try {
    const url = new URL(href);
    url.hash = '';
    const normalizedPath = url.pathname.replace(/\/$/, '');
    return `${url.origin}${normalizedPath}${url.search}`.toLowerCase();
  } catch {
    return href.replace(/#.*$/, '').replace(/\/$/, '').toLowerCase();
  }
};

const getNodeText = (children: React.ReactNode): string => {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(getNodeText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(children)) {
    return getNodeText(children.props.children);
  }
  return '';
};

const getSourceAttribution = (link: string, attribution?: string, sourceDomain?: string) =>
  attribution || sourceDomain || getCleanDomain(link);

const collectWebCitationSources = (
  searchResults?: Record<string, SearchResultData>,
): WebCitationSource[] => {
  if (!searchResults) {
    return [];
  }

  const sourceByLink = new Map<string, WebCitationSource>();
  const addSource = (source: WebCitationSource | undefined) => {
    if (!source?.link || !isExternalLink(source.link)) {
      return;
    }
    const key = normalizeLink(source.link);
    if (!sourceByLink.has(key)) {
      sourceByLink.set(key, source);
    }
  };

  for (const result of Object.values(searchResults)) {
    result.organic?.forEach((source) =>
      addSource({
        link: source.link,
        title: source.title,
        snippet: source.snippet,
        attribution: getSourceAttribution(source.link, source.attribution, source.sourceDomain),
        date: source.date,
      }),
    );
    result.topStories?.forEach((source) =>
      addSource({
        link: source.link,
        title: source.title,
        attribution: getSourceAttribution(source.link, source.source, source.sourceDomain),
        date: source.date,
      }),
    );
    result.news?.forEach((source) => {
      if (!source.link) {
        return;
      }
      addSource({
        link: source.link,
        title: source.title,
        snippet: source.snippet,
        attribution: getSourceAttribution(source.link, source.source),
        date: source.date,
      });
    });
    result.references?.forEach((source) => {
      if (source.type === 'file') {
        return;
      }
      addSource({
        link: source.link,
        title: source.title,
        attribution: getSourceAttribution(source.link, source.attribution),
      });
    });
    if (result.answerBox?.link) {
      addSource({
        link: result.answerBox.link,
        title: result.answerBox.title,
        snippet: result.answerBox.snippet,
        date: result.answerBox.date,
      });
    }
    result.peopleAlsoAsk?.forEach((source) => {
      if (!source.link) {
        return;
      }
      addSource({
        link: source.link,
        title: source.title || source.question,
        snippet: source.snippet,
        attribution: getCleanDomain(source.link),
      });
    });
  }

  return [...sourceByLink.values()];
};

const findWebCitationSource = (
  href: string,
  sources: WebCitationSource[],
): WebCitationSource | undefined => {
  if (!isExternalLink(href)) {
    return undefined;
  }

  const normalizedHref = normalizeLink(href);
  return sources.find((source) => normalizeLink(source.link) === normalizedHref);
};

export const a: React.ElementType = memo(function MarkdownAnchor({ href, children }: TAnchorProps) {
  const user = useRecoilValue(store.user);
  const { showToast } = useToastContext();
  const localize = useLocalize();
  const { searchResults } = useSearchContext();
  const linkLabel = useMemo(() => getNodeText(children), [children]);
  const webCitationSource = useMemo(
    () => findWebCitationSource(href, collectWebCitationSources(searchResults)),
    [href, searchResults],
  );

  const {
    file_id = '',
    filename = '',
    filepath,
  } = useMemo(() => {
    const pattern = new RegExp(`(?:files|outputs)/${user?.id}/([^\\s]+)`);
    const match = href.match(pattern);
    if (match && match[0]) {
      const path = match[0];
      const parts = path.split('/');
      const name = parts.pop();
      const file_id = parts.pop();
      return { file_id, filename: name, filepath: path };
    }
    return { file_id: '', filename: '', filepath: '' };
  }, [user?.id, href]);

  const { refetch: downloadFile } = useFileDownload(user?.id ?? '', file_id, { direct: false });
  const props: { target?: string; onClick?: React.MouseEventHandler } = { target: '_blank' };

  if (!file_id || !filename) {
    if (webCitationSource) {
      return (
        <SourceHovercard
          source={webCitationSource}
          label={linkLabel || getCleanDomain(webCitationSource.link)}
          variant="inline"
        />
      );
    }

    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  }

  const handleDownload = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    try {
      const stream = await downloadFile();
      if (stream.data == null || stream.data === '') {
        console.error('Error downloading file: No data found');
        showToast({
          status: 'error',
          message: localize('com_ui_download_error'),
        });
        return;
      }
      triggerDownload(stream.data, filename);
    } catch (error) {
      console.error('Error downloading file:', error);
    }
  };

  props.onClick = handleDownload;
  props.target = '_blank';

  const domainServerBaseUrl = `${apiBaseUrl()}/api`;

  return (
    <a
      href={
        filepath?.startsWith('files/')
          ? `${domainServerBaseUrl}/${filepath}`
          : `${domainServerBaseUrl}/files/${filepath}`
      }
      {...props}
    >
      {children}
    </a>
  );
});
a.displayName = 'MarkdownAnchor';

type TParagraphProps = {
  children: React.ReactNode;
};

export const p: React.ElementType = memo(function MarkdownParagraph({ children }: TParagraphProps) {
  return <p className="mb-2 whitespace-pre-wrap">{children}</p>;
});
p.displayName = 'MarkdownParagraph';

type TTableProps = {
  children: React.ReactNode;
};

export const table: React.ElementType = memo(function MarkdownTable({ children }: TTableProps) {
  return (
    <div className="markdown-table-wrapper w-full max-w-full">
      <table>{children}</table>
    </div>
  );
});
table.displayName = 'MarkdownTable';

type TImageProps = {
  src?: string;
  alt?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
};

export const img: React.ElementType = memo(function MarkdownImage({
  src,
  alt,
  title,
  className,
  style,
}: TImageProps) {
  // Get the base URL from the API endpoints
  const baseURL = apiBaseUrl();

  // If src starts with /images/, prepend the base URL
  const fixedSrc = useMemo(() => {
    if (!src) return src;

    // If it's already an absolute URL or doesn't start with /images/, return as is
    if (src.startsWith('http') || src.startsWith('data:') || !src.startsWith('/images/')) {
      return src;
    }

    // Prepend base URL to the image path
    return `${baseURL}${src}`;
  }, [src, baseURL]);

  return <img src={fixedSrc} alt={alt} title={title} className={className} style={style} />;
});
img.displayName = 'MarkdownImage';
