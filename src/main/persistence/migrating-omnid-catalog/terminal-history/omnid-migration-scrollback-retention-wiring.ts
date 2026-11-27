import type { Store } from '../../loading-store/store'
import {
  listOmnidMigrationSourceCutovers,
  setOmnidMigrationJournalChangeListener
} from '../cutover-journals/omnid-migration-cutover-journal'

export function installOmnidMigrationScrollbackRetention(
  userDataPath: string,
  store: Pick<Store, 'syncOmnidMigrationScrollbackRetention'>
): void {
  const sync = (path: string): void => {
    try {
      // Retain bytes until durable commit/abort; closed tabs must still upload on retry.
      const pending = listOmnidMigrationSourceCutovers(path).filter(
        (cutover) => cutover.phase === 'source-fenced' || cutover.phase === 'destination-staged'
      )
      store.syncOmnidMigrationScrollbackRetention(pending.map((cutover) => cutover.manifest))
    } catch (error) {
      // An unreadable journal keeps whatever is held; releasing on a guess could lose bytes.
      console.warn('[omnid-migration] Could not sync scrollback retention:', error)
    }
  }
  setOmnidMigrationJournalChangeListener(sync)
  sync(userDataPath)
}
