import { fixSubgraphTitleContrast, sanitizeMermaidSvg } from '~/utils/mermaid';

function makeSvg(content: string): Element {
  const documentNode = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${content}</svg>`,
    'image/svg+xml',
  );
  return documentNode.querySelector('svg')!;
}

describe('Mermaid SVG handling', () => {
  test('darkens light text on a light subgraph background', () => {
    const svg = makeSvg(
      '<g class="cluster"><rect fill="#FFF9C4"/><g class="cluster-label"><text fill="#E0E0E0">Title</text></g></g>',
    );
    fixSubgraphTitleContrast(svg);
    expect(svg.querySelector('text')?.getAttribute('style')).toContain('fill: #1a1a1a');
  });

  test('lightens dark text on a dark subgraph background', () => {
    const svg = makeSvg(
      '<g class="cluster"><rect fill="#111111"/><g class="cluster-label"><text fill="#222222">Title</text></g></g>',
    );
    fixSubgraphTitleContrast(svg);
    expect(svg.querySelector('text')?.getAttribute('style')).toContain('fill: #f0f0f0');
  });

  test('preserves safe foreign-object labels used by Mermaid', () => {
    const svg = sanitizeMermaidSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject x="10" y="20" width="200" height="40"><div xmlns="http://www.w3.org/1999/xhtml" style="display: table-cell; text-align: center"><span class="nodeLabel"><p>Star Wars<br/>Episode I</p></span></div></foreignObject></svg>',
    );

    expect(svg).toContain('foreignObject');
    expect(svg).toContain('nodeLabel');
    expect(svg).toContain('Star Wars');
    expect(svg).toContain('Episode I');
    expect(svg).toContain('display: table-cell');
    expect(svg.match(/Star Wars/g)).toHaveLength(1);
    expect(svg.match(/Episode I/g)).toHaveLength(1);
  });

  test('removes active content, event handlers, and external resources from labels', () => {
    const svg = sanitizeMermaidSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><foreignObject><div onclick="alert(1)" style="background-image: url(https://evil.example/style.png)"><span>Safe label</span><img src="https://evil.example/image.png"/><iframe src="https://evil.example"></iframe></div></foreignObject><a href="https://evil.example"><text onclick="alert(1)">Link</text></a></svg>',
    );
    expect(svg).not.toContain('<script');
    expect(svg).toContain('foreignObject');
    expect(svg).toContain('Safe label');
    expect(svg).not.toContain('<img');
    expect(svg).not.toContain('<iframe');
    expect(svg).not.toContain('onclick');
    expect(svg).not.toContain('https://evil.example');
  });
});
