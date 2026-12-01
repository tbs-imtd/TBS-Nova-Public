import { useState, useCallback, useMemo, memo } from 'react';
import { getEndpointField } from 'librechat-data-provider';
import { useUserKeyQuery } from 'librechat-data-provider/react-query';
import { ResizableHandleAlt, ResizablePanel, useMediaQuery } from '@librechat/client';
import type { TEndpointsConfig, TInterfaceConfig } from 'librechat-data-provider';
import type { PanelImperativeHandle } from 'react-resizable-panels';
import useSideNavLinks from '~/hooks/Nav/useSideNavLinks';
import { useLocalStorage, useLocalize } from '~/hooks';
import { useGetEndpointsQuery } from '~/data-provider';
import NavToggle from '~/components/Nav/NavToggle';
import { ActivePanelProvider, useChatContext } from '~/Providers';
import { cn } from '~/utils';
import Nav from './Nav';

const defaultMinSize = 28;
const defaultCollapsedSize = 4.25;
const asPercentSize = (size: number | undefined) => (size == null ? undefined : `${size}%`);

const SidePanel = ({
  defaultSize,
  panelRef,
  navCollapsedSize = defaultCollapsedSize,
  minSize,
  setMinSize,
  collapsedSize,
  setCollapsedSize,
  isCollapsed,
  setIsCollapsed,
  fullCollapse,
  setFullCollapse,
  interfaceConfig,
}: {
  defaultSize?: number;
  navCollapsedSize?: number;
  minSize: number;
  setMinSize: React.Dispatch<React.SetStateAction<number>>;
  collapsedSize: number;
  setCollapsedSize: React.Dispatch<React.SetStateAction<number>>;
  isCollapsed: boolean;
  setIsCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  fullCollapse: boolean;
  setFullCollapse: React.Dispatch<React.SetStateAction<boolean>>;
  panelRef: React.RefObject<PanelImperativeHandle | null>;
  interfaceConfig: TInterfaceConfig;
}) => {
  const localize = useLocalize();
  // Stable heading id allows the controls landmark to expose a discoverable heading target.
  const controlsHeadingId = 'controls-nav-heading';
  const { conversation } = useChatContext();
  const endpoint = conversation?.endpoint ?? null;
  const [isHovering, setIsHovering] = useState(false);
  const [newUser, setNewUser] = useLocalStorage('newUser', true);
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();

  const isSmallScreen = useMediaQuery('(max-width: 767px)');

  const { data: keyExpiry = { expiresAt: undefined } } = useUserKeyQuery(endpoint ?? '');

  const endpointType = useMemo(
    () => getEndpointField(endpointsConfig, endpoint, 'type'),
    [endpoint, endpointsConfig],
  );

  const userProvidesKey = useMemo(
    () => !!(endpointsConfig?.[endpoint ?? '']?.userProvide ?? false),
    [endpointsConfig, endpoint],
  );
  const keyProvided = useMemo(
    () => (userProvidesKey ? !!(keyExpiry.expiresAt ?? '') : true),
    [keyExpiry.expiresAt, userProvidesKey],
  );

  const effectiveMinSize = useMemo(() => {
    if (fullCollapse) {
      return 0;
    }
    return isCollapsed ? Math.min(minSize, collapsedSize) : minSize;
  }, [collapsedSize, fullCollapse, isCollapsed, minSize]);
  const isPanelOpen = !isCollapsed && !fullCollapse;

  const hidePanel = useCallback(() => {
    setIsCollapsed(true);
    setCollapsedSize(0);
    setMinSize(defaultMinSize);
    setFullCollapse(true);
    localStorage.setItem('react-resizable-panels:collapsed', 'true');
    localStorage.setItem('fullPanelCollapse', 'true');
    panelRef.current?.collapse();
  }, [panelRef, setMinSize, setIsCollapsed, setFullCollapse, setCollapsedSize]);

  const Links = useSideNavLinks({
    endpoint,
    hidePanel,
    keyProvided,
    endpointType,
    interfaceConfig,
    endpointsConfig,
  });

  const openPanel = useCallback(() => {
    setMinSize(defaultMinSize);
    setCollapsedSize(navCollapsedSize);
    setFullCollapse(false);
    setIsCollapsed(false);
    localStorage.setItem('react-resizable-panels:collapsed', 'false');
    localStorage.setItem('fullPanelCollapse', 'false');
    requestAnimationFrame(() => {
      panelRef.current?.resize(asPercentSize(defaultMinSize) ?? '28%');
    });
  }, [navCollapsedSize, panelRef, setCollapsedSize, setFullCollapse, setIsCollapsed, setMinSize]);

  const closePanelToRail = useCallback(() => {
    setIsCollapsed(true);
    setCollapsedSize(navCollapsedSize);
    setMinSize(navCollapsedSize);
    localStorage.setItem('react-resizable-panels:collapsed', 'true');
    localStorage.setItem('fullPanelCollapse', 'false');
    requestAnimationFrame(() => {
      panelRef.current?.resize(asPercentSize(navCollapsedSize) ?? `${defaultCollapsedSize}%`);
    });
  }, [navCollapsedSize, panelRef, setCollapsedSize, setIsCollapsed, setMinSize]);

  const toggleNavVisible = useCallback(() => {
    if (newUser) {
      setNewUser(false);
    }

    if (isCollapsed || fullCollapse) {
      openPanel();
      return;
    }

    closePanelToRail();
  }, [closePanelToRail, fullCollapse, isCollapsed, newUser, openPanel, setNewUser]);

  if (isSmallScreen) {
    return (
      <>
        <div
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
          className="relative z-[120] flex w-px items-center justify-center"
        >
          <NavToggle
            navVisible={isPanelOpen}
            isHovering={isHovering}
            onToggle={toggleNavVisible}
            setIsHovering={setIsHovering}
            panelLabel={localize('com_ui_controls')}
            className="fixed right-0 top-[40%]"
            translateX={false}
            side="right"
          />
        </div>
        {!isCollapsed && (
          <aside
            id="controls-nav"
            aria-label={localize('com_ui_controls')}
            aria-labelledby={controlsHeadingId}
            role="navigation"
            className={cn(
              'sidenav hide-scrollbar fixed bottom-0 right-0 top-0 z-[110]',
              'w-[min(100vw,352px)] overflow-y-auto border-l border-border-light',
              'bg-token-sidebar-surface-primary shadow-xl',
            )}
          >
            <h2 id={controlsHeadingId} className="sr-only">
              {localize('com_ui_controls')}
            </h2>
            <ActivePanelProvider>
              <Nav isCollapsed={false} links={Links} />
            </ActivePanelProvider>
          </aside>
        )}
      </>
    );
  }

  return (
    <>
      <div
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        className="relative flex w-px items-center justify-center"
      >
        <NavToggle
          navVisible={isPanelOpen}
          isHovering={isHovering}
          onToggle={toggleNavVisible}
          setIsHovering={setIsHovering}
          // Explicit controls label keeps tooltip/ARIA copy panel-specific.
          panelLabel={localize('com_ui_controls')}
          className={cn(
            'fixed top-[40%]',
            (isCollapsed && (minSize === 0 || collapsedSize === 0)) || fullCollapse
              ? 'mr-9'
              : 'mr-16',
          )}
          translateX={false}
          side="right"
        />
      </div>
      {!isSmallScreen && (
        <ResizableHandleAlt
          withHandle
          className={cn(
            'bg-transparent text-text-primary',
            fullCollapse ? 'pointer-events-none opacity-0' : '',
          )}
        />
      )}
      <ResizablePanel
        id="controls-nav"
        aria-label={localize('com_ui_controls')}
        aria-labelledby={controlsHeadingId}
        role="navigation"
        collapsedSize={asPercentSize(collapsedSize)}
        defaultSize={asPercentSize(defaultSize)}
        collapsible={true}
        minSize={asPercentSize(effectiveMinSize)}
        maxSize="40%"
        panelRef={panelRef}
        style={{
          overflowY: 'auto',
          transition: 'width 0.2s ease, visibility 0s linear 0.2s',
        }}
        className={cn(
          'sidenav hide-scrollbar bg-token-sidebar-surface-primary border-l border-border-light transition-opacity',
          isCollapsed ? 'min-w-[50px]' : 'min-w-[340px] sm:min-w-[352px]',
          (isSmallScreen && isCollapsed && (minSize === 0 || collapsedSize === 0)) || fullCollapse
            ? 'hidden min-w-0'
            : 'opacity-100',
        )}
      >
        {/* Hidden heading improves structural navigation for assistive technologies. */}
        <h2 id={controlsHeadingId} className="sr-only">
          {localize('com_ui_controls')}
        </h2>
        <ActivePanelProvider>
          <Nav
            resize={panelRef.current?.resize}
            isCollapsed={isCollapsed}
            links={Links}
            openPanel={openPanel}
          />
        </ActivePanelProvider>
      </ResizablePanel>
    </>
  );
};

export default memo(SidePanel);
