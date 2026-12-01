import {
  PublishArtifactToolResultStatus,
  Tools,
  serializePublishArtifactToolResult,
} from 'librechat-data-provider';
import {
  capWorkProcessDetails,
  getWorkArtifactKinds,
  getPublishArtifactOutcome,
  getWorkProcessCopy,
  getWorkProcessFamily,
  getWorkProcessPhase,
  hasPreservedWorkResult,
  isWorkCodeToolName,
  resolveWorkArtifactKind,
  resolveWorkProcessStatus,
  WORK_PROCESS_DETAIL_CAP,
} from '../workProcess';
import type { WorkProcessCopyInput } from '../workProcess';

const localize = (key: string, options?: Record<string | number, string | number>) => {
  const values: Record<string, string> = {
    com_ui_work_process_title_running: 'Working',
    com_ui_work_process_title_complete: 'Work complete',
    com_ui_work_process_title_failed: "Couldn't finish",
    com_ui_work_process_title_cancelled: 'Stopped',
    com_ui_work_process_artifact_file: 'file',
    com_ui_work_process_artifact_files: 'files',
    com_ui_work_process_artifact_presentation: 'presentation',
    com_ui_work_process_assembling_artifact_var: `Putting your ${options?.[0]} together`,
    com_ui_work_process_creating_artifact_var: `Creating your ${options?.[0]}`,
    com_ui_work_process_gathering_information: 'Gathering information',
    com_ui_work_process_in_progress: 'In progress',
    com_ui_work_process_making_progress: 'Making progress',
    com_ui_work_process_planning: 'Planning the work',
    com_ui_work_process_preparing: 'Preparing',
    com_ui_work_process_preparing_artifact_var: `Preparing your ${options?.[0]}`,
    com_ui_work_process_publishing: 'Publishing',
    com_ui_work_process_putting_together: 'Putting it together',
    com_ui_work_process_reviewing_guidance: 'Reviewing the guidance',
    com_ui_work_process_reviewing_sources: 'Reviewing source material',
    com_ui_work_process_shaping_artifact_var: `Shaping your ${options?.[0]}`,
    com_ui_work_process_working_details: 'Working through the details',
    com_ui_work_process_done: 'Done',
    com_ui_work_process_failed_hint: "Nova couldn't finish. You can try again.",
    com_ui_tool_activity_running_code: 'Running code',
    com_ui_tool_activity_ran_code: 'Ran code',
    com_ui_tool_activity_created_file_var: `Created ${options?.[0]} file`,
    com_ui_tool_activity_created_files_var: `Created ${options?.[0]} files`,
    com_ui_cancelled: 'Cancelled',
  };
  return values[key] ?? key;
};

const copyInput = (overrides: Partial<WorkProcessCopyInput> = {}): WorkProcessCopyInput => ({
  status: 'running',
  hasCodeTool: false,
  activeHasCodeTool: false,
  activeFamily: null,
  activePhase: null,
  artifactKind: null,
  hasPendingSkills: false,
  attachmentCount: 0,
  ...overrides,
});

describe('workProcess helpers', () => {
  it('groups execute_code, bash, and interpreter names as code', () => {
    expect(getWorkProcessFamily(Tools.execute_code)).toBe('code');
    expect(getWorkProcessFamily(Tools.bash_tool)).toBe('code');
    expect(isWorkCodeToolName('code_interpreter')).toBe(true);
  });

  it('groups skill and publish separately from code', () => {
    expect(getWorkProcessFamily(Tools.skill)).toBe('skill');
    expect(getWorkProcessFamily(Tools.publish_artifact)).toBe('publish');
  });

  it('maps tool names to calm user-facing phases', () => {
    expect(getWorkProcessPhase(Tools.skill)).toBe('guidance');
    expect(getWorkProcessPhase(Tools.read_file)).toBe('sources');
    expect(getWorkProcessPhase(Tools.web_search)).toBe('gathering');
    expect(getWorkProcessPhase(Tools.bash_tool)).toBe('creating');
    expect(getWorkProcessPhase(Tools.publish_artifact)).toBe('publishing');
  });

  it('detects common artifact families from skill names and filenames', () => {
    expect(getWorkArtifactKinds('{"skillName":"pptx"}', true)).toEqual(['presentation']);
    expect(getWorkArtifactKinds('/mnt/data/report.docx')).toEqual(['document']);
    expect(getWorkArtifactKinds('/mnt/data/model.xlsx')).toEqual(['spreadsheet']);
    expect(getWorkArtifactKinds('/mnt/data/brief.pdf')).toEqual(['pdf']);
    expect(getWorkArtifactKinds('/mnt/data/site.html')).toEqual(['webpage']);
    expect(getWorkArtifactKinds('/mnt/data/data.csv')).toEqual(['data']);
    expect(getWorkArtifactKinds('/mnt/data/readme.md')).toEqual(['text']);
    expect(getWorkArtifactKinds('/mnt/data/preview.png')).toEqual(['image']);
    expect(getWorkArtifactKinds('/mnt/data/package.zip')).toEqual(['archive']);
  });

  it('uses a plural file status when multiple output families are known', () => {
    expect(resolveWorkArtifactKind(['document'])).toBe('document');
    expect(resolveWorkArtifactKind(['document', 'pdf'])).toBe('files');
    expect(resolveWorkArtifactKind([])).toBeNull();
  });

  it('reads structured publication outcomes and legacy results conservatively', () => {
    const partial = serializePublishArtifactToolResult({
      status: PublishArtifactToolResultStatus.partial,
      requested: 2,
      published: 1,
      missing: 1,
      incomplete: 0,
      temporary: 0,
      message: 'Published one deliverable; one path was missing.',
    });

    expect(getPublishArtifactOutcome(partial)).toBe(PublishArtifactToolResultStatus.partial);
    expect(getPublishArtifactOutcome('Published deliverables:\n- /mnt/data/report.xlsx')).toBe(
      PublishArtifactToolResultStatus.success,
    );
    expect(getPublishArtifactOutcome('No matching generated files were found to publish.')).toBe(
      PublishArtifactToolResultStatus.failure,
    );
    expect(getPublishArtifactOutcome('')).toBeNull();
  });

  it('uses family copy on the rail instead of raw tool counts while running', () => {
    expect(
      getWorkProcessCopy(
        copyInput({
          hasCodeTool: true,
          activeHasCodeTool: true,
          activeFamily: 'code',
          activePhase: 'creating',
          artifactKind: 'presentation',
        }),
        localize,
      ),
    ).toEqual({
      title: 'Creating your presentation',
      titleVariants: [
        'Creating your presentation',
        'Putting your presentation together',
        'Shaping your presentation',
      ],
      badge: 'In progress',
    });
  });

  it('does not flip to failed copy while a later step is still running', () => {
    const copy = getWorkProcessCopy(
      copyInput({
        hasCodeTool: true,
        activeHasCodeTool: true,
        activeFamily: 'code',
        activePhase: 'creating',
      }),
      localize,
    );
    expect(copy.title).toBe('Working through the details');
    expect(copy.badge).not.toContain('finish');
  });

  it('uses guidance, source, and publishing phases without exposing tool names', () => {
    expect(
      getWorkProcessCopy(copyInput({ activePhase: 'guidance', activeFamily: 'skill' }), localize),
    ).toMatchObject({ title: 'Reviewing the guidance', badge: 'In progress' });
    expect(
      getWorkProcessCopy(copyInput({ activePhase: 'sources', activeFamily: 'other' }), localize),
    ).toMatchObject({ title: 'Reviewing source material', badge: 'In progress' });
    expect(
      getWorkProcessCopy(
        copyInput({
          activePhase: 'publishing',
          activeFamily: 'publish',
          artifactKind: 'presentation',
        }),
        localize,
      ),
    ).toMatchObject({ title: 'Preparing your presentation', badge: 'In progress' });
  });

  it('summarizes a finished turn as ran code and created files', () => {
    expect(
      getWorkProcessCopy(
        copyInput({
          status: 'completed',
          hasCodeTool: true,
          attachmentCount: 2,
        }),
        localize,
      ),
    ).toEqual({
      title: 'Work complete',
      badge: 'Created 2 files',
    });
  });

  it('uses calm non-technical copy for an unrecovered failure', () => {
    expect(
      getWorkProcessCopy(
        copyInput({
          status: 'failed',
          hasCodeTool: true,
          activeFamily: 'code',
          activePhase: 'creating',
        }),
        localize,
      ),
    ).toEqual({
      title: "Couldn't finish",
      badge: "Nova couldn't finish. You can try again.",
    });
  });

  it('caps earlier steps and keeps the most recent ones', () => {
    const items = Array.from({ length: WORK_PROCESS_DETAIL_CAP + 3 }, (_, index) => index);
    const capped = capWorkProcessDetails(items, false);
    expect(capped.hiddenCount).toBe(3);
    expect(capped.visible).toEqual(items.slice(3));

    const expanded = capWorkProcessDetails(items, true);
    expect(expanded.hiddenCount).toBe(0);
    expect(expanded.visible).toEqual(items);
  });

  it('keeps the turn running until submit ends, even between tool calls', () => {
    expect(
      resolveWorkProcessStatus({
        isSubmitting: true,
        hasDeliverable: false,
        failedCount: 0,
        cancelledCount: 0,
      }),
    ).toBe('running');
  });

  it('treats a saved deliverable as complete even if a later save error arrives', () => {
    expect(
      resolveWorkProcessStatus({
        isSubmitting: false,
        hasDeliverable: true,
        failedCount: 1,
        cancelledCount: 0,
      }),
    ).toBe('completed');
  });

  it('keeps running-code copy between completed code steps', () => {
    expect(
      getWorkProcessCopy(
        copyInput({
          hasCodeTool: true,
          attachmentCount: 1,
          artifactKind: 'presentation',
        }),
        localize,
      ),
    ).toEqual({
      title: 'Creating your presentation',
      titleVariants: [
        'Creating your presentation',
        'Putting your presentation together',
        'Shaping your presentation',
      ],
      badge: 'In progress',
    });
  });

  it('preserves work results when a file already exists', () => {
    expect(
      hasPreservedWorkResult({
        interactionMode: 'work',
        attachmentCount: 1,
        content: [],
      }),
    ).toBe(true);
    expect(
      hasPreservedWorkResult({
        interactionMode: 'chat',
        attachmentCount: 1,
        content: [],
      }),
    ).toBe(false);
  });
});
