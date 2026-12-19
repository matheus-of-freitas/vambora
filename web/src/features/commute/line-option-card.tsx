"use client";

import Link from "next/link";

import type { DirectLine } from "@/shared/api/direct-lines";
import { Stack } from "@/shared/components/layout/stack";
import { Surface } from "@/shared/components/layout/surface";
import { Text } from "@/shared/components/layout/text";
import { Badge } from "@/shared/components/ui/badge";
import { FavoriteLineButton } from "@/shared/components/ui/favorite-line-button";
import { useStopArrivals } from "@/shared/hooks/use-stop-arrivals";
import { useStopPredictions } from "@/shared/hooks/use-stop-predictions";
import { fmtDeparture, fmtDistance } from "./logic";

export const LineOptionCard = ({
  option,
  pinned,
  nowSec,
}: {
  option: DirectLine;
  pinned: boolean;
  nowSec: number;
}) => {
  const board = option.board_stop;
  const { data: predictions } = useStopPredictions(board.stop_id, 20);
  const { data: arrivals } = useStopArrivals(board.stop_id, 30);

  const live = (predictions ?? [])
    .filter((p) => p.line_short_name === option.short_name)
    .slice(0, 3);
  const scheduled = (arrivals ?? [])
    .filter((a) => a.route_short_name === option.short_name && a.arrival_seconds >= nowSec - 60)
    .slice(0, 3);

  return (
    <Surface padding="sm" data-testid={`commute-line-${option.short_name}`}>
      <Stack gap="xs">
        <Stack direction="row" gap="sm" align="center" justify="between">
          <Stack direction="row" gap="sm" align="center" className="min-w-0">
            {option.color ? (
              <span
                aria-hidden
                className="inline-block h-3 w-3 shrink-0 rounded-sm"
                style={{ backgroundColor: `#${option.color}` }}
              />
            ) : null}
            <Link
              href={`/lines/${encodeURIComponent(option.short_name)}`}
              className="text-base font-semibold hover:underline"
            >
              {option.short_name}
            </Link>
            <Text variant="caption" muted className="truncate">
              {option.headsign ?? option.long_name}
            </Text>
            {pinned ? <Badge variant="secondary">Fixada</Badge> : null}
          </Stack>
          <FavoriteLineButton shortName={option.short_name} />
        </Stack>

        <Stack direction="row" gap="sm" align="center">
          {live.length > 0 ? (
            <>
              <Badge>Ao vivo</Badge>
              <span className="font-mono text-sm font-semibold tabular-nums">
                {live.map((p) => `${p.eta_minutes} min`).join(" · ")}
              </span>
            </>
          ) : scheduled.length > 0 ? (
            <>
              <Badge variant="secondary">Programado</Badge>
              <span className="font-mono text-sm tabular-nums">
                {scheduled
                  .map((a) => fmtDeparture(a.arrival_seconds - nowSec, a.arrival_time))
                  .join(" · ")}
              </span>
            </>
          ) : (
            <Text variant="caption" muted>
              Sem ônibus previstos agora.
            </Text>
          )}
        </Stack>

        <Text variant="caption" muted>
          Embarque em{" "}
          <Link href={`/stops/${encodeURIComponent(board.stop_id)}`} className="hover:underline">
            {board.name}
          </Link>{" "}
          ({fmtDistance(option.walk_to_board_m)} a pé) · desça em {option.alight_stop.name} (
          {fmtDistance(option.walk_from_alight_m)}) · ~
          {Math.max(1, Math.round(option.ride_seconds / 60))} min de ônibus
        </Text>
      </Stack>
    </Surface>
  );
};
