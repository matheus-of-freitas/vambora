"use client";

import { type FormEvent, useRef, useState } from "react";

import { type PlaceResult, searchPlaces } from "@/shared/api/places";
import { Stack } from "@/shared/components/layout/stack";
import { Text } from "@/shared/components/layout/text";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "results"; places: PlaceResult[] }
  | { kind: "error" };

export const MIN_QUERY_CHARS = 3;

/**
 * Type an address, press Buscar, pick a result. Searches only on submit
 * (OpenStreetMap's Nominatim forbids search-as-you-type).
 */
export const AddressSearch = ({ onPick }: { onPick: (p: PlaceResult) => void }) => {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const latest = useRef(0);

  const trimmed = query.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (trimmed.length < MIN_QUERY_CHARS) return;
    const id = ++latest.current;
    setState({ kind: "loading" });
    try {
      const places = await searchPlaces(trimmed);
      if (id === latest.current) setState({ kind: "results", places });
    } catch {
      if (id === latest.current) setState({ kind: "error" });
    }
  };

  const pick = (p: PlaceResult) => {
    latest.current++;
    setState({ kind: "idle" });
    setQuery(p.label);
    onPick(p);
  };

  return (
    <Stack gap="xs">
      <form onSubmit={submit} className="flex gap-2">
        <Input
          type="search"
          enterKeyHint="search"
          autoComplete="street-address"
          aria-label="Endereço"
          placeholder="Rua e número, ex.: Rua Haddock Lobo, 10"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          className="h-9 shrink-0"
          disabled={trimmed.length < MIN_QUERY_CHARS || state.kind === "loading"}
        >
          {state.kind === "loading" ? "Buscando…" : "Buscar"}
        </Button>
      </form>

      {state.kind === "error" ? (
        <Text variant="caption" className="text-destructive" role="alert">
          Não foi possível buscar agora. Tente de novo ou marque no mapa.
        </Text>
      ) : null}

      {state.kind === "results" && state.places.length === 0 ? (
        <Text variant="caption" muted aria-live="polite">
          Nenhum endereço encontrado no Rio. Confira o nome da rua ou marque no mapa.
        </Text>
      ) : null}

      {state.kind === "results" && state.places.length > 0 ? (
        <ul aria-label="Resultados da busca" className="divide-y rounded-md border">
          {state.places.map((p) => (
            <li key={`${p.latitude},${p.longitude},${p.label}`}>
              <button
                type="button"
                onClick={() => pick(p)}
                className="w-full px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              >
                <Text as="span" className="block font-medium">
                  {p.label}
                </Text>
                {p.detail ? (
                  <Text as="span" variant="caption" muted className="block">
                    {p.detail}
                  </Text>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Stack>
  );
};
