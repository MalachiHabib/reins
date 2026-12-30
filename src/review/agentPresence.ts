const LISTENING_GRACE_MS = 5000;
const WORKING_GRACE_MS = 3 * 60_000;

export type AgentActivity = { workingSince: string | null; lastActivityAt: number };

export const IDLE: AgentActivity = { workingSince: null, lastActivityAt: 0 };

export function atWork(activity: AgentActivity): AgentActivity {
  const now = Date.now();
  return {
    workingSince: isWorking(activity) ? activity.workingSince : new Date(now).toISOString(),
    lastActivityAt: now,
  };
}

export function isWorking({ workingSince, lastActivityAt }: AgentActivity): boolean {
  return workingSince !== null && Date.now() - lastActivityAt < WORKING_GRACE_MS;
}

export function isListening(heardAt: number): boolean {
  return Date.now() - heardAt < LISTENING_GRACE_MS;
}
