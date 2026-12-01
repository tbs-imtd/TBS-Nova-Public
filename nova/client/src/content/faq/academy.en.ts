import { getEnAcademyExtension } from '../learning/academy.en';
import { ACADEMY_CONTENT_VERSION } from '../learning/academy.shared';
import { createFAQMetadataResolver } from './academy.shared';
import type { FAQCategoryId, FAQContentExtension } from './types';

const availabilityByCategory: Record<FAQCategoryId, string> = {
  'getting-started':
    'Core navigation guidance applies in Nova. Controls can move as the product evolves.',
  'privacy-security':
    'Always follow the classification shown in Nova and current TBS policy. Stop when an approved workflow is not available.',
  'conversations-prompts':
    'Conversation context, memory, and available controls depend on the current Nova configuration.',
  'files-documents':
    'Accepted formats, limits, Knowledge Bases, and analysis tools depend on the selected mode, agent, classification, and current configuration.',
  'models-features':
    'Model names, reasoning controls, quotas, and tools change. The selectors and controls visible in Nova are the source of truth for availability.',
  'research-evidence':
    'Public Web Search and Deep Research are Unclassified-only and conditional on configuration, agent, mode, and permissions. Protected B has neither public web tool. Source Analysis is Protected B-only and requires Protected B research plus a selected file or Knowledge Base.',
  'agents-workflows':
    'Agents, Agent Builder, Skills, subagents, and related tools appear only when enabled for your role and current workflow.',
  'accessibility-official-languages':
    'Nova can assist with bilingual and accessible drafts, but qualified language, subject-matter, accessibility, and publishing review still apply.',
  troubleshooting:
    'Available recovery actions depend on your browser, session, role, configuration, and service state.',
  'policies-responsible-use':
    'Current TBS and Government of Canada policy and your normal approval process take precedence over general learning guidance.',
};

const categoryKeywords: Record<FAQCategoryId, string[]> = {
  'getting-started': ['start', 'access', 'browser', 'navigation', 'tutorial'],
  'privacy-security': ['privacy', 'security', 'classification', 'protected', 'retention'],
  'conversations-prompts': ['conversation', 'prompt', 'context', 'memory', 'template'],
  'files-documents': ['file', 'upload', 'document', 'spreadsheet', 'knowledge base'],
  'models-features': ['model', 'mode', 'chat', 'work', 'reasoning', 'capability'],
  'research-evidence': ['web search', 'deep research', 'sources', 'citations', 'evidence'],
  'agents-workflows': ['agent', 'agent builder', 'skill', 'subagent', 'workflow'],
  'accessibility-official-languages': [
    'English',
    'French',
    'official languages',
    'accessibility',
    'translation',
  ],
  troubleshooting: ['error', 'slow', 'missing', 'support', 'delete'],
  'policies-responsible-use': ['policy', 'responsible', 'verify', 'approval', 'feedback'],
};

export const getEnFAQExtension = (protectedBEnabled: boolean): FAQContentExtension => ({
  contentVersion: ACADEMY_CONTENT_VERSION,
  labels: {
    lastVerifiedLabel: 'Last verified',
    sourcesLabel: 'Sources',
    relatedLearningLabel: 'Related learning',
    openFeatureLabel: 'Open in Nova',
    configurationNoticeLabel: 'Availability depends on your current Nova configuration.',
  },
  additionalItemsByCategory: {
    'privacy-security': [
      {
        id: 'ps-8',
        question: 'How do memory and personalization affect privacy?',
        answer:
          'A new conversation starts with fresh conversation context, but an enabled saved memory may still personalize later conversations. Do not treat memory as an authoritative source or use it to store information outside the approved classification and privacy boundary. Review, correct, or remove saved memories using the controls available in Nova. If Memory is not visible, it may not be enabled for your account or workflow.',
      },
    ],
    'conversations-prompts': [
      {
        id: 'cp-8',
        question: 'What is the difference between conversation context and Memory?',
        answer:
          '**Conversation context** is the messages and attached material available within the current conversation. Starting a new conversation gives you a fresh context. **Memory**, when enabled, can preserve selected preferences or useful details across conversations. Files do not automatically follow into every new conversation, and memory should not be treated as verified evidence. Use the visible Memory controls to inspect or remove saved information.',
      },
    ],
    'files-documents': [
      {
        id: 'fd-6',
        question: 'When should I use a file, a Knowledge Base, or source analysis?',
        answer:
          'Attach a **file** for material needed in one conversation. Use a **Knowledge Base** when an enabled agent or workflow needs an approved, reusable collection of reference material. **Source Analysis** is a Protected B-only workflow: Protected B research must be enabled, and you must first attach a file or select a Knowledge Base. It stays within those selected sources and does not search the public web. In every case, ask Nova to cite the file, page, sheet, row, or source section behind important claims.',
      },
    ],
    'models-features': [
      {
        id: 'mf-6',
        question: 'When should I use Chat versus Work?',
        answer:
          'Use **Chat** for quick questions, drafting, exploration, and iterative conversation. Use **Work** for a structured deliverable or a multi-step task that benefits from planning, tools, files, or a longer workflow. Work does not change the approved classification boundary and is not automatically more accurate. Choose the mode based on the outcome, then use only the capabilities visible and enabled in that mode.',
      },
      {
        id: 'mf-7',
        question: 'What does reasoning effort change?',
        answer:
          'Reasoning effort controls how much model work is applied before answering when the selected model exposes that control. Higher effort can help with difficult analysis, but it may take longer and is not automatically better for a simple task. Start with Auto or the smallest available setting that meets your quality bar, then compare a representative result before increasing it. Specify response length separately in your instruction.',
      },
    ],
  },
  additionalCategories: [
    {
      id: 'research-evidence',
      title: 'Research & Evidence',
      description: 'Choose a research workflow, inspect sources, and produce defensible evidence.',
      icon: 'SearchCheck',
      items: [
        {
          id: 're-1',
          question: 'When should I use Web Search, Deep Research, or source analysis?',
          answer:
            'In an **Unclassified** conversation, use **Web Search** for a focused current question from a small number of public sources, or **Deep Research** for a broader public-source question that needs a plan, synthesis, and a cited report. Both are conditional on the selected mode, agent, permissions, and configuration, and neither is available in Protected B. Use **Source Analysis** only in **Protected B** when Protected B research is enabled and you have attached a file or selected a Knowledge Base; it does not search the public web. Use no external tool when the supplied context is sufficient.',
        },
        {
          id: 're-2',
          question: 'How should I plan a Deep Research task?',
          answer:
            'State the decision or deliverable, question, jurisdiction, period, source types, affected perspectives, exclusions, and output format. Ask Nova to propose a plan before it begins. Review the sub-questions, source hierarchy, corroboration needs, limitations, and stopping rule. A long plan is not necessarily a good plan—the plan should make relevance and evidence quality testable.',
        },
        {
          id: 're-3',
          question: 'Can I trust an answer because it has citations?',
          answer:
            'No. A citation can exist without supporting the sentence beside it. Open the sources behind material claims and check the relevant passage, authority, date, jurisdiction, and context. Mark whether a claim is directly supported, inferred, conflicting, or unsupported. Do not cite a search-result snippet as if it were the source, and do not accept a source list that you cannot inspect.',
        },
        {
          id: 're-4',
          question: 'Can research tools access internal or protected information?',
          answer:
            'Public Web Search and Deep Research are Unclassified-only and cannot be used in Protected B. They do not gain access to internal systems. For Protected B, use Source Analysis only when Protected B research is enabled and only after attaching an approved file or selecting an approved Knowledge Base. Source Analysis stays within those selected sources and has no public web access. If the required source or classification is unavailable, stop and use the approved process outside that workflow.',
        },
      ],
    },
    {
      id: 'agents-workflows',
      title: 'Agents, Skills & Workflows',
      description: 'Understand reusable agents, Skills, subagents, and Agent Builder governance.',
      icon: 'Bot',
      items: [
        {
          id: 'aw-1',
          question: 'What is an agent in Nova?',
          answer:
            'An agent is a reusable Nova configuration with a defined purpose, instructions, knowledge, capabilities, and boundaries. Use an agent when a repeatable role needs more than a one-time prompt. The agent does not become an accountable official: users and the normal approval chain remain responsible for evidence, decisions, and publication.',
        },
        {
          id: 'aw-2',
          question: 'Should I create a prompt, a Skill, or an agent?',
          answer:
            'Use a **prompt** for a reusable request that still benefits from judgment each time. Use a **Skill** for a repeatable method, checklist, or domain procedure an enabled agent can apply. Use an **agent** when a durable role needs its own instructions, knowledge, capabilities, and boundaries. Choose the simplest building block that makes the work safer and more consistent.',
        },
        {
          id: 'aw-3',
          question: 'What are subagents and when should I use them?',
          answer:
            'A subagent handles a bounded part of a larger workflow and returns its result to the coordinating agent or user. Use one when the delegated work has a clear input, evidence boundary, output contract, and acceptance criteria. Avoid delegation when the task is small, authority is unclear, or the result cannot be inspected. A subagent does not expand the classification or permissions of the workflow.',
        },
        {
          id: 'aw-4',
          question: 'How do I build a safe agent?',
          answer:
            'Before opening Agent Builder, define the intended users, outcome, allowed inputs, classification, authoritative knowledge, minimum capabilities, prohibited actions, output contract, escalation conditions, and human approval points. Apply bounded autonomy and least privilege. If the agent can act, design previews, logs, stop controls, versioning, rollback or another recovery path. Then test normal, missing-context, conflicting-source, classification-risk, prohibited-request, partial-action, recovery, and regression cases.',
        },
        {
          id: 'aw-5',
          question: 'What evidence is needed before sharing an agent or Skill?',
          answer:
            'A successful demonstration is not enough. Assign an owner, record the intended audience and known limitations, define expected behaviour, and run representative normal, edge, prohibited, and regression cases. Re-test after changes to instructions, models, knowledge, tools, Skills, subagents, or policy. Keep consequential approval and publication with an authorized person.',
        },
      ],
    },
    {
      id: 'accessibility-official-languages',
      title: 'Accessibility & Official Languages',
      description:
        'Create equivalent bilingual drafts and accessible structures with human review.',
      icon: 'Languages',
      items: [
        {
          id: 'ol-1',
          question: 'How should I create bilingual content with Nova?',
          answer:
            'Provide the purpose, audience, source material, and approved terminology. Ask for paired English and French versions with the same structure and commitments, not a word-for-word translation. Compare both versions with the source. Important or public-facing material still needs qualified official-languages, subject-matter, and approval review.',
        },
        {
          id: 'ol-2',
          question: 'Can Nova make a document accessible?',
          answer:
            'Nova can suggest descriptive headings, plain language, meaningful link text, simpler tables, alt-text drafts, and alternatives to information conveyed only through colour or visual position. These suggestions do not prove that a final document or interface is accessible. Apply the approved authoring guidance and complete the required accessibility and assistive-technology review.',
        },
        {
          id: 'ol-3',
          question: 'Can I rely on Nova to translate an official document?',
          answer:
            'Use generated translation as a draft. Fluency does not prove equivalent legal, policy, program, or operational meaning. Supply approved terminology, preserve ambiguity instead of guessing, and route consequential wording to qualified language and subject-matter reviewers. Both official-language versions must complete the normal approval process.',
        },
      ],
    },
  ],
  resolveItemMetadata: createFAQMetadataResolver(protectedBEnabled, {
    availabilityByCategory,
    categoryKeywords,
    productUpdateTrigger:
      'Review after a relevant Nova release, capability/configuration change, or within 30 days.',
    policyUpdateTrigger:
      'Review when authoritative GC or TBS guidance changes, and at least quarterly.',
  }),
  sources: getEnAcademyExtension(protectedBEnabled).sources,
});
