import {
  createWorkArtifactsSteps,
  shouldOfferWorkArtifactsTour,
  workArtifactsTour,
} from '../workArtifacts';

const localize = (key: string): string => key;
const surfaces = { setComposerMenuOpen: jest.fn() };

const addTarget = (anchor: string, attributes: Record<string, string> = {}): HTMLElement => {
  const element = document.createElement('div');
  element.dataset.tourAnchor = anchor;
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  document.body.append(element);
  return element;
};

describe('workArtifactsTour', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('only offers from a real, fresh, non-code Work artifact in a private conversation', () => {
    const eligible = {
      artifactId: 'tool-artifact-file-1',
      fileId: 'file-1',
      interactionMode: 'work',
      isCodeOnly: false,
      isCurrentTurn: true,
      isFreshAutoOpen: true,
      isSharedConversation: false,
    };

    expect(shouldOfferWorkArtifactsTour(eligible)).toBe(true);
    expect(shouldOfferWorkArtifactsTour({ ...eligible, interactionMode: 'chat' })).toBe(false);
    expect(shouldOfferWorkArtifactsTour({ ...eligible, isFreshAutoOpen: false })).toBe(false);
    expect(shouldOfferWorkArtifactsTour({ ...eligible, isCurrentTurn: false })).toBe(false);
    expect(shouldOfferWorkArtifactsTour({ ...eligible, isSharedConversation: true })).toBe(false);
    expect(shouldOfferWorkArtifactsTour({ ...eligible, isCodeOnly: true })).toBe(false);
    expect(shouldOfferWorkArtifactsTour({ ...eligible, artifactId: 'message-artifact' })).toBe(
      false,
    );
    expect(shouldOfferWorkArtifactsTour({ ...eligible, fileId: '' })).toBe(false);
  });

  it('branches on the mounted preview surface and includes only mounted controls', () => {
    addTarget('artifact-file-card');
    const download = addTarget('artifact-file-download');
    download.getBoundingClientRect = () =>
      ({ top: 20, right: 80, bottom: 60, left: 40, width: 40, height: 40 }) as DOMRect;
    addTarget('artifact-panel');
    addTarget('artifact-view-tabs');
    addTarget('artifact-actions');
    addTarget('artifact-output-switcher');
    addTarget('composer');
    const artifactSurface = document.createElement('div');
    artifactSurface.dataset.artifactView = 'preview';
    document.body.append(artifactSurface);

    const steps = createWorkArtifactsSteps({
      compactHeight: false,
      localize,
      surfaces,
      veryShortHeight: false,
    });

    expect(steps.map((step) => step.id)).toEqual([
      'artifact-file',
      'artifact-panel',
      'artifact-views',
      'artifact-actions',
      'artifact-outputs',
      'artifact-refine',
    ]);
    expect(steps[0]?.target).toBe('[data-tour-anchor="artifact-file-download"]');
    expect(steps.find((step) => step.id === 'artifact-views')?.content).toBe(
      'com_ui_tour_artifacts_views_preview_description',
    );
  });

  it('uses code-specific copy and omits controls that are not mounted', () => {
    addTarget('artifact-panel');
    addTarget('artifact-view-tabs');
    addTarget('artifact-actions');
    addTarget('composer');
    const artifactSurface = document.createElement('div');
    artifactSurface.dataset.artifactView = 'code';
    document.body.append(artifactSurface);

    const steps = createWorkArtifactsSteps({
      compactHeight: false,
      localize,
      surfaces,
      veryShortHeight: false,
    });

    expect(steps.find((step) => step.id === 'artifact-views')?.content).toBe(
      'com_ui_tour_artifacts_views_code_description',
    );
    expect(steps.some((step) => step.id === 'artifact-file')).toBe(false);
    expect(steps.some((step) => step.id === 'artifact-outputs')).toBe(false);
  });

  it('centers detailed controls at compact desktop heights', () => {
    addTarget('artifact-panel');
    addTarget('artifact-view-tabs');
    addTarget('artifact-actions');
    addTarget('composer');

    const steps = createWorkArtifactsSteps({
      compactHeight: true,
      localize,
      surfaces,
      veryShortHeight: false,
    });

    expect(steps.find((step) => step.id === 'artifact-actions')).toMatchObject({
      placement: 'center',
      target: 'body',
    });
    expect(steps.find((step) => step.id === 'artifact-refine')).toMatchObject({
      placement: 'center',
      target: 'body',
    });
  });

  it('matches chat routes and requires the mounted artifact panel', () => {
    expect(workArtifactsTour.matchesRoute({ hash: '', pathname: '/c/new', search: '' })).toBe(true);
    expect(
      workArtifactsTour.matchesRoute({ hash: '', pathname: '/c/conversation-1', search: '' }),
    ).toBe(true);
    expect(workArtifactsTour.matchesRoute({ hash: '', pathname: '/d/learn', search: '' })).toBe(
      false,
    );
    expect(
      workArtifactsTour.getRequiredTargets({ compactHeight: false, veryShortHeight: false }),
    ).toEqual(['[data-tour-anchor="artifact-panel"]']);
  });
});
