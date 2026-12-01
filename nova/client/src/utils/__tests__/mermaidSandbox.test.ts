import { renderMermaidInSandbox, resetMermaidSandboxForTests } from '~/utils/mermaidSandbox';

describe('renderMermaidInSandbox', () => {
  afterEach(() => {
    resetMermaidSandboxForTests();
    jest.useRealTimers();
  });

  test('uses an opaque token-authenticated iframe without putting content in the URL', async () => {
    const definition = 'flowchart TD; Sensitive-->Local';
    const result = renderMermaidInSandbox(definition, 'neutral');
    const frame = document.querySelector<HTMLIFrameElement>(
      'iframe[title="Isolated Mermaid renderer"]',
    );
    expect(frame).not.toBeNull();
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    expect(frame?.src).not.toContain('Sensitive');
    expect(frame?.referrerPolicy).toBe('no-referrer');

    const token = frame?.src.split('#')[1] ?? '';
    const postMessage = jest.spyOn(frame!.contentWindow!, 'postMessage');
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'null',
        source: frame?.contentWindow,
        data: { protocolVersion: 1, token, type: 'ready', requestId: '' },
      }),
    );
    await Promise.resolve();
    expect(postMessage).toHaveBeenCalledTimes(1);
    const request = postMessage.mock.calls[0][0] as {
      requestId: string;
      definition: string;
    };
    expect(request.definition).toBe(definition);

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'null',
        source: frame?.contentWindow,
        data: {
          protocolVersion: 1,
          token,
          type: 'success',
          requestId: request.requestId,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" />',
        },
      }),
    );
    await expect(result).resolves.toContain('<svg');
  });

  test('keeps the renderer laid out off-screen so Mermaid can measure label geometry', () => {
    renderMermaidInSandbox('flowchart TD; Start-->End', 'neutral').catch(() => undefined);
    const frame = document.querySelector<HTMLIFrameElement>(
      'iframe[title="Isolated Mermaid renderer"]',
    );

    expect(frame?.hidden).toBe(false);
    expect(frame?.style.display).not.toBe('none');
    expect(frame?.style.visibility).toBe('hidden');
    expect(parseInt(frame?.style.width ?? '0', 10)).toBeGreaterThan(0);
    expect(parseInt(frame?.style.height ?? '0', 10)).toBeGreaterThan(0);
    expect(frame).toHaveAttribute('aria-hidden', 'true');
  });

  test('rejects oversized diagrams before creating the runtime', async () => {
    await expect(renderMermaidInSandbox('x'.repeat(50_001), 'dark')).rejects.toThrow(
      'exceeds the local renderer limit',
    );
    expect(document.querySelector('iframe[title="Isolated Mermaid renderer"]')).toBeNull();
  });

  test('rejects and removes the runtime when startup times out', async () => {
    jest.useFakeTimers();
    const result = renderMermaidInSandbox('flowchart TD; Start-->End', 'neutral');
    const rejection = result.catch((error: Error) => error);

    await jest.advanceTimersByTimeAsync(15_000);

    await expect(rejection).resolves.toThrow('failed to start');
    expect(document.querySelector('iframe[title="Isolated Mermaid renderer"]')).toBeNull();
  });
});
