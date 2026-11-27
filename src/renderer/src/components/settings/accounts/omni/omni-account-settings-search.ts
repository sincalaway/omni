import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../../search/settings-search-keywords'

export const getOmniAccountSettingsSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate('auto.components.settings.omniAccount.account', 'Omni account'),
    description: translate(
      'auto.components.settings.omniAccount.searchDescription',
      'Sign in or out of the account used by Artifacts and Omni Relay.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordAccount', 'account'),
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordLogin', 'login'),
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordLogout', 'logout'),
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordSignIn', 'sign in'),
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordSignOut', 'sign out'),
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordRelay', 'relay'),
      ...translateSearchKeyword('auto.components.settings.omniAccount.keywordCloud', 'cloud')
    ]
  }
])
