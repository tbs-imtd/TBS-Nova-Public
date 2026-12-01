import React, { useMemo, useState } from 'react';
import { Tab } from '@headlessui/react';
import { Search } from 'lucide-react';
import { DialogTemplate, Input, OGDialog } from '@librechat/client';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import { useLocalize } from '~/hooks';

// Support details are hardcoded by request for the initial Nova rollout.
const SUPPORT_LINKS = {
  teamsUrl:
    'https://support.example.gc.ca/nova
  supportEmail: 'user-b0b3648f@example.gc.ca',
};

// Placeholders allow the FAQ copy to insert links without brittle string matching.
const SUPPORT_PLACEHOLDERS = {
  teams: '{{SUPPORT_TEAMS_CHANNEL}}',
  email: '{{SUPPORT_EMAIL}}',
};

interface FAQItem {
  questionKey: string;
  answerKey: string;
}

interface FAQTab {
  tabTitleKey: string;
  faqs: FAQItem[];
}

interface FAQModalProps {
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title?: string;
  content?: string;
}

function classNames(...classes: string[]) {
  return classes.filter(Boolean).join(' ');
}

const FAQModal: React.FC<FAQModalProps> = ({ open, onOpenChange, title, content = '[]' }) => {
  const localize = useLocalize();
  const [searchTerm, setSearchTerm] = useState('');
  let faqTabs: FAQTab[] = [];

  try {
    faqTabs = JSON.parse(content);
  } catch (error) {
    // Keep the UI resilient if FAQ content is malformed.
    console.error('Failed to parse FAQ content:', error);
  }

  // Filter FAQ tabs/questions based on the search term.
  const filteredFaqTabs = useMemo(() => {
    if (!searchTerm.trim()) {
      return faqTabs;
    }

    const searchLower = searchTerm.toLowerCase();
    return faqTabs
      .map((tab) => {
        const tabTitle = localize(tab.tabTitleKey as any).toLowerCase();
        const tabTitleMatches = tabTitle.includes(searchLower);
        const filteredFaqs = tab.faqs.filter((faq) => {
          const questionText = localize(faq.questionKey as any).toLowerCase();
          const answerText = localize(faq.answerKey as any).toLowerCase();
          return questionText.includes(searchLower) || answerText.includes(searchLower);
        });

        if (tabTitleMatches || filteredFaqs.length > 0) {
          return {
            ...tab,
            faqs: tabTitleMatches ? tab.faqs : filteredFaqs,
          };
        }

        return null;
      })
      .filter(Boolean) as FAQTab[];
  }, [faqTabs, searchTerm, localize]);

  const renderSupportAnswer = (answer: string) => {
    const parts = answer.split(
      new RegExp(`(${SUPPORT_PLACEHOLDERS.teams}|${SUPPORT_PLACEHOLDERS.email})`, 'g'),
    );

    return (
      <span>
        {parts.map((part, index) => {
          if (part === SUPPORT_PLACEHOLDERS.teams) {
            return (
              <a
                key={`support-teams-${index}`}
                href={SUPPORT_LINKS.teamsUrl}
                className="text-gc-navy hover:underline dark:text-gc-navy-light"
              >
                {localize('com_ui_support_teams_channel_label')}
              </a>
            );
          }

          if (part === SUPPORT_PLACEHOLDERS.email) {
            return (
              <a
                key={`support-email-${index}`}
                href={`mailto:${SUPPORT_LINKS.supportEmail}`}
                className="text-gc-navy hover:underline dark:text-gc-navy-light"
              >
                {SUPPORT_LINKS.supportEmail}
              </a>
            );
          }

          return <span key={`support-text-${index}`}>{part}</span>;
        })}
      </span>
    );
  };

  const renderAnswerContent = (answer: string) => {
    if (
      answer.includes(SUPPORT_PLACEHOLDERS.teams) ||
      answer.includes(SUPPORT_PLACEHOLDERS.email)
    ) {
      return renderSupportAnswer(answer);
    }

    return <MarkdownLite content={answer} />;
  };

  const handleOpenChange = (isOpen: boolean) => {
    onOpenChange(isOpen);
  };

  return (
    <OGDialog open={open} onOpenChange={handleOpenChange}>
      <DialogTemplate
        title={title ?? localize('com_ui_faq_title')}
        className="w-11/12 max-w-6xl sm:w-5/6 md:w-4/5 lg:w-4/5"
        showCloseButton={true}
        showCancelButton={false}
        main={
          <div className="max-h-[70vh] overflow-y-auto px-6 py-4">
            {/* FAQ search field keeps large lists easy to scan. */}
            <div className="mb-4">
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                  <Search className="h-4 w-4 text-gray-400 dark:text-gray-500" />
                </div>
                <Input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder={localize('com_ui_faq_search_placeholder')}
                  className="pl-10 text-gray-900 placeholder:text-gray-500 dark:text-gray-100 dark:placeholder:text-gray-400"
                />
              </div>
            </div>

            {filteredFaqTabs.length > 0 ? (
              <Tab.Group>
                <Tab.List className="flex space-x-1 rounded-xl bg-surface-tertiary p-1">
                  {filteredFaqTabs.map((tab) => (
                    <Tab
                      key={tab.tabTitleKey}
                      className={({ selected }) =>
                        classNames(
                          'w-full rounded-lg py-2.5 text-sm font-medium leading-5 text-text-primary',
                          'ring-white ring-opacity-60 ring-offset-2 ring-offset-blue-400 focus:outline-none focus:ring-2',
                          selected
                            ? 'bg-white shadow dark:bg-surface-primary'
                            : 'dark:hover:bg-surface-primary/[0.50] text-text-secondary hover:bg-white/[0.12] hover:text-text-primary',
                        )
                      }
                    >
                      <span className="flex items-center justify-center gap-2">
                        <span>{localize(`${tab.tabTitleKey}_icon` as any)}</span>
                        <span>{localize(tab.tabTitleKey as any)}</span>
                      </span>
                    </Tab>
                  ))}
                </Tab.List>
                <Tab.Panels className="mt-4">
                  {filteredFaqTabs.map((tab, tabIndex) => (
                    <Tab.Panel
                      key={`${tab.tabTitleKey}-${tabIndex}`}
                      className={classNames(
                        'rounded-xl bg-white p-4 dark:bg-surface-primary',
                        'ring-white ring-opacity-60 ring-offset-2 ring-offset-blue-400 focus:outline-none focus:ring-2',
                      )}
                    >
                      {tab.faqs?.length ? (
                        <div className="space-y-6">
                          {tab.faqs.map((faq, faqIndex) => (
                            <div
                              key={`${faq.questionKey}-${faqIndex}`}
                              className="border-b border-gray-200 pb-4 last:border-b-0 last:pb-0 dark:border-gray-700"
                            >
                              <h3 className="mb-2 flex items-start text-lg font-semibold text-text-primary">
                                <span className="mr-2 mt-1 text-sm text-blue-600 dark:text-blue-400">
                                  {localize('com_ui_faq_question_label')}
                                </span>
                                <span className="flex-1">{localize(faq.questionKey as any)}</span>
                              </h3>
                              <div className="flex items-start pl-6 text-text-secondary">
                                <span className="mr-2 font-medium text-green-600 dark:text-green-400">
                                  {localize('com_ui_faq_answer_label')}
                                </span>
                                <span className="flex-1">
                                  {renderAnswerContent(localize(faq.answerKey as any))}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-center italic text-text-primary">
                          {localize('com_ui_no_faq_content')}
                        </p>
                      )}
                    </Tab.Panel>
                  ))}
                </Tab.Panels>
              </Tab.Group>
            ) : (
              <p className="py-8 text-center text-text-primary">
                {localize('com_ui_no_faq_content')}
              </p>
            )}
          </div>
        }
      />
    </OGDialog>
  );
};

export default FAQModal;
