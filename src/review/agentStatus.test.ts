import { describe, expect, it } from 'vitest';

import { getAgentState } from '@/review/agentStatus';

describe('getAgentState', () => {
  it('is working while a send is being worked on, even if no agent is polling', () => {
    expect(getAgentState({ isWorking: true, isListening: false })).toBe('working');
  });

  it('is listening when an agent is waiting for the next send', () => {
    expect(getAgentState({ isWorking: false, isListening: true })).toBe('listening');
  });

  it('is away when no agent is working or waiting', () => {
    expect(getAgentState({ isWorking: false, isListening: false })).toBe('away');
  });
});
