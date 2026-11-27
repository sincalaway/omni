/** `node --import omni-test-register.mjs`: installs the plugin test hooks shipped beside it. */
import { register } from 'node:module'

register('./omni-test-hooks.mjs', import.meta.url)
