import { useEffect, useRef, useState, useCallback } from 'react';
import { OGDialog, OGDialogContent, Spinner, useToastContext } from '@librechat/client';
import {
  useCreateMemoryMutation,
  useUpdateMemoryMutation,
  useMemoriesQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import StepIndicator from './StepIndicator';
import WelcomeStep from './WelcomeStep';
import BasicInfoStep from './BasicInfoStep';
import WorkPreferencesStep from './WorkPreferencesStep';
import CompletionStep from './CompletionStep';
import {
  INITIAL_ONBOARDING_DATA,
  MEMORY_KEY_MAP,
  ONBOARDING_COMPLETE_KEY,
  YEARS_EXPERIENCE_LABELS,
  YEARS_EXPERIENCE_VALUE_BY_LABEL,
  LANGUAGE_PREFERENCE_LABELS,
  LANGUAGE_PREFERENCE_VALUE_BY_LABEL,
  RESPONSE_STYLE_LABELS,
  RESPONSE_STYLE_VALUE_BY_LABEL,
  type OnboardingData,
  type StepId,
} from './types';

interface OnboardingWizardProps {
  /** Whether the dialog is open */
  open: boolean;
  /** Callback when dialog open state changes */
  onOpenChange: (open: boolean) => void;
}

/**
 * Step configuration for the wizard
 */
const STEPS: StepId[] = ['welcome', 'basic-info', 'work-preferences', 'completion'];

/**
 * Memory Onboarding Wizard - A step-by-step guide to help users
 * set up their personal memories for a customized experience.
 *
 * Features:
 * - 4-step wizard with progress indicator
 * - Privacy-first messaging
 * - Bilingual support (EN/FR)
 * - Pre-fills existing memory values when re-running
 * - Skip option at any point
 */
export default function OnboardingWizard({ open, onOpenChange }: OnboardingWizardProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  // Track whether we have prefilled for the current open session.
  // This prevents repeatedly overwriting user input while the dialog is open.
  const hasPrefilledRef = useRef(false);

  // Track which fields the user has edited during this open session.
  // Prefill logic will not overwrite any field the user has touched.
  const touchedFieldsRef = useRef<Set<keyof OnboardingData>>(new Set());

  // Track previous open state so we can detect close transitions.
  const wasOpenRef = useRef(open);

  // Store any scheduled reset timeout so we can cancel/replace it.
  const resetTimeoutRef = useRef<number | null>(null);

  // Current step index
  const [currentStep, setCurrentStep] = useState(0);

  // Form data state
  const [formData, setFormData] = useState<OnboardingData>(INITIAL_ONBOARDING_DATA);

  // Track if user skipped
  const [isSkipped, setIsSkipped] = useState(false);

  // Track saved memories count
  const [savedCount, setSavedCount] = useState(0);

  // Track how many values we attempted to save (used for truthful completion messaging).
  const [attemptedCount, setAttemptedCount] = useState(0);

  // Track which fields were successfully saved (for an accurate completion summary).
  const [savedFields, setSavedFields] = useState<Array<keyof OnboardingData>>([]);

  // Loading state for saving memories
  const [isSaving, setIsSaving] = useState(false);

  // Fetch existing memories (used for prefill and for update-vs-create decisions).
  const { data: memoriesData } = useMemoriesQuery({ enabled: open });

  /**
   * Map a stored memory value back into the wizard's form value.
   *
   * Some wizard fields are stored as human-readable labels (for better downstream prompts).
   * When re-running the wizard, we need to reverse-map those labels to canonical values
   * so the select/radio inputs can pre-select correctly.
   */
  const parseStoredValueForForm = (field: keyof OnboardingData, storedValue: string): string => {
    const value = (storedValue ?? '').trim();
    if (!value) {
      return '';
    }

    switch (field) {
      case 'yearsExperience': {
        // If already canonical (e.g., "1_to_3"), keep it.
        if (YEARS_EXPERIENCE_LABELS[value] != null) {
          return value;
        }
        // If stored as label, map back to canonical value.
        return YEARS_EXPERIENCE_VALUE_BY_LABEL[value] ?? '';
      }
      case 'languagePreference': {
        if (LANGUAGE_PREFERENCE_LABELS[value] != null) {
          return value;
        }
        return LANGUAGE_PREFERENCE_VALUE_BY_LABEL[value] ?? '';
      }
      case 'responseStyle': {
        if (RESPONSE_STYLE_LABELS[value] != null) {
          return value;
        }
        return RESPONSE_STYLE_VALUE_BY_LABEL[value] ?? '';
      }
      default:
        return value;
    }
  };

  const assignParsedValue = (
    updates: Partial<OnboardingData>,
    field: keyof OnboardingData,
    value: string,
  ) => {
    switch (field) {
      case 'preferredName':
        updates.preferredName = value;
        break;
      case 'jobRole':
        updates.jobRole = value;
        break;
      case 'teamBranch':
        updates.teamBranch = value;
        break;
      case 'classificationLevel':
        updates.classificationLevel = value;
        break;
      case 'yearsExperience':
        updates.yearsExperience = value;
        break;
      case 'expertiseAreas':
        updates.expertiseAreas = value;
        break;
      case 'languagePreference':
        updates.languagePreference = value as OnboardingData['languagePreference'];
        break;
      case 'responseStyle':
        updates.responseStyle = value as OnboardingData['responseStyle'];
        break;
      case 'commonTasks':
        updates.commonTasks = value;
        break;
    }
  };

  /**
   * Reset wizard state after the dialog has closed.
   *
   * Note: We delay the reset slightly to avoid content “jumping” during
   * close animations and to keep the UX smooth.
   */
  const scheduleResetWizardState = useCallback(() => {
    if (resetTimeoutRef.current != null) {
      window.clearTimeout(resetTimeoutRef.current);
    }

    resetTimeoutRef.current = window.setTimeout(() => {
      // Reset step + data for a clean re-run.
      setCurrentStep(0);
      setFormData(INITIAL_ONBOARDING_DATA);
      setIsSkipped(false);
      setSavedCount(0);
      setAttemptedCount(0);
      setSavedFields([]);
      setIsSaving(false);

      // Reset prefill/touched tracking for next open session.
      hasPrefilledRef.current = false;
      touchedFieldsRef.current = new Set();

      resetTimeoutRef.current = null;
    }, 300);
  }, []);

  // Cleanup on unmount to avoid stray timeouts.
  useEffect(() => {
    return () => {
      if (resetTimeoutRef.current != null) {
        window.clearTimeout(resetTimeoutRef.current);
      }
    };
  }, []);

  // Reset “prefill has run” and touched tracking whenever the dialog opens.
  useEffect(() => {
    if (!open) {
      return;
    }

    hasPrefilledRef.current = false;
    touchedFieldsRef.current = new Set();
  }, [open]);

  // Reset wizard state whenever the dialog closes (covers X/outside click + programmatic closes).
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;

    if (wasOpen && !open) {
      scheduleResetWizardState();
    }
  }, [open, scheduleResetWizardState]);

  // Prefill once per open session whenever memories are available (including cached data).
  useEffect(() => {
    if (!open || hasPrefilledRef.current) {
      return;
    }

    // Wait until we have a concrete response (undefined means "not loaded yet").
    if (memoriesData?.memories == null) {
      return;
    }

    const reverseKeyMap = Object.entries(MEMORY_KEY_MAP).reduce(
      (acc, [formKey, memoryKey]) => {
        acc[memoryKey] = formKey as keyof OnboardingData;
        return acc;
      },
      {} as Record<string, keyof OnboardingData>,
    );

    // Apply prefill without overwriting user-touched fields.
    setFormData((prev) => {
      const updates: Partial<OnboardingData> = {};

      for (const memory of memoriesData.memories) {
        const formKey = reverseKeyMap[memory.key];
        if (!formKey) {
          continue;
        }

        // Don't overwrite anything the user has already changed this session.
        if (touchedFieldsRef.current.has(formKey)) {
          continue;
        }

        // Only prefill fields that are still empty.
        if (prev[formKey]?.trim() !== '') {
          continue;
        }

        const parsed = parseStoredValueForForm(formKey, memory.value);
        if (parsed.trim() !== '') {
          assignParsedValue(updates, formKey, parsed);
        }
      }

      return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
    });

    hasPrefilledRef.current = true;
  }, [open, memoriesData]);

  // Memory mutations - create for new, update for existing
  const createMemoryMutation = useCreateMemoryMutation();
  const updateMemoryMutation = useUpdateMemoryMutation();

  /**
   * Update form data with partial changes
   */
  const handleDataChange = useCallback((updates: Partial<OnboardingData>) => {
    setFormData((prev) => ({ ...prev, ...updates }));
    // Track which fields the user has interacted with to prevent prefill overwrites.
    for (const key of Object.keys(updates) as Array<keyof OnboardingData>) {
      touchedFieldsRef.current.add(key);
    }
  }, []);

  /**
   * Move to next step
   */
  const handleNext = useCallback(() => {
    if (currentStep < STEPS.length - 1) {
      setCurrentStep((prev) => prev + 1);
    }
  }, [currentStep]);

  /**
   * Move to previous step
   */
  const handleBack = useCallback(() => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    }
  }, [currentStep]);

  /**
   * Transform form values to human-readable strings for saving
   */
  const transformValue = (key: keyof OnboardingData, value: string): string => {
    switch (key) {
      case 'yearsExperience':
        return YEARS_EXPERIENCE_LABELS[value] || value;
      case 'languagePreference':
        return LANGUAGE_PREFERENCE_LABELS[value] || value;
      case 'responseStyle':
        return RESPONSE_STYLE_LABELS[value] || value;
      default:
        return value.trim();
    }
  };

  /**
   * Save all non-empty memories to the backend.
   * Creates new memories or updates existing ones as needed.
   */
  const saveMemories = useCallback(async () => {
    const memoriesToSave = Object.entries(formData)
      .filter(([_, value]) => value && value.trim() !== '')
      .map(([key, value]) => ({
        key: MEMORY_KEY_MAP[key as keyof OnboardingData],
        value: transformValue(key as keyof OnboardingData, value),
      }));

    const attempted = memoriesToSave.length;
    const succeededKeys: string[] = [];
    const failedKeys: string[] = [];

    // Build a map of existing memories for quick lookup
    const existingMemoriesMap = new Map(memoriesData?.memories?.map((m) => [m.key, m.value]) || []);

    for (const memory of memoriesToSave) {
      try {
        const existingValue = existingMemoriesMap.get(memory.key);

        // Skip if memory already exists with the same value (no change needed)
        if (existingValue === memory.value) {
          succeededKeys.push(memory.key);
          continue;
        }

        // Update existing memory or create new one
        if (existingValue !== undefined) {
          // Memory exists but value changed - update it
          await updateMemoryMutation.mutateAsync({
            key: memory.key,
            value: memory.value,
          });
        } else {
          // New memory - create it
          await createMemoryMutation.mutateAsync(memory);
        }

        succeededKeys.push(memory.key);
      } catch {
        // Continue with other memories even if one fails.
        // We'll surface failures to the user after the loop completes.
        failedKeys.push(memory.key);
      }
    }

    return {
      attempted,
      succeeded: succeededKeys.length,
      succeededKeys,
      failedKeys,
    };
  }, [formData, memoriesData, createMemoryMutation, updateMemoryMutation]);

  /**
   * Handle finishing the wizard (save memories and complete)
   */
  const handleFinish = useCallback(async () => {
    setIsSaving(true);
    try {
      const result = await saveMemories();

      // If the user didn't provide anything, treat this like a skip.
      if (result.attempted === 0) {
        setIsSkipped(true);
        setSavedCount(0);
        setAttemptedCount(0);
        setSavedFields([]);
        localStorage.setItem(ONBOARDING_COMPLETE_KEY, 'true');
        setCurrentStep(STEPS.indexOf('completion'));
        return;
      }

      setAttemptedCount(result.attempted);
      setSavedCount(result.succeeded);

      // Map saved memory keys back to form field keys for a truthful summary.
      const reverseKeyMap = Object.entries(MEMORY_KEY_MAP).reduce(
        (acc, [formKey, memoryKey]) => {
          acc[memoryKey] = formKey as keyof OnboardingData;
          return acc;
        },
        {} as Record<string, keyof OnboardingData>,
      );
      setSavedFields(
        result.succeededKeys
          .map((memoryKey) => reverseKeyMap[memoryKey])
          .filter((key): key is keyof OnboardingData => key != null),
      );

      // If nothing could be saved, don't mark completion; keep the user on this step to retry.
      if (result.succeeded === 0) {
        showToast({
          message: localize('com_ui_memory_onboarding_save_failed'),
          status: 'error',
        });
        return;
      }

      // Inform the user about partial failures (we still proceed to completion).
      if (result.failedKeys.length > 0) {
        showToast({
          message: localize('com_ui_memory_onboarding_save_partial_warning', {
            saved: result.succeeded,
            total: result.attempted,
          }),
          status: 'warning',
        });
      }

      setIsSkipped(false);
      // Mark onboarding as complete once at least one value was saved.
      localStorage.setItem(ONBOARDING_COMPLETE_KEY, 'true');
      setCurrentStep(STEPS.indexOf('completion'));
    } catch {
      showToast({
        message: localize('com_ui_error'),
        status: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  }, [saveMemories, showToast, localize]);

  /**
   * Handle skipping the wizard
   */
  const handleSkip = useCallback(() => {
    setIsSkipped(true);
    setSavedCount(0);
    setAttemptedCount(0);
    setSavedFields([]);
    // Mark onboarding as complete even when skipped
    localStorage.setItem(ONBOARDING_COMPLETE_KEY, 'true');
    // Move to completion step
    setCurrentStep(STEPS.indexOf('completion'));
  }, []);

  /**
   * Handle closing the wizard
   */
  const handleDone = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  /**
   * Get step titles for accessibility
   */
  const stepLabels = [
    localize('com_ui_memory_onboarding_step_welcome'),
    localize('com_ui_memory_onboarding_step_basic'),
    localize('com_ui_memory_onboarding_step_preferences'),
    localize('com_ui_memory_onboarding_step_complete'),
  ];

  /**
   * Render current step content
   */
  const renderStep = () => {
    const currentStepId = STEPS[currentStep];

    switch (currentStepId) {
      case 'welcome':
        return <WelcomeStep onNext={handleNext} onSkip={handleSkip} />;

      case 'basic-info':
        return (
          <BasicInfoStep
            data={formData}
            onDataChange={handleDataChange}
            onNext={handleNext}
            onBack={handleBack}
            onSkip={handleSkip}
          />
        );

      case 'work-preferences':
        return (
          <WorkPreferencesStep
            data={formData}
            onDataChange={handleDataChange}
            onNext={handleFinish}
            onBack={handleBack}
            onSkip={handleSkip}
          />
        );

      case 'completion':
        return (
          <CompletionStep
            data={formData}
            onDone={handleDone}
            savedCount={savedCount}
            attemptedCount={attemptedCount}
            savedFields={savedFields}
            isSkipped={isSkipped}
          />
        );

      default:
        return null;
    }
  };

  return (
    <OGDialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
        if (!nextOpen) {
          scheduleResetWizardState();
        }
      }}
    >
      <OGDialogContent
        className="w-11/12 max-w-lg border-none bg-background p-0 text-foreground"
        showCloseButton={true}
      >
        {/* Header with step indicator (hidden on welcome and completion) */}
        {currentStep > 0 && currentStep < STEPS.length - 1 && (
          <div className="border-b border-border-light px-6 py-4">
            <h2 className="mb-2 text-center text-lg font-semibold text-text-primary">
              {localize('com_ui_memory_onboarding_title')}
            </h2>
            <StepIndicator
              totalSteps={STEPS.length}
              currentStep={currentStep}
              labels={stepLabels}
            />
          </div>
        )}

        {/* Main content area */}
        <div className="max-h-[70vh] overflow-y-auto px-6 py-4">
          {isSaving ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Spinner className="size-8 text-surface-submit" />
              <p className="mt-4 text-sm text-text-secondary">
                {localize('com_ui_memory_onboarding_saving')}
              </p>
            </div>
          ) : (
            renderStep()
          )}
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
