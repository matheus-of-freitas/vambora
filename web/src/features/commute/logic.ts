import type { DirectLine } from "@/shared/api/direct-lines";

export type Direction = "ida" | "volta";

/** Morning → going to UERJ; from noon on → going home. */
export const defaultDirection = (nowSecBRT: number): Direction =>
  nowSecBRT < 12 * 3600 ? "ida" : "volta";

/** Pinned (favorite) lines first, then fastest door to door. */
export const sortOptions = (
  options: DirectLine[],
  isPinned: (shortName: string) => boolean,
): DirectLine[] =>
  [...options].sort((a, b) => {
    const pa = isPinned(a.short_name) ? 0 : 1;
    const pb = isPinned(b.short_name) ? 0 : 1;
    return pa - pb || a.door_to_door_seconds - b.door_to_door_seconds;
  });

export const fmtDistance = (m: number): string =>
  m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;

/** "agora", "12 min", or the clock time ("04:21") when it's an hour or more away. */
export const fmtDeparture = (deltaSec: number, clock: string): string =>
  deltaSec < 60
    ? "agora"
    : deltaSec < 3600
      ? `${Math.round(deltaSec / 60)} min`
      : clock.slice(0, 5);
