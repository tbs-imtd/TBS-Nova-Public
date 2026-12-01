export interface CodeBlock {
  id: string;
  language: string;
  content: string;
}

export interface ArtifactSite {
  entryPath: string;
  files: Record<string, string>;
}

export interface Artifact {
  id: string;
  lastUpdateTime: number;
  index?: number;
  messageId?: string;
  identifier?: string;
  language?: string;
  content?: string;
  title?: string;
  type?: string;
  fileId?: string;
  previewKind?: 'html' | 'presentation-pdf';
  previewVersion?: number;
  site?: ArtifactSite;
}

export type ArtifactFiles =
  | {
      'App.tsx': string;
      'index.tsx': string;
      '/components/ui/MermaidDiagram.tsx': string;
    }
  | Partial<{
      [x: string]: string | undefined;
    }>;
