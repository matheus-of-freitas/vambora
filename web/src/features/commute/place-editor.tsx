"use client";

import { useState } from "react";

import { Stack } from "@/shared/components/layout/stack";
import { Surface } from "@/shared/components/layout/surface";
import { Text } from "@/shared/components/layout/text";
import { PlacePickerMap } from "@/shared/components/map/place-picker-map";
import { Button } from "@/shared/components/ui/button";
import { PLACE_LABEL, type Place, type PlaceKey } from "./places";

export const PlaceEditor = ({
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
