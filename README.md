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
   Edit `.dev.vars` and set `JWT_SECRET`. (When `S3_ENDPOINT`/`S3_ACCESS_KEY_ID` are omitted locally, `/api/r2-local` automatically proxies signed upload/download tokens to Wrangler's local `--r2 BUCKET` emulator.)

3. **Apply local D1 SQL migrations:**
   ```bash
   npx wrangler d1 migrations apply delivery_manager_db --local
   ```

4. **Build and run locally with Cloudflare Pages + D1 + local R2 emulator:**
   ```bash
   npm run dev:pages
   ```
   Or run hot-reloading Vite alongside Wrangler Pages Functions:
   ```bash
   # Terminal 1: API + local D1/R2 emulator on port 8788
   npx wrangler pages dev dist --port 8788 --r2 BUCKET

   # Terminal 2: Vite frontend dev server on port 5173 (proxies /api -> 8788)
   npm run dev
   ```

---

## Deploying to Cloudflare Free Tier (Without a Credit Card)

Cloudflare Pages + Cloudflare D1 are free with **no credit card required**. If you prefer not to add a payment method to enable Cloudflare R2, use **Backblaze B2** (10 GB free, no card required for private buckets) or **Supabase Storage** (1 GB free, S3-compatible, no card required) via the built-in `S3_*` presigned URL config:

1. **Create your D1 database:**
   ```bash
   npx wrangler d1 create delivery_manager_db
   ```
   Copy the returned `database_id` into `wrangler.toml` under `[[d1_databases]]`.

2. **Create a free private bucket (Backblaze B2 recommended — 10 GB free, no card):**
   - Sign up at Backblaze B2, create a **Private** bucket (e.g. `atelier-proof-assets`), and note its **Endpoint** (e.g. `https://s3.us-west-004.backblazeb2.com`).
   - Create an **Application Key** scoped to that bucket (`Read and Write`), and copy `keyID` (`S3_ACCESS_KEY_ID`) and `applicationKey` (`S3_SECRET_ACCESS_KEY`).
   - Add a **Bucket CORS rule** allowing `GET`, `PUT`, `HEAD` from your `https://<your-project>.pages.dev` origin (or using B2 CLI / S3 CORS XML).
   *(If using Cloudflare R2 instead, uncomment `[[r2_buckets]]` in `wrangler.toml`, create the bucket, set R2 CORS, and use `R2_*` secrets.)*

3. **Apply D1 migrations to remote production database:**
   ```bash
   npx wrangler d1 migrations apply delivery_manager_db --remote
   ```

4. **Create Cloudflare Pages project & configure secrets:**
   ```bash
   npx wrangler pages project create atelier-proof --production-branch main

   npx wrangler pages secret put JWT_SECRET --project-name atelier-proof
   npx wrangler pages secret put S3_ENDPOINT --project-name atelier-proof
   npx wrangler pages secret put S3_REGION --project-name atelier-proof
   npx wrangler pages secret put S3_BUCKET_NAME --project-name atelier-proof
   npx wrangler pages secret put S3_ACCESS_KEY_ID --project-name atelier-proof
   npx wrangler pages secret put S3_SECRET_ACCESS_KEY --project-name atelier-proof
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
