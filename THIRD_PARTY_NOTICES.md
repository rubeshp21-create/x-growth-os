# Third-party notices

X GROWTH OS is original work (MIT, see `LICENSE`). It depends on the
following open-source libraries, each under its own license. Full license
texts ship with each package in `node_modules/` / the Cargo registry cache.

## Frontend (npm, from `package.json`)

| Package | License |
|---|---|
| react, react-dom | MIT |
| react-router-dom | MIT |
| zustand | MIT |
| framer-motion | MIT |
| lucide-react | ISC |
| clsx | MIT |
| @capacitor/core, @capacitor/android (@capacitor/cli dev) | MIT |
| vite, @vitejs/plugin-react (dev) | MIT |
| tar (dev, via @capacitor/cli — npm override to v8) | MIT |
| typescript (dev) | Apache-2.0 |
| tailwindcss, postcss, autoprefixer (dev) | MIT |
| @types/react, @types/react-dom (dev) | MIT |

## Rust engine (`engine/Cargo.toml`)

| Crate | License |
|---|---|
| serde | MIT OR Apache-2.0 |
| serde_json | MIT OR Apache-2.0 |
| minreq (Phase 4 HTTP client) | MIT |
| rustls + ring (TLS via minreq) | MIT OR Apache-2.0 / Apache-2.0 |
| webpki-roots (CA bundle) | MPL-2.0 |

## Services used at runtime (not bundled code)

| Service | Notes |
|---|---|
| Supabase (Auth + Postgres) | Hosted service; accessed via official REST APIs. App data remains the owner's. |
| X API (future adapter) | Official X developer API only, pay-per-use credits owned by the operator. No scraping, no unofficial endpoints. |
| GitHub / GitHub Actions / GitHub Pages | Hosting and CI for this repository. |

No copyleft (GPL/AGPL) dependencies are used. If a dependency is added that
is not permissive, update this file in the same commit.
