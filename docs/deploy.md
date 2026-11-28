# Deployment Guide (Managed MongoDB + Container Hosting)

All three application services (`api`, `simulator`, `web`) build from the root multi-stage [`Dockerfile`](../Dockerfile) using `--build-arg APP=<service>`.

---

## 1. Prerequisites

1. **Managed MongoDB 7+ cluster** (e.g. MongoDB Atlas M0/M10) with a connection string `MONGO_URL`.
   - `apps/api` automatically creates the `readings` and `twin_states` time-series collections and indexes on startup (`MongoStore.init()`).
2. **Container host** supporting Dockerfile builds with build args (e.g. Render, Fly.io, Railway, or a VM with Docker).

---

## 2. Services & Build Arguments

Deploy three services from the same repository:

| Service         | Build Arg       | Port                        | Healthcheck   | Required Env Vars                                                                                                                                |
| --------------- | --------------- | --------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`api`**       | `APP=api`       | `4000` (or platform `PORT`) | `GET /health` | `PORT`, `MONGO_URL`, `MONGO_DB=twin`, `CORS_ORIGIN=https://<web-origin>`, `SIMULATOR_URL=https://<sim-internal-or-public-url>`, `LOG_LEVEL=info` |
| **`simulator`** | `APP=simulator` | `4001` (or platform `PORT`) | `GET /health` | `PORT`, `API_URL=https://<api-url>`, `SIM_SEED=1`, `SIM_AUTO_START=true`, `LOG_LEVEL=info`                                                       |
| **`web`**       | `APP=web`       | `5173` (or platform `PORT`) | `GET /health` | `PORT`, `API_PUBLIC_URL=https://<api-public-url>`                                                                                                |

### Important configuration notes

- **Runtime API URL injection (`web`):** The `web` container pre-builds Vite assets during `docker build`, and `apps/web/src/server.ts` serves `/config.js` dynamically from `API_PUBLIC_URL` at runtime. You do not need to rebuild the `web` image when changing the API URL.
- **CORS (`api`):** Set `CORS_ORIGIN` to the exact origin of the deployed `web` app (scheme + host, no trailing slash, e.g. `https://twin-web.onrender.com`).
- **Private networking:** On platforms supporting private service URLs (Render, Railway, Fly), point `SIMULATOR_URL` and `API_URL` at the internal hostnames so ingest and control proxy traffic stays off the public internet.
- **Fallback standalone demo:** If only static hosting is used without a backend, the web UI supports `?mock=1` (`VITE_USE_MOCK=true`) with an in-browser deterministic simulation covering all five scenarios (`AT1`–`AT5`), Replay (`AT6`), What-If (`AT7`), and Explain.

---

## 3. Post-Deploy Verification

Run the automated acceptance suite against your deployed URLs:

```sh
API_URL=https://<api-public-url> WEB_URL=https://<web-public-url> pnpm test:acceptance
```
