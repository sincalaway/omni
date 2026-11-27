// Exit 0 means JSON was printed; read its outcome. Exit 64 is invalid input, 1 is failure without exit proof.
import {
  OMNID_CANCEL_MANAGED_STOP_FLAG,
  OMNID_COMPLETE_MANAGED_STOP_FLAG,
  OMNID_MANAGED_STOP_REQUEST_FILE_FLAG,
  OmnidManagedStopRequestSchema,
  type OmnidManagedStopCancellation,
  type OmnidManagedStopCompletion,
  type OmnidManagedStopRequest
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import { cancelOmnidManagedStop } from './omnid-managed-stop-cancellation'
import { readOmnidCompletedStopReceipt } from './omnid-completed-stop-receipt'
import { readOmnidManagedStopRequest } from './omnid-managed-stop-request'
import { ZodError } from 'zod'
import {
  completeOmnidManagedStop,
  type OmnidManagedStopCompletionOptions
} from './omnid-managed-stop-completion'

export async function runOmnidManagedStopCommand(
  argv: readonly string[],
  options: OmnidManagedStopCompletionOptions = {}
): Promise<OmnidManagedStopCompletion> {
  const request = parseRequestArgument(argv, OMNID_COMPLETE_MANAGED_STOP_FLAG)
  const verdict = await completeOmnidManagedStop(request, options)
  const retirement =
    verdict === 'exited' && request.retireIdleDaemon
      ? readOmnidCompletedStopReceipt(request)?.retirement
      : undefined
  const completion: OmnidManagedStopCompletion = {
    ...request,
    kind: 'omnid_managed_stop_completion',
    verdict,
    receiptPersisted: verdict === 'exited',
    ...(retirement ? { retirement } : {})
  }
  process.stdout.write(`${JSON.stringify(completion)}\n`)
  return completion
}

export function runOmnidManagedStopCancelCommand(
  argv: readonly string[]
): OmnidManagedStopCancellation {
  const request = parseRequestArgument(argv, OMNID_CANCEL_MANAGED_STOP_FLAG)
  const cancellation: OmnidManagedStopCancellation = {
    ...request,
    kind: 'omnid_managed_stop_cancellation',
    outcome: cancelOmnidManagedStop(request)
  }
  process.stdout.write(`${JSON.stringify(cancellation)}\n`)
  return cancellation
}

function parseRequestArgument(argv: readonly string[], flag: string): OmnidManagedStopRequest {
  if (argv[0] !== flag) {
    throw new Error('omnid_managed_stop_invalid_arguments')
  }
  if (argv[1] === OMNID_MANAGED_STOP_REQUEST_FILE_FLAG) {
    if (argv.length !== 3 || !argv[2]) {
      throw new Error('omnid_managed_stop_invalid_arguments')
    }
    return readOmnidManagedStopRequest(argv[2])
  }
  if (argv.length !== 2 || !argv[1]) {
    throw new Error('omnid_managed_stop_invalid_arguments')
  }
  return OmnidManagedStopRequestSchema.parse(JSON.parse(argv[1]))
}

export const OMNID_MANAGED_STOP_EXIT_VERDICT = 0
export const OMNID_MANAGED_STOP_EXIT_FAILED = 1
export const OMNID_MANAGED_STOP_EXIT_USAGE = 64

export async function runOmnidManagedStopCommandAndExit(argv: readonly string[]): Promise<void> {
  let code = OMNID_MANAGED_STOP_EXIT_VERDICT
  try {
    if (argv[0] === OMNID_CANCEL_MANAGED_STOP_FLAG) {
      runOmnidManagedStopCancelCommand(argv)
    } else {
      await runOmnidManagedStopCommand(argv)
    }
  } catch (error) {
    console.error('omnid: managed stop failed:', error)
    code =
      error instanceof ZodError ||
      error instanceof SyntaxError ||
      (error instanceof Error && error.message === 'omnid_managed_stop_invalid_arguments')
        ? OMNID_MANAGED_STOP_EXIT_USAGE
        : OMNID_MANAGED_STOP_EXIT_FAILED
  }
  // Drain stdout before exit: callers read the result to EOF.
  process.stdout.write('', () => process.exit(code))
}
