/** Android frozen captures remain available while the independent iOS capture runs. */
export function pendingMonitorBlocksStart(
  hostPlatform: string | undefined,
  selectedDeviceIsIos: boolean,
  monitorPlatform: string | undefined,
  pending: boolean,
): boolean {
  // macOS exposes the Android service's pending state when no iOS capture is
  // active. That old draft must not prevent an iOS recording from recovering.
  return pending && !(hostPlatform === 'macos' && selectedDeviceIsIos && monitorPlatform !== 'ios')
}
