import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/shared/i18n/request.ts");

const config: NextConfig = {
  reactStrictMode: true,
  // Let other devices (e.g. a phone over Tailscale) load `next dev` assets.
  // Comma-separated hostnames, set in .env.local; empty in CI and production.
  allowedDevOrigins: (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean),
  experimental: {
    typedRoutes: true,
  },
};

export default withNextIntl(config);
