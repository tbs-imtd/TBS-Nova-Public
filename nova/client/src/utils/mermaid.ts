import DOMPurify from 'dompurify';

const MERMAID_LABEL_TAGS = ['div', 'span', 'p', 'br', 'strong', 'em', 'b', 'i', 'sub', 'sup'];

const MERMAID_FORBIDDEN_TAGS = [
  'script',
  'a',
  'img',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'source',
  'form',
  'input',
  'button',
];

const MERMAID_LABEL_STYLE_PROPERTIES = new Set([
  'align-items',
  'background-color',
  'box-sizing',
  'color',
  'direction',
  'display',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'height',
  'justify-content',
  'letter-spacing',
  'line-height',
  'margin',
  'max-height',
  'max-width',
  'min-height',
  'min-width',
  'opacity',
  'overflow',
  'overflow-wrap',
  'padding',
  'text-align',
  'text-decoration',
  'unicode-bidi',
  'vertical-align',
  'white-space',
  'width',
  'word-break',
  'word-spacing',
  '-webkit-line-clamp',
]);

function serializeChildren(element: Element): string {
  const serializer = new XMLSerializer();
  return Array.from(element.childNodes, (child) => serializer.serializeToString(child)).join('');
}

function sanitizeLabelMarkup(element: Element): string {
  return DOMPurify().sanitize(serializeChildren(element), {
    ALLOWED_TAGS: MERMAID_LABEL_TAGS,
    ALLOWED_ATTR: ['class', 'style', 'xmlns'],
    FORBID_TAGS: MERMAID_FORBIDDEN_TAGS,
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'formaction'],
  });
}

function retainSafeLabelStyles(element: Element): void {
  const htmlElement = element as HTMLElement;
  const safeDeclarations: Array<{ property: string; value: string; priority: string }> = [];
  for (let i = 0; i < htmlElement.style.length; i++) {
    const property = htmlElement.style.item(i).toLowerCase();
    if (!MERMAID_LABEL_STYLE_PROPERTIES.has(property)) {
      continue;
    }
    safeDeclarations.push({
      property,
      value: htmlElement.style.getPropertyValue(property),
      priority: htmlElement.style.getPropertyPriority(property),
    });
  }
  element.removeAttribute('style');
  for (const declaration of safeDeclarations) {
    htmlElement.style.setProperty(declaration.property, declaration.value, declaration.priority);
  }
}

function restoreLabelMarkup(documentNode: Document, labelMarkup: string[]): void {
  const foreignObjects = documentNode.querySelectorAll('foreignObject');
  for (let i = 0; i < foreignObjects.length; i++) {
    const markup = labelMarkup[i];
    if (!markup) {
      continue;
    }
    const labelDocument = new DOMParser().parseFromString(markup, 'text/html');
    const labelElements = labelDocument.body.querySelectorAll('*');
    for (const element of labelElements) {
      retainSafeLabelStyles(element);
    }
    const nodes = Array.from(labelDocument.body.childNodes, (node) =>
      documentNode.importNode(node, true),
    );
    foreignObjects[i].replaceChildren(...nodes);
  }
}

/** Ensure subgraph titles remain readable when diagrams define custom background colors. */
export const fixSubgraphTitleContrast = (svgElement: Element): void => {
  const clusters = svgElement.querySelectorAll('g.cluster');
  for (const cluster of clusters) {
    const rect = cluster.querySelector(':scope > rect, :scope > polygon');
    if (!rect) {
      continue;
    }

    const inlineStyle = rect.getAttribute('style') || '';
    const attributeFill = rect.getAttribute('fill') || '';
    const styleFill = inlineStyle.match(/fill\s*:\s*(#[0-9a-fA-F]{3,8})/)?.[1];
    const background = styleFill ?? (attributeFill.startsWith('#') ? attributeFill : '');
    const backgroundLuminance = hexLuminance(background);
    if (backgroundLuminance < 0) {
      continue;
    }

    const textElements = cluster.querySelectorAll(
      ':scope > g.cluster-label text, :scope > text, :scope > g > text',
    );
    for (const textElement of textElements) {
      const textStyle = textElement.getAttribute('style') || '';
      const attributeTextFill = textElement.getAttribute('fill') || '';
      const styleTextFill = textStyle.match(/fill\s*:\s*(#[0-9a-fA-F]{3,8})/)?.[1];
      const textFill =
        styleTextFill ?? (attributeTextFill.startsWith('#') ? attributeTextFill : '');
      const textLuminance = hexLuminance(textFill);
      const lightBackground = backgroundLuminance > 0.5;

      let replacement = '';
      if (!textFill && lightBackground) {
        replacement = '#1a1a1a';
      } else if (textLuminance >= 0 && lightBackground && textLuminance > 0.5) {
        replacement = '#1a1a1a';
      } else if (textLuminance >= 0 && !lightBackground && textLuminance < 0.4) {
        replacement = '#f0f0f0';
      }
      if (!replacement) {
        continue;
      }

      let separator = '';
      if (textStyle) {
        separator = textStyle.trimEnd().endsWith(';') ? ' ' : '; ';
      }
      textElement.setAttribute('style', `${textStyle}${separator}fill: ${replacement}`);
    }
  }
};

function hexLuminance(value: string): number {
  let hex = value.replace('#', '');
  if (hex.length === 3) {
    hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  }
  if (hex.length < 6) {
    return -1;
  }
  const red = parseInt(hex.slice(0, 2), 16) / 255;
  const green = parseInt(hex.slice(2, 4), 16) / 255;
  const blue = parseInt(hex.slice(4, 6), 16) / 255;
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

/** Sanitize Mermaid SVG before it is converted into a blob-backed image. */
export const sanitizeMermaidSvg = (svg: string): string => {
  const sourceDocument = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const labelMarkup = Array.from(sourceDocument.querySelectorAll('foreignObject'), (element) =>
    sanitizeLabelMarkup(element),
  );
  const sanitized = DOMPurify().sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['foreignObject'],
    FORBID_TAGS: MERMAID_FORBIDDEN_TAGS,
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'formaction'],
    RETURN_DOM_FRAGMENT: true,
  });
  const documentNode = new DOMParser().parseFromString(
    new XMLSerializer().serializeToString(sanitized),
    'image/svg+xml',
  );
  restoreLabelMarkup(documentNode, labelMarkup);
  return new XMLSerializer().serializeToString(documentNode.documentElement);
};
