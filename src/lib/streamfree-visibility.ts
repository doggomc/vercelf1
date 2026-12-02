/** Device detection rather than viewport width: a narrow desktop is still a desktop. */
export function isMobileDevice(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}
export function showStreamfreeSource(source: {id?: string; managedAuto?: boolean; autoProvider?: string; sandboxDirect?: boolean; stripped?: boolean}, mobile: boolean): boolean {
  const strippedSky = source.id === 'sky-strmfree-stripped' || (source.managedAuto === true && source.autoProvider === 'strmfree' && source.sandboxDirect === true && source.stripped === true);
  return !strippedSky || mobile;
}
