# Atelier Proof — Freelance Photo Proofing & Delivery

Production-ready freelance photo proofing, retouching review, and final delivery application built 100% on the **Cloudflare Free Tier**.

## Architecture & Free Tier Guardrails

- **Frontend:** Vite + React 19 + TypeScript (`strict: true`) + SCSS Modules (`@use` / `@forward` + CSS custom properties) deployed to **Cloudflare Pages**.
- **Backend / Serverless:** **Cloudflare Pages Functions** (`functions/api/[[route]].ts`) using **Hono** + Web Crypto API (`PBKDF2` password hashing & `HS256` `HttpOnly` JWT cookies).
- **Database:** **Cloudflare D1** (SQLite) with SQL migrations in `migrations/` and **Drizzle ORM** (`functions/db/schema.ts`).
- **Object Storage:** **Cloudflare R2** (zero egress) with **S3-compatible presigned URLs** via `aws4fetch` so image bytes transfer directly between the browser and R2 without passing through Worker memory or 10 ms CPU limits.
- **Client-Side Image Processing:** Thumbnails (`640px` WebP) and watermarked proofs (`1800px` WebP) are generated in the photographer's browser using an HTML5 **`OffscreenCanvas` Web Worker** (`src/workers/imageProcessor.worker.ts`) — zero Node-only image libraries (`sharp`, `canvas`).
- **Client-Side Bulk ZIP:** Final gallery **"Download All as ZIP"** streams signed R2 URLs client-side via `fflate`.

---

## Core Workflows

### Photographer Admin (`/admin`)
- **First-Time Setup / Sign In:** Creates the primary admin in D1 (`admins` table) or signs in via `PBKDF2` + `HttpOnly` cookie.
- **Gallery Creation & Watermark Studio:** Configure client name, shoot title, password, selection cap (`max_selections`), revision limit (`max_revision_rounds`), 4-digit `download_pin`, selection deadline, expiration date, and live-previewed text or PNG logo watermark (`center`, `bottom-right`, `diagonal-tile`, opacity).
- **Drag-and-Drop Proofing Uploader:** Browser Web Worker stamps proofs & thumbnails and uploads directly to R2.
- **Selection Export:** Copy Lightroom comma-separated filename lists, basenames, Capture One newline lists, or download `.csv` / `.txt`.
- **Versioned Edits (`v1`, `v2`, `v3`):** Upload edited images per selected photo with automatic watermarked review previews and optional clean High-Res + Web-Size finals.
- **State Machine & Revision Granting:** `DRAFT` → `PROOFING` → `SELECTION_SUBMITTED` → `EDITING` → `IN_REVIEW` → `CHANGES_REQUESTED` → `APPROVED` → `DELIVERED`, plus **Grant +1 Revision Round**.

### Client Portal (`/g/:slug`)
- **Phase 1 — Stamped Selection (`PROOFING`):** Masonry proof grid + keyboard-navigable lightbox (`ArrowLeft`, `ArrowRight`, `Space`, `Escape`), right-click deterrence, live selection counter, cap enforcement, per-photo editing notes, and final selection lock.
- **Phase 2 — Edited Review (`IN_REVIEW`):** Header round counter (`Review Round X of Y`), clickable `(x%, y%)` visual pin annotations, before/after version comparison slider (`v1` vs `v2+`), per-photo Approve / Request Changes, and enforced revision cap.
- **Phase 3 — Clean Final Delivery (`DELIVERED`):** Optional 4-digit Download PIN gate, individual High-Res & Web-Size downloads, and client-side ZIP download.

---

## Local Development (Wrangler D1 + R2)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Create local secrets file:**
   ```bash
   cp .dev.vars.example .dev.vars
   ```
   Edit `.dev.vars` and set `JWT_SECRET`. (When `R2_ACCESS_KEY_ID` is omitted locally, `/api/r2-local` automatically proxies signed upload/download tokens to your local Wrangler R2 binding.)

3. **Apply local D1 SQL migrations:**
   ```bash
   npx wrangler d1 migrations apply delivery_manager_db --local
   ```

4. **Build and run locally with Cloudflare Pages + D1 + R2 bindings:**
   ```bash
   npm run build
   npx wrangler pages dev dist
   ```
   Or run hot-reloading Vite alongside Wrangler Pages Functions:
   ```bash
   # Terminal 1: API + local D1/R2 on port 8788
   npx wrangler pages dev dist --port 8788

   # Terminal 2: Vite frontend dev server on port 5173 (proxies /api -> 8788)
   npm run dev
   ```

---

## Deploying to Cloudflare Free Tier

1. **Create your D1 database and R2 bucket:**
   ```bash
   npx wrangler d1 create delivery_manager_db
   npx wrangler r2 bucket create delivery-manager-assets
   ```
   Copy the returned `database_id` into `wrangler.toml` under `[[d1_databases]]`.

2. **Configure R2 Bucket CORS (Required for direct browser-to-R2 presigned uploads & client ZIP downloads):**
   In the Cloudflare Dashboard → **R2 → `delivery-manager-assets` → Settings → CORS Policy**, add:
   ```json
   [
     {
       "AllowedOrigins": ["https://your-project.pages.dev"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["Content-Type"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. **Apply D1 migrations to remote production database:**
   ```bash
   npx wrangler d1 migrations apply delivery_manager_db --remote
   ```

4. **Create Cloudflare Pages project & configure secrets:**
   Create an R2 API Token (Object Read & Write) in **Cloudflare Dashboard → R2 → Manage R2 API Tokens**, then set your Pages secrets:
   ```bash
   npx wrangler pages project create atelier-proof --production-branch main

   npx wrangler pages secret put JWT_SECRET --project-name atelier-proof
   npx wrangler pages secret put R2_ACCOUNT_ID --project-name atelier-proof
   npx wrangler pages secret put R2_ACCESS_KEY_ID --project-name atelier-proof
   npx wrangler pages secret put R2_SECRET_ACCESS_KEY --project-name atelier-proof
   npx wrangler pages secret put R2_BUCKET_NAME --project-name atelier-proof
   ```
   *(Optional)* Set `NOTIFICATION_WEBHOOK_URL` as a secret if you want JSON webhook notifications when a client submits selections or revision requests.

5. **Build & deploy:**
   ```bash
   npm run build
   npx wrangler pages deploy dist --project-name atelier-proof
   ```

6. **Verify TypeScript & SCSS anytime:**
   ```bash
   npm run typecheck
   npm run build
   ```
