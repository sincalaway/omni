import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  OMNID_VERSION,
  omnidArtifactFilenames
} from '../../../../src/shared/remote-runtime/omnid-distribution/omnid-artifacts.ts'
import { readOmnidMobileWebAssetFilenames } from './omnid-mobile-web-bundle.mjs'

/** The runtime enters through `.runtime-node`'s executableSha256 string, never its bytes (design D2). */
export function computeOmnidFullVersion(artifactDir, { target, agentBrowserFilename }) {
  const hash = createHash('sha256')
  for (const filename of omnidArtifactFilenames(
    target,
    readOmnidMobileWebAssetFilenames(artifactDir)
  )) {
    const artifactPath = join(artifactDir, filename)
    if (!existsSync(artifactPath)) {
      throw new Error(
        `omnid declares ${filename} in OMNID_ARTIFACTS but never emitted it. Add the build ` +
          'step, or drop it from src/shared/remote-runtime/omnid-distribution/omnid-artifacts.ts.'
      )
    }
    hash.update(readFileSync(artifactPath))
  }
  if (agentBrowserFilename && existsSync(join(artifactDir, agentBrowserFilename))) {
    hash.update(readFileSync(join(artifactDir, agentBrowserFilename)))
  }
  return `${OMNID_VERSION}+${hash.digest('hex').slice(0, 12)}`
}
