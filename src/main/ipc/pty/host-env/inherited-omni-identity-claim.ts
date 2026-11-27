// Imported first by omnid's entries (esbuild runs it first); the built Electron main and daemon drop
// the same keys from their banner (config/build-plugins/inherited-omni-identity-banner.ts).
import { dropInheritedOmniIdentityEnv } from './inherited-omni-identity-env'

dropInheritedOmniIdentityEnv()
