import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// RTL only auto-cleans with vitest `globals: true`; do it explicitly.
afterEach(() => {
  cleanup();
});
