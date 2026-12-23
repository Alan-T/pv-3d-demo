/** 立柱、斜梁拉杆共用的跨位开关。单跨同时是首跨和末跨，只布置一次。 */
export function enabledTieSpans(mode: string, selected: number[], count: number) {
  return Array.from({ length: count }, (_, index) =>
    mode === 'all' || (mode === 'ends' && (index === 0 || index === count - 1)) ||
    (mode === 'custom' && selected?.[index] === 1));
}
