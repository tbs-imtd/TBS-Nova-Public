import type { FAQContent } from './types';

const getEnProtectedBAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? '**Yes, with limits.** You may use Protected A and Protected B information only in the Protected B workflow with the Protected B agent selected. Use Unclassified chats for unclassified work.\n\nDo not enter information above Protected B. This includes Protected C, Confidential, Secret, Top Secret, Cabinet Confidences, Litigation Privilege, Negotiations Confidence, and Solicitor-Client Privilege.\n\nAlways follow TBS data classification guidance before sharing content with Nova.'
    : '**No.** Nova is approved for **Unclassified** information only. Do not enter Protected A, Protected B, or any classified data into conversations.\n\nThis includes:\n- Personal information (SINs, employee IDs, performance reviews)\n- Cabinet confidences or policy advice before publication\n- Security-sensitive operational details\n\nAlways follow TBS data classification guidance before sharing content with Nova.';

const getEnAllowedClassificationsAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Nova supports **Unclassified** work in Unclassified chats. When the Protected B workflow is enabled, **Protected A** and **Protected B** material may be used in a Protected B chat with the Protected B agent.\n\nAn Unclassified chat can become a Protected B chat if you select Protected B or upload protected material. Once a chat is Protected B, it cannot be downgraded back to Unclassified. If you are unsure about the classification of your content, consult your manager or your departmental information management team before entering it.'
    : 'Only **Unclassified** information may be used with Nova. If you are unsure about the classification of your content, consult your manager or your departmental information management team before entering it.';

const getEnUploadedFilesAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Uploaded files are stored temporarily to process your request and maintain conversation context. They are stored within the GC cloud environment. Refer to the Terms of Use for details on file retention and handling.\n\nAccepted document classifications are **Unclassified**, **Protected A**, and **Protected B**. Protected A and Protected B files must be used in the Protected B workflow and may promote the chat to Protected B. Files above Protected B are not allowed, including Protected C, Confidential, Secret, Top Secret, Cabinet Confidences, Litigation Privilege, Negotiations Confidence, and Solicitor-Client Privilege.'
    : 'Uploaded files are stored temporarily to process your request and maintain conversation context. They are stored within the GC cloud environment. Refer to the Terms of Use for details on file retention and handling. Do not upload files containing Protected or classified information.';

const getEnResponsibleUseAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'The Government of Canada\u2019s guidance on responsible AI use includes:\n\n- **Transparency:** Be open about when AI tools assisted your work.\n- **Accountability:** You are responsible for outputs, not the AI.\n- **Fairness:** Be aware of potential biases in AI-generated content.\n- **Privacy:** Personal or sensitive information must match the selected classification and approved handling process.\n- **Quality:** Always verify and refine AI outputs before use.\n\nRefer to the *Responsible Use of Generative AI* guidance linked in the Nova footer.'
    : 'The Government of Canada\u2019s guidance on responsible AI use includes:\n\n- **Transparency:** Be open about when AI tools assisted your work.\n- **Accountability:** You are responsible for outputs, not the AI.\n- **Fairness:** Be aware of potential biases in AI-generated content.\n- **Privacy:** Never input personal or sensitive information.\n- **Quality:** Always verify and refine AI outputs before use.\n\nRefer to the *Responsible Use of Generative AI* guidance linked in the Nova footer.';

const getEnContent = (protectedBEnabled = false): FAQContent => ({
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
            'Nova is supported on the following browsers:\n\n- **Microsoft Edge** (recommended for GC devices)\n- **Google Chrome** (latest version)\n\nFor the best experience, keep your browser up to date.',
        },
        {
          id: 'gs-4',
          question: 'How do I navigate the interface?',
          answer:
            'The Nova interface has three main areas:\n\n- **Sidebar** (left): Your conversation history and a button to start new chats.\n- **Chat area** (centre): Where you type messages and view responses.\n- **Header** (top): Access to settings, the Learning Hub, this FAQ, and your account.\n\nUse the **New Chat** button to start a fresh conversation at any time.',
        },
        {
          id: 'gs-5',
          question: 'Can I use Nova on mobile devices?',
          answer:
            'Nova is currently available on desktop and laptop computers only. Mobile device support is planned for a future release. For now, please use Edge or Chrome on your GC workstation.',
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
          question: 'Can I enter Protected B or classified information?',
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
            'Yes, your conversations are stored to provide chat history and continuity. All data is stored within Government of Canada cloud infrastructure and is subject to GC data residency and security policies. Conversations are not shared with external parties.',
        },
        {
          id: 'ps-4',
          question: 'Who can see my conversations?',
          answer:
            'Your conversations are private to you by default. System administrators may access data for security monitoring, troubleshooting, or compliance purposes as outlined in the Terms of Use. No other users can see your chat history.',
        },
        {
          id: 'ps-5',
          question: 'Does Nova use my data to train AI models?',
          answer:
            'No. Your conversations are **not** used to train or fine-tune the underlying AI models. Your data stays within the GC environment and is used only to provide the service to you.',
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
            'Nova is operated in accordance with:\n\n- **Treasury Board IT security policies** and directives\n- **GC cloud security guardrails**\n- **Privacy Act** requirements\n- **Directive on Automated Decision-Making** (where applicable)\n\nThe platform undergoes regular security assessments to maintain compliance.',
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
            'Click the **New Chat** button in the sidebar or the header bar. Each new conversation starts with a fresh context, so the AI won\u2019t remember previous chats.',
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
            'Conversations are retained according to GC information management policies. You can delete your own conversations at any time from the sidebar. For questions about retention periods, contact your departmental IM team.',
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
            'Yes, there are file size limits to ensure reliable performance. The typical limit is **20 MB per file**. Very large or complex files may take longer to process. If you need to work with larger documents, consider splitting them into smaller sections.',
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
            'Nova provides access to several AI models, which may include options from providers like OpenAI (GPT-4o, GPT-4.1) and Anthropic (Claude). The available models depend on your department\u2019s configuration and licensing. Check the model selector dropdown in the chat interface to see what\u2019s available to you.',
        },
        {
          id: 'mf-2',
          question: 'What\u2019s the difference between the models?',
          answer:
            'Different models have different strengths:\n\n- **Larger models** (e.g., GPT-4.1, Claude) tend to be more capable at complex reasoning, nuanced writing, and multi-step tasks.\n- **Smaller models** (e.g., GPT-4o-mini) are faster and use fewer resources, making them ideal for simpler tasks like quick lookups or short drafts.\n\nExperiment with different models to find the best fit for your task.',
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
            'Nova can **generate, explain, and debug code** in many programming languages. Code is displayed with syntax highlighting for easy reading.\n\n**Image generation** depends on whether your deployment has an image-generation model enabled. Check with your administrator if this feature is not available.',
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
            'You can delete individual conversations by hovering over them in the sidebar and clicking the delete icon. There is no bulk delete option at this time. Deleted conversations cannot be recovered.',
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

const enContent = getEnContent();

export { getEnContent };
export default enContent;
