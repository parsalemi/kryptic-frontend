# Kryptic Frontend

Angular 22 single-page frontend for the Kryptic end-to-end encrypted chat app.
It works with the backend in [`../kryptic-backend`](../kryptic-backend/README.md)
(Express + Socket.IO + PostgreSQL).

```text
kryptic/                         <- parent folder (holds docker-compose.yml)
├── docker-compose.yml           <- runs postgres + backend + frontend together
├── kryptic-backend/             <- backend (Express, Socket.IO, PostgreSQL)
└── kryptic-frontend/            <- this Angular app
```

## What this app does

Messages and attachments are encrypted **before they leave the browser**; the
backend only ever stores ciphertext and public keys.

- **Hybrid encryption:** message content is encrypted with AES-256-GCM using a
  random per-message session key and IV; the session key is wrapped with the
  recipient's RSA-4096 public key (OAEP/SHA-256). A second copy is wrapped for
  the sender (`senderKey`) so they can read their own history.
- **Key storage:** each user gets an RSA key pair at registration. The public
  key is sent to the backend; the private key never leaves the browser and is
  stored in IndexedDB keyed by user id. The account page shows the key
  fingerprint and can back up/restore the key.
- **Authentication:** username-only accounts with Google Authenticator (TOTP)
  2FA. Registration shows a QR code plus copyable Base32 setup key; login asks
  for a 6-digit code after the password step.
- **Encrypted attachments:** up to 10 files per send, up to 50 MB each. The file
  is encrypted in the browser with a fresh AES-256-GCM key/IV and only the
  ciphertext is uploaded. The attachment key/name/MIME travel inside the
  encrypted message envelope. Supported allowlisted types include images,
  audio, video, text/markdown/CSV/JSON/XML/log, PDF, Office/OpenDocument, EPUB
  and common archives; executables/scripts/HTML/unknown types are rejected.
- **Resend requests:** if a recipient's browser no longer holds the private key
  for old messages, they can ask the sender to re-encrypt and resend for their
  current public key; the sender can review, resend or dismiss requests.
- **Other features:** conversation list/view with real-time messaging and
  presence, in-app image viewer, `/crypto` client-side encryption/decryption
  toolbox for messages and files, settings for account/preferences/language,
  eight colour themes, four animated backgrounds (with reduced-motion support),
  English/Farsi localization with RTL, and admin views for users/messages.

## How encryption works (short version)

1. At registration the browser generates an RSA key pair (Web Crypto API) and
   sends only the public key to the backend.
2. To send, the browser encrypts the content with AES-256-GCM using a random
   session key + IV, wraps the session key with the recipient's current RSA
   public key (fetched at send time) and with the sender's own public key, then
   sends the encrypted envelope.
3. To receive, the browser unwraps the session key with its local private key
   (from IndexedDB) and decrypts the content.
4. A stored key pair is only used when its public half matches the backend key,
   so a stale local key is never silently used for the wrong account.
5. Resent messages are re-encrypted for the recipient's current public key and
   tagged with `resent_from_message_id`; attachment resends reuse the sender's
   uploaded file id.

## Prerequisites

- Node.js 22+ and npm (the project declares `npm@11.13.0` as package manager).
- A running Kryptic backend and PostgreSQL database for the app to talk to.
- Docker Desktop or Docker Engine with Compose v2 if using the Docker path.

## Configuration

Frontend runtime configuration lives in
[`src/app/core/config/app-config.ts`](src/app/core/config/app-config.ts):

- `apiBase: '/api'` and `socketPath: '/socket.io'` - relative paths, so the app
  uses the same origin and does not need a hardcoded backend URL or env file.
- Token storage keys and a 60-second access-token expiry buffer.

Forwarding is handled by:

- **Dev server:** [`proxy.conf.json`](proxy.conf.json) forwards `/api` and
  `/socket.io` (including WebSocket upgrade) to `http://localhost:3000`.
- **Production nginx:** [`nginx.conf`](nginx.conf) serves the built SPA and
  proxies `/api/`, `/uploads/`, `/socket.io/` and `/health` to
  `http://backend:3000`, with SPA fallback to `index.html`.

## Run method 1 - Full stack with Docker Compose (recommended)

The Compose file lives in the parent `kryptic/` folder, one level above this
repository. It starts PostgreSQL, the backend and this frontend together.

1. From `kryptic/`, create the Compose environment file and edit it:

   ```sh
   cd ..
   cp .env.example .env
   # Windows PowerShell: Copy-Item .env.example .env
   ```

   Set at least `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`,
   `CORS_ORIGIN`, and (optionally) `ADMIN_USERNAME` / `ADMIN_PASSWORD`; see the
   comments in `.env.example`. The parent Compose file defines no environment
   variables itself; it loads this `.env` with `env_file` for postgres and the
   backend. The frontend is published only on server loopback
   (`127.0.0.1:8080` by default; override with `FRONTEND_PORT` in `.env`) for a
   reverse proxy; see the root README for an HTTPS nginx example.

2. Build and start from `kryptic/`:

   ```sh
   docker compose up -d --build
   ```

   Compose builds this app with `Dockerfile` (Node 22 build stage ->
   `nginx:alpine` serving `dist/chat-frontend/browser`) and starts PostgreSQL,
   then the backend, then the frontend nginx container.

3. Open `http://127.0.0.1:8080`.

4. Stop or reset from `kryptic/`:

   ```sh
   docker compose down      # stop, keep database and uploads
   docker compose down -v   # stop and delete database and uploads volumes
   ```

Only the frontend is published on the host, bound to loopback; backend and
database stay on the internal `kryptic-network`, so this does not clash with a
local dev backend on port `3000`. The browser talks to nginx on the same origin,
which proxies API and Socket.IO requests to the backend container. Terminate
HTTPS in a host reverse proxy in front of `127.0.0.1:8080`.

### Updating the Docker stack

After editing `.env` or pulling new code, re-run from `kryptic/`:

```sh
docker compose up -d --build
```

`docker compose up -d` recreates containers so updated `.env` values apply;
`docker compose restart` does not reload `.env`. `POSTGRES_PASSWORD` only takes
effect when the database volume is first created (use `docker compose down -v`
to wipe data or update the PostgreSQL role password). Changing
`ADMIN_USERNAME` / `ADMIN_PASSWORD` updates the bootstrap super admin on the
next backend start.

## Run method 2 - Local development with `npm start`

Use this to run the Angular dev server with hot reload. The dev server proxies
API/socket requests to `http://localhost:3000`, so the backend must be running
**on the host** at that address. (The Compose backend is internal-only and not
published on host port 3000; if you use Compose, use Run method 1.)

1. Start the database first. Either:

   - **Local PostgreSQL (recommended for local dev):** start PostgreSQL 16 and
     create the `kryptic` database (see `../kryptic-backend/README.md` for the
     `.env.dev` setup), or
   - **Docker Compose full stack:** run `docker compose up -d --build` from
     `kryptic/` and open `http://127.0.0.1:8080` instead of using `ng serve`
     (Compose starts the database, backend and frontend).

   For host-run backend development with a Docker-only database, a standalone
   `postgres:16-alpine` container publishing `5432:5432` can be used; see the
   backend README's local development section.

2. Install and start the backend in `../kryptic-backend` (if not already
   running):

   ```sh
   cd ../kryptic-backend
   npm install
   # Create .env.dev (see backend README)
   npm run migrate
   npm run dev
   ```

   The backend should answer at `http://localhost:3000`.

3. In a new terminal, install and start the frontend from `kryptic-frontend/`:

   ```sh
   npm install
   npm start
   ```

   `npm start` runs `ng serve` with `proxy.conf.json`; open
   `http://localhost:4200`. Requests to `/api` and `/socket.io` are forwarded to
   `http://localhost:3000`, so no CORS configuration is needed in development.

## Run method 3 - Production build (`npm run build`)

1. Install dependencies:

   ```sh
   npm install
   ```

2. Build the production bundle:

   ```sh
   npm run build
   ```

   The static build is written to `dist/chat-frontend/browser` (production
   configuration is the default, including output hashing and the service
   worker). `npm run watch` runs a development watch build.

3. Serve the bundle with nginx using the included `nginx.conf` (the Dockerfile
   does this automatically and proxies `/api`, `/uploads`, `/socket.io` and
   `/health` to `backend:3000`). For a manually served deployment, your web
   server must provide SPA fallback to `index.html` and forward API/socket
   requests to the backend; the Docker Compose path is the supported
   out-of-the-box production setup.

## Testing

```sh
npm test                              # ng test (watch mode, Vitest)
npx ng test --watch=false             # single run, CI-friendly
npm run test:e2e                      # protocol e2e against http://localhost:3000
E2E_BASE=http://127.0.0.1:8080 npm run test:e2e   # against the Docker stack via nginx
```

- `npm run test:e2e` runs [`scripts/e2e-protocol.mjs`](scripts/e2e-protocol.mjs),
  which exercises the auth/encryption/media/resend protocol against a running
  backend. It creates throwaway users each run and is safe to repeat. On
  Windows PowerShell set the base URL with
  `$env:E2E_BASE = "http://127.0.0.1:8080"; npm run test:e2e`.
- The full unit-test suite can occasionally time out during RSA key generation
  under heavy CPU load; rerun the affected spec standalone if that happens.

## Scripts

| Command | Purpose |
|---|---|
| `npm start` | Angular dev server (`ng serve`) on `http://localhost:4200` with `proxy.conf.json` |
| `npm run build` | Production build to `dist/chat-frontend/browser` |
| `npm run watch` | Development build in watch mode |
| `npm test` | Angular unit tests with Vitest (`ng test`, watch mode) |
| `npm run test:e2e` | Protocol e2e script against `http://localhost:3000` (or `E2E_BASE`) |
| `npm run ng -- <args>` | Run Angular CLI commands directly |

## Project structure

```text
src/
  app/
    app.ts, app.html, app.scss          - root shell (navbar + router-outlet)
    app.routes.ts, app.config.ts        - routes + providers (HTTP interceptors, Transloco, service worker)
    core/
      config/        - environment config + injection token
      i18n/          - languages, localized digits, error translator, Transloco loader
      pipes/         - localNumber pipe (localized digits)
      models/        - domain models (user, message, conversation, auth)
      services/      - ApiService, AuthService, EncryptionService, SocketService, UserService, MessageService, MediaService, LanguageService
      storage/       - TokenStorage, IndexedDB keychain
      guards/        - authGuard, guestGuard
      interceptors/  - tokenInterceptor, errorInterceptor
    features/
      auth/          - login, register, account (profile, key backup/restore)
      settings/      - settings hub, preferences (themes, backgrounds, motion), language
      users/         - user search
      chat/          - conversation list, conversation view, attachments, image viewer
      crypto/        - standalone message/file encrypt and decrypt tools
      admin/         - admin overview, users, messages
    shared/
      components/    - navbar, animated background, avatar
public/
  i18n/              - en.json, fa.json translations
  fonts/             - Vazirmatn font files for Farsi
scripts/
  e2e-protocol.mjs   - end-to-end protocol checks
```

## Localization, themes and accessibility notes

- Interface languages: **English** (LTR) and **Farsi/Persian** (RTL). The
  language selector is in the settings area (and the auth card header); the
  choice is stored in `localStorage` under `kryptic.language` and applied
  before Angular boots by the inline script in `src/index.html`.
- Translations use [Transloco](https://jsverse.github.io/transloco/)
  (`@jsverse/transloco`) loaded from `public/i18n/en.json` and
  `public/i18n/fa.json`; `locales.spec.ts` checks key/placeholder parity.
- Backend error responses are standardized as `{ code, message }`. The frontend
  maps known backend codes to localized messages
  (`src/app/core/i18n/error-translator.ts` / `LanguageService.errorMessage(...)`)
  and falls back to a localized generic error rather than displaying unknown
  raw server messages.
- RTL layout uses logical CSS properties plus `postcss-rtlcss` at build time
  (`.postcssrc.json`); wrap technical content that must stay LTR with
  `.ltr-inline` or `.ltr-field`. Vazirmatn (SIL OFL) is bundled for Farsi.
- Themes, background style, and motion preference are stored per browser in
  `localStorage` (`kryptic.theme`, `kryptic.background.id`,
  `kryptic.background`). Eight colour themes pass WCAG AA contrast checks, and
  the four animated backgrounds are compositor-only CSS animations that pause
  when the tab is hidden and stop under `prefers-reduced-motion`.

## Tech stack

Angular 22 (standalone components, functional HTTP interceptors, built-in
control flow), TypeScript, SCSS, RxJS, Socket.IO client, Web Crypto API
(AES-GCM + RSA-OAEP), Transloco (`@jsverse/transloco`), Tailwind CSS,
`postcss-rtlcss`, PrimeIcons, and Vitest through the Angular unit-test builder.
