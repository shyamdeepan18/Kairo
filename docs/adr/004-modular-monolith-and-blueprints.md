# ADR-004: Modular Monolith with Dynamic Industry Blueprints

- **Status:** Accepted
- **Context:** Kairo ERP is built by a solo developer for on-premise Windows Server customer installs across multiple manufacturing/trading verticals.
- **Decision:** Keep a single Turborepo modular monolith (`apps/api`, `apps/web`, `packages/db`, `packages/shared`) with runtime module licensing (`company_modules` + Redis cache) and Industry Blueprint bundles rather than splitting into microservices or divergent branches.
- **Consequences:** True ACID transactions across Inventory + Manufacturing + Accounting, trivial customer upgrades (`docker compose up -d --build`), and single-codebase maintainability.
