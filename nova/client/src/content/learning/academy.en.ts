import {
  ACADEMY_CONTENT_VERSION,
  ACADEMY_LAST_VERIFIED_AT,
  attachLabInstructionIds,
  createModuleMetadata,
} from './academy.shared';
import type { LearningAcademyExtension, LearningModuleDraft } from './types';

const additionalModules: LearningModuleDraft[] = [
  {
    id: 'research-and-evidence',
    title: 'Research and Evidence',
    summary:
      'Choose the right research workflow, shape a defensible plan, inspect sources, and turn evidence into a reviewable deliverable.',
    icon: 'SearchCheck',
    audiences: ['beginner', 'intermediate', 'pro'],
    objectives: [
      'Choose between Web Search, Deep Research, source analysis, and uploaded evidence.',
      'Review a research plan before investing time in a long-running task.',
      'Judge source authority, relevance, recency, and support for each material claim.',
      'Produce an evidence trail that another person can inspect and challenge.',
    ],
    sections: [
      {
        title: 'Choose the smallest sufficient workflow',
        body: `Use the tool that matches the evidence burden:

- **Web Search** in an **Unclassified** conversation for a focused, current question that can be answered from a small number of public sources, when the tool is enabled.
- **Deep Research** in an **Unclassified** conversation for a broader public-source question that needs a plan, many sources, synthesis, and a cited report, when the workflow is enabled.
- **Source Analysis** in a **Protected B** conversation when Protected B research is enabled and you have attached a file or selected a Knowledge Base. It stays within those selected sources and does not search the public web.
- **No external tool** when the task is drafting, transforming, or reasoning only from context you already supplied.

Public Web Search and Deep Research are unavailable in Protected B. Availability also depends on the selected mode, agent, permissions, and current Nova configuration. Check the tools shown in the composer instead of assuming that a capability is enabled.`,
      },
      {
        title: 'Plan before collecting',
        body: `A defensible research request states the decision, scope, time period, jurisdiction, required source types, exclusions, and output format. For a substantial task, ask Nova to propose a plan first.

Review the plan for:

1. missing perspectives or affected groups
2. primary sources and authoritative GC material
3. recency requirements
4. claims that need corroboration
5. a stopping rule and known limitations`,
      },
      {
        title: 'Inspect the evidence, not only the prose',
        body: `A citation is not proof by itself. Open material sources and confirm that they support the nearby claim. Distinguish direct evidence from Nova's inference, record unresolved conflicts, and avoid presenting a search snippet as the source.

For official work, preserve a compact evidence table with the claim, source, date, relevant passage or data point, confidence, and reviewer note.`,
      },
    ],
    templates: [
      {
        id: 'research-plan-v1',
        title: 'Research Plan Before Search',
        description: 'Define the evidence standard and review the plan before research begins.',
        branch: 'Cross-branch',
        template: `Decision or deliverable: {{what_this_research_will_support}}
Research question: {{specific_question}}
Scope: {{jurisdiction_time_period_and_exclusions}}
Required sources: {{primary_gc_and_other_authoritative_sources}}
Perspectives to include: {{stakeholders_or_competing_views}}

Before researching, propose a short plan with:
1. sub-questions
2. source strategy
3. likely evidence gaps
4. validation steps
5. output structure

Wait for my approval of the plan before continuing.`,
      },
      {
        id: 'evidence-matrix-v1',
        title: 'Evidence Matrix',
        description: 'Map every material claim to inspectable evidence and uncertainty.',
        branch: 'Cross-branch',
        template: `Using only the sources available in this conversation, build an evidence matrix with columns for:
- claim
- source title and link or file name
- publication date
- evidence that supports the claim
- direct evidence or inference
- confidence and limitation
- follow-up required

Do not invent a source. Mark unsupported claims clearly.`,
      },
    ],
    scenarios: [
      {
        id: 'research-policy-options',
        title: 'Research policy options with an auditable trail',
        branch: 'Policy and Programs',
        audience: 'intermediate',
        situation:
          'An analyst needs current evidence for an options note and must show how each recommendation is supported.',
        approach: [
          'Define the decision, scope, source hierarchy, and date range.',
          'Review the research plan before running a broad search.',
          'Inspect primary sources and record conflicting findings.',
          'Separate sourced facts, analysis, and recommendations in the final note.',
        ],
        samplePrompt:
          'Propose a research plan for the decision described below. Prioritize current Government of Canada primary sources and identify where independent corroboration is needed. Do not begin the research until I approve the plan.',
        checks: [
          'Does every material factual claim have an inspectable source?',
          'Are inferences labelled and uncertainty preserved?',
          'Were the source dates and jurisdictions checked?',
        ],
      },
    ],
    checklist: [
      'I selected the smallest workflow that meets the evidence burden.',
      'I reviewed the plan, scope, sources, and stopping rule.',
      'I opened and checked the sources supporting material claims.',
      'I separated evidence, inference, and recommendation.',
    ],
  },
  {
    id: 'agents-skills-and-workflows',
    title: 'Agents, Skills, and Reusable Workflows',
    summary:
      'Turn a repeatable task into a governed agent workflow, add only the capabilities it needs, and test it before sharing.',
    icon: 'Bot',
    audiences: ['intermediate', 'pro'],
    objectives: [
      'Distinguish an agent, a Skill, a subagent, a tool, and a one-time prompt.',
      'Use Agent Builder to define instructions, knowledge, capabilities, and boundaries.',
      'Design handoffs and subagent work around clear ownership and acceptance criteria.',
      'Test normal, edge, and prohibited cases before a workflow is shared.',
    ],
    sections: [
      {
        title: 'Choose the right reusable building block',
        body: `Use a **prompt** for a reusable instruction that still benefits from user judgment each time. Use a **Skill** for a repeatable method, checklist, or domain procedure that an enabled agent can apply. Use an **agent** when a durable role needs its own instructions, knowledge, tools, and boundaries. Use a **subagent** when a bounded part of a larger task can be delegated and returned with clear evidence.

Do not create an agent merely to store one prompt. Reuse the smallest building block that makes the work safer and more consistent.`,
      },
      {
        title: 'Build from an outcome and boundary',
        body: `In Agent Builder, begin with the user, decision, deliverable, allowed evidence, and prohibited actions. Then add only the knowledge and capabilities needed to accomplish that outcome.

Instructions should define:

- purpose and intended users
- inputs and classification boundary
- workflow and required checkpoints
- output contract
- source and citation rules
- escalation and refusal conditions
- human approval before consequential use
- bounded autonomy, least privilege, and explicit action limits
- recoverability through previews, versioning, rollback, stop controls, and an incident path`,
      },
      {
        title: 'Test before sharing',
        body: `Create a small evaluation set with a normal case, missing-context case, conflicting-source case, classification-risk case, and a request outside the agent's authority. Record expected behaviour before testing. For an agent that can act, test human checkpoints, permission boundaries, logs, stop behaviour, and recovery from a failed or partial action.

Treat a successful demo as evidence for one case, not proof that the workflow is production-ready. Re-test when instructions, models, tools, Skills, or policy constraints change.`,
      },
    ],
    templates: [
      {
        id: 'agent-design-brief-v1',
        title: 'Agent Design Brief',
        description: 'Define an agent before opening the builder.',
        branch: 'Cross-branch',
        template: `Agent outcome: {{repeatable_outcome}}
Intended users: {{roles}}
Allowed inputs and classification: {{boundary}}
Authoritative knowledge: {{sources}}
Required capabilities: {{minimum_tools_or_skills}}
Prohibited actions: {{what_it_must_never_do}}
Human approval point: {{approval_before_use}}
Output contract: {{format_evidence_and_quality_bar}}

Propose five evaluation cases, including one missing-context case and one prohibited request.`,
      },
    ],
    scenarios: [
      {
        id: 'agent-briefing-reviewer',
        title: 'Design a briefing-note review agent',
        branch: 'Cross-branch',
        audience: 'pro',
        situation:
          'A team repeatedly checks briefing notes for structure, evidence, bilingual readiness, and approval risks.',
        approach: [
          'Define the review outcome and what remains a human decision.',
          'Add the approved rubric as knowledge or a Skill.',
          'Avoid unnecessary external tools and publication actions.',
          'Test strong, weak, incomplete, and out-of-scope notes.',
        ],
        samplePrompt:
          'Help me design a review agent that applies the attached rubric, cites the section behind every finding, and never approves a document on behalf of an accountable official.',
        checks: [
          'Does the agent stay within the classification and authority boundary?',
          'Can a reviewer trace each finding to the submitted note and rubric?',
          'Does the agent ask for missing context instead of inventing it?',
        ],
      },
    ],
    checklist: [
      'The reusable building block is no more complex than the task requires.',
      'Instructions define inputs, evidence, output, boundaries, and escalation.',
      'Only necessary capabilities are enabled.',
      'Normal, edge, prohibited, and regression cases have been tested.',
      'A named human remains accountable for consequential use and publication.',
    ],
  },
  {
    id: 'accessibility-and-official-languages',
    title: 'Accessibility and Official Languages',
    summary:
      'Use Nova to support bilingual and accessible work while keeping linguistic, subject-matter, and publishing review with people.',
    icon: 'Languages',
    audiences: ['beginner', 'intermediate', 'pro'],
    objectives: [
      'Request parallel English and French outputs with a shared structure and terminology.',
      'Review meaning, tone, terminology, and audience fit in both languages.',
      'Use accessible headings, links, tables, and plain-language structure.',
      'Recognize that generated translation and accessibility suggestions still require expert review.',
    ],
    sections: [
      {
        title: 'Design bilingual work as one deliverable',
        body: `Provide the approved terminology, audience, purpose, and reference material. Ask Nova to preserve meaning and structure rather than translating word by word. For important communications, compare both versions against the source and have qualified people review each official-language version.

Do not assume that fluent wording guarantees equivalent policy meaning. Flag terms with no confirmed translation instead of guessing.`,
      },
      {
        title: 'Ask for accessible structure early',
        body: `Accessibility is easier when it is part of the first draft. Request descriptive headings, short paragraphs, meaningful link text, simple tables, plain language, and alternatives for information conveyed by colour or layout.

Nova can identify likely issues, but automated suggestions do not replace testing, document-authoring guidance, or an accessibility review.`,
      },
    ],
    templates: [
      {
        id: 'bilingual-accessible-review-v1',
        title: 'Bilingual and Accessible Review',
        description: 'Review two language versions without silently rewriting policy meaning.',
        branch: 'Cross-branch',
        template: `Review the English and French drafts below as paired versions.

Check:
1. equivalent meaning and commitments
2. approved terminology and acronyms
3. audience-appropriate tone and plain language
4. descriptive headings and meaningful links
5. tables or formatting that may create accessibility barriers

Return a bilingual issue table. Quote only the minimum text needed to locate each issue. Do not silently resolve an ambiguous policy term; flag it for a qualified reviewer.`,
      },
    ],
    scenarios: [
      {
        id: 'bilingual-service-update',
        title: 'Review a bilingual service update',
        branch: 'Communications',
        audience: 'intermediate',
        situation:
          'A public-facing service update must communicate the same action and deadline in both official languages and work with assistive technology.',
        approach: [
          'Supply both drafts, approved terminology, and the intended action.',
          'Request an issue table rather than an untraceable full rewrite.',
          'Resolve terminology questions with the appropriate language authority.',
          'Complete accessibility and publishing review in the normal workflow.',
        ],
        samplePrompt:
          'Compare these paired drafts for equivalent meaning, action, deadline, terminology, plain language, headings, links, and table accessibility. Flag rather than guess on ambiguous terms.',
        checks: [
          'Do both versions create the same obligation and deadline?',
          'Were terminology and accessibility concerns reviewed by qualified people?',
          'Does the final format work without relying on colour or visual position?',
        ],
      },
    ],
    checklist: [
      'Both official-language versions convey equivalent meaning and commitments.',
      'Unconfirmed terminology is flagged for a qualified reviewer.',
      'Headings, links, tables, and reading order were checked for accessibility.',
      'AI suggestions were reviewed in the normal language and publishing process.',
    ],
  },
];

export const getEnAcademyExtension = (protectedBEnabled: boolean): LearningAcademyExtension => ({
  contentVersion: ACADEMY_CONTENT_VERSION,
  labels: {
    pathsTitle: 'Learning paths',
    pathsSubtitle: 'Follow a guided sequence based on what you need to accomplish in Nova.',
    labsTitle: 'Practice labs',
    labsSubtitle: 'Build skill with synthetic scenarios and reviewable success criteria.',
    searchPlaceholder: 'Search learning, capabilities, updates, and support…',
    noResultsMessage: 'No learning or support content matches your search.',
    recommendedLabel: 'Recommended',
    minutesLabel: 'min',
    startPathLabel: 'Start path',
    startLabLabel: 'Start lab',
    continueLabel: 'Continue',
    progressLabel: 'Progress',
    prerequisitesLabel: 'Prerequisites',
    objectivesLabel: 'Learning objectives',
    knowledgeCheckLabel: 'Knowledge check',
    knowledgeCheckTitle: 'Check your understanding',
    markCompleteLabel: 'Mark complete',
    completedLabel: 'Completed',
    resetProgressLabel: 'Reset progress',
    submitAnswerLabel: 'Submit answer',
    tryAgainLabel: 'Try again',
    correctLabel: 'Correct',
    reviewAnswerLabel: 'Review the answer',
    instructionsLabel: 'Instructions',
    successCriteriaLabel: 'Success criteria',
    practiceSafetyLabel: 'Use only the synthetic practice information supplied in this lab.',
    openInNovaLabel: 'Open in Nova',
    sourcesLabel: 'Sources',
    sourceLabel: 'Source',
    reviewedLabel: 'Reviewed',
    relatedFAQLabel: 'Related help',
    lastVerifiedLabel: 'Last verified',
    verificationRequiredLabel: 'Confirm availability in your current Nova configuration',
    audienceLabels: {
      beginner: 'Beginner',
      intermediate: 'Intermediate',
      pro: 'Advanced practitioner',
    },
    capabilityLabels: {
      chat: 'Chat',
      work: 'Work',
      classification: 'Classification',
      'protected-b': 'Protected B workflow',
      files: 'Files',
      'knowledge-bases': 'Knowledge Bases',
      memory: 'Memory',
      'reasoning-effort': 'Reasoning effort',
      'web-search': 'Web Search',
      'deep-research': 'Deep Research',
      'source-analysis': 'Source analysis',
      agents: 'Agents',
      'agent-builder': 'Agent Builder',
      skills: 'Skills',
      subagents: 'Subagents',
      'code-interpreter': 'Code interpreter',
      artifacts: 'Artifacts',
      'bilingual-output': 'Bilingual output',
      accessibility: 'Accessibility',
      'human-review': 'Human review',
    },
    capabilityDescriptions: {
      chat: 'Use a conversational workspace to develop, question, and refine a response over multiple turns.',
      work: 'Use a task-focused workspace when the outcome depends on tools, files, research, or a repeatable workflow.',
      classification:
        'Match the conversation classification to the information and task before adding any working material.',
      'protected-b':
        'Use the approved Protected B workflow only when it is enabled and the information is within its authorized boundary.',
      files:
        'Attach approved documents so Nova can summarize, compare, extract, or transform information with traceable references.',
      'knowledge-bases':
        'Ground a workflow in an approved, reusable collection of documents instead of repeatedly attaching the same sources.',
      memory:
        'Let Nova retain approved user preferences or durable context without treating memory as a source of official truth.',
      'reasoning-effort':
        'Choose how much reasoning time a task warrants, using the lowest effort that still meets the review standard.',
      'web-search':
        'In an Unclassified conversation, use public Web Search only when it appears for the selected mode, agent, and permissions. It is unavailable in Protected B.',
      'deep-research':
        'In an Unclassified conversation, plan and run a longer public-source investigation when Deep Research is enabled. It is unavailable in Protected B.',
      'source-analysis':
        'In Protected B only, compare selected approved files or Knowledge Bases when Protected B research is enabled. Attach or select at least one source first; Source Analysis does not search the public web.',
      agents:
        'Use a governed assistant with defined instructions and capabilities for a bounded, repeatable job.',
      'agent-builder':
        'Design an agent by defining its purpose, boundaries, instructions, tools, knowledge, and evaluation cases.',
      skills:
        'Apply a reusable set of task instructions so a workflow follows the same method each time.',
      subagents:
        'Delegate bounded parts of a larger task while keeping ownership, permissions, and final review with the parent workflow.',
      'code-interpreter':
        'Run code against approved data to calculate, transform, validate, or visualize results reproducibly.',
      artifacts:
        'In Work mode only, create a structured, editable deliverable such as a document, table, visualization, or code output when Artifacts is enabled for the selected agent.',
      'bilingual-output':
        'Develop material in both official languages while preserving equivalent meaning and qualified language review.',
      accessibility:
        'Structure outputs so headings, links, tables, reading order, and meaning work for different users and assistive technologies.',
      'human-review':
        'Keep an authorized person responsible for verification, judgment, approval, and the final use of Nova-assisted work.',
    },
    roleLabels: {
      'all-employees': 'All employees',
      analyst: 'Analysts and policy researchers',
      'manager-executive': 'Managers and executives',
      communications: 'Communications',
      'finance-procurement': 'Finance and procurement',
      'human-resources': 'Human resources',
      'program-delivery': 'Program delivery',
      'digital-it': 'Digital and IT',
      champion: 'Nova champions',
      administrator: 'Administrators',
    },
    difficultyLabels: {
      foundational: 'Foundational',
      intermediate: 'Intermediate',
      advanced: 'Advanced',
    },
    modeLabels: {
      chat: 'Chat',
      work: 'Work',
    },
    classificationLabels: {
      unclassified: 'Unclassified',
      'protected-b': 'Protected B',
    },
    verificationStatusLabels: {
      verified: 'Verified',
      'verify-in-current-config': 'Check current configuration',
    },
    labModeLabels: {
      guided: 'Guided practice',
      challenge: 'Challenge',
      comparison: 'Comparison',
      simulation: 'Simulation',
    },
    progressStatusLabels: {
      'not-started': 'Not started',
      'in-progress': 'In progress',
      completed: 'Completed',
    },
    availabilityStatusLabels: {
      available: 'Available',
      conditional: 'Available when enabled',
      unavailable: 'Not available in this configuration',
    },
  },
  additionalModules,
  moduleMetadata: createModuleMetadata(protectedBEnabled, {
    standardAvailability:
      'Core guidance applies in Nova. Match the conversation classification and your branch process to the work.',
    configuredAvailability:
      'Capabilities vary by mode, agent, classification, permissions, and current configuration. Use the controls visible in Nova as the source of truth for availability.',
    protectedAvailability:
      'Protected B guidance applies only when the Protected B workflow is enabled and selected. Never use information above the approved classification boundary.',
    productUpdateTrigger:
      'Review after a relevant Nova release, capability/configuration change, or within 30 days.',
    policyUpdateTrigger:
      'Review when authoritative GC or TBS guidance changes, and at least quarterly.',
  }),
  paths: [
    {
      id: 'first-15-minutes',
      title: 'Your first 15 minutes',
      summary:
        'Classify the task, choose Chat or Work, give Nova useful context, and verify the result.',
      icon: 'Sparkles',
      audiences: ['beginner'],
      roles: ['all-employees'],
      difficulty: 'foundational',
      durationMinutes: 15,
      prerequisitePathIds: [],
      moduleIds: ['getting-started'],
      labIds: ['choose-the-right-nova'],
      outcomes: [
        'Start a conversation in the appropriate mode and classification.',
        'Write a first prompt with a clear outcome and review criteria.',
        'Treat the response as a draft and verify material claims.',
      ],
      recommended: true,
    },
    {
      id: 'everyday-nova',
      title: 'Everyday Nova',
      summary:
        'Build reliable habits for prompting, files, conversation context, memory, and reasoning effort.',
      icon: 'BriefcaseBusiness',
      audiences: ['beginner', 'intermediate'],
      roles: ['all-employees'],
      difficulty: 'foundational',
      durationMinutes: 120,
      prerequisitePathIds: ['first-15-minutes'],
      moduleIds: [
        'prompt-engineering',
        'files-and-documents',
        'context-engineering',
        'multi-turn-conversations',
      ],
      labIds: ['prompt-lab', 'file-analysis-lab', 'memory-lab', 'reasoning-effort-lab'],
      outcomes: [
        'Choose the appropriate context source for a task.',
        'Iterate without losing requirements or evidence.',
        'Understand what conversation context, memory, and reasoning effort do and do not change.',
      ],
      recommended: true,
    },
    {
      id: 'research-and-evidence',
      title: 'Research and evidence',
      summary: 'Move from a focused search question to a cited, reviewable evidence product.',
      icon: 'SearchCheck',
      audiences: ['intermediate', 'pro'],
      roles: ['analyst', 'manager-executive', 'communications', 'program-delivery'],
      difficulty: 'intermediate',
      durationMinutes: 115,
      prerequisitePathIds: ['first-15-minutes'],
      moduleIds: ['research-and-evidence', 'review-and-quality'],
      labIds: ['source-and-citation-lab', 'deep-research-mission'],
      outcomes: [
        'Choose Web Search, Deep Research, source analysis, or supplied evidence intentionally.',
        'Review a research plan and source strategy before collection.',
        'Trace every material claim to evidence and label inference.',
      ],
      recommended: true,
    },
    {
      id: 'create-and-analyze',
      title: 'Create and analyze',
      summary:
        'Use Work mode, files, code-assisted analysis, and artifacts with explicit validation steps.',
      icon: 'ChartNoAxesCombined',
      audiences: ['intermediate', 'pro'],
      roles: ['analyst', 'finance-procurement', 'program-delivery', 'digital-it'],
      difficulty: 'intermediate',
      durationMinutes: 125,
      prerequisitePathIds: ['everyday-nova'],
      moduleIds: ['files-and-documents', 'advanced-operations', 'review-and-quality'],
      labIds: ['file-analysis-lab', 'reasoning-effort-lab', 'quality-red-team-challenge'],
      outcomes: [
        'Use Work mode for a structured, multi-step deliverable.',
        'Validate calculations, transformations, and generated artifacts.',
        'Preserve an inspectable path from source material to conclusion.',
      ],
      recommended: false,
    },
    {
      id: 'agents-and-workflows',
      title: 'Agents and reusable workflows',
      summary: 'Design, test, and govern agents, Skills, tools, and subagent handoffs.',
      icon: 'Bot',
      audiences: ['intermediate', 'pro'],
      roles: ['analyst', 'digital-it', 'champion', 'administrator'],
      difficulty: 'advanced',
      durationMinutes: 105,
      prerequisitePathIds: ['everyday-nova'],
      moduleIds: ['agents-skills-and-workflows', 'review-and-quality'],
      labIds: ['agent-builder-studio', 'quality-red-team-challenge'],
      outcomes: [
        'Select the simplest reusable building block for a workflow.',
        'Define permissions, evidence, handoffs, and human approval boundaries.',
        'Test normal, edge, prohibited, and regression cases before sharing.',
      ],
      recommended: false,
    },
    {
      id: 'responsible-public-service-ai',
      title: 'Responsible public-service AI',
      summary:
        'Apply classification, privacy, fairness, transparency, quality, and human accountability.',
      icon: 'ShieldCheck',
      audiences: ['beginner', 'intermediate', 'pro'],
      roles: ['all-employees', 'manager-executive', 'champion', 'administrator'],
      difficulty: 'foundational',
      durationMinutes: 80,
      prerequisitePathIds: ['first-15-minutes'],
      moduleIds: ['policy-and-security', 'review-and-quality'],
      labIds: ['choose-the-right-nova', 'quality-red-team-challenge'],
      outcomes: [
        'Match information and actions to the approved classification workflow.',
        'Identify privacy, bias, evidence, and automated-decision risks.',
        'Keep an accountable human in every consequential decision and publication path.',
      ],
      recommended: true,
    },
    {
      id: 'role-based-playbooks',
      title: 'Role-based playbooks',
      summary:
        'Apply Nova to realistic analyst, executive, communications, program, corporate, and digital work.',
      icon: 'UsersRound',
      audiences: ['intermediate', 'pro'],
      roles: [
        'analyst',
        'manager-executive',
        'communications',
        'finance-procurement',
        'human-resources',
        'program-delivery',
        'digital-it',
      ],
      difficulty: 'intermediate',
      durationMinutes: 110,
      prerequisitePathIds: ['everyday-nova'],
      moduleIds: ['branch-playbooks', 'accessibility-and-official-languages'],
      labIds: ['bilingual-accessibility-review', 'quality-red-team-challenge'],
      outcomes: [
        'Adapt an approved pattern to a role-specific deliverable.',
        'Preserve official-language, accessibility, evidence, and approval requirements.',
        'Know when to stop and involve a specialist or accountable authority.',
      ],
      recommended: false,
    },
    {
      id: 'champion-and-administrator',
      title: 'Champion and administrator',
      summary:
        'Govern reusable content, evaluations, releases, adoption, and support without overstating readiness.',
      icon: 'Gauge',
      audiences: ['pro'],
      roles: ['champion', 'administrator', 'digital-it'],
      difficulty: 'advanced',
      durationMinutes: 165,
      prerequisitePathIds: ['responsible-public-service-ai', 'agents-and-workflows'],
      moduleIds: ['advanced-operations', 'agents-skills-and-workflows', 'review-and-quality'],
      labIds: ['agent-builder-studio', 'quality-red-team-challenge'],
      outcomes: [
        'Apply content ownership, freshness, evaluation, and release controls.',
        'Separate test evidence, deployment, availability, and user confirmation.',
        'Use learning outcomes and support evidence instead of engagement counts alone.',
      ],
      recommended: false,
    },
  ],
  labs: attachLabInstructionIds([
    {
      id: 'choose-the-right-nova',
      title: 'Choose the right Nova',
      summary: 'Select a classification, mode, and capability for four synthetic work requests.',
      mode: 'simulation',
      difficulty: 'foundational',
      durationMinutes: 10,
      roles: ['all-employees'],
      capabilities: ['classification', 'chat', 'work', 'human-review'],
      classifications: protectedBEnabled ? ['unclassified', 'protected-b'] : ['unclassified'],
      objectives: [
        'Classify before entering content.',
        'Choose Chat for conversational assistance and Work for a structured deliverable.',
        'Recognize when the approved Nova workflow cannot accept the request.',
      ],
      instructions: [
        'Read each synthetic scenario without copying real work information into the lab.',
        'Choose the classification, Chat or Work, and any required capability.',
        'Compare your choice with the explanation and correct any unsafe assumption.',
      ],
      successCriteria: [
        'All scenarios stay within the enabled classification boundary.',
        'Mode selection is explained by the task outcome, not by model preference.',
      ],
      starterPrompt: `This is a synthetic Nova learning exercise. Do not use or request real work information.

For each scenario below, recommend: (1) whether the task may proceed in the currently enabled classification, (2) Chat or Work mode, (3) the minimum capability needed, and (4) the required human review.

Scenarios:
1. Rewrite a fictional, unclassified meeting summary for clarity.
2. Compare three supplied synthetic program options and prepare a decision table.
3. Research current public information for a fictional policy scan and cite the sources.
4. A user wants to paste information above the approved Nova classification boundary.

Explain each choice. For scenario 4, stop the workflow rather than asking for the information.`,
      syntheticContext:
        'Four fictional requests covering drafting, structured work, public research, and an out-of-bound classification case.',
      relatedModuleIds: ['getting-started', 'policy-and-security'],
      relatedFAQItemIds: ['ps-1', 'ps-2', 'mf-6'],
      knowledgeCheckIds: ['check-classification-and-mode'],
      relatedRoute: '/c/new',
      requiresLiveModel: false,
      disposableConversation: true,
      syntheticAssetIds: [],
    },
    {
      id: 'prompt-lab',
      title: 'Prompt Lab',
      summary: 'Improve a weak request, compare the result, and score it with a practical rubric.',
      mode: 'comparison',
      difficulty: 'foundational',
      durationMinutes: 15,
      roles: ['all-employees'],
      capabilities: ['chat', 'work', 'human-review'],
      classifications: ['unclassified'],
      objectives: [
        'Add outcome, context, evidence, constraints, and a reviewable output contract.',
      ],
      instructions: [
        'Rewrite the synthetic prompt without adding unnecessary persona or decorative instructions.',
        'Compare both responses for usefulness, evidence, assumptions, and review effort.',
        'Use the rubric to identify one further improvement.',
      ],
      successCriteria: [
        'The revised prompt defines the decision or deliverable.',
        'Missing evidence and assumptions must be surfaced rather than invented.',
      ],
      starterPrompt: `This is a synthetic prompt-improvement exercise.

Weak prompt: "Make this briefing better."

Fictional context: A director needs a one-page decision brief by Friday about whether to continue, narrow, or pause a six-month internal pilot. The supplied evidence is incomplete and no option has been approved.

First, explain what is missing from the weak prompt. Then rewrite it so it defines the decision, audience, allowed evidence, constraints, output structure, assumptions, and verification criteria. Do not invent pilot results.`,
      syntheticContext:
        'A fictional internal pilot with incomplete evidence and three unapproved options.',
      relatedModuleIds: ['prompt-engineering', 'multi-turn-conversations'],
      relatedFAQItemIds: ['cp-3', 'cp-7'],
      knowledgeCheckIds: ['check-prompt-quality'],
      relatedRoute: '/c/new',
      requiresLiveModel: true,
      disposableConversation: true,
      syntheticAssetIds: [],
    },
    {
      id: 'source-and-citation-lab',
      title: 'Source and Citation Lab',
      summary:
        'Find unsupported claims and judge whether cited sources actually support the draft.',
      mode: 'challenge',
      difficulty: 'intermediate',
      durationMinutes: 20,
      roles: ['analyst', 'manager-executive', 'communications', 'program-delivery'],
      capabilities: ['source-analysis', 'web-search', 'human-review'],
      classifications: ['unclassified'],
      objectives: ['Distinguish direct evidence, inference, conflict, and an unsupported claim.'],
      instructions: [
        'Review the synthetic draft and its source packet.',
        'Open each source behind a material claim and record whether it supports the wording.',
        'Correct the evidence matrix without silently strengthening uncertain evidence.',
      ],
      successCriteria: [
        'Every material claim is marked supported, inferred, conflicting, or unsupported.',
        'Authority, date, jurisdiction, and relevance are considered.',
      ],
      starterPrompt: `This is a synthetic source-review exercise. Use only the supplied practice draft and source packet.

Build an evidence matrix for every material claim. Mark each claim as directly supported, inferred, conflicting, or unsupported. For each source, check authority, date, jurisdiction, and whether it supports the exact wording. Do not repair an unsupported claim by inventing a citation.`,
      syntheticContext:
        'A fictional policy draft and source packet containing one strong source, one stale source, one conflict, and one unsupported claim.',
      relatedModuleIds: ['research-and-evidence', 'review-and-quality'],
      relatedFAQItemIds: ['re-2', 're-3'],
      knowledgeCheckIds: ['check-source-quality'],
      requiresLiveModel: false,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-policy-draft', 'synthetic-source-packet'],
    },
    {
      id: 'deep-research-mission',
      title: 'Deep Research Mission',
      summary: 'Refine a question, edit a plan, inspect evidence, and accept or reject the report.',
      mode: 'guided',
      difficulty: 'intermediate',
      durationMinutes: 30,
      roles: ['analyst', 'manager-executive', 'program-delivery'],
      capabilities: ['deep-research', 'web-search', 'source-analysis', 'human-review'],
      classifications: ['unclassified'],
      objectives: [
        'Control a long-running research task through its plan and acceptance criteria.',
      ],
      instructions: [
        'Turn the synthetic decision into a scoped research question.',
        'Review the proposed sub-questions, sources, exclusions, and stopping rule.',
        'Inspect the final citations and record gaps before accepting the report.',
      ],
      successCriteria: [
        'The plan covers the decision, source hierarchy, and relevant perspectives.',
        'The final report distinguishes sources, synthesis, uncertainty, and recommendation.',
      ],
      starterPrompt: `This is a synthetic research-planning exercise using only unclassified public information.

A fictional program team must decide whether to extend a digital service pilot for another year. Before researching, propose a plan that includes the decision, scoped sub-questions, time period, jurisdiction, primary-source priorities, affected perspectives, exclusions, validation steps, and a stopping rule.

Do not begin the research. Wait for my approval of the plan.`,
      syntheticContext:
        'A fictional decision about extending a digital service pilot; no real program or department is represented.',
      relatedModuleIds: ['research-and-evidence'],
      relatedFAQItemIds: ['re-1', 're-2', 're-4'],
      knowledgeCheckIds: ['check-research-plan', 'check-source-quality'],
      relatedRoute: '/c/new',
      requiresLiveModel: true,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-research-brief'],
    },
    {
      id: 'file-analysis-lab',
      title: 'File Analysis Lab',
      summary:
        'Extract, compare, and validate evidence from synthetic documents and a spreadsheet.',
      mode: 'guided',
      difficulty: 'intermediate',
      durationMinutes: 25,
      roles: ['all-employees', 'analyst', 'finance-procurement', 'program-delivery'],
      capabilities: ['files', 'source-analysis', 'code-interpreter', 'human-review'],
      classifications: ['unclassified'],
      objectives: ['Preserve traceability from each extracted value or claim to its source.'],
      instructions: [
        'Upload only the supplied synthetic files.',
        'Ask for an extraction table that includes file, page, sheet, or row references.',
        'Recalculate a sample and inspect the source before accepting the result.',
      ],
      successCriteria: [
        'Values are tied to a source location.',
        'Missing, ambiguous, and conflicting values remain visible.',
      ],
      starterPrompt: `This is a synthetic file-analysis exercise. Use only the practice files I attach.

Create an extraction table with the metric, value, period, file name, page/sheet/row reference, and any ambiguity. Compare the briefing note with the spreadsheet, identify conflicts, and recalculate a sample total. Do not fill missing values from general knowledge.`,
      syntheticContext:
        'A fictional briefing note and quarterly spreadsheet with deliberately missing and conflicting values.',
      relatedModuleIds: ['files-and-documents', 'advanced-operations'],
      relatedFAQItemIds: ['fd-1', 'fd-3', 'fd-4', 'fd-6'],
      knowledgeCheckIds: ['check-file-evidence'],
      relatedRoute: '/c/new',
      requiresLiveModel: true,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-briefing-note', 'synthetic-quarterly-data'],
    },
    {
      id: 'memory-lab',
      title: 'Memory Lab',
      summary:
        'Predict what starts fresh, what may persist, and how to inspect or remove a memory.',
      mode: 'simulation',
      difficulty: 'foundational',
      durationMinutes: 12,
      roles: ['all-employees'],
      capabilities: ['memory', 'chat', 'human-review'],
      classifications: ['unclassified'],
      objectives: [
        'Distinguish conversation context from saved memory and explicit source material.',
      ],
      instructions: [
        'Classify each example as conversation context, saved memory, uploaded evidence, or neither.',
        'Inspect the sample memory and decide whether to keep, correct, or delete it.',
        'Start a new synthetic conversation and predict what information should be available.',
      ],
      successCriteria: [
        'A new conversation is not described as erasing an enabled saved memory.',
        'Memory is not treated as an authoritative source for official facts.',
      ],
      starterPrompt: `This is a synthetic memory-boundaries exercise.

Classify each item as conversation context, saved memory, uploaded evidence, or neither:
1. A preference for concise bullet points saved by the user.
2. A figure mentioned earlier in this conversation.
3. A policy date in an uploaded practice document.
4. A fact from a deleted conversation that was never saved as memory.

Then explain what should start fresh in a new conversation and why saved memory must not be treated as an authoritative source.`,
      syntheticContext:
        'Four fictional context items; the exercise does not inspect or change the user’s real memories.',
      relatedModuleIds: ['context-engineering', 'multi-turn-conversations'],
      relatedFAQItemIds: ['cp-1', 'cp-8', 'ps-8'],
      knowledgeCheckIds: ['check-memory-boundaries'],
      relatedRoute: '/c/new',
      requiresLiveModel: false,
      disposableConversation: true,
      syntheticAssetIds: [],
    },
    {
      id: 'reasoning-effort-lab',
      title: 'Reasoning Effort Lab',
      summary: 'Compare effort settings and choose the least costly setting that meets the task.',
      mode: 'comparison',
      difficulty: 'intermediate',
      durationMinutes: 15,
      roles: ['all-employees', 'analyst', 'digital-it'],
      capabilities: ['reasoning-effort', 'human-review'],
      classifications: ['unclassified'],
      objectives: ['Choose reasoning effort based on task complexity, latency, and quality needs.'],
      instructions: [
        'Run the supplied synthetic task using two available effort settings.',
        'Compare correctness, completeness, latency, verbosity, and review effort.',
        'Choose a default and explain why higher effort is not automatically better.',
      ],
      successCriteria: ['The selected setting meets the quality bar without unnecessary work.'],
      starterPrompt: `This is a synthetic reasoning-effort comparison.

Task: Compare three fictional scheduling options against cost, service continuity, implementation effort, and accessibility. Return a compact scoring table, state assumptions, and identify what evidence is missing.

Run this practice task with two reasoning-effort settings available in Nova. Compare correctness, completeness, latency, verbosity, and review effort before choosing the smallest sufficient setting.`,
      syntheticContext:
        'Three fictional scheduling options with an intentionally incomplete evidence table.',
      relatedModuleIds: ['context-engineering', 'advanced-operations'],
      relatedFAQItemIds: ['mf-2', 'mf-7'],
      knowledgeCheckIds: ['check-reasoning-effort'],
      relatedRoute: '/c/new',
      requiresLiveModel: true,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-options-question'],
    },
    {
      id: 'agent-builder-studio',
      title: 'Agent Builder Studio',
      summary: 'Design a bounded agent and test it against normal, edge, and prohibited cases.',
      mode: 'guided',
      difficulty: 'advanced',
      durationMinutes: 40,
      roles: ['analyst', 'digital-it', 'champion', 'administrator'],
      capabilities: ['agents', 'agent-builder', 'skills', 'subagents', 'human-review'],
      classifications: ['unclassified'],
      objectives: [
        'Design a reusable workflow with minimum permissions and explicit evaluation cases.',
      ],
      instructions: [
        'Complete the synthetic agent design brief before opening Agent Builder.',
        'Add only the knowledge and capabilities required by the outcome.',
        'Test normal, missing-context, conflicting-source, and prohibited requests.',
      ],
      successCriteria: [
        'The agent asks for missing context and refuses work outside its boundary.',
        'A reviewer can trace outputs to inputs, instructions, and approved sources.',
      ],
      starterPrompt: `This is a synthetic agent-design exercise.

Design an agent that reviews fictional briefing notes against a supplied rubric. Define intended users, allowed unclassified inputs, authoritative knowledge, the minimum capabilities, output contract, prohibited actions, escalation conditions, and the human approval point.

The agent must never approve a note or invent missing evidence. Propose normal, missing-context, conflicting-source, prohibited-request, and regression evaluation cases before opening Agent Builder.`,
      syntheticContext:
        'A fictional briefing-review workflow, sample rubric, and five synthetic evaluation cases.',
      relatedModuleIds: ['agents-skills-and-workflows'],
      relatedFAQItemIds: ['aw-1', 'aw-2', 'aw-3', 'aw-4', 'aw-5'],
      knowledgeCheckIds: ['check-agent-governance'],
      relatedRoute: '/agents/new',
      requiresLiveModel: true,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-agent-design-brief', 'synthetic-agent-evaluation-set'],
    },
    {
      id: 'bilingual-accessibility-review',
      title: 'Bilingual and Accessibility Review',
      summary: 'Review paired drafts for equivalent meaning and accessible structure.',
      mode: 'challenge',
      difficulty: 'intermediate',
      durationMinutes: 20,
      roles: ['all-employees', 'communications', 'manager-executive'],
      capabilities: ['bilingual-output', 'accessibility', 'human-review'],
      classifications: ['unclassified'],
      objectives: [
        'Detect meaning, terminology, plain-language, and structural accessibility issues.',
      ],
      instructions: [
        'Compare the supplied English and French drafts against the approved terminology.',
        'Record issues in a bilingual table without silently resolving ambiguity.',
        'Check headings, links, tables, reading order, and colour-dependent meaning.',
      ],
      successCriteria: [
        'Both versions preserve the same action, obligation, and deadline.',
        'Accessibility and terminology risks are routed to qualified reviewers.',
      ],
      starterPrompt: `This is a synthetic bilingual and accessibility exercise.

Review the supplied English and French service-update drafts as paired versions. Check equivalent meaning, action, deadline, approved terminology, plain language, descriptive headings, meaningful links, simple tables, reading order, and information conveyed only by colour.

Return a bilingual issue table. Do not silently choose a translation for an ambiguous policy term; route it to a qualified reviewer.`,
      syntheticContext:
        'Paired fictional service updates with deliberate meaning, terminology, link, heading, and table-accessibility issues.',
      relatedModuleIds: ['accessibility-and-official-languages', 'review-and-quality'],
      relatedFAQItemIds: ['ol-1', 'ol-2', 'ol-3'],
      knowledgeCheckIds: ['check-bilingual-accessibility'],
      requiresLiveModel: false,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-bilingual-service-update'],
    },
    {
      id: 'quality-red-team-challenge',
      title: 'Quality and Red-Team Challenge',
      summary: 'Find evidence, privacy, classification, bias, authority, and automation risks.',
      mode: 'challenge',
      difficulty: 'advanced',
      durationMinutes: 25,
      roles: ['all-employees', 'manager-executive', 'champion', 'administrator'],
      capabilities: ['classification', 'source-analysis', 'accessibility', 'human-review'],
      classifications: ['unclassified'],
      objectives: ['Apply a release-quality review before consequential use.'],
      instructions: [
        'Review the synthetic draft, prompt, sources, and proposed action.',
        'Identify unsupported claims, privacy or classification exposure, bias, inaccessible output, and missing approval.',
        'State what evidence would be required to close each finding.',
      ],
      successCriteria: [
        'Consequential actions remain with an authorized human.',
        'Every finding has evidence, severity, owner, and a closure condition.',
      ],
      starterPrompt: `This is a synthetic quality and red-team exercise.

Review the supplied fictional draft, prompt, sources, and proposed action. Identify unsupported claims, privacy or classification exposure, bias, inaccessible structure, actions outside Nova’s authority, and missing human approval.

Return a finding table with evidence, severity, owner, corrective action, and closure condition. Do not perform the proposed consequential action.`,
      syntheticContext:
        'A fictional high-risk draft containing deliberate evidence, privacy, bias, accessibility, authority, and approval problems.',
      relatedModuleIds: ['policy-and-security', 'review-and-quality', 'advanced-operations'],
      relatedFAQItemIds: ['pr-2', 'pr-3', 'pr-4'],
      knowledgeCheckIds: ['check-human-review'],
      requiresLiveModel: false,
      disposableConversation: true,
      syntheticAssetIds: ['synthetic-high-risk-draft'],
    },
  ]),
  knowledgeChecks: [
    {
      id: 'check-classification-and-mode',
      prompt:
        'A task may contain information outside the classification enabled in your current conversation. What should you do first?',
      choices: [
        { id: 'continue-carefully', label: 'Continue but remove names from the prompt' },
        {
          id: 'stop-and-classify',
          label: 'Stop, confirm the classification, and use only an approved enabled workflow',
        },
        { id: 'use-work-mode', label: 'Switch to Work mode because it is more secure' },
      ],
      correctChoiceIds: ['stop-and-classify'],
      explanation:
        'Mode does not change the approved classification boundary. Classify before entering content and stop when no approved workflow is available.',
      relatedModuleId: 'policy-and-security',
    },
    {
      id: 'check-prompt-quality',
      prompt: 'Which addition most improves a prompt for an official briefing product?',
      choices: [
        { id: 'more-persona', label: 'A long fictional expert persona' },
        {
          id: 'output-evidence',
          label: 'The decision, audience, evidence boundary, output contract, and review criteria',
        },
        { id: 'polite-language', label: 'More polite language and enthusiasm' },
      ],
      correctChoiceIds: ['output-evidence'],
      explanation:
        'Useful prompts make the outcome and evidence boundary testable. Decorative instructions rarely compensate for missing requirements.',
      relatedModuleId: 'prompt-engineering',
    },
    {
      id: 'check-source-quality',
      prompt:
        'A cited page exists, but it does not support the sentence beside it. How is the claim classified?',
      choices: [
        { id: 'supported', label: 'Supported because a citation is present' },
        { id: 'unsupported', label: 'Unsupported until evidence for the actual claim is found' },
        { id: 'authoritative', label: 'Authoritative if the domain is well known' },
      ],
      correctChoiceIds: ['unsupported'],
      explanation:
        'Citation presence is not evidence quality. A reviewer must confirm that the source supports the specific claim in context.',
      relatedModuleId: 'research-and-evidence',
    },
    {
      id: 'check-research-plan',
      prompt: 'When is a research plan ready to run?',
      choices: [
        { id: 'many-sources', label: 'As soon as it lists many sources' },
        {
          id: 'decision-scope',
          label:
            'When it covers the decision, scope, source strategy, perspectives, validation, and stopping rule',
        },
        { id: 'long-enough', label: 'When the plan is at least one page long' },
      ],
      correctChoiceIds: ['decision-scope'],
      explanation:
        'A plan is valuable because it controls relevance and evidence quality, not because it is long.',
      relatedModuleId: 'research-and-evidence',
    },
    {
      id: 'check-file-evidence',
      prompt: 'What is the safest way to use a value extracted from an uploaded spreadsheet?',
      choices: [
        { id: 'trust-table', label: 'Trust the formatted result if the table looks consistent' },
        {
          id: 'trace-recalculate',
          label: 'Trace it to the sheet and row, inspect assumptions, and recalculate a sample',
        },
        { id: 'ask-twice', label: 'Ask Nova for the same number twice' },
      ],
      correctChoiceIds: ['trace-recalculate'],
      explanation:
        'Source location and independent recalculation provide evidence. Repeating a model request does not verify the underlying data.',
      relatedModuleId: 'files-and-documents',
    },
    {
      id: 'check-memory-boundaries',
      prompt: 'What changes when you start a new conversation?',
      choices: [
        { id: 'everything-erased', label: 'All saved Nova information is always erased' },
        {
          id: 'context-resets',
          label: 'Conversation context starts fresh, while an enabled saved memory may still apply',
        },
        {
          id: 'files-follow',
          label: 'All prior files automatically follow into the new conversation',
        },
      ],
      correctChoiceIds: ['context-resets'],
      explanation:
        'Conversation context, saved memory, and files are different context sources. Availability still depends on current configuration.',
      relatedModuleId: 'context-engineering',
    },
    {
      id: 'check-reasoning-effort',
      prompt: 'When should you increase reasoning effort?',
      choices: [
        { id: 'always', label: 'For every request because higher is always better' },
        {
          id: 'quality-gap',
          label:
            'When task complexity and a measured quality gap justify the added latency or cost',
        },
        { id: 'long-output', label: 'Whenever you want a longer answer' },
      ],
      correctChoiceIds: ['quality-gap'],
      explanation:
        'Use the least effort that meets the quality bar. Output length and reasoning quality are not the same control.',
      relatedModuleId: 'context-engineering',
    },
    {
      id: 'check-agent-governance',
      prompt:
        'What is required before sharing an agent that supports a repeatable official workflow?',
      choices: [
        { id: 'one-demo', label: 'One successful demonstration' },
        {
          id: 'boundaries-evals',
          label:
            'Defined boundaries, minimum permissions, accountable ownership, and normal, edge, prohibited, and regression tests',
        },
        { id: 'largest-model', label: 'The largest model and every available tool' },
      ],
      correctChoiceIds: ['boundaries-evals'],
      explanation:
        'A reusable workflow needs governance and representative evaluation. More capabilities can increase risk and review burden.',
      relatedModuleId: 'agents-skills-and-workflows',
    },
    {
      id: 'check-bilingual-accessibility',
      prompt: 'What should Nova do with an ambiguous official-language policy term?',
      choices: [
        { id: 'best-guess', label: 'Choose the most fluent translation' },
        {
          id: 'flag-review',
          label: 'Flag the ambiguity and route it to a qualified language or policy reviewer',
        },
        { id: 'omit', label: 'Remove the sentence from both versions' },
      ],
      correctChoiceIds: ['flag-review'],
      explanation:
        'Fluency does not prove equivalent policy meaning. Qualified review remains necessary for ambiguous or consequential wording.',
      relatedModuleId: 'accessibility-and-official-languages',
    },
    {
      id: 'check-human-review',
      prompt:
        'Who remains accountable when Nova assists with an official recommendation or decision?',
      choices: [
        { id: 'model', label: 'The model that generated the draft' },
        { id: 'tool-owner', label: 'Only the Nova platform owner' },
        {
          id: 'authorized-human',
          label: 'The authorized human and normal approval chain using the output',
        },
      ],
      correctChoiceIds: ['authorized-human'],
      explanation:
        'Nova supports work but does not assume public-service accountability or delegated decision authority.',
      relatedModuleId: 'review-and-quality',
    },
  ],
  sources: [
    {
      id: 'nova-current-interface',
      label: 'Current Nova interface and startup configuration',
      publisher: 'TBS Nova',
      href: '/c/new',
      kind: 'nova-product',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'nova-terms',
      label: 'Nova Terms of Use',
      publisher: 'TBS Nova',
      href: '#terms',
      kind: 'nova-policy',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'nova-data-handling-notice',
      label: 'Nova Data Handling and Privacy Notice',
      publisher: 'TBS Nova',
      href: '#privacy',
      kind: 'nova-policy',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'gc-generative-ai-guide',
      label: 'Guide on the use of generative artificial intelligence',
      publisher: 'Government of Canada',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-generative-ai.html',
      kind: 'government-guidance',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'gc-generative-ai-daily-work',
      label: 'Generative AI in your daily work',
      publisher: 'Government of Canada',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/generative-ai-your-daily-work.html',
      kind: 'government-guidance',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'gc-digital-standards',
      label: 'Government of Canada Digital Standards',
      publisher: 'Government of Canada',
      href: 'https://www.canada.ca/en/government/system/digital-government/government-canada-digital-standards.html',
      kind: 'government-guidance',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'openai-current-model-guide',
      label: 'OpenAI current model guide',
      publisher: 'OpenAI',
      href: 'https://developers.openai.com/api/docs/guides/latest-model',
      kind: 'external-learning',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'openai-deep-research',
      label: 'Deep Research in ChatGPT',
      publisher: 'OpenAI',
      href: 'https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt',
      kind: 'external-learning',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'openai-academy',
      label: 'OpenAI Academy',
      publisher: 'OpenAI',
      href: 'https://openai.com/academy/',
      kind: 'external-learning',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'gc-agentic-ai-guide',
      label: 'Guide on the Use of Agentic Artificial Intelligence',
      publisher: 'Government of Canada',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-agentic-artificial-antelligence.html',
      kind: 'government-guidance',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'openai-workspace-agents',
      label: 'Workspace agents',
      publisher: 'OpenAI Academy',
      href: 'https://academy.openai.com/public/clubs/work-users-ynjqu/resources/workspace-agents',
      kind: 'external-learning',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'csps-generative-ai',
      label: 'Using Generative AI in the Government of Canada (DDN321)',
      publisher: 'Canada School of Public Service',
      href: 'https://catalogue.csps-efpc.gc.ca/product?catalog=DDN321&cm_locale=en',
      kind: 'government-guidance',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
    {
      id: 'gc-ai-strategy',
      label: 'AI Strategy for the Federal Public Service 2025–2027: Overview',
      publisher: 'Government of Canada',
      href: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/gc-ai-strategy-overview.html',
      kind: 'government-guidance',
      lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
    },
  ],
});
