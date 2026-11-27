import { join } from 'node:path'
import { hashOmnidLauncher } from '../../../shared/remote-runtime/omnid-distribution/omnid-build-identity'
import { OMNID_LAUNCHER_FILENAME } from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'

export function computeLocalOmnidBuildHash(localOmnidDir: string): string {
  return hashOmnidLauncher(join(localOmnidDir, OMNID_LAUNCHER_FILENAME))
}
