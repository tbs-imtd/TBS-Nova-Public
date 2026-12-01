import type { FAQContent, FAQContentDraft } from './types';
import { getEnFAQExtension } from './academy.en';
import { buildFAQContent } from './model';

const getEnProtectedBAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? '**Protected A and Protected B: yes, with limits. Classified information: no.** You may use Protected A and Protected B information only in the Protected B workflow with the Protected B agent selected. Use Unclassified chats for unclassified work.\n\nDo not enter Protected C or classified information, including Confidential, Secret, or Top Secret. Cabinet confidences, litigation-privileged information, negotiation confidences, and solicitor-client privileged information may be entered only in the Protected B workflow when an administrator has enabled caveat support, shown by the **+ Caveats** label on the Protected B option. If that label is not shown, never enter this information, regardless of classification or marking.\n\nAlways follow TBS data classification guidance before sharing content with Nova.'
    : '**No.** Nova is approved for **Unclassified** information only. Do not enter Protected A, Protected B, or any classified data into conversations.\n\nThis includes:\n- Personal information (SINs, employee IDs, performance reviews)\n- Cabinet confidences or policy advice before publication\n- Security-sensitive operational details\n\nAlways follow TBS data classification guidance before sharing content with Nova.';

const getEnAllowedClassificationsAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Nova supports **Unclassified** work in Unclassified chats. When the Protected B workflow is enabled, **Protected A** and **Protected B** material may be used in a Protected B chat with the Protected B agent.\n\nAn Unclassified chat can become a Protected B chat if you select Protected B or upload protected material. Once a chat is Protected B, it cannot be downgraded back to Unclassified. If you are unsure about the classification of your content, consult your manager or your departmental information management team before entering it.'
    : 'Only **Unclassified** information may be used with Nova. If you are unsure about the classification of your content, consult your manager or your departmental information management team before entering it.';

const getEnUploadedFilesAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Uploaded files are processed to provide the requested feature and may be retained with the conversation or as required for security, audit, legal, or records-management purposes. Consult the Nova Data Handling and Privacy Notice and the current in-product retention notice for the applicable lifecycle.\n\nAccepted document classifications are **Unclassified**, **Protected A**, and **Protected B**. Protected A and Protected B files must be used in the Protected B workflow and may promote the chat to Protected B. Protected C and classified files, including Confidential, Secret, or Top Secret, are not allowed. Cabinet confidences, litigation-privileged information, negotiation confidences, and solicitor-client privileged information may be uploaded only in the Protected B workflow when an administrator has enabled caveat support, shown by the **+ Caveats** label on the Protected B option; these files are handled as Protected B. If that label is not shown, never upload this information, regardless of classification or marking.'
    : 'Uploaded files are processed to provide the requested feature and may be retained with the conversation or as required for security, audit, legal, or records-management purposes. Consult the Nova Data Handling and Privacy Notice and the current in-product retention notice for the applicable lifecycle. Do not upload Protected or classified information, Cabinet confidences, privileged information, credentials, or secrets.';

const getEnResponsibleUseAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'The Government of Canada\u2019s guidance on responsible AI use includes:\n\n- **Transparency:** Be open about when AI tools assisted your work.\n- **Accountability:** You are responsible for outputs, not the AI.\n- **Fairness:** Be aware of potential biases in AI-generated content.\n- **Privacy:** Personal or sensitive information must match the selected classification and approved handling process.\n- **Quality:** Always verify and refine AI outputs before use.\n\nRefer to the *Responsible Use of Generative AI* guidance linked in the Nova footer.'
    : 'The Government of Canada\u2019s guidance on responsible AI use includes:\n\n- **Transparency:** Be open about when AI tools assisted your work.\n- **Accountability:** You are responsible for outputs, not the AI.\n- **Fairness:** Be aware of potential biases in AI-generated content.\n- **Privacy:** Never input personal or sensitive information.\n- **Quality:** Always verify and refine AI outputs before use.\n\nRefer to the *Responsible Use of Generative AI* guidance linked in the Nova footer.';

const getEnDraft = (protectedBEnabled = false): FAQContentDraft => ({
  title: 'Frequently Asked Questions',
  subtitle: 'Find answers to common questions about TBS Nova',
  searchPlaceholder: 'Search questions and answers\u2026',
  noResultsMessage: 'No results found. Try a different search term or browse the categories.',
  contactTitle: 'Still have questions?',
  contactDescription:
    'Join the {{SUPPORT_TEAMS_CHANNEL}} or contact the TBS service desk and we\u2019ll be happy to help.',
  categories: [
    {
      id: 'getting-started',
      title: 'Getting Started',
      description: 'Learn the basics of TBS Nova and how to get up and running.',
      icon: 'Rocket',
      items: [
        {
          id: 'gs-1',
          question: 'What is TBS Nova?',
          answer:
            'TBS Nova is a secure, internal AI assistant built for Treasury Board of Canada Secretariat employees. It helps you draft content, summarize documents, brainstorm ideas, and explore complex topics\u2014all within a secure Government of Canada environment.\n\n**Important:** Always review and verify any output before using it in official work.',
        },
        {
          id: 'gs-2',
          question: 'How do I access Nova?',
          answer:
            'Nova is available through your web browser using your GC credentials. Simply navigate to the Nova URL provided by your department and sign in with your Microsoft account. No additional software installation is required.',
        },
        {
          id: 'gs-3',
          question: 'What browsers are supported?',
          answer:
            'Use the current, department-managed version of **Microsoft Edge** or **Google Chrome** on an approved device. Browser support can change with security and platform requirements. If Nova does not work in your managed browser, record the browser version and exact error, then contact support rather than installing unapproved software.',
        },
        {
          id: 'gs-4',
          question: 'How do I navigate the interface?',
          answer:
            'Use the **sidebar** for conversations and enabled workspaces such as Agents, Skills, Prompts, Memories, files, and Knowledge Bases. The centre area is the active conversation or Work task. The composer shows the mode, classification, model or agent, reasoning controls, attachments, and tools that are available for the current workflow. Use **New Chat** for a fresh conversation context. Exact controls vary by configuration.',
        },
        {
          id: 'gs-5',
          question: 'Can I use Nova on mobile devices?',
          answer:
            'Device and mobile support is an operational policy decision and can change independently of this FAQ. Use Nova only on an approved device and browser. Check current service guidance or contact support before relying on a mobile workflow; do not infer approval from whether the sign-in page happens to load.',
        },
        {
          id: 'gs-6',
          question: 'Where can I find tutorials and guides?',
          answer:
            'Visit the **Learning Hub** from the Help menu in the top-right corner. It includes step-by-step modules, prompt templates, and real-world scenarios tailored for TBS employees at every skill level.',
        },
      ],
    },
    {
      id: 'privacy-security',
      title: 'Privacy & Security',
      description: 'Understand data handling, classification, and security practices.',
      icon: 'Shield',
      items: [
        {
          id: 'ps-1',
          question: 'Can I enter Protected B information? What about classified information?',
          answer: getEnProtectedBAnswer(protectedBEnabled),
        },
        {
          id: 'ps-2',
          question: 'What data classification levels are allowed?',
          answer: getEnAllowedClassificationsAnswer(protectedBEnabled),
        },
        {
          id: 'ps-3',
          question: 'Is my conversation data stored? Where?',
          answer:
            'Nova stores conversation data as needed to provide the service, history, and enabled features. The applicable location, subprocessors, retention period, and administrative access are governed by the current Nova Terms of Use, privacy notice, security authorization, and in-product notices. Consult those sources for an authoritative answer rather than relying on a copied retention number in this FAQ.',
        },
        {
          id: 'ps-4',
          question: 'Who can see my conversations?',
          answer:
            'Conversation access is controlled by Nova permissions and the current Terms of Use. Authorized administrators or support personnel may have access for security, operations, troubleshooting, legal, or compliance purposes. Sharing or collaboration features may also change who can access an item. Do not enter information on the assumption that no authorized operational access is possible.',
        },
        {
          id: 'ps-5',
          question: 'Does Nova use my data to train AI models?',
          answer:
            'Data-use terms depend on Nova’s current contracts, architecture, and Terms of Use. Consult the current Nova privacy and service notices for the authoritative commitment about provider training, service improvement, and retention. Do not generalize the consumer terms of an external AI product to Nova.',
        },
        {
          id: 'ps-6',
          question: 'How do I report a security concern?',
          answer:
            'If you suspect a security issue, data breach, or inappropriate use of Nova:\n\n1. Stop entering information immediately.\n2. Contact your departmental IT security team.\n3. Report the issue through the {{SUPPORT_TEAMS_CHANNEL}} or the TBS service desk.\n\nDo not attempt to test or exploit potential vulnerabilities.',
        },
        {
          id: 'ps-7',
          question: 'What compliance standards does Nova meet?',
          answer:
            'Nova must operate within applicable Treasury Board security and privacy policy, GC cloud requirements, its security authorization, and approved use cases. The **Directive on Automated Decision-Making** may apply to a decision system, but using an assistant does not by itself prove that every workflow is in or out of scope. Ask the Nova security, privacy, or policy owner for the current authorization and control evidence when a formal compliance statement is required.',
        },
      ],
    },
    {
      id: 'conversations-prompts',
      title: 'Conversations & Prompts',
      description: 'Get the most out of your interactions with Nova.',
      icon: 'MessageSquare',
      items: [
        {
          id: 'cp-1',
          question: 'How do I start a new conversation?',
          answer:
            'Click **New Chat** in the sidebar or header. A new conversation starts with fresh conversation context: prior messages and files do not automatically become evidence in the new chat. However, an enabled saved **Memory** may still personalize later conversations. Use the visible Memory controls to inspect or remove saved information, and never treat memory as an authoritative source.',
        },
        {
          id: 'cp-2',
          question: 'Can I have multiple conversations at once?',
          answer:
            'Yes. All your conversations are listed in the sidebar. Click any conversation to switch back to it. You can rename conversations by clicking the title to help stay organized.',
        },
        {
          id: 'cp-3',
          question: 'How do I write effective prompts?',
          answer:
            'Good prompts are specific and provide context. Here are some tips:\n\n- **Be specific:** Instead of \u201cSummarize this,\u201d try \u201cSummarize this briefing note in 3 bullet points for a DG-level audience.\u201d\n- **Provide context:** Tell Nova your role, the audience, and the desired format.\n- **Iterate:** If the first response isn\u2019t quite right, refine your prompt rather than starting over.\n- **Use examples:** Show Nova the format you want by providing a sample.\n\nVisit the **Learning Hub** for more prompting strategies and templates.',
        },
        {
          id: 'cp-4',
          question: 'What is system-level context?',
          answer:
            'Some conversations may have pre-set instructions (system prompts) that guide Nova\u2019s behaviour\u2014for example, responding in a particular tone or format. These are configured by administrators or through prompt presets and help tailor Nova for specific tasks.',
        },
        {
          id: 'cp-5',
          question: 'Can I edit or delete messages?',
          answer:
            'You can edit a message you\u2019ve already sent by hovering over it and clicking the edit icon. The AI will regenerate its response based on your updated message. You can also delete individual conversations from the sidebar.',
        },
        {
          id: 'cp-6',
          question: 'How long are conversations retained?',
          answer:
            'Use the retention notice displayed in the current Nova interface and the current Terms of Use as the source of truth. Retention can change by deployment, classification, or policy and should not be hardcoded in training content. Deleting an item from the interface and the service’s backup, audit, or legal-retention process may also be different events. Contact the Nova service or information-management owner for a formal records answer.',
        },
        {
          id: 'cp-7',
          question: 'What are prompt templates and how do I use them?',
          answer:
            'Prompt templates are pre-written prompts designed for common tasks like summarizing documents, drafting emails, or creating briefing notes. You can find them in:\n\n- The **Learning Hub** (organized by use case)\n- The **Prompts** library (accessible from the dashboard)\n\nTemplates save time and help you get consistent, high-quality results.',
        },
      ],
    },
    {
      id: 'files-documents',
      title: 'Files & Documents',
      description: 'Learn how to upload, analyze, and work with files.',
      icon: 'FileText',
      items: [
        {
          id: 'fd-1',
          question: 'How do I attach files to a conversation?',
          answer:
            'Click the **paperclip icon** in the message toolbar to attach a file. You can then ask Nova to read, summarize, analyze, or answer questions about the uploaded content.',
        },
        {
          id: 'fd-2',
          question: 'What file types are supported?',
          answer:
            'Nova supports a variety of common file formats, including:\n\n- **Documents:** PDF, DOCX, TXT, PPTX, XLSX\n- **Code:** Python, JavaScript, TypeScript, and other text-based source files\n- **Data:** CSV, JSON\n- **Images:** PNG, JPG, GIF (for vision-capable models)\n\nThe exact list may vary based on your configuration. If a file type isn\u2019t accepted, try converting it to PDF or TXT.',
        },
        {
          id: 'fd-3',
          question: 'Is there a file size limit?',
          answer:
            'Yes. File size, count, type, and processing limits are set by the current Nova configuration and can differ by model, agent, mode, or analysis tool. Use the limit shown by the upload control or error message. For a large source, split it only when doing so will not remove needed context, and label each part clearly so evidence remains traceable.',
        },
        {
          id: 'fd-4',
          question: 'Can Nova read and summarize documents?',
          answer:
            'Yes, this is one of Nova\u2019s most useful features. Upload a document and ask Nova to:\n\n- Summarize it in bullet points or a paragraph\n- Extract key findings, dates, or action items\n- Compare it with another document\n- Translate the content to another language\n\nAlways verify the output against the original document for accuracy.',
        },
        {
          id: 'fd-5',
          question: 'Are my uploaded files stored?',
          answer: getEnUploadedFilesAnswer(protectedBEnabled),
        },
      ],
    },
    {
      id: 'models-features',
      title: 'Models & Features',
      description: 'Understand the AI models and capabilities available to you.',
      icon: 'Cpu',
      items: [
        {
          id: 'mf-1',
          question: 'What AI models are available?',
          answer:
            'Model names and versions change more quickly than learning content. Check the **model selector** in the current conversation or the model assigned to the selected agent. That interface is the source of truth for availability. A model described in external OpenAI documentation is not necessarily enabled in Nova, and a model available in one mode or classification may not be available in another.',
        },
        {
          id: 'mf-2',
          question: 'What\u2019s the difference between the models?',
          answer:
            'Models differ in reasoning, latency, context, supported tools, modality, and cost or quota. A newer or more capable model is not automatically the best choice for every task. Start with the default model or agent for the workflow, test a representative case against explicit quality criteria, and change only when a measured need justifies it. Check visible tool and reasoning controls because model support and Nova enablement are separate questions.',
        },
        {
          id: 'mf-3',
          question: 'Are there usage limits or quotas?',
          answer:
            'Usage may be subject to daily or monthly quotas depending on your department\u2019s policy. If you encounter a limit, you will see a notification. Quotas help ensure fair access for all users. For questions about your specific limits, contact your administrator.',
        },
        {
          id: 'mf-4',
          question: 'Can Nova generate images or code?',
          answer:
            'Nova can draft or explain code as text when the selected model supports it. Executing code, creating Artifacts, and generating images are separate capabilities. **Artifacts are available only in Work mode**, and only when enabled for the selected agent and allowed by classification, permissions, and policy. Use only the tools visible in the current workflow. Review generated code before execution and never treat a rendered artifact as proof that calculations or source transformations are correct.',
        },
        {
          id: 'mf-5',
          question: 'What languages does Nova support?',
          answer:
            'The AI models support many languages, with the strongest performance in **English and French**\u2014the official languages of the Government of Canada. The interface itself can be switched between English and French using the language toggle.\n\nOther languages (Spanish, German, Arabic, etc.) are also supported at varying levels of quality.',
        },
      ],
    },
    {
      id: 'troubleshooting',
      title: 'Troubleshooting',
      description: 'Solutions for common issues and how to get help.',
      icon: 'Wrench',
      items: [
        {
          id: 'ts-1',
          question: 'I can\u2019t sign in or my session expired.',
          answer:
            'Try these steps:\n\n1. **Sign out** and sign back in with your GC Microsoft account.\n2. **Clear your browser cache** and cookies for the Nova domain.\n3. Try using a **private/incognito** browser window.\n4. Make sure you\u2019re on the **GC network** or VPN.\n\nIf the problem persists, contact support with the exact error message you see.',
        },
        {
          id: 'ts-2',
          question: 'Messages aren\u2019t sending or the app is slow.',
          answer:
            'This can happen during periods of high demand or if there\u2019s a network issue.\n\n- Check your **internet connection** and try refreshing the page.\n- **Wait a moment** and try again\u2014the service may be temporarily busy.\n- If the issue continues, note the **time and steps** you took and report it to support.\n\nLonger or more complex prompts naturally take more time to process.',
        },
        {
          id: 'ts-3',
          question: 'I\u2019m getting unexpected or incorrect responses.',
          answer:
            'AI models can sometimes produce inaccurate or unexpected outputs. To improve results:\n\n- **Rephrase your prompt** with more specific instructions.\n- **Provide more context** about what you need.\n- **Try a different model** from the model selector.\n- **Start a new conversation** if the current one has become long or confusing.\n\nAlways verify important facts and figures independently.',
        },
        {
          id: 'ts-4',
          question: 'A feature I expected is missing.',
          answer:
            'Some features may be disabled based on your role, department configuration, or security policy. If you believe you should have access to a feature that isn\u2019t available, contact your administrator or reach out to the support team.',
        },
        {
          id: 'ts-5',
          question: 'How do I clear my conversation history?',
          answer:
            'Use the deletion controls currently shown in the conversation sidebar or account settings. Individual and bulk controls can change by configuration, so this FAQ does not promise that either is always available. Confirm the target before deleting. Interface deletion, recovery, backups, audit data, and policy retention can have different lifecycles; consult the Terms of Use or service owner for a formal records answer.',
        },
        {
          id: 'ts-6',
          question: 'How do I get support?',
          answer:
            'You can reach the Nova support team through:\n\n- **Teams:** Join the {{SUPPORT_TEAMS_CHANNEL}} for community help and announcements.\n- **TBS service desk:** Contact the service desk for direct assistance.\n\nPlease include details about your issue (error messages, screenshots, steps to reproduce) to help us resolve it quickly.',
        },
      ],
    },
    {
      id: 'policies-responsible-use',
      title: 'Policies & Responsible Use',
      description: 'Guidelines for using AI responsibly in your work.',
      icon: 'BookOpen',
      items: [
        {
          id: 'pr-1',
          question: 'What are the terms of use?',
          answer:
            'The Terms of Use are presented when you first sign in to Nova and are available at any time from the footer or user menu. They outline your responsibilities, acceptable use, data handling, and privacy commitments. All users must accept the Terms of Use before accessing the platform.',
        },
        {
          id: 'pr-2',
          question: 'How should I verify Nova\u2019s outputs?',
          answer:
            'AI-generated content should always be treated as a **starting point, not a final product**. Before using any output in official work:\n\n- **Check facts and figures** against authoritative sources.\n- **Review for tone and accuracy** to ensure it meets GC standards.\n- **Have a subject-matter expert** review the content when appropriate.\n- **Never present AI output as your own original research** without verification.',
        },
        {
          id: 'pr-3',
          question: 'Can I use Nova-generated content in official documents?',
          answer:
            'Yes, but with appropriate review. Nova-generated text can be a useful draft or starting point for official documents like briefing notes, reports, or communications. However:\n\n- You are **responsible for the accuracy** of any content you publish or submit.\n- Always **review and edit** the output to meet your quality standards.\n- Follow your department\u2019s guidelines on disclosing AI-assisted content.',
        },
        {
          id: 'pr-4',
          question: 'What are the guidelines for responsible AI use?',
          answer: getEnResponsibleUseAnswer(protectedBEnabled),
        },
        {
          id: 'pr-5',
          question: 'How do I provide feedback about Nova?',
          answer:
            'We welcome your feedback! You can:\n\n- Share suggestions in the {{SUPPORT_TEAMS_CHANNEL}}.\n- Contact the TBS service desk.\n- Use the feedback mechanisms within the Nova interface (if available).\n\nYour input helps us improve the platform for all TBS users.',
        },
      ],
    },
  ],
});

const getEnContent = (protectedBEnabled = false): FAQContent =>
  buildFAQContent(getEnDraft(protectedBEnabled), getEnFAQExtension(protectedBEnabled));

const enContent = getEnContent();

export { getEnContent };
export default enContent;
