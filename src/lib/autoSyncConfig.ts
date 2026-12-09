// Automatic background synchronization is OFF unless this exact public
// flag is set to "true" and the app is rebuilt/redeployed. The default is
// intentionally off (owner decision, 09/12/2026): the owner presses the
// manual "Đồng bộ" button instead. A NEXT_PUBLIC_ flag is used so the
// browser and server always agree; no legacy env var can turn it on.
export function isAutoSyncEnabledValue(value: string | undefined): boolean {
  return value === "true";
}

export const AUTO_SYNC_ENABLED = isAutoSyncEnabledValue(
  process.env.NEXT_PUBLIC_OMNICRM_AUTO_SYNC_ENABLED
);
