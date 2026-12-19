"use client";

import { type DirectLine, type LatLon, fetchDirectLines } from "@/shared/api/direct-lines";
import { useQuery } from "@tanstack/react-query";

// Static GTFS answer: which lines connect two places without a transfer.
// Only changes when the catalog is re-imported, so cache it for a long time.
export const useDirectLines = (
  from: LatLon | null,
  to: LatLon | null,
  radiusM = 400,
): { data: DirectLine[] | undefined; isLoading: boolean; error: unknown } => {
  const query = useQuery<DirectLine[]>({
    queryKey: ["direct-lines", from?.lat, from?.lon, to?.lat, to?.lon, radiusM],
    queryFn: ({ signal }) => fetchDirectLines(from as LatLon, to as LatLon, { radiusM, signal }),
    enabled: from !== null && to !== null,
    staleTime: 60 * 60_000,
  });
  return { data: query.data, isLoading: query.isLoading, error: query.error };
};
