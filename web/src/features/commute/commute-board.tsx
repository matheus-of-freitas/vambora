"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Heading } from "@/shared/components/layout/heading";
import { Stack } from "@/shared/components/layout/stack";
import { Text } from "@/shared/components/layout/text";
import { Button } from "@/shared/components/ui/button";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { useFavorites } from "@/shared/hooks/use-favorites";
import { useNowSecondsBRT } from "@/shared/lib/clock";
import { LineOptionCard } from "./line-option-card";
import { type Direction, defaultDirection, sortOptions } from "./logic";
import { PlaceEditor } from "./place-editor";
import { PLACE_LABEL, type Place, type PlaceKey, loadPlaces, savePlace } from "./places";
import { useDirectLines } from "./use-direct-lines";

const RIO_CENTER = { lat: -22.9068, lon: -43.1825 };
const MAX_OPTIONS = 6;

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
            Defina sua casa no mapa para ver as linhas.
          </Text>
        ) : (
          <DirectionPanel from={from} to={to} nowSec={nowSec} />
        )}
      </Stack>
    </main>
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
