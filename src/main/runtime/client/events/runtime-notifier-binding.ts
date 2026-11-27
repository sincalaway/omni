import type { RuntimeNotifier } from './runtime-notifier-contract'
import { OmniRuntimeWithPtyController } from '../../terminal/lifecycle/omni-runtime-pty-controller'

export abstract class RuntimeNotifierBinding extends OmniRuntimeWithPtyController {
  setNotifier(notifier: RuntimeNotifier | null): void {
    this.notifier = notifier
    if (notifier) {
      this.repositoryForkBackfill.start()
      queueMicrotask(() => this.retrySleptMailboxWakes())
    }
  }

  protected countTerminalSideEffectConsumingClientEventListeners(): number {
    return this.clientEvents.countTerminalSideEffectConsumers()
  }
}
