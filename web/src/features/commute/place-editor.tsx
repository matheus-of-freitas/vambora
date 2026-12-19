"use client";

import { useState } from "react";

import { Stack } from "@/shared/components/layout/stack";
import { Surface } from "@/shared/components/layout/surface";
import { Text } from "@/shared/components/layout/text";
import { PlacePickerMap } from "@/shared/components/map/place-picker-map";
import { Button } from "@/shared/components/ui/button";
import { AddressSearch } from "./address-search";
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
  const [focus, setFocus] = useState<{ lat: number; lon: number } | null>(null);
  const [fromSearch, setFromSearch] = useState(false);
  return (
    <Surface padding="sm">
      <Stack gap="sm">
        <Text variant="caption">
          Busque o endereço ou toque no mapa (e arraste o pino) para marcar{" "}
          {placeKey === "casa" ? "a sua casa" : "a UERJ"}.
        </Text>
        <AddressSearch
          onPick={(r) => {
            const p = { lat: r.latitude, lon: r.longitude };
            setPin(p);
            setFocus(p);
            setFromSearch(true);
          }}
        />
        <PlacePickerMap
          value={pin}
          fallbackCenter={fallback}
          focus={focus}
          onPick={(lat, lon) => {
            setPin({ lat, lon });
            setFromSearch(false);
          }}
          className="h-64 w-full overflow-hidden rounded-md"
        />
        <Text variant="caption" muted>
          {fromSearch ? "Confira o pino no mapa e arraste se não estiver na porta certa. " : ""}A
          busca consulta o OpenStreetMap; o local escolhido fica salvo só neste aparelho.
        </Text>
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
