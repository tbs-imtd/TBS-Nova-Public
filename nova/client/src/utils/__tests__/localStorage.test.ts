import { ensureSidePanelDefaultOpenMigration, getInitialSidePanelState } from '../localStorage';

describe('side panel localStorage migrations', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('reopens controls panel after stale v4 resizable layout collapsed it to zero width', () => {
    localStorage.setItem('sidePanelDefaultOpenMigrated:v1', 'true');
    localStorage.setItem('fullPanelCollapse', 'true');
    localStorage.setItem('hideSidePanel', 'false');
    localStorage.setItem('react-resizable-panels:collapsed', 'false');
    localStorage.setItem('react-resizable-panels:layout', '[100,0]');

    expect(ensureSidePanelDefaultOpenMigration()).toBe(true);

    expect(localStorage.getItem('fullPanelCollapse')).toBe('false');
    expect(localStorage.getItem('hideSidePanel')).toBe('false');
    expect(localStorage.getItem('react-resizable-panels:collapsed')).toBe('false');
    expect(localStorage.getItem('react-resizable-panels:layout')).toBeNull();
    expect(localStorage.getItem('sidePanelDefaultOpenMigrated:v1')).toBe('true');
    expect(localStorage.getItem('sidePanelResizableV4Migrated:v1')).toBe('true');
    expect(getInitialSidePanelState()).toEqual({
      defaultLayout: undefined,
      defaultCollapsed: false,
      fullCollapse: false,
    });
  });

  it('does not repeatedly reset side panel state after the v4 migration runs', () => {
    localStorage.setItem('sidePanelDefaultOpenMigrated:v1', 'true');
    localStorage.setItem('sidePanelResizableV4Migrated:v1', 'true');
    localStorage.setItem('fullPanelCollapse', 'true');

    expect(ensureSidePanelDefaultOpenMigration()).toBe(false);
    expect(localStorage.getItem('fullPanelCollapse')).toBe('true');
  });

  it('ignores invalid stored side panel layouts', () => {
    localStorage.setItem('sidePanelDefaultOpenMigrated:v1', 'true');
    localStorage.setItem('react-resizable-panels:layout', '{"messages-view":100}');

    expect(getInitialSidePanelState()).toEqual({
      defaultLayout: undefined,
      defaultCollapsed: false,
      fullCollapse: false,
    });
  });

  it('ignores stale open layouts that persisted controls as a collapsed rail', () => {
    localStorage.setItem('sidePanelDefaultOpenMigrated:v1', 'true');
    localStorage.setItem('sidePanelResizableV4Migrated:v1', 'true');
    localStorage.setItem('fullPanelCollapse', 'false');
    localStorage.setItem('react-resizable-panels:collapsed', 'false');
    localStorage.setItem('react-resizable-panels:layout', '[96.8,3.2]');

    expect(getInitialSidePanelState()).toEqual({
      defaultLayout: undefined,
      defaultCollapsed: false,
      fullCollapse: false,
    });
  });

  it('preserves a stored collapsed controls rail when the panel is intentionally collapsed', () => {
    localStorage.setItem('sidePanelDefaultOpenMigrated:v1', 'true');
    localStorage.setItem('sidePanelResizableV4Migrated:v1', 'true');
    localStorage.setItem('react-resizable-panels:collapsed', 'true');
    localStorage.setItem('react-resizable-panels:layout', '[96.8,3.2]');

    expect(getInitialSidePanelState()).toEqual({
      defaultLayout: [96.8, 3.2],
      defaultCollapsed: true,
      fullCollapse: false,
    });
  });
});
