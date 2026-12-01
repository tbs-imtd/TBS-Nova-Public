import type { LearningHubContent, LearningHubContentDraft } from './types';
import { getEnAcademyExtension } from './academy.en';
import { buildLearningHubContent } from './model';

const getEnDisclaimer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Match each Nova conversation to the correct classification. Use the Protected B workflow for Protected A or Protected B material only when it is enabled and required, validate factual claims, cite official sources, and apply your branch approval process before sharing outputs.'
    : 'Use only unclassified information in Nova. Validate factual claims, cite official sources, and apply your branch approval process before sharing outputs.';

const getEnOverviewBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Nova is a secure AI assistant built for Treasury Board Secretariat. It provides configured AI models and capabilities for unclassified work, plus Protected A and Protected B material in Protected B conversations when that workflow is enabled.

Key capabilities:
- **Draft documents**: briefing notes, emails, summaries, options analyses
- **Analyze files**: upload PDFs, spreadsheets, and images for review
- **Research and synthesize**: compare sources, extract key points, identify gaps
- **Translate and adapt**: produce bilingual EN/FR content

Key limitations:
- Web Search, Deep Research, source analysis, internal connections, and other tools are available only when they appear in the selected mode or agent; never assume access
- It can generate plausible but incorrect information (hallucinations)
- Protected B conversations must stay inside the Protected B workflow and may contain only permitted Protected A or Protected B information
- Unclassified chats can become Protected B chats, but Protected B chats cannot be downgraded back to Unclassified
- All outputs should be treated as drafts requiring human review`
    : `Nova is a secure AI assistant built for Treasury Board Secretariat. It provides configured AI models and capabilities for unclassified government work.

Key capabilities:
- **Draft documents**: briefing notes, emails, summaries, options analyses
- **Analyze files**: upload PDFs, spreadsheets, and images for review
- **Research and synthesize**: compare sources, extract key points, identify gaps
- **Translate and adapt**: produce bilingual EN/FR content

Key limitations:
- Web Search, Deep Research, source analysis, internal connections, and other tools are available only when they appear in the selected mode or agent; never assume access
- It can generate plausible but incorrect information (hallucinations)
- It should never be used with classified or Protected B/C information
- All outputs should be treated as drafts requiring human review`;

const getEnSecurityBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Before using Nova, always verify:

- Choose the correct conversation classification before entering content or uploading files
- Use **Unclassified** for unclassified work and the **Protected B** workflow for Protected A or Protected B material when it is enabled and required
- An Unclassified chat can become a Protected B chat, but a Protected B chat cannot be switched back to Unclassified
- Do not paste Protected C or classified content, including Confidential, Secret, or Top Secret
- Enter Cabinet confidences, litigation-privileged information, negotiation confidences, or solicitor-client privileged information only in the Protected B workflow when an administrator has enabled caveat support, shown by the **+ Caveats** label on the Protected B option; otherwise, never enter them, regardless of classification or marking
- Do not include personal information unless it is appropriate for the selected classification and approved handling process
- Review all outputs before sharing - Nova's responses are AI-generated drafts, not official government positions
- Follow your branch's normal approval process for any document that leaves your team`
    : `Before using Nova, always verify:

- **Only unclassified information** may be entered into Nova
- Do not paste from Protected, Confidential, or Secret documents
- Do not include personal information (names, SINs, employee IDs) unless working with synthetic data
- Review all outputs before sharing - Nova's responses are AI-generated drafts, not official government positions
- Follow your branch's normal approval process for any document that leaves your team`;

const getEnFirstScenarioCheck = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Did you match the conversation classification to the information you entered?'
    : 'Did you avoid entering any protected or classified information?';

const getEnGettingStartedChecklist = (protectedBEnabled: boolean) => [
  protectedBEnabled
    ? 'I understand when to use Unclassified versus Protected B in Nova.'
    : 'I understand that Nova uses unclassified information only.',
  'I know where to find the chat, prompt library, and file upload features.',
  'I have tried writing at least one prompt and reviewing the output.',
];

const getEnPromptEngineeringChecklist = (protectedBEnabled: boolean) => [
  'Prompt includes role, task, context, and output format.',
  protectedBEnabled
    ? 'Prompt content matches the selected conversation classification.'
    : 'No protected or classified information is included.',
  'Output identifies assumptions and missing evidence.',
];

const getEnUploadingFilesBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Nova supports file uploads directly in the chat. You can attach:

- **Documents**: PDF, DOCX, XLSX, PPTX, TXT, CSV
- **Images**: PNG, JPG, GIF, WEBP (for visual analysis)
- **Code files**: JS, PY, TS, and other text-based formats

Best practices:
- Upload files at the start of your conversation so Nova has full context
- For large documents, consider uploading the most relevant sections rather than the entire file
- Name your files clearly - Nova can reference file names in its responses
- Accepted document classifications are Unclassified, Protected A, and Protected B
- Use the Protected B workflow for Protected A or Protected B files; these files can promote an Unclassified chat to Protected B
- Do not upload Protected C or classified files, including Confidential, Secret, or Top Secret
- Upload Cabinet confidences, litigation-privileged information, negotiation confidences, or solicitor-client privileged information only in the Protected B workflow when an administrator has enabled caveat support, shown by the **+ Caveats** label on the Protected B option, and treat them as Protected B files; otherwise, never upload them, regardless of classification or marking`
    : `Nova supports file uploads directly in the chat. You can attach:

- **Documents**: PDF, DOCX, XLSX, PPTX, TXT, CSV
- **Images**: PNG, JPG, GIF, WEBP (for visual analysis)
- **Code files**: JS, PY, TS, and other text-based formats

Best practices:
- Upload files at the start of your conversation so Nova has full context
- For large documents, consider uploading the most relevant sections rather than the entire file
- Name your files clearly - Nova can reference file names in its responses
- Remember: only upload unclassified documents`;

const getEnFilesChecklist = (protectedBEnabled: boolean) => [
  protectedBEnabled
    ? 'I only upload Unclassified, Protected A, or Protected B files to the matching Nova workflow.'
    : 'I only upload unclassified documents to Nova.',
  'I verify extracted data against the source document before using it.',
  'I use specific prompts that tell Nova exactly what to extract or analyze.',
];

const getEnPolicyInputBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Before prompting Nova:

- remove identifiers and sensitive details that are not needed
- confirm whether the work should stay unclassified or move into the Protected B workflow for Protected A or Protected B handling
- include only the minimum required context
- do not paste Protected C or classified content
- enter Cabinet confidences, litigation-privileged information, negotiation confidences, or solicitor-client privileged information only in the Protected B workflow when an administrator has enabled caveat support (shown by the **+ Caveats** label); otherwise, never enter them, regardless of classification or marking
- state data classification assumptions in your draft`
    : `Before prompting Nova:

- remove identifiers and sensitive details
- avoid copy-pasting protected documents
- include only the minimum required context
- state data classification assumptions in your draft`;

const getEnPolicyWorkflowBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `When Protected B is enabled:

- choose the classification before sending your first message or uploading files
- use the Protected B agent flow for Protected A or Protected B material
- expect protected uploads to promote an Unclassified chat to Protected B
- some actions may be limited or locked after a Protected B conversation begins
- do not switch a Protected B task back to Unclassified; Protected B chats stay Protected B`
    : `When Protected B is disabled:

- Nova remains an unclassified-only workspace
- users should not expect to see Protected B chat or agent options in the product
- if work requires Protected B handling, stop and use the approved process outside this Nova workflow
- continue to document classification assumptions in your draft and review path`;

const getEnPolicyChecklist = (protectedBEnabled: boolean) => [
  'Inputs were sanitized before upload/paste.',
  protectedBEnabled
    ? 'The conversation classification was confirmed before sharing prompts or files.'
    : 'Only unclassified content was shared with Nova.',
  'Output is treated as draft and reviewed by accountable owners.',
  'Final version includes source traceability for key claims.',
];

const getEnDraft = (protectedBEnabled = false): LearningHubContentDraft => ({
  title: 'TBS Nova Learning Hub',
  subtitle:
    'Role-based guidance for beginners, intermediate users, and advanced practitioners across Treasury Board Secretariat teams.',
  disclaimer: getEnDisclaimer(protectedBEnabled),
  modules: [
    {
      id: 'getting-started',
      title: 'Getting Started with Nova',
      summary:
        'A first-time orientation to Nova — what it can do, how to use it, and what to keep in mind.',
      icon: 'Rocket',
      audiences: ['beginner'],
      objectives: [
        'Understand what Nova is and what AI models power it.',
        'Navigate the chat interface, prompt library, and file uploads.',
        'Know what information is safe to use and what is not.',
        'Write your first effective prompt.',
      ],
      sections: [
        {
          title: 'What Is Nova?',
          body: getEnOverviewBody(protectedBEnabled),
        },
        {
          title: 'Navigating the Interface',
          body: `Nova has three main areas:

1. **Chat**: Your main workspace. Type prompts, receive responses, and iterate.
2. **Prompt Library** (\`/d/prompts\`): Pre-built templates for common TBS tasks. Browse, copy, and customize.
3. **File Upload**: Attach documents directly to your conversation for analysis. Supported formats include PDF, DOCX, XLSX, images, and more.

Tips:
- Start a new conversation for each distinct task to keep context clean
- Use the conversation history in the sidebar to return to previous work
- Pin important conversations with bookmarks for easy access`,
        },
        {
          title: 'Security and Classification',
          body: getEnSecurityBody(protectedBEnabled),
        },
      ],
      templates: [
        {
          id: 'first-prompt-v1',
          title: 'My First Prompt',
          description: 'A simple, well-structured prompt to get started with Nova.',
          branch: 'Cross-branch',
          template: `You are a helpful assistant for a Government of Canada analyst.

I need help with: {{task_description}}

Context:
- Branch: {{branch_name}}
- Audience: {{who_will_read_this}}
- Deadline: {{when_needed}}

Please provide a clear, concise response. Flag any assumptions you make and note if you need more information.`,
        },
        {
          id: 'explain-capabilities-v1',
          title: 'Ask Nova What It Can Do',
          description: 'Learn about Nova capabilities by asking it directly.',
          branch: 'Cross-branch',
          template: `I'm new to Nova. Please explain:
1. What types of tasks you can help me with as a TBS analyst
2. What file formats you can read if I upload them
3. What you cannot do or should not be used for
4. Three practical examples of how TBS employees use you effectively

Keep your response concise and organized with bullet points.`,
        },
      ],
      scenarios: [
        {
          id: 'first-briefing-draft',
          title: 'Your First Briefing Draft',
          branch: 'Cross-branch',
          audience: 'beginner',
          situation:
            'You have never used Nova before and need to draft a short internal update for your director.',
          approach: [
            'Start with the "My First Prompt" template above.',
            'Fill in the placeholders with your actual task details.',
            'Review the output, then ask Nova to revise specific sections.',
            'Copy the final draft and apply your branch approval process.',
          ],
          samplePrompt:
            'You are a TBS policy analyst assistant. Draft a 200-word internal update for my director on the status of our quarterly reporting process. We are on track for 3 of 4 deliverables. The risk assessment is delayed by one week due to data availability. Use neutral public-service tone.',
          checks: [
            getEnFirstScenarioCheck(protectedBEnabled),
            'Is the output clearly a draft, not a final product?',
            'Have you verified any factual claims before sharing?',
          ],
        },
      ],
      checklist: getEnGettingStartedChecklist(protectedBEnabled),
    },
    {
      id: 'prompt-engineering',
      title: 'Prompt Engineering Fundamentals',
      summary: 'Build clear prompts that produce consistent, policy-safe first drafts.',
      icon: 'Wand2',
      audiences: ['beginner'],
      objectives: [
        'Write prompts with a clear role, task, and output format.',
        'Reduce rework with explicit constraints and acceptance criteria.',
        'Use bilingual-friendly prompts for EN/FR drafting workflows.',
        'Apply official OpenAI prompt rules: instruction-first, clear delimiters, and explicit output schemas.',
      ],
      sections: [
        {
          title: 'Prompt Structure',
          body: `Use this structure for day-to-day TBS work:

1. **Role**: Tell Nova who it is (e.g., policy analyst, briefing advisor).
2. **Task**: Describe the exact deliverable.
3. **Context**: Add program, audience, timeline, and decision constraints.
4. **Output format**: Specify headings, table columns, or bullet limits.
5. **Quality bar**: Define what "good" looks like before you accept output.`,
        },
        {
          title: 'Good Defaults',
          body: `For internal drafts, default to:

- concise language and neutral public-service tone
- assumptions called out explicitly
- "unknowns" section when evidence is missing
- options + recommendation format for decision memos`,
        },
        {
          title: 'OpenAI Rules of Thumb (Applied to TBS Nova)',
          body: `OpenAI's official prompting guidance maps directly to Nova workflows:

1. Put instructions first, then provide context in clear delimiters.
2. Be specific about format, length, and tone.
3. Start with zero-shot prompting and move to few-shot examples only when needed.
4. Say what to do, not only what to avoid.
5. Break complex requests into stages (draft, critique, revise).
6. Reduce ambiguity by stating decision criteria and exclusions.
7. Evaluate prompt changes against a small branch-specific test set before broad reuse.`,
        },
      ],
      templates: [
        {
          id: 'briefing-note-v1',
          title: 'Briefing Note Draft',
          description: 'First draft for ADMO/DM briefings with options and recommendation.',
          branch: 'Cross-branch',
          template: `You are supporting a TBS analyst.
Draft a bilingual-ready briefing note for {{audience}}.

Topic: {{topic}}
Purpose: {{purpose}}
Deadline: {{deadline}}
Constraints: {{constraints}}

Output format:
1) Issue
2) Background
3) Analysis (2-3 options)
4) Recommendation
5) Risks and mitigations
6) Questions to confirm before approval

Keep the note under {{word_limit}} words and flag assumptions explicitly.`,
        },
        {
          id: 'email-to-exec-v1',
          title: 'Executive Email Draft',
          description: 'Structured update for executives with clear asks and deadlines.',
          branch: 'Cross-branch',
          template: `Draft an executive email in {{language}}.

Context:
- Subject area: {{subject_area}}
- Decision needed: {{decision_needed}}
- Deadline: {{deadline}}
- Stakeholders: {{stakeholders}}

Format:
- Subject line (1 option)
- 3-bullet summary
- Decision requested
- Timeline and next steps

Keep tone professional and concise.`,
        },
        {
          id: 'instruction-first-brief-v1',
          title: 'Instruction-First Structured Brief',
          description: 'OpenAI-style instruction-first scaffold for decision-ready TBS outputs.',
          branch: 'Cross-branch',
          template: `You are a Treasury Board Secretariat analyst assistant.
Follow the instructions exactly and ask up to 3 clarification questions if required data is missing.

Instructions:
1) Use only the provided context and approved sources.
2) Distinguish facts, assumptions, and unknowns.
3) Return the output in the exact schema below.

Context:
"""
{{context_packet}}
"""

Output schema:
- Executive summary (max {{summary_word_limit}} words)
- Options table (Option | Benefits | Risks | Evidence strength)
- Recommended option and rationale
- Validation checks required before approval`,
        },
      ],
      scenarios: [
        {
          id: 'ocg-variance-brief',
          title: 'Monthly Variance Brief',
          branch: 'Office of the Comptroller General',
          audience: 'beginner',
          situation:
            'You need a short variance summary for finance leadership before a governance meeting.',
          approach: [
            'Provide the three largest variances and known drivers.',
            'Ask Nova for one recommendation per variance.',
            'Require a final section listing evidence gaps.',
          ],
          samplePrompt:
            'Summarize these monthly variances for OCG leadership. Provide top 3 issues, likely causes, and one mitigation each. End with evidence still required before decision.',
          checks: [
            'Are all figures traceable to official source files?',
            'Are assumptions clearly separated from facts?',
          ],
        },
        {
          id: 'cio-status-update',
          title: 'Digital Initiative Status Update',
          branch: 'Office of the Chief Information Officer',
          audience: 'beginner',
          situation:
            'You need a concise progress update for a cross-department digital initiative.',
          approach: [
            'Provide milestone status, blockers, and dependency owners.',
            'Constrain output to one-page equivalent.',
            'Ask for plain-language wording suitable for senior readers.',
          ],
          samplePrompt:
            'Create a one-page OCIO status update with milestones, blockers, dependencies, and immediate decisions needed this week.',
          checks: [
            'Does each blocker include an owner and due date?',
            'Is the language clear for non-technical executives?',
          ],
        },
      ],
      checklist: getEnPromptEngineeringChecklist(protectedBEnabled),
    },
    {
      id: 'files-and-documents',
      title: 'Working with Files & Documents',
      summary: 'Upload, analyze, and extract insights from documents using Nova.',
      icon: 'FileText',
      audiences: ['beginner', 'intermediate'],
      objectives: [
        'Upload files and understand supported formats and size limits.',
        'Use prompts to summarize, extract, and compare document content.',
        'Build multi-document analysis workflows.',
        'Avoid common pitfalls with file-based prompting.',
      ],
      sections: [
        {
          title: 'Uploading Files',
          body: getEnUploadingFilesBody(protectedBEnabled),
        },
        {
          title: 'Summarization and Extraction',
          body: `Common file analysis patterns:

**Summarize**: Ask Nova to condense a long document into key points.
- "Summarize this report in 5 bullet points for an executive audience."

**Extract**: Pull specific data from structured documents.
- "Extract all action items and their owners from these meeting minutes."

**Compare**: Upload multiple documents and ask for differences.
- "Compare these two policy drafts and list the key changes between them."

**Translate**: Get bilingual versions of document content.
- "Translate the executive summary of this document into French, maintaining government terminology."

Tips:
- Be specific about what you want extracted — vague requests produce vague results
- Ask Nova to cite page numbers or section headers from the source document
- For spreadsheets, specify which columns or data ranges to focus on`,
        },
        {
          title: 'Multi-Document Workflows',
          body: `For complex analysis spanning multiple files:

1. **Upload all relevant documents** in the same conversation
2. **Establish context**: Tell Nova what the documents are and how they relate
3. **Ask targeted questions** that reference specific documents
4. **Build progressively**: Start with individual document summaries, then cross-reference

Example workflow:
- Upload Q1 and Q2 financial reports
- Ask: "Summarize each report's key findings separately"
- Then: "Compare the two quarters and highlight the three most significant changes"
- Finally: "Draft a variance explanation memo for finance leadership"`,
        },
      ],
      templates: [
        {
          id: 'document-summary-v1',
          title: 'Document Summary',
          description: 'Structured summary of an uploaded document.',
          branch: 'Cross-branch',
          template: `Review the attached document and provide:

1. **Executive Summary** (3-5 sentences)
2. **Key Findings** (bullet points)
3. **Action Items** (if any, with owners if mentioned)
4. **Gaps or Concerns** (information missing or unclear)
5. **Recommended Next Steps**

Audience: {{audience}}
Purpose: {{why_summarizing}}

Cite specific sections or page numbers where possible.`,
        },
        {
          id: 'document-comparison-v1',
          title: 'Document Comparison',
          description: 'Compare two or more uploaded documents.',
          branch: 'Cross-branch',
          template: `Compare the attached documents and provide:

1. **Summary of each document** (2-3 sentences each)
2. **Key differences** (table format: Area | Document A | Document B)
3. **Common themes** across both documents
4. **Recommendations** based on the comparison

Focus area: {{focus_area}}
Context: {{why_comparing}}`,
        },
        {
          id: 'data-extraction-v1',
          title: 'Data Extraction',
          description: 'Extract structured data from an uploaded document or spreadsheet.',
          branch: 'Cross-branch',
          template: `Extract the following information from the attached document:

Data needed: {{what_to_extract}}
Output format: {{table_or_list_or_json}}

Rules:
- Only extract data explicitly stated in the document
- Flag any values that seem inconsistent or unclear
- Note the source location (page, section, or cell reference) for each extracted item
- If requested data is not found, state "Not found in document" rather than guessing`,
        },
      ],
      scenarios: [
        {
          id: 'quarterly-report-analysis',
          title: 'Quarterly Report Analysis',
          branch: 'Office of the Comptroller General',
          audience: 'beginner',
          situation:
            'You need to summarize a 30-page quarterly financial report for your director before a governance meeting.',
          approach: [
            'Upload the PDF to a new Nova conversation.',
            'Ask for a structured summary with executive summary, key findings, and risks.',
            'Request that Nova identify the top 3 variances with explanations.',
            'Ask for a draft speaking note based on the key findings.',
          ],
          samplePrompt:
            'Summarize the attached quarterly financial report. Provide: (1) a 5-sentence executive summary, (2) the top 5 findings, (3) the 3 largest budget variances with likely causes, and (4) recommended questions for the governance meeting.',
          checks: [
            'Are the figures cited actually from the uploaded document?',
            'Did you verify any numerical claims against the source?',
            'Is the summary appropriate for the intended audience level?',
          ],
        },
        {
          id: 'policy-draft-comparison',
          title: 'Policy Draft Comparison',
          branch: 'Regulatory Affairs Sector',
          audience: 'intermediate',
          situation:
            'You have two versions of a policy document and need to identify what changed between drafts.',
          approach: [
            'Upload both document versions in the same conversation.',
            'Ask Nova to summarize each document separately first.',
            'Then request a comparison table of key differences.',
            'Focus the comparison on specific areas relevant to your review.',
          ],
          samplePrompt:
            'I have uploaded two versions of our regulatory policy document (v1 and v2). Please: (1) summarize each version in 3 sentences, (2) create a table showing key differences by section, and (3) highlight any changes that affect compliance requirements.',
          checks: [
            'Are the differences accurately identified from the source documents?',
            'Have you spot-checked at least 2-3 identified changes against the originals?',
          ],
        },
      ],
      checklist: getEnFilesChecklist(protectedBEnabled),
    },
    {
      id: 'context-engineering',
      title: 'Context Engineering for Better Outputs',
      summary: 'Provide the right context package so Nova can reason accurately.',
      icon: 'Layers',
      audiences: ['intermediate'],
      objectives: [
        'Design reusable context packets for recurring workflows.',
        'Control response quality by defining sources, scope, and exclusions.',
        'Separate background context from decision criteria.',
        'Tune GPT-5 controls (reasoning effort and verbosity) to match task complexity.',
      ],
      sections: [
        {
          title: 'Context Packet Pattern',
          body: `For repeatable quality, build a compact context packet:

- **Mission**: why this output is needed now
- **Current state**: what is already known
- **Constraints**: legal, policy, timeline, budget
- **Decision frame**: criteria and trade-offs
- **Source list**: approved references only`,
        },
        {
          title: 'Guard Against Drift',
          body: `Ask Nova to avoid drift by adding guardrails:

- "Do not infer missing facts"
- "Cite the source section for each claim"
- "Ask clarifying questions if context is incomplete"`,
        },
        {
          title: 'Current Model Steering Controls',
          body: `Use the controls available for the selected model and current Nova configuration:

- choose **reasoning effort** based on task complexity and the measured quality needed
- specify the desired response length and detail in the prompt
- define explicit stop conditions for multi-step tasks
- specify output schemas for predictable formatting
- use evaluation cases when updating prompts, agents, or models

Model names and supported controls change. Use the current model selector and visible composer controls as the source of truth.`,
        },
      ],
      templates: [
        {
          id: 'context-packet-v1',
          title: 'Context Packet Starter',
          description: 'Reusable framing block for recurring branch workflows.',
          branch: 'Cross-branch',
          template: `Use this context package before answering:

Mission: {{mission}}
Current state: {{current_state}}
Constraints: {{constraints}}
Decision criteria: {{criteria}}
Approved sources: {{sources}}
Out of scope: {{out_of_scope}}

Task: {{task}}
Output format: {{format}}

If information is missing, ask 3 clarification questions before drafting.`,
        },
        {
          id: 'options-analysis-v1',
          title: 'Options Analysis Prompt',
          description: 'Compares options against explicit decision criteria.',
          branch: 'Expenditure Management Sector',
          template: `Evaluate the following options for {{initiative_name}}.

Options:
{{options_list}}

Decision criteria (weighted):
{{criteria_with_weights}}

Provide:
1) Scoring table
2) Trade-off narrative
3) Recommended option with rationale
4) Risks and mitigations
5) Information required before final approval`,
        },
        {
          id: 'model-steering-controller-v1',
          title: 'Model Steering Controller',
          description: 'Context + control prompt with explicit reasoning and verbosity settings.',
          branch: 'Cross-branch',
          template: `Execute this task with explicit controls.

Task: {{task}}
Audience: {{audience}}
Reasoning effort: {{reasoning_effort}}
Verbosity: {{verbosity}}

Allowed sources:
{{sources}}

Constraints:
{{constraints}}

Output format:
1) Answer
2) Evidence mapping
3) Assumptions and unknowns
4) Next 3 clarifying questions if confidence is low`,
        },
      ],
      scenarios: [
        {
          id: 'ems-options-review',
          title: 'Program Spending Options Review',
          branch: 'Expenditure Management Sector',
          audience: 'intermediate',
          situation:
            'A team needs comparable options before presenting expenditure advice to senior management.',
          approach: [
            'Define weighted criteria before asking for recommendations.',
            'Force a table output for transparent comparison.',
            'Require confidence levels for each claim.',
          ],
          samplePrompt:
            'Compare these spending options using weighted criteria and provide a confidence score per criterion with evidence notes.',
          checks: [
            'Does each score map to cited evidence?',
            'Are policy constraints explicitly represented?',
          ],
        },
        {
          id: 'ras-risk-brief',
          title: 'Regulatory Risk Framing',
          branch: 'Regulatory Affairs Sector',
          audience: 'intermediate',
          situation:
            'You must prepare a short risk framing note for a regulatory proposal before legal review.',
          approach: [
            'Provide known legal and policy constraints up front.',
            'Ask for best-case, expected-case, and worst-case outcomes.',
            'Request a section titled "Requires legal confirmation".',
          ],
          samplePrompt:
            'Draft a regulatory risk framing note with best/expected/worst case outcomes and a dedicated section for legal confirmation items.',
          checks: [
            'Are legal assumptions clearly marked?',
            'Is the recommendation conditional on required validations?',
          ],
        },
      ],
      checklist: [
        'Context packet includes constraints and approved sources.',
        'Prompt asks for clarification when data is missing.',
        'Output uses a decision-ready structure (table + rationale).',
      ],
    },
    {
      id: 'multi-turn-conversations',
      title: 'Effective Multi-turn Conversations',
      summary: 'Iterate, refine, and build on Nova responses for higher-quality outputs.',
      icon: 'MessageSquare',
      audiences: ['intermediate'],
      objectives: [
        'Know when to continue a conversation versus starting fresh.',
        'Use iterative refinement patterns to improve draft quality.',
        'Manage context effectively across long conversations.',
        'Apply critique-revise loops for polished outputs.',
      ],
      sections: [
        {
          title: 'When to Continue vs. Start Fresh',
          body: `**Continue the same conversation** when:
- You are iterating on the same document or deliverable
- You need Nova to remember earlier context or decisions
- You are building up a complex analysis step by step

**Start a new conversation** when:
- You are switching to a completely different task or topic
- The conversation has become long and Nova's responses are getting inconsistent
- You want a fresh perspective without prior context influencing the output
- The previous conversation contained errors you want to avoid carrying forward

Rule of thumb: if your new question requires understanding 3+ previous messages to make sense, stay in the same conversation. If it stands alone, start fresh.`,
        },
        {
          title: 'Iterative Refinement',
          body: `The most effective Nova users rarely accept the first response. Instead, they refine:

**The Critique-Revise Loop:**
1. Get an initial draft
2. Review it and identify specific issues
3. Ask Nova to fix those exact issues
4. Repeat until satisfied

**Effective refinement prompts:**
- "The tone is too formal. Rewrite the second paragraph in plain language."
- "Add a risks section between the analysis and recommendation."
- "The third bullet point is vague. Make it more specific with a concrete example."
- "Shorten the executive summary to 3 sentences maximum."

**Avoid vague feedback:**
- Bad: "Make it better"
- Good: "The recommendation needs stronger evidence. Add 2 supporting data points and acknowledge the main counterargument."`,
        },
        {
          title: 'Managing Long Conversations',
          body: `As conversations grow, keep them productive:

- **Summarize periodically**: "Summarize what we have so far before we continue."
- **Set checkpoints**: "Let's pause and confirm the approach before drafting the full document."
- **Redirect explicitly**: "Ignore the earlier version. Use this updated approach instead: ..."
- **Consolidate**: "Combine the best parts of versions 2 and 4 into a final draft."

Watch for signs of context degradation:
- Nova starts repeating earlier mistakes you already corrected
- Responses contradict instructions from earlier in the conversation
- Quality drops noticeably compared to earlier responses

When this happens, start a new conversation with a clear summary of your requirements and the best version of your draft so far.`,
        },
      ],
      templates: [
        {
          id: 'iterative-draft-v1',
          title: 'Iterative Draft Refinement',
          description: 'A structured approach to improving a draft through multiple rounds.',
          branch: 'Cross-branch',
          template: `Review the draft I just provided and give me:

1. **Strengths** (2-3 things that work well)
2. **Weaknesses** (2-3 specific issues)
3. **Revised version** incorporating your suggested improvements

Focus on: {{focus_area}}
Target audience: {{audience}}
Tone: {{desired_tone}}

After the revision, explain what you changed and why.`,
        },
        {
          id: 'structured-feedback-v1',
          title: 'Structured Feedback Request',
          description: 'Ask Nova to critique your work against specific criteria.',
          branch: 'Cross-branch',
          template: `Act as a critical reviewer. Evaluate the following draft against these criteria:

1. Clarity: Is the main message immediately obvious?
2. Evidence: Are claims supported with specific data or sources?
3. Completeness: Are there gaps in the analysis or missing perspectives?
4. Tone: Is it appropriate for {{audience}}?
5. Actionability: Are the recommendations specific and implementable?

Draft:
"""
{{paste_draft_here}}
"""

Provide a score (Strong / Adequate / Needs Work) for each criterion with specific feedback.`,
        },
      ],
      scenarios: [
        {
          id: 'briefing-note-refinement',
          title: 'Refining a Briefing Note',
          branch: 'Priorities and Planning Sector',
          audience: 'intermediate',
          situation:
            'Your first draft of a briefing note is too long and the recommendations are vague. You need to tighten it up before your director reviews it.',
          approach: [
            'Share the full draft with Nova and ask for a critical review.',
            'Address the specific weaknesses Nova identifies, one at a time.',
            'Ask Nova to shorten the document while preserving key arguments.',
            'Do a final pass requesting plain-language improvements.',
          ],
          samplePrompt:
            'Review this briefing note draft. It needs to be shorter (under 500 words) and the three recommendations need to be more specific with concrete next steps, timelines, and responsible parties. Keep the current structure but tighten every section.',
          checks: [
            'Is the final version under the target word count?',
            'Do the recommendations include specific actions, timelines, and owners?',
            'Has the substance been preserved despite the shortening?',
          ],
        },
        {
          id: 'presentation-building',
          title: 'Building a Presentation Iteratively',
          branch: 'Corporate Services',
          audience: 'intermediate',
          situation:
            'You need to create a 10-slide presentation for a deputy minister meeting, building it slide by slide with Nova.',
          approach: [
            'Start by outlining the presentation structure with Nova.',
            'Generate content for each slide individually.',
            'Ask Nova to ensure consistent messaging across all slides.',
            'Request a final review focusing on executive-level appropriateness.',
          ],
          samplePrompt:
            'We have outlined 10 slides for the DM presentation. Now generate the speaking notes for slides 3-5 (the analysis section). Each slide should have 3 bullet points maximum and 30-second speaking notes. Maintain the narrative thread established in slides 1-2.',
          checks: [
            'Do the slides tell a coherent story from start to finish?',
            'Are speaking notes concise enough for the time allocated?',
            'Is the content appropriate for a deputy minister audience?',
          ],
        },
      ],
      checklist: [
        'I provide specific feedback rather than vague "make it better" requests.',
        'I start fresh conversations when context becomes too long or inconsistent.',
        'I verify that revisions preserve the substance while improving the form.',
      ],
    },
    {
      id: 'policy-and-security',
      title: 'Policy and Security Guardrails',
      summary: 'Apply responsible-use controls in every Nova workflow.',
      icon: 'ShieldCheck',
      audiences: ['beginner', 'intermediate'],
      objectives: [
        'Prevent sensitive data exposure by design.',
        'Use branch review checkpoints before distribution.',
        'Document confidence and limitations in outputs.',
      ],
      sections: [
        {
          title: 'Safe Input Discipline',
          body: getEnPolicyInputBody(protectedBEnabled),
        },
        {
          title: 'Responsible Output Handling',
          body: `Treat Nova output as a draft artifact:

- verify policy claims against official references
- route through normal approvals
- add traceability notes for key statements
- never publish without human sign-off`,
        },
        {
          title: 'Protected B Workflow',
          body: getEnPolicyWorkflowBody(protectedBEnabled),
        },
      ],
      templates: [
        {
          id: 'safe-red-team-v1',
          title: 'Safety Red-Team Check',
          description: 'Second-pass check for policy and security issues before sharing.',
          branch: 'Internal Services',
          template: `Review this draft for policy and security risks.

Draft:
{{draft_text}}

Return:
1) Potential policy conflicts
2) Potential security/privacy concerns
3) Statements requiring source verification
4) Suggested safer wording
5) Approval path checkpoints`,
        },
      ],
      scenarios: [
        {
          id: 'pmcd-hr-note',
          title: 'People Management Guidance Note',
          branch: 'People Management and Community Development Sector',
          audience: 'beginner',
          situation:
            'A team is drafting HR guidance and needs to avoid overconfident language on policy interpretation.',
          approach: [
            'Ask Nova for plain-language draft only, not final interpretation.',
            'Require "requires policy authority confirmation" flags.',
            'Route final content through HR policy owners.',
          ],
          samplePrompt:
            'Draft HR guidance in plain language and flag any statement requiring policy authority confirmation before publication.',
          checks: [
            'Are authoritative references listed?',
            'Does the note avoid definitive legal interpretation?',
          ],
        },
        {
          id: 'gos-incident-summary',
          title: 'Operations Incident Summary',
          branch: 'Government Operations Sector',
          audience: 'intermediate',
          situation:
            'You need an internal incident summary without exposing sensitive operational details.',
          approach: [
            'Use abstracted descriptors instead of sensitive identifiers.',
            'Ask for a public-safe and internal-only split in the draft.',
            'Require unresolved issues at the end.',
          ],
          samplePrompt:
            'Create a two-part incident summary: (A) public-safe language and (B) internal follow-up items with no sensitive identifiers.',
          checks: [
            'Does the text avoid details not required for the audience?',
            'Are unresolved items assigned to owners?',
          ],
        },
      ],
      checklist: getEnPolicyChecklist(protectedBEnabled),
    },
    {
      id: 'branch-playbooks',
      title: 'Branch Playbooks (Priority Use Cases)',
      summary: 'Practical prompt patterns aligned to high-frequency TBS branch workflows.',
      icon: 'BookMarked',
      audiences: ['beginner', 'intermediate', 'pro'],
      objectives: [
        'Reuse tested prompt structures for common branch deliverables.',
        'Accelerate drafting while preserving governance and review quality.',
        'Adapt prompts by audience: analyst, director, executive, ministerial support.',
      ],
      sections: [
        {
          title: 'How to Use Playbooks',
          body: `Each playbook contains:

- a use case title
- a branch anchor
- a suggested prompt
- validation checks before release

Start with the closest playbook, then adapt context and constraints for your file.`,
        },
      ],
      templates: [
        {
          id: 'playbook-exec-summary-v1',
          title: 'Executive Summary Playbook',
          description: 'Converts long material into a decision-focused executive summary.',
          branch: 'Priorities and Planning Sector',
          template: `Create an executive summary for {{document_type}}.

Audience: {{audience}}
Decision required: {{decision_required}}
Deadline: {{deadline}}

Output:
- 5-bullet summary
- decision options
- risks and mitigations
- recommendation
- questions for follow-up`,
        },
        {
          id: 'playbook-committee-brief-v1',
          title: 'Committee Brief Playbook',
          description: 'Structured briefing pack format for governance committees.',
          branch: 'Corporate Services Sector',
          template: `Draft a committee brief for {{committee_name}}.

Topic: {{topic}}
Current status: {{status}}
Decision points: {{decision_points}}
Dependencies: {{dependencies}}

Include:
1) Context
2) Analysis
3) Recommendation
4) Risks
5) Required approvals`,
        },
      ],
      scenarios: [
        {
          id: 'playbook-01',
          title: 'Expenditure Decision Prep',
          branch: 'Expenditure Management Sector',
          audience: 'intermediate',
          situation: 'Prepare options for expenditure recommendation with trade-offs.',
          approach: [
            'Use weighted criteria.',
            'Present options table.',
            'Flag fiscal assumptions.',
          ],
          samplePrompt:
            'Prepare a decision brief with three expenditure options, weighted criteria, fiscal assumptions, and recommendation.',
          checks: ['Assumptions are testable.', 'Recommendation aligns with stated criteria.'],
        },
        {
          id: 'playbook-02',
          title: 'Financial Controls Messaging',
          branch: 'Office of the Comptroller General',
          audience: 'beginner',
          situation: 'Draft messaging on financial controls for internal stakeholders.',
          approach: [
            'Request plain-language version.',
            'Keep requirements and rationale paired.',
            'End with compliance checkpoints.',
          ],
          samplePrompt:
            'Draft internal guidance on updated financial controls in plain language with compliance checkpoints.',
          checks: ['Control owners are named.', 'Ambiguous requirements are removed.'],
        },
        {
          id: 'playbook-03',
          title: 'Digital Service Progress Brief',
          branch: 'Office of the Chief Information Officer',
          audience: 'intermediate',
          situation: 'Summarize progress and blockers for digital service modernization.',
          approach: [
            'Use milestone timeline.',
            'Separate completed/in progress/blocked.',
            'Add dependency owners.',
          ],
          samplePrompt:
            'Summarize digital modernization progress with milestone timeline, blocker owners, and next decisions needed this month.',
          checks: ['Blockers are actionable.', 'Dependencies are assigned.'],
        },
        {
          id: 'playbook-04',
          title: 'Regulatory Proposal Snapshot',
          branch: 'Regulatory Affairs Sector',
          audience: 'intermediate',
          situation: 'Create a concise proposal snapshot before interdepartmental discussion.',
          approach: [
            'Request benefits, risks, and implementation burden.',
            'Require legal and policy confirmation section.',
          ],
          samplePrompt:
            'Create a regulatory proposal snapshot covering objective, impacts, risks, implementation burden, and confirmation items.',
          checks: ['Risks include mitigation options.', 'Legal caveats are explicit.'],
        },
        {
          id: 'playbook-05',
          title: 'Workforce Policy Communications Draft',
          branch: 'People Management and Community Development Sector',
          audience: 'beginner',
          situation: 'Draft communication to managers on workforce policy updates.',
          approach: [
            'Use manager-facing plain language.',
            'Separate required actions from background.',
          ],
          samplePrompt:
            'Draft manager communication for workforce policy updates with required actions, deadlines, and support channels.',
          checks: ['Actions are measurable.', 'Tone is neutral and clear.'],
        },
        {
          id: 'playbook-06',
          title: 'Operations Readiness Summary',
          branch: 'Government Operations Sector',
          audience: 'intermediate',
          situation: 'Produce readiness summary for an upcoming operational milestone.',
          approach: [
            'Summarize readiness by capability area.',
            'Ask for amber/red focus with mitigation plan.',
          ],
          samplePrompt:
            'Prepare an operations readiness summary by capability area with amber/red risks and mitigations.',
          checks: ['Mitigations have owners.', 'Open risks include trigger conditions.'],
        },
        {
          id: 'playbook-07',
          title: 'Strategic Priorities Brief',
          branch: 'Priorities and Planning Sector',
          audience: 'pro',
          situation: 'Support executive planning cycle with concise priorities brief.',
          approach: [
            'Anchor to strategic outcomes.',
            'Include sequencing and dependency map.',
            'Ask for options to de-scope.',
          ],
          samplePrompt:
            'Draft a strategic priorities brief with sequencing options, dependency map, and de-scope recommendations.',
          checks: ['Priorities map to outcomes.', 'De-scope impacts are stated.'],
        },
        {
          id: 'playbook-08',
          title: 'Internal Services Decision Note',
          branch: 'Corporate Services / Internal Services',
          audience: 'intermediate',
          situation: 'Prepare internal services decision note for governance review.',
          approach: [
            'Include cost, timeline, and resourcing impact.',
            'Provide recommended path and fallback path.',
          ],
          samplePrompt:
            'Draft an internal services decision note with primary recommendation, fallback option, and implementation impacts.',
          checks: ['Recommendation includes trade-offs.', 'Dependencies are explicit.'],
        },
        {
          id: 'playbook-09',
          title: 'Results Reporting Draft',
          branch: 'Results and Delivery Teams',
          audience: 'beginner',
          situation: 'Draft a results reporting summary from multiple source notes.',
          approach: [
            'Normalize metrics definitions before summarizing.',
            'Ask Nova to list comparability caveats.',
          ],
          samplePrompt:
            'Create a results summary with normalized metric definitions and caveats where comparison is limited.',
          checks: ['Metric definitions are explicit.', 'Caveats are not hidden in footnotes.'],
        },
        {
          id: 'playbook-10',
          title: 'Procurement Governance Brief',
          branch: 'Procurement and Materiel Teams',
          audience: 'intermediate',
          situation: 'Prepare procurement governance brief with risk and fairness controls.',
          approach: [
            'Request compliance checklist in output.',
            'Include fairness and transparency safeguards.',
          ],
          samplePrompt:
            'Draft a procurement governance brief including compliance checkpoints, fairness safeguards, and unresolved issues.',
          checks: [
            'Compliance checkpoints are actionable.',
            'Safeguards are specific and testable.',
          ],
        },
      ],
      checklist: [
        'Selected playbook matches the branch workflow and audience.',
        'Prompt includes branch-specific constraints and approvals.',
        'Output is reviewed by accountable owner before distribution.',
      ],
    },
    {
      id: 'review-and-quality',
      title: 'Review, Validation, and Quality Control',
      summary: 'Apply a repeatable QA process before publishing or escalating content.',
      icon: 'SearchCheck',
      audiences: ['intermediate', 'pro'],
      objectives: [
        'Detect hallucinations, unsupported claims, and inconsistent logic.',
        'Create a lightweight quality gate for branch teams.',
        'Improve trust by documenting evidence and uncertainty.',
      ],
      sections: [
        {
          title: 'Three-Pass QA Method',
          body: `Run these passes in order:

1. **Factual pass**: verify claims and numbers against source material.
2. **Policy pass**: check alignment with policy and governance requirements.
3. **Audience pass**: confirm tone, clarity, and decision usefulness.`,
        },
        {
          title: 'Quality Gate Checklist',
          body: `Before final sign-off:

- evidence is cited for high-impact claims
- uncertainty is explicit, not hidden
- recommendation follows from analysis
- unresolved decisions are clearly assigned`,
        },
      ],
      templates: [
        {
          id: 'qa-check-v1',
          title: 'Draft QA Reviewer',
          description: 'Structured reviewer prompt for factual, policy, and audience checks.',
          branch: 'Cross-branch',
          template: `Review this draft in three passes: factual, policy, audience.

Draft:
{{draft_text}}

Return:
- Confirmed statements
- Unsupported statements
- Policy concerns
- Clarity issues
- Required revisions before approval`,
        },
      ],
      scenarios: [
        {
          id: 'qa-scenario-1',
          title: 'Pre-briefing Quality Gate',
          branch: 'Executive Services',
          audience: 'pro',
          situation: 'You must quality-check a briefing package hours before senior review.',
          approach: [
            'Run QA prompt with source excerpts included.',
            'Prioritize high-risk claims first.',
            'Produce a short correction list.',
          ],
          samplePrompt:
            'Perform a high-risk QA review on this briefing package and return only must-fix items before executive review.',
          checks: [
            'Must-fix issues are separated from optional edits.',
            'All must-fix issues map to source evidence.',
          ],
        },
        {
          id: 'cross-branch-policy-review',
          title: 'Cross-Branch Policy Review',
          branch: 'Regulatory Affairs Sector',
          audience: 'intermediate',
          situation:
            'A policy proposal needs review from multiple branch perspectives before going to a TB submission.',
          approach: [
            'Ask Nova to review the document from each stakeholder perspective sequentially.',
            'Request a consolidated issues table with severity ratings.',
            'Have Nova draft response notes for each identified concern.',
            'Do a final coherence check on the complete package.',
          ],
          samplePrompt:
            'Review this policy proposal from three perspectives: (1) financial impact (OCG lens), (2) digital implementation feasibility (OCIO lens), and (3) people management implications (PMCD lens). For each perspective, identify 2-3 concerns and rate their severity as High/Medium/Low.',
          checks: [
            'Does each perspective reflect genuine concerns of that branch?',
            'Are severity ratings justified with specific reasoning?',
            'Have you verified that the policy text actually supports the identified concerns?',
          ],
        },
        {
          id: 'data-accuracy-validation',
          title: 'Data Accuracy Validation',
          branch: 'Expenditure Management Sector',
          audience: 'pro',
          situation:
            'A financial summary document contains multiple data points that need verification before the ADM signs off.',
          approach: [
            'Upload the source data alongside the summary document.',
            'Ask Nova to cross-reference each data point in the summary against the source.',
            'Request a discrepancy report in table format.',
            'Have Nova suggest corrected values with source citations.',
          ],
          samplePrompt:
            'Cross-reference the data points in the attached summary memo against the source spreadsheet. Create a table with columns: Data Point | Summary Value | Source Value | Match (Yes/No) | Notes. Flag any discrepancies and suggest corrections.',
          checks: [
            'Did you independently verify at least the flagged discrepancies?',
            'Are the source citations accurate and traceable?',
            'Were any data points in the summary not found in the source?',
          ],
        },
      ],
      checklist: [
        'High-impact claims are source-verified.',
        'Policy-sensitive statements include validation notes.',
        'Decision recommendation is evidence-based and bounded by uncertainty.',
      ],
    },
    {
      id: 'advanced-operations',
      title: 'Advanced Operations (Enabled Features)',
      summary:
        'Use advanced Nova capabilities responsibly where enabled: file context, reusable prompt workflows, and structured output controls.',
      icon: 'Zap',
      audiences: ['pro'],
      objectives: [
        'Design reusable workflows for recurring branch tasks.',
        'Combine file context and prompt templates for higher precision.',
        'Capture team learning through versioned prompt improvements.',
      ],
      sections: [
        {
          title: 'Workflow Design Pattern',
          body: `For advanced users, break complex work into stages:

- Stage 1: ingest and normalize source material
- Stage 2: generate analysis with explicit criteria
- Stage 3: run QA prompt and produce final draft

Use the same template sequence for repeatable quality.`,
        },
        {
          title: 'Prompt Library Governance',
          body: `When publishing shared prompts:

- include intended audience and branch use case
- include known limitations
- update examples after policy changes
- track versions and owners`,
        },
        {
          title: 'Agentic Reliability Pattern',
          body: `For higher-stakes tasks, use a model-independent reliability pattern:

- ask the model to list assumptions before finalizing
- separate planning from execution steps
- include an explicit "need more info" branch
- require a final self-check against the requested schema`,
        },
      ],
      templates: [
        {
          id: 'advanced-workflow-v1',
          title: 'Three-Stage Workflow Controller',
          description: 'Coordinates ingestion, analysis, and QA in one controlled prompt flow.',
          branch: 'Cross-branch',
          template: `Run this workflow in sequence:

Stage 1 - Normalize sources:
{{source_material}}

Stage 2 - Analyze against criteria:
{{criteria}}

Stage 3 - QA gate:
- unsupported claims
- policy concerns
- clarity issues

Final output:
{{final_output_format}}`,
        },
      ],
      scenarios: [
        {
          id: 'advanced-scenario-1',
          title: 'Prompt Group Improvement Cycle',
          branch: 'Cross-branch advanced users',
          audience: 'pro',
          situation: 'Your team wants to reduce draft-review cycles for recurring deliverables.',
          approach: [
            'Start with baseline prompt and capture failure cases.',
            'Tune context packet and constraints after each review cycle.',
            'Promote stable version into shared prompt group.',
          ],
          samplePrompt:
            'Given these reviewer comments, improve this prompt template to reduce ambiguity and produce more decision-ready drafts.',
          checks: [
            'Prompt revisions address specific failure patterns.',
            'Version notes explain what changed and why.',
          ],
        },
        {
          id: 'multi-stage-document-pipeline',
          title: 'Multi-Stage Document Pipeline',
          branch: 'Office of the Chief Information Officer',
          audience: 'pro',
          situation:
            'You need to process a batch of project status reports through a consistent analysis pipeline.',
          approach: [
            'Design a 3-stage prompt chain: intake → analysis → QA.',
            'Test the chain with one document before processing the batch.',
            'Use consistent output schemas at each stage for comparability.',
            'Build a final synthesis prompt that aggregates individual analyses.',
          ],
          samplePrompt:
            'Stage 1 (Intake): Extract from this project status report: project name, RAG status, key risks (max 3), blockers (max 3), and next milestone with date. Output as JSON. Stage 2 (Analysis): Using the extracted data, assess whether the project is on track and identify the single highest-priority action. Stage 3 (QA): Review the analysis against the original report and flag any unsupported claims.',
          checks: [
            'Does each stage produce consistent output that feeds cleanly into the next?',
            'Have you validated the pipeline against at least 2 different input documents?',
            'Are the QA stage results actually catching errors from earlier stages?',
          ],
        },
        {
          id: 'prompt-template-governance',
          title: 'Prompt Template Governance',
          branch: 'Cross-branch',
          audience: 'pro',
          situation:
            'Your team has created 15+ prompt templates and needs a governance process to maintain quality and consistency.',
          approach: [
            'Ask Nova to review each template against a quality rubric.',
            'Identify templates with overlapping purposes for consolidation.',
            'Create a versioning and change log structure.',
            'Draft a template governance policy for team adoption.',
          ],
          samplePrompt:
            'Review these 5 prompt templates and evaluate each against: (1) clarity of instructions, (2) appropriate use of variables, (3) output schema specificity, (4) alignment with TBS tone guidelines. Score each 1-5 and recommend specific improvements. Also identify any templates that overlap in purpose and should be consolidated.',
          checks: [
            'Are the quality scores consistent and justified?',
            'Do the improvement recommendations address actual weaknesses?',
            'Is the governance process practical for your team size?',
          ],
        },
      ],
      checklist: [
        'Workflow uses enabled Nova features only.',
        'Shared prompts include owner, audience, and limitations.',
        'Template updates are versioned after reviewer feedback.',
      ],
    },
  ],
  resources: [
    {
      id: 'tbs-responsible-ai',
      label: 'Responsible use of generative AI (Government of Canada)',
      description: 'Baseline guidance for safe and accountable use in public service work.',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-generative-ai.html',
    },
    {
      id: 'nova-terms',
      label: 'Nova Terms and Conditions',
      description: 'Open the in-app Terms and Conditions modal used for Nova access.',
      href: '#terms',
    },
    {
      id: 'nova-data-handling-notice',
      label: 'Nova Data Handling and Privacy Notice',
      description:
        'Review how Nova handles conversations, files, memories, access, retention, service providers, and incidents.',
      href: '#privacy',
    },
    {
      id: 'prompt-library',
      label: 'Nova Prompt Library',
      description: 'Browse and adapt shared prompts for recurring TBS workflows.',
      href: '/prompts',
    },
    {
      id: 'openai-prompt-best-practices',
      label: 'OpenAI Prompt Engineering Best Practices',
      description: 'Official OpenAI API prompting fundamentals adapted in this Learning Hub.',
      href: 'https://help.openai.com/en/articles/6654000-best-practices-for-prompt-engineering-with-the-openai-api',
    },
    {
      id: 'gc-generative-ai-daily-work',
      label: 'Generative AI in your daily work (Government of Canada)',
      description: 'Practical guidance for using generative AI responsibly in public-service work.',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/generative-ai-your-daily-work.html',
    },
    {
      id: 'openai-current-model-guide',
      label: 'OpenAI Current Model Guide',
      description: 'Current official model guidance; confirm which controls Nova exposes.',
      href: 'https://developers.openai.com/api/docs/guides/latest-model',
    },
    {
      id: 'openai-deep-research',
      label: 'OpenAI Deep Research Guide',
      description:
        'External background on planning, sources, progress, and cited research reports.',
      href: 'https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt',
    },
    {
      id: 'openai-academy',
      label: 'OpenAI Academy',
      description: 'External learning resources covering foundations, applied AI, and workflows.',
      href: 'https://openai.com/academy/',
    },
    {
      id: 'gc-agentic-ai-guide',
      label: 'GC Guide on Agentic Artificial Intelligence',
      description:
        'Current GC guidance on bounded autonomy, recoverability, permissions, monitoring, and human checkpoints.',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-agentic-artificial-antelligence.html',
    },
    {
      id: 'csps-generative-ai',
      label: 'CSPS: Using Generative AI in the Government of Canada',
      description: 'Current foundational Government of Canada course (DDN321).',
      href: 'https://catalogue.csps-efpc.gc.ca/product?catalog=DDN321&cm_locale=en',
    },
    {
      id: 'gc-ai-strategy',
      label: 'AI Strategy for the Federal Public Service 2025–2027',
      description: 'Strategic context for responsible adoption, talent, infrastructure, and trust.',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/gc-ai-strategy-overview.html',
    },
    {
      id: 'openai-workspace-agents',
      label: 'OpenAI Academy: Workspace Agents',
      description:
        'External agent-learning material; apply Nova classification, permission, and governance rules.',
      href: 'https://academy.openai.com/public/clubs/work-users-ynjqu/resources/workspace-agents',
    },
  ],
});

const getEnContent = (protectedBEnabled = false): LearningHubContent =>
  buildLearningHubContent(getEnDraft(protectedBEnabled), getEnAcademyExtension(protectedBEnabled));

const enContent = getEnContent();

export { getEnContent };
export default enContent;
