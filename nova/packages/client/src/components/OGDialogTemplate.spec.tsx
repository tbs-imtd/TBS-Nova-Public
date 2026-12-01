import { fireEvent, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Provider } from 'jotai';
import OGDialogTemplate from './OGDialogTemplate';
import { OGDialog } from './OriginalDialog';

describe('OGDialogTemplate', () => {
  it('renders a legacy selection button and calls its handler', () => {
    const mockSelectHandler = jest.fn();
    const { getByText } = render(
      <Provider>
        <OGDialog open onOpenChange={() => undefined}>
          <OGDialogTemplate
            title="Test Dialog"
            selection={{ selectHandler: mockSelectHandler, selectText: 'Confirm' }}
          />
        </OGDialog>
      </Provider>,
    );

    fireEvent.click(getByText('Confirm'));

    expect(mockSelectHandler).toHaveBeenCalled();
  });

  it('renders a custom selection node', () => {
    const { getByText } = render(
      <Provider>
        <OGDialog open onOpenChange={() => undefined}>
          <OGDialogTemplate
            title="Test Dialog"
            selection={<button type="button">Custom Confirm</button>}
          />
        </OGDialog>
      </Provider>,
    );

    expect(getByText('Custom Confirm')).toBeInTheDocument();
  });
});
