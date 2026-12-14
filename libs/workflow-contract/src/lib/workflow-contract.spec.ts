import {
  isWorkflowTriggerType,
  WORKFLOW_DEFINITION_VERSION,
  WORKFLOW_NODE_KINDS,
  WORKFLOW_RUN_STATUSES,
  WORKFLOW_TRIGGER_TYPES
} from '../index'

describe('@m0 workflow contract', () => {
  it('pins the definition version', () => {
    expect(WORKFLOW_DEFINITION_VERSION).toBe(1)
  })

  it('lists each vocabulary entry once', () => {
    for (const list of [WORKFLOW_NODE_KINDS, WORKFLOW_TRIGGER_TYPES, WORKFLOW_RUN_STATUSES]) {
      expect(new Set(list).size).toBe(list.length)
    }
  })

  it('recognizes trigger types', () => {
    expect(isWorkflowTriggerType('cron')).toBe(true)
    expect(isWorkflowTriggerType('polling')).toBe(false)
  })
})
