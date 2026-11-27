import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { access, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createElectronHomeIsolation } from '../electron-fixtures/electron-home-isolation'

const execFileAsync = promisify(execFile)
const RUNTIME_METADATA_FILE = 'omni-runtime.json'
let omniDevUserDataPath: string | null = null
let omniServeProcess: ChildProcess | null = null
let omniServeStdout = ''
let omniServeStderr = ''

export type CliResult = {
  stdout: string
  stderr: string
}

type RunOmniCliOptions = {
  retryMissingRuntimeMetadata?: boolean
}

export async function runOmniCli(
  args: string[],
  options: RunOmniCliOptions = {}
): Promise<CliResult> {
  try {
    return await runOmniCliOnce(args)
  } catch (error) {
    if (
      options.retryMissingRuntimeMetadata !== false &&
      isMissingRuntimeMetadataError(args, error)
    ) {
      // Windows can lose the dev runtime while launching the fixture app; reopen once before the desktop action.
      await ensureOmniRuntimeLaunched()
      return await runOmniCliOnce(args)
    }
    throw error
  }
}

async function runOmniCliOnce(args: string[]): Promise<CliResult> {
  const devCli = join(process.cwd(), 'config/scripts/development/launch/omni-dev.mjs')
  const command = process.env.OMNI_COMPUTER_CLI ?? process.execPath
  const cliArgs = process.env.OMNI_COMPUTER_CLI ? args : [devCli, ...args]
  const env = process.env.OMNI_COMPUTER_CLI
    ? { ...process.env }
    : await createComputerE2ERuntimeEnv()
  try {
    const result = await execFileAsync(command, cliArgs, {
      env,
      maxBuffer: 20 * 1024 * 1024
    })
    return { stdout: result.stdout, stderr: result.stderr }
  } catch (error) {
    if (error && typeof error === 'object' && 'stdout' in error && 'stderr' in error) {
      const output = error as { message: string; stdout: string; stderr: string }
      throw new Error(`${output.message}\nstdout:\n${output.stdout}\nstderr:\n${output.stderr}`)
    }
    throw error
  }
}

export async function ensureOmniRuntimeLaunched(): Promise<void> {
  if (!process.env.OMNI_COMPUTER_CLI && process.platform === 'win32') {
    await ensureOmniRuntimeServed()
    return
  }
  await runOmniCli(['open', '--json'], { retryMissingRuntimeMetadata: false })
  await waitForOmniRuntimeReady()
}

export async function stopOmniRuntime(): Promise<void> {
  const processToStop = omniServeProcess
  if (!processToStop?.pid) {
    return
  }
  omniServeProcess = null
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill.exe', ['/PID', String(processToStop.pid), '/T', '/F'])
    } catch {
      // The foreground test runtime may already have exited.
    }
    return
  }
  processToStop.kill()
}

export function parseJsonOutput<T>(stdout: string): T {
  return JSON.parse(stdout) as T
}

async function getComputerE2eOmniDevUserDataPath(): Promise<string> {
  if (!omniDevUserDataPath) {
    // Use a fresh profile so a retained dev runtime cannot execute stale provider code.
    omniDevUserDataPath = await mkdtemp(join(tmpdir(), 'omni-computer-runtime-'))
  }
  return omniDevUserDataPath
}

async function waitForOmniRuntimeReady(): Promise<void> {
  const userDataPath = await getComputerE2eOmniDevUserDataPath()
  const metadataPath = join(userDataPath, RUNTIME_METADATA_FILE)
  const deadline = Date.now() + 15000
  let lastError: unknown = null

  while (Date.now() < deadline) {
    try {
      await access(metadataPath)
      const status = parseJsonOutput<{
        result: { runtime: { reachable: boolean } }
      }>((await runOmniCli(['status', '--json'], { retryMissingRuntimeMetadata: false })).stdout)
      if (status.result.runtime.reachable) {
        return
      }
    } catch (error) {
      lastError = error
    }
    await delay(250)
  }

  const detail = [
    lastError instanceof Error ? `Last error: ${lastError.message}` : null,
    omniServeStdout.trim() ? `serve stdout: ${omniServeStdout.trim()}` : null,
    omniServeStderr.trim() ? `serve stderr: ${omniServeStderr.trim()}` : null
  ]
    .filter(Boolean)
    .join(' ')
  throw new Error(`Omni runtime metadata was not ready at ${metadataPath}.${detail}`)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function ensureOmniRuntimeServed(): Promise<void> {
  if (!omniServeProcess || omniServeProcess.exitCode !== null) {
    const devCli = join(process.cwd(), 'config/scripts/development/launch/omni-dev.mjs')
    const env = await createComputerE2ERuntimeEnv()
    omniServeStdout = ''
    omniServeStderr = ''
    omniServeProcess = spawn(process.execPath, [devCli, 'serve', '--no-pairing', '--json'], {
      env,
      windowsHide: true
    })
    omniServeProcess.stdout?.on('data', (chunk) => {
      omniServeStdout += String(chunk)
    })
    omniServeProcess.stderr?.on('data', (chunk) => {
      omniServeStderr += String(chunk)
    })
    omniServeProcess.once('exit', () => {
      omniServeProcess = null
    })
    process.once('exit', () => {
      omniServeProcess?.kill()
    })
  }
  await waitForOmniRuntimeReady()
}

async function createComputerE2ERuntimeEnv(): Promise<NodeJS.ProcessEnv> {
  const userDataDir =
    process.env.OMNI_DEV_USER_DATA_PATH ?? (await getComputerE2eOmniDevUserDataPath())
  // Strip ELECTRON_RUN_AS_NODE or the Electron child runs as plain Node.
  const { ELECTRON_RUN_AS_NODE: _electronRunAsNode, ...inheritedEnv } = process.env
  void _electronRunAsNode
  const isolation = createElectronHomeIsolation({
    inheritedEnv,
    launchEnv: {},
    extraEnv: {},
    userDataDir
  })
  return {
    ...isolation.env,
    // Keep CLI and Electron on the same runtime metadata while fixture HOME/Codex isolation remains in force.
    OMNI_DEV_USER_DATA_PATH: userDataDir
  }
}

function isMissingRuntimeMetadataError(args: string[], error: unknown): boolean {
  if (args[0] !== 'computer') {
    return false
  }
  if (!error || typeof error !== 'object' || !('message' in error)) {
    return false
  }
  const message = String((error as { message?: unknown }).message)
  return (
    message.includes('"code": "runtime_unavailable"') &&
    message.includes('Could not read Omni runtime metadata')
  )
}
