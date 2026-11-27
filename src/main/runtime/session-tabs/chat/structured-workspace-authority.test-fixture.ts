import type { OmniRuntimeService } from '../../omni-runtime'

export const availableRevealWorkspace: OmniRuntimeService['prepareStructuredAgentSessionRevealWorkspace'] =
  async () => ({
    current: () => true,
    check: () => {},
    release: Object.assign(() => {}, { isCurrent: () => true })
  })
