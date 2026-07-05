# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

`backinvitacionc` is a small Express REST API for managing guests ("familias") of a XV años (quinceañera) party: RSVP/confirmation status, table assignment, and check-in (arrival) tracking. Deployed on Vercel as a serverless function.

## Commands

- `npm start` / `npm run dev` — run the API locally (`node api/index.js`), served on Express's default port 3000 since no `PORT`/`listen()` override exists in the code.
- No build step, linter, or test suite is configured in this repo.

## Architecture

- **Single-file app**: all routes, data, and the Swagger UI page live in `api/index.js`. There is no router/controller/model split — if you add endpoints, add them directly to this file following the existing pattern.
- **In-memory data store**: `guests` is a plain JS array held in module state, seeded with sample data and mutated directly by route handlers. There is no database and no persistence — data resets on every cold start/deploy. `nextId` is a module-level counter for new guest IDs (as strings).
- **Guest shape**: `{ id, name, count, table, arrived, status, attendingCount, createdAt, updatedAt? }`. `status` is `'pending'` or `'confirmed'`; `table` and `attendingCount` are nullable numbers.
- **Vercel routing**: `vercel.json` rewrites all paths (`/(.*)`) to `api/index.js`, so the exported Express `app` (via `module.exports = app`) handles every route including `/`. Locally this same file is run directly with `node`.
- **API docs are inline**: `GET /` does not serve the app's UI — it renders a Swagger UI page (via CDN-hosted `swagger-ui-dist`) built from the `swaggerSpec` OpenAPI object defined at the top of `api/index.js`. When adding/changing a route, update `swaggerSpec` to match, or the docs page will drift from actual behavior.
- **Endpoints**: `GET/POST /guests`, `GET/PATCH/DELETE /guests/:id`. `GET /guests` wraps results as `{ data, total, limit, skip }` rather than a bare array.
