import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type {
  OmniUninstallFinishAction,
  OmniUninstallPlan,
  OmniUninstallRunStepArgs,
  OmniUninstallStep
} from '../../../../../../shared/uninstall/omni-uninstall-types'
import { useMountedRef } from '@/hooks/useMountedRef'
import { translate } from '@/i18n/i18n'
import {
  markOmniUninstallStepFailed,
  mergeOmniUninstallStepResult,
  runOmniUninstallSteps,
  shouldRemoveHookScriptsAfterAgentRetry
} from './omni-uninstall-plan-state'

export type OmniUninstallPhase = 'idle' | 'running' | 'done'

export type OmniUninstallModel = {
  plan: OmniUninstallPlan | null
  loadFailed: boolean
  phase: OmniUninstallPhase
  runningStep: OmniUninstallStep | null
  /** `step` or `step:id` keys with a retry in flight. */
  retrying: ReadonlySet<string>
  start: () => void
  retry: (args: OmniUninstallRunStepArgs) => void
  reload: () => void
  finish: (action: OmniUninstallFinishAction) => void
}

export function omniUninstallRetryKey(step: OmniUninstallStep, id?: string): string {
  return id ? `${step}:${id}` : step
}

const failureDetail = (): string =>
  translate('settings.uninstall.stepFailed', 'Omni could not finish this step.')

/** Loads the plan on mount (the collapsed summary names every part) and drives the step runner. */
export function useOmniUninstall(): OmniUninstallModel {
  const mountedRef = useMountedRef()
  const [plan, setPlan] = useState<OmniUninstallPlan | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [phase, setPhase] = useState<OmniUninstallPhase>('idle')
  const [runningStep, setRunningStep] = useState<OmniUninstallStep | null>(null)
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(() => new Set())
  const planRef = useRef<OmniUninstallPlan | null>(null)

  const applyPlan = useCallback((next: OmniUninstallPlan): void => {
    planRef.current = next
    setPlan(next)
  }, [])

  const reload = useCallback((): void => {
    setLoadFailed(false)
    window.api.omniUninstall.getPlan().then(
      (next) => {
        if (mountedRef.current) {
          applyPlan(next)
        }
      },
      (error) => {
        console.error('[uninstall] failed to read the uninstall plan:', error)
        if (mountedRef.current) {
          setLoadFailed(true)
        }
      }
    )
  }, [applyPlan, mountedRef])

  useEffect(() => {
    reload()
  }, [reload])

  const start = useCallback((): void => {
    const initial = planRef.current
    if (!initial || phase !== 'idle') {
      return
    }
    setPhase('running')
    void runOmniUninstallSteps(
      initial,
      (args) => window.api.omniUninstall.runStep(args),
      failureDetail(),
      (next, step) => {
        if (mountedRef.current) {
          applyPlan(next)
          setRunningStep(step)
        }
      }
    ).then(() => {
      if (mountedRef.current) {
        setPhase('done')
      }
    })
  }, [applyPlan, mountedRef, phase])

  const retry = useCallback(
    (args: OmniUninstallRunStepArgs): void => {
      const run = (stepArgs: OmniUninstallRunStepArgs): void => {
        const keys = stepArgs.only?.map((id) => omniUninstallRetryKey(stepArgs.step, id)) ?? [
          omniUninstallRetryKey(stepArgs.step)
        ]
        setRetrying((prev) => new Set([...prev, ...keys]))
        const fold = (update: (current: OmniUninstallPlan) => OmniUninstallPlan): void => {
          if (mountedRef.current && planRef.current) {
            // Into the latest plan, since retries can finish out of order.
            applyPlan(update(planRef.current))
          }
        }
        window.api.omniUninstall
          .runStep(stepArgs)
          .then(
            (next) => {
              fold((current) => mergeOmniUninstallStepResult(current, next, stepArgs))
              // The run kept the scripts for the agent that failed; now nothing uses them.
              if (
                stepArgs.step === 'agent-hooks' &&
                mountedRef.current &&
                planRef.current &&
                shouldRemoveHookScriptsAfterAgentRetry(planRef.current)
              ) {
                run({ step: 'hook-scripts' })
              }
            },
            (error) => {
              console.error(`[uninstall] retry of ${stepArgs.step} failed:`, error)
              fold((current) => markOmniUninstallStepFailed(current, stepArgs, failureDetail()))
            }
          )
          .finally(() => {
            if (mountedRef.current) {
              setRetrying((prev) => new Set([...prev].filter((key) => !keys.includes(key))))
            }
          })
      }
      run(args)
    },
    [applyPlan, mountedRef]
  )

  const finish = useCallback((action: OmniUninstallFinishAction): void => {
    window.api.omniUninstall.finish(action).catch((error) => {
      console.error(`[uninstall] finish(${action}) failed:`, error)
      toast.error(translate('settings.uninstall.finishFailed', 'Omni could not do that.'))
    })
  }, [])

  return { plan, loadFailed, phase, runningStep, retrying, start, retry, reload, finish }
}
