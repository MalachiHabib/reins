import { describe, expect, it } from 'vitest';

import { getAgentState } from '@/review/agentStatus';

describe('getAgentState', () => {
  it('is working while a send is being worked on, even if no agent is polling', () => {
    expect(getAgentState({ working: true, agentListening: false })).toBe('working');
  });

  it('is listening when an agent is waiting for the next send', () => {
    expect(getAgentState({ working: false, agentListening: true })).toBe('listening');
  });

  it('is away when no agent is working or waiting', () => {
    expect(getAgentState({ working: false, agentListening: false })).toBe('away');
  });
});
