// No `node:module` import here: `omni plugin test` loads this on Node 20.6, which has no registerHooks.

export const isOmniSpecifier = (specifier: string): boolean =>
  specifier === 'omni' || specifier.startsWith('omni/')

/** Why a worker cannot import `omni` at run time; `omni plugin test` says the same. */
export function pluginWorkerOmniImportMessage(specifier: string): string {
  return `cannot import "${specifier}" at run time: it only provides types. Write \`import type { OmniWorkerApi } from 'omni/worker'\` and use the \`omni\` object passed to activate(omni).`
}
