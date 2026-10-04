import type { HandoffDepartment } from './agent.js';

/** Settings → Escalation: who receives each department's handoffs. Unset: the conversation waits unassigned. */
export interface EscalationSettings {
  assignees: Partial<Record<HandoffDepartment, string>>;
}

export interface UpdateEscalationRequest {
  /** `null` removes the department's assignee. */
  assignees: Partial<Record<HandoffDepartment, string | null>>;
}

/** Settings → Integrations (read-only until Phase 10/11 enable real providers). */
export interface IntegrationStatus {
  provider: 'MOCK' | 'KEYLOOP';
  /** Platform switch (`KEYLOOP_ENABLED`); stays off until the Keyloop gate is met. */
  keyloopEnabled: boolean;
}
