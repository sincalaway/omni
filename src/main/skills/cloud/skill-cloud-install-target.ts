import type { SkillInstallDestination } from '../../../shared/skills/installation/skill-install-contract'
import type { OmniRuntimeService } from '../../runtime/omni-runtime'

export async function classifySkillCloudInstallTarget(
  runtime: OmniRuntimeService,
  input: { environmentId?: string; destination: SkillInstallDestination }
): Promise<'local' | 'remote'> {
  return input.environmentId || (await runtime.skillInstallDestinationUsesSsh(input.destination))
    ? 'remote'
    : 'local'
}
