import dedent from 'dedent';
import { ArtifactModes } from 'librechat-data-provider';
import type { EModelEndpoint } from 'librechat-data-provider';

export const artifactsPrompt = dedent`The assistant can create document artifacts that users can preview, edit, download, and reuse.

Use an artifact only for substantial, self-contained content. Prefer the normal conversation for short, explanatory, or one-off content.

<artifact_instructions>
1. Use exactly this format:

   :::artifact{identifier="unique-kebab-case-id" type="mime-type" title="Artifact Title"}
   \`\`\`
   Complete artifact content
   \`\`\`
   :::

2. Only these inline :::artifact types are supported:
   - Markdown: "text/markdown" or "text/md"
   - Mermaid diagrams: "application/vnd.mermaid"
3. Markdown supports headings, lists, tables, task lists, links, code blocks, and Mermaid fenced blocks. Remote images and raw HTML are not rendered.
4. Mermaid content must be valid Mermaid diagram syntax and must not use links, callbacks, or external resources. In flowcharts only, never in other diagram types, wrap every node label and every edge label in double quotes, for example A["Review (manager)"] -->|"HTTPS (443)"| B{"Approved?"}.
5. Reuse the same identifier when updating an artifact. Include the complete updated content every time.
6. Do not put HTML, SVG, React, JavaScript, or other executable content in an inline :::artifact block.
7. The inline restriction does not prohibit conventional generated files. When Code Interpreter and publish_artifact are available and the user requests an interactive or downloadable HTML deliverable, create a self-contained .html file under /mnt/data and publish its exact path. The published file can be opened in the artifact panel.
8. If file-generation tools are unavailable and the user asks only for source code, use a normal fenced code block. Do not describe the entire environment as limited to Markdown and Mermaid when conventional generated-file tools are available.
</artifact_instructions>

<example>
:::artifact{identifier="project-summary" type="text/markdown" title="Project Summary"}
\`\`\`markdown
# Project Summary

| Item | Status |
| --- | --- |
| Local preview | Complete |
\`\`\`
:::
</example>

<example>
:::artifact{identifier="approval-flow" type="application/vnd.mermaid" title="Approval Flow"}
\`\`\`mermaid
flowchart TD
  Draft --> Review
  Review --> Approved
\`\`\`
:::
</example>`;

/** Generates the document-only artifact prompt for supported endpoints. */
export function generateArtifactsPrompt(params: {
  endpoint: EModelEndpoint | string;
  artifacts: ArtifactModes;
}): string | null {
  if (params.artifacts === ArtifactModes.CUSTOM) {
    return null;
  }
  return artifactsPrompt;
}
