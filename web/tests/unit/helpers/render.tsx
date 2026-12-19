import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type RenderOptions, render, renderHook } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

export const testQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false },
    },
  });

export const queryWrapper = (client: QueryClient = testQueryClient()) => {
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return Wrapper;
};

export const renderWithQuery = (ui: ReactElement, options: Omit<RenderOptions, "wrapper"> = {}) =>
  render(ui, { wrapper: queryWrapper(), ...options });

export const renderHookWithQuery = <R,>(hook: () => R, client: QueryClient = testQueryClient()) =>
  renderHook(hook, { wrapper: queryWrapper(client) });
