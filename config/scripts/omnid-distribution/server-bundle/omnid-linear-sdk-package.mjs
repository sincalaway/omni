import { build } from 'esbuild'
import { join } from 'node:path'
import { OMNID_LINEAR_SDK_ENTRY } from '../../../../src/shared/remote-runtime/omnid-distribution/omnid-artifacts.ts'
import { OMNID_SERVER_BUILD_TARGET } from './omnid-entry-build.mjs'

// Bundle @linear/sdk into one CJS file for lazy require: copying would expose chunk names that change each release.
export async function stageOmnidLinearSdk(root, outputDir) {
  await build({
    stdin: {
      contents: "module.exports = require('@linear/sdk')",
      resolveDir: root,
      sourcefile: 'omnid-linear-sdk-entry.js'
    },
    bundle: true,
    platform: 'node',
    target: OMNID_SERVER_BUILD_TARGET,
    format: 'cjs',
    outfile: join(outputDir, OMNID_LINEAR_SDK_ENTRY),
    minify: true,
    sourcemap: false,
    logLevel: 'error'
  })
}
