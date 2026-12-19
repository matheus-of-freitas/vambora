import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  main: [
    "intro",
    {
      type: "category",
      label: "Architecture",
      items: [
        "architecture/overview",
        "architecture/context-diagram",
        "architecture/container-diagram",
        "architecture/data-flow",
      ],
    },
    {
      type: "category",
      label: "Features",
      items: ["features/commute"],
    },
    {
      type: "category",
      label: "ADRs",
      items: [
        "adrs/index",
        "adrs/gtfs-realtime-feed",
        "adrs/mobility-database-gtfs",
        "adrs/local-first-tailscale",
        "adrs/import-linter-layers",
        "adrs/direct-lines-query",
      ],
    },
    {
      type: "category",
      label: "Domain",
      items: ["domain/ubiquitous-language", "domain/tracking"],
    },
    {
      type: "category",
      label: "Design",
      items: ["design/tokens", "design/components"],
    },
    {
      type: "category",
      label: "Data sources",
      items: ["data-sources/gtfs-realtime", "data-sources/gtfs-static", "data-sources/sppo"],
    },
    {
      type: "category",
      label: "Development",
      items: ["development/setup", "development/conventions"],
    },
    {
      type: "category",
      label: "Operations",
      items: [
        "operations/local-tailscale",
        "operations/aws-serverless",
        "operations/domain-deferred",
        "operations/oracle-cloud-setup",
        "operations/coolify-deploy",
      ],
    },
  ],
};

export default sidebars;
