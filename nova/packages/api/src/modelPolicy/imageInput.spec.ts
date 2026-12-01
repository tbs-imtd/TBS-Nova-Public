import type { Agent } from 'librechat-data-provider';
import { collectImageInputAgents } from './imageInput';

const agent = (id: string, related: Partial<Agent> = {}): Agent =>
  ({ id, provider: 'azureOpenAI', model: 'gpt-6-luna', ...related }) as Agent;

describe('conversation image input models', () => {
  it('includes side-by-side roots and follows handoff and legacy chains once across cycles', async () => {
    const primary = agent('a', { edges: [{ from: 'a', to: ['b', 'c'], edgeType: 'handoff' }] });
    const added = agent('parallel', { agent_ids: ['b'] });
    const b = agent('b', { model: 'cohere-command-a', edges: [{ from: 'b', to: 'a' }] });
    const c = agent('c', { agent_ids: ['d'] });
    const d = agent('d');
    const available = new Map([b, c, d].map((item) => [item.id, item]));
    const load = jest.fn(async (id: string) => available.get(id) ?? null);
    expect((await collectImageInputAgents([primary, added], load)).map((item) => item.id)).toEqual([
      'a',
      'parallel',
      'b',
      'c',
      'd',
    ]);
    expect(load.mock.calls.map(([id]) => id)).toEqual(['b', 'c', 'd']);
  });

  it('does not inspect inaccessible agents or follow their graph', async () => {
    const primary = agent('a', { agent_ids: ['denied', 'missing', 'denied'] });
    const load = jest.fn(async () => null);
    expect(await collectImageInputAgents([primary], load)).toEqual([primary]);
    expect(load.mock.calls).toEqual([['denied'], ['missing']]);
  });

  it('does not load extra agents for a single-model conversation or text-task subagents', async () => {
    const primary = agent('a', { subagents: { enabled: true, agent_ids: ['text-task'] } });
    const load = jest.fn(async () => null);
    expect(await collectImageInputAgents([primary], load)).toEqual([primary]);
    expect(load).not.toHaveBeenCalled();
  });
});
