"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import type { DirectLine } from "@/shared/api/direct-lines";
import { Heading } from "@/shared/components/layout/heading";
import { Stack } from "@/shared/components/layout/stack";
import { Surface } from "@/shared/components/layout/surface";
import { Text } from "@/shared/components/layout/text";
import { PlacePickerMap } from "@/shared/components/map/place-picker-map";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { FavoriteLineButton } from "@/shared/components/ui/favorite-line-button";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { useDirectLines } from "@/shared/hooks/use-direct-lines";
import { useFavorites } from "@/shared/hooks/use-favorites";
import { useStopArrivals } from "@/shared/hooks/use-stop-arrivals";
import { useStopPredictions } from "@/shared/hooks/use-stop-predictions";
import { useNowSecondsBRT } from "@/shared/lib/clock";
import { type Place, type PlaceKey, loadPlaces, savePlace } from "@/shared/storage/places";

type Direction = "ida" | "volta";

const RIO_CENTER = { lat: -22.9068, lon: -43.1825 };
const PLACE_LABEL: Record<PlaceKey, string> = { casa: "Casa", uerj: "UERJ" };
const MAX_OPTIONS = 6;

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

export const CommuteBoard = () => {
  const nowSec = useNowSecondsBRT();
  const [places, setPlaces] = useState<Partial<Record<PlaceKey, Place>>>({});
  const [hydrated, setHydrated] = useState(false);
  const [editing, setEditing] = useState<PlaceKey | null>(null);
  const [direction, setDirection] = useState<Direction>(() => defaultDirection(nowSec));

  useEffect(() => {
    const loaded = loadPlaces();
    setPlaces(loaded);
    setHydrated(true);
    if (!loaded.casa) setEditing("casa");
  }, []);

  const casa = places.casa ?? null;
  const uerj = places.uerj ?? null;
  const from = direction === "ida" ? casa : uerj;
  const to = direction === "ida" ? uerj : casa;

  return (
    <main className="mx-auto min-h-screen w-full max-w-xl p-4">
      <Stack gap="md">
        <Stack direction="row" gap="sm" align="center" justify="between">
          <Stack direction="row" gap="sm" align="center">
            <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">
              ← Mapa
            </Link>
            <Heading variant="page">Trajetos</Heading>
          </Stack>
          <Stack direction="row" gap="xs">
            {(["casa", "uerj"] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant={editing === k ? "default" : "outline"}
                onClick={() => setEditing(editing === k ? null : k)}
              >
                {places[k] ? `Editar ${PLACE_LABEL[k]}` : `Definir ${PLACE_LABEL[k]}`}
              </Button>
            ))}
          </Stack>
        </Stack>

        {editing ? (
          <PlaceEditor
            placeKey={editing}
            place={places[editing] ?? null}
            fallback={(editing === "casa" ? uerj : casa) ?? RIO_CENTER}
            onSave={(p) => {
              setPlaces(savePlace(editing, p));
              setEditing(null);
            }}
            onCancel={places[editing] ? () => setEditing(null) : undefined}
          />
        ) : null}

        <div role="tablist" aria-label="Sentido" className="grid grid-cols-2 gap-2">
          {(
            [
              ["ida", "Ida · Casa → UERJ"],
              ["volta", "Volta · UERJ → Casa"],
            ] as const
          ).map(([d, label]) => (
            <Button
              key={d}
              role="tab"
              aria-selected={direction === d}
              variant={direction === d ? "default" : "outline"}
              onClick={() => setDirection(d)}
            >
              {label}
            </Button>
          ))}
        </div>

        {!hydrated ? (
          <Skeleton className="h-24 w-full" />
        ) : !from || !to ? (
          <Text variant="caption" muted>
            Defina {casa ? "a UERJ" : "sua casa"} no mapa para ver as linhas.
          </Text>
        ) : (
          <DirectionPanel from={from} to={to} nowSec={nowSec} />
        )}
      </Stack>
    </main>
  );
};

const PlaceEditor = ({
  placeKey,
  place,
  fallback,
  onSave,
  onCancel,
}: {
  placeKey: PlaceKey;
  place: Place | null;
  fallback: { lat: number; lon: number };
  onSave: (p: Place) => void;
  onCancel?: () => void;
}) => {
  const [pin, setPin] = useState<{ lat: number; lon: number } | null>(place);
  return (
    <Surface padding="sm">
      <Stack gap="sm">
        <Text variant="caption">
          Toque no mapa (ou arraste o pino) para marcar{" "}
          {placeKey === "casa" ? "a sua casa" : "a UERJ"}. A localização fica salva só neste
          aparelho.
        </Text>
        <PlacePickerMap
          value={pin}
          fallbackCenter={fallback}
          onPick={(lat, lon) => setPin({ lat, lon })}
          className="h-64 w-full overflow-hidden rounded-md"
        />
        <Stack direction="row" gap="sm" justify="end">
          {onCancel ? (
            <Button size="sm" variant="ghost" onClick={onCancel}>
              Cancelar
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={!pin}
            onClick={() => pin && onSave({ label: PLACE_LABEL[placeKey], ...pin })}
          >
            Salvar {PLACE_LABEL[placeKey]}
          </Button>
        </Stack>
      </Stack>
    </Surface>
  );
};

const DirectionPanel = ({
  from,
  to,
  nowSec,
}: {
  from: Place;
  to: Place;
  nowSec: number;
}) => {
  const { data, isLoading, error } = useDirectLines(from, to);
  const { isFavoriteLine } = useFavorites();
  const [showAll, setShowAll] = useState(false);
  const options = useMemo(() => sortOptions(data ?? [], isFavoriteLine), [data, isFavoriteLine]);
  const visible = showAll ? options : options.slice(0, MAX_OPTIONS);

  if (error) {
    return (
      <Text variant="caption" className="text-destructive">
        Não foi possível buscar as linhas. O servidor está no ar?
      </Text>
    );
  }
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (options.length === 0) {
    return (
      <Text variant="caption" muted>
        Nenhuma linha direta (sem baldeação) liga esses dois pontos a até 400 m a pé.
      </Text>
    );
  }
  return (
    <Stack gap="sm">
      {visible.map((o) => (
        <LineOptionCard
          key={`${o.route_id}-${o.direction_id}`}
          option={o}
          pinned={isFavoriteLine(o.short_name)}
          nowSec={nowSec}
        />
      ))}
      {options.length > MAX_OPTIONS ? (
        <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Mostrar menos" : `Mostrar mais ${options.length - MAX_OPTIONS} linhas`}
        </Button>
      ) : null}
    </Stack>
  );
};

const fmtDistance = (m: number): string =>
  m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;

/** "agora", "12 min", or the clock time ("04:21") when it's an hour or more away. */
export const fmtDeparture = (deltaSec: number, clock: string): string =>
  deltaSec < 60
    ? "agora"
    : deltaSec < 3600
      ? `${Math.round(deltaSec / 60)} min`
      : clock.slice(0, 5);

const LineOptionCard = ({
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
