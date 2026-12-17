/**
 * Workflow definitions and the node registry. M0 only fixes the vocabulary other contracts
 * refer to; the JSON definition schema and the node registry arrive in M3.1.
 */
export const WORKFLOW_DEFINITION_VERSION = 1 as const

export const WORKFLOW_NODE_KINDS = ['trigger', 'condition', 'process', 'action'] as const
export type WorkflowNodeKind = (typeof WORKFLOW_NODE_KINDS)[number]

export const WORKFLOW_TRIGGER_TYPES = ['cron', 'event', 'feed', 'webhook', 'manual'] as const
export type WorkflowTriggerType = (typeof WORKFLOW_TRIGGER_TYPES)[number]

export const WORKFLOW_RUN_STATUSES = ['queued', 'running', 'waiting', 'succeeded', 'failed', 'canceled'] as const
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number]

export function isWorkflowTriggerType(value: string): value is WorkflowTriggerType {
  return (WORKFLOW_TRIGGER_TYPES as readonly string[]).includes(value)
}
