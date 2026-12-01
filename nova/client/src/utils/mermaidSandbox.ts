const PROTOCOL_VERSION = 1;
const MAX_TEXT_SIZE = 50_000;
const MAX_SVG_SIZE = 2_000_000;
const STARTUP_TIMEOUT_MS = 15_000;
const RENDER_TIMEOUT_MS = 15_000;
/** Mermaid measures label geometry with `getBBox`, which only returns real values inside a frame the
 * browser lays out. A `display: none` frame reports zero-sized labels and collapses every diagram to
 * a single tiny node, so the renderer is kept off-screen and unpainted instead of undisplayed. */
const RUNTIME_FRAME_STYLE = [
  'position: fixed',
  'top: 0',
  'left: -20000px',
  'width: 1600px',
  'height: 1600px',
  'border: 0',
  'visibility: hidden',
  'pointer-events: none',
].join('; ');

type MermaidTheme = 'dark' | 'neutral';

interface MermaidRuntimeMessage {
  protocolVersion: number;
  token: string;
  type: 'ready' | 'success' | 'error';
  requestId: string;
  svg?: string;
  error?: string;
}

interface PendingRender {
  resolve: (svg: string) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

interface RuntimeState {
  frame: HTMLIFrameElement;
  token: string;
  ready: Promise<void>;
  markReady: () => void;
  failReady: (error: Error) => void;
  pending: Map<string, PendingRender>;
}

let runtime: RuntimeState | null = null;
let listenerInstalled = false;

function randomToken(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function handleRuntimeMessage(event: MessageEvent<MermaidRuntimeMessage>): void {
  const current = runtime;
  const message = event.data;
  if (
    current == null ||
    event.source !== current.frame.contentWindow ||
    event.origin !== 'null' ||
    message?.protocolVersion !== PROTOCOL_VERSION ||
    message.token !== current.token
  ) {
    return;
  }
  if (message.type === 'ready') {
    current.markReady();
    return;
  }
  if (message.type !== 'success' && message.type !== 'error') {
    return;
  }
  const request = current.pending.get(message.requestId);
  if (!request) {
    return;
  }
  clearTimeout(request.timeout);
  current.pending.delete(message.requestId);
  if (
    message.type === 'success' &&
    typeof message.svg === 'string' &&
    message.svg.length <= MAX_SVG_SIZE
  ) {
    request.resolve(message.svg);
    return;
  }
  const detail = typeof message.error === 'string' ? message.error.slice(0, 1000) : '';
  request.reject(new Error(detail || 'Unable to render diagram.'));
}

function createRuntime(): RuntimeState {
  const token = randomToken();
  const frame = document.createElement('iframe');
  frame.title = 'Isolated Mermaid renderer';
  frame.referrerPolicy = 'no-referrer';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('tabindex', '-1');
  frame.setAttribute('style', RUNTIME_FRAME_STYLE);
  frame.src = `/artifact-runtime/mermaid.html#${token}`;

  let markReady = (): void => {};
  let failReady: (error: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    let settled = false;
    markReady = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(startupTimeout);
      resolve();
    };
    failReady = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(startupTimeout);
      reject(error);
    };
  });
  const state = {
    frame,
    token,
    ready,
    markReady,
    failReady,
    pending: new Map<string, PendingRender>(),
  };
  const startupTimeout = setTimeout(() => {
    if (runtime === state) {
      runtime = null;
    }
    frame.remove();
    failReady(new Error('The local Mermaid renderer failed to start.'));
  }, STARTUP_TIMEOUT_MS);
  document.body.appendChild(frame);
  return state;
}

function getRuntime(): RuntimeState {
  if (runtime?.frame.isConnected === true) {
    return runtime;
  }
  if (!listenerInstalled) {
    window.addEventListener('message', handleRuntimeMessage);
    listenerInstalled = true;
  }
  runtime = createRuntime();
  return runtime;
}

export async function renderMermaidInSandbox(
  definition: string,
  theme: MermaidTheme,
): Promise<string> {
  if (definition.length > MAX_TEXT_SIZE) {
    throw new Error('Diagram exceeds the local renderer limit.');
  }
  const current = getRuntime();
  await current.ready;
  const requestId = randomToken();
  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      current.pending.delete(requestId);
      reject(new Error('The local Mermaid renderer timed out.'));
    }, RENDER_TIMEOUT_MS);
    current.pending.set(requestId, { resolve, reject, timeout });
    current.frame.contentWindow?.postMessage(
      {
        protocolVersion: PROTOCOL_VERSION,
        token: current.token,
        type: 'render',
        requestId,
        definition,
        theme,
      },
      '*',
    );
  });
}

export function resetMermaidSandboxForTests(): void {
  if (runtime) {
    runtime.failReady(new Error('Mermaid runtime reset.'));
    runtime.pending.forEach((request) => {
      clearTimeout(request.timeout);
      request.reject(new Error('Mermaid runtime reset.'));
    });
    runtime.frame.remove();
  }
  if (listenerInstalled) {
    window.removeEventListener('message', handleRuntimeMessage);
  }
  runtime = null;
  listenerInstalled = false;
}
