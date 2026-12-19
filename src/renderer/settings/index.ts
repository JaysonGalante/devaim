export { SETTINGS_GATEWAY, type SettingsGateway } from './application/ports.ts';
export {
  type SettingsData,
  accountsQuery,
  addRepository,
  logOutOfClaudeCode,
  markSettingsStale,
  readAccounts,
  refreshSettings,
  removeRepository,
  setDefaultRepository,
  settingsQuery,
  updateRepository,
  updateSettings,
  writeSettings,
} from './application/queries.ts';
export { useSetting } from './application/use-setting.ts';
export { default as AppearanceView } from './ui/AppearanceView.vue';
export { default as NotificationsView } from './ui/NotificationsView.vue';
