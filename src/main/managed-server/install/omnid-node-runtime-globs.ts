import {
  OMNID_NODE_RUNTIME_DIR_PREFIX,
  OMNID_NODE_RUNTIME_POSIX_EXECUTABLE,
  OMNID_RUNTIMES_DIRNAME
} from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { RELAY_REMOTE_DIR } from './remote-install-root'
import { OMNID_MACHINE_HOMES_DIRNAME } from '../host-state/omnid-machine-home'

/** POSIX shell glob words for omnid's pinned Node runtimes; machine homes may hold other architectures, so callers must self-test each match. */
export function omnidPosixNodeRuntimeGlobs(): [string, string] {
  const store = `${RELAY_REMOTE_DIR}/${OMNID_RUNTIMES_DIRNAME}/${OMNID_NODE_RUNTIME_DIR_PREFIX}`
  const executable = `/${OMNID_NODE_RUNTIME_POSIX_EXECUTABLE}`
  const machineStores = `${RELAY_REMOTE_DIR}/${OMNID_MACHINE_HOMES_DIRNAME}/`
  return [
    `"$HOME"/${quotePosixShell(store)}*${quotePosixShell(executable)}`,
    `"$HOME"/${quotePosixShell(machineStores)}*/${quotePosixShell(store)}*${quotePosixShell(executable)}`
  ]
}
