import { fireEvent, render, screen } from '@testing-library/react';
import type { Artifact } from '~/common';
import ArtifactFileSelector from '../ArtifactFileSelector';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    if (key === 'com_ui_select_file') {
      return 'Select a file';
    }
    if (key === 'com_ui_artifacts') {
      return 'Artifacts';
    }
    return key;
  },
}));

const createArtifact = (id: string, title: string, lastUpdateTime: number): Artifact => ({
  id,
  title,
  type: 'application/vnd.librechat.docx-preview',
  content: '<html><body>Document</body></html>',
  lastUpdateTime,
});

describe('ArtifactFileSelector', () => {
  it('shows a static filename when only one artifact is available', () => {
    const artifact = createArtifact('artifact-1', 'report.docx', 1);

    render(
      <ArtifactFileSelector
        artifacts={[artifact]}
        currentArtifact={artifact}
        onArtifactChange={jest.fn()}
      />,
    );

    expect(screen.getByText('report.docx')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('lists artifacts in supplied conversation order and switches by artifact id', () => {
    const onArtifactChange = jest.fn();
    const artifacts = [
      createArtifact('artifact-1', 'brief.docx', 1),
      createArtifact('artifact-2', 'budget.xlsx', 2),
      createArtifact('artifact-3', 'slides.pptx', 3),
    ];

    render(
      <ArtifactFileSelector
        artifacts={artifacts}
        currentArtifact={artifacts[1]}
        onArtifactChange={onArtifactChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Select a file: budget.xlsx' }));

    const options = screen.getAllByRole('menuitemcheckbox');
    expect(options.map((option) => option.textContent)).toEqual([
      'brief.docx',
      'budget.xlsx',
      'slides.pptx',
    ]);
    expect(screen.getByRole('menuitemcheckbox', { name: 'budget.xlsx' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'slides.pptx' }));

    expect(onArtifactChange).toHaveBeenCalledWith('artifact-3');
  });

  it('keeps duplicate filenames as independently selectable artifacts', () => {
    const onArtifactChange = jest.fn();
    const artifacts = [
      createArtifact('artifact-1', 'report.docx', 1),
      createArtifact('artifact-2', 'report.docx', 2),
    ];

    render(
      <ArtifactFileSelector
        artifacts={artifacts}
        currentArtifact={artifacts[0]}
        onArtifactChange={onArtifactChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Select a file: report.docx' }));
    fireEvent.click(screen.getAllByRole('menuitemcheckbox', { name: 'report.docx' })[1]);

    expect(onArtifactChange).toHaveBeenCalledWith('artifact-2');
  });
});
