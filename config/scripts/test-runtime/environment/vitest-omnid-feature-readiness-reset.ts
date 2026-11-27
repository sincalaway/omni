// A startOmnid test that fails partway must not leave latches closed: later tests in the worker would wait 10 s.
import { afterEach } from 'vitest'
import { _resetOmnidFeatureReadinessForTests } from '../../../../src/main/runtime/rpc/startup/omnid-readiness'

afterEach(() => {
  _resetOmnidFeatureReadinessForTests()
})
