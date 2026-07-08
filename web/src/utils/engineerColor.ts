/** Deterministic id -> color so the same engineer reads consistently across the calendar and list views. */
export function engineerColor(engineerId: string): string {
  let hash = 0;
  for (let i = 0; i < engineerId.length; i++) {
    hash = (hash * 31 + engineerId.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue}, 65%, 40%)`;
}
