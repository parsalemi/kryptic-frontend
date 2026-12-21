# Kryptic Frontend - End-to-End Encrypted Chat

Angular 22 frontend for the Kryptic encrypted chat app. It works with the
backend in `../kryptic-backend` (Express + Socket.io + PostgreSQL).

```
kryptic/                         <- parent folder (hold docker-compose.yml here)
├── docker-compose.yml           <- runs postgres + backend + frontend together
├── kryptic-backend/             <- backend (Express, Socket.io, PostgreSQL)
└── kryptic-frontend/            <- this Angular app
```

## How the encryption works (client-side)

Messages are encrypted **before they leave the browser**; the server only ever
stores ciphertext and cannot read them.

* Hybrid encryption, mirroring the backend:
  * **Content** — AES-256-GCM with a random per-message session key + IV.
  * **Session key** — RSA-4096 OAEP/SHA-256, wrapped with the recipient's public key.
* Each user generates an RSA key pair at registration. The **public key** is sent
  to the backend; the **private key never leaves the browser** (stored in
  IndexedDB, keyed per user id).
* To send a message: encrypt text with AES, wrap the AES key with the
  recipient's RSA public key, send `{content, sessionKey, iv, authTag}`.
* The same session key is also wrapped for the **sender** (`senderKey`), so your
  own message history can be decrypted after a reload.
* To receive: unwrap the session key with your private key, then decrypt the
  AES content.
* At login the app also makes sure a key pair exists locally and publishes its
  public key, which repairs accounts created before keys were uploaded.

### Key storage and recovery

* The private key is stored in **IndexedDB, keyed by user id**, so two accounts
  used in the same browser keep separate keys.
* The backend stores only the public key. **My Account** shows its SHA-256
  fingerprint and whether this browser holds the matching private key.
* A stored pair is only used when its public half matches the backend key, so a
  stale pair is never silently used to decrypt the wrong messages.
* If you sign in on a browser without the private key (another device, cleared
  site data, or a private window), the account page reports **missing** and
  messages encrypted for it show `[unable to decrypt]`. In a conversation the
  app shows a recovery banner: **Restore key from backup** (opens My Account at
  `#restore-key`) or **Generate new key pair**. Generating replaces the public
  key and deletes the previous local key; messages encrypted for the old key
  can never be recovered, but the new key lets you read newly encrypted
  messages again.
* After a usable current key exists, unreadable incoming messages from a sender
  are grouped in a banner (*N messages from … can't be read (old key)*) with
  **Ask to resend all**, and each unreadable bubble has its own **Ask to
  resend** action. The recipient must have a public key before asking
  (`POST /api/messages/:id/resend-request`). Requests are persisted in the
  backend, so they reach the sender live if online and appear in the sender's
  Conversations inbox, conversation view, and navbar badge when they return.
* The sender reviews each request with a decrypted preview of their own copy
  (`sender_key` + private key) and chooses **Resend** (decrypt own copy,
  re-encrypt for the recipient's current public key fetched fresh from the
  backend, send as a new message tagged `resent_from_message_id`, displayed as
  **Resent**) or **Not now**. If the sender's browser no longer holds the key
  that can decrypt their original, the request offers **Type it again** to
  focus the composer instead. A resend marks pending requests as `sent` and
  notifies both sides live; a dismissed request leaves the old bubble
  requestable again.
* Messages are always encrypted with the recipient's **current** public key,
  fetched from the backend at send time. A key change therefore applies
  immediately, even to conversations that were already open elsewhere.

### Authentication and two-factor setup

* Accounts are **username-only**: no email address is collected or stored.
  Registration asks for a username and password, generates the RSA key pair and
  sends only the public key.
* Registration immediately shows the **Google Authenticator** enrolment step: a
  scannable QR code **and** the Base32 setup key with a Copy button, so an app
  on the same device can be configured manually.
* Login asks for the username and password, then a **6-digit TOTP code**. The
  backend returns a short-lived challenge token after the password step and only
  issues access/refresh tokens once the code is verified. A valid code is also
  required if a registration was abandoned before enrolment finished: signing in
  resumes the QR/key setup instead of granting access.

### Encrypted attachments (documents, images, audio, video)

Chat attachments use the same model, with a second layer for the file bytes.
The composer's **Choose file** picker accepts a safe allowlist of formats:
images, audio, video, text/markdown/CSV/JSON/XML/log files, PDFs, Microsoft
Office and OpenDocument files, EPUB, and common ZIP/TAR/GZIP/7z/RAR archives.
Executables, scripts, HTML pages and unknown extensions are rejected and
listed with a clear validation message. All selected files are queued with
preview, size and remove controls before sending.

1. The file is encrypted in the browser with a **fresh AES-256-GCM key + IV**.
2. Only the resulting **ciphertext** is uploaded (`POST /api/media?type=…`);
   the server stores it as an opaque blob and never sees the file or its key.
3. The attachment key, IV, MIME type, file name and size are placed in a
   versioned JSON envelope (`{ v: 2, text, media }`) which is then encrypted as
   normal message content. The recipient gets the attachment key only by
   decrypting the message.
4. On render, the client downloads the ciphertext (`GET /api/media/:id`),
   decrypts it locally and shows a Blob URL. Only the two participants of the
   message can download a file; anyone else gets a 404.
5. Clicking an image opens it in an in-app full-screen viewer (no new page).
   When the conversation has several images, arrows, the counter and the
   keyboard left/right keys move between them; Escape or the close button
   returns to the chat.
6. Up to 10 files can be queued and sent together. Each file becomes its own
   encrypted message (so ordering and receipts stay per attachment); the
   caption applies to the first attachment. Images, video and audio render
   inline; generic files show a download card that saves the decrypted bytes.

Attachments are capped at 50 MB. The backend stores them under
`uploads/media/<uploaderId>/` (not publicly served), links them to the message
row, and deletes the file together with the message when it expires. Messages
are permanently removed from the database 30 minutes after they are read, or
7 days after they are sent if still unread; pending resend requests keep their
source message until resolved. Resending an attachment message reuses the sender's
existing uploaded file (same `mediaId`/`mediaType`) on the new resent message
row; the file is kept while any active message still references it.

Backend routes consumed (see `../kryptic-backend`), all mounted under `/api`:

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/api/auth/register` | register with username + `public_key`; returns TOTP enrolment material |
| POST | `/api/auth/login` | username + password; returns a 2FA challenge (tokens only after TOTP) |
| POST | `/api/auth/2fa/verify` | finish login with a 6-digit authenticator code |
| POST | `/api/auth/2fa/enable` | confirm first code, enable 2FA and sign in |
| POST | `/api/auth/refresh` | refresh access token |
| POST | `/api/auth/logout` | revoke refresh token |
| GET | `/api/users/me` | own profile |
| PUT | `/api/users/me` | update profile / backfill `public_key` |
| GET | `/api/users/:id/public-key` | recipient public key |
| GET | `/api/users/search?username=` | find a user |
| GET | `/api/messages/conversations` | latest message per contact |
| GET | `/api/messages/:userId` | message history |
| GET | `/api/messages/unread` | unread messages |
| POST | `/api/messages/:id/read` | mark read |
| POST | `/api/messages/:id/resend-request` | recipient asks sender to resend an unreadable message |
| GET | `/api/messages/resend-requests` | pending resend requests waiting for the sender (includes source message) |
| GET | `/api/messages/resend-requests/requested` | resend requests created by the recipient (for bubble status) |
| POST | `/api/messages/resend-requests/:requestId/dismiss` | sender declines a pending resend request |
| POST | `/api/media?type=` | upload encrypted attachment bytes |
| GET | `/api/media/:id` | download encrypted attachment bytes |

Socket.io (default namespace `/`, authenticated via `auth:{token}`):
client → server `join_conversation`, `send_message` (optional
`resentFromMessageId`), `mark_read`, `typing_start/stop`; server → client
`message_received`, `new_message`, `presence_update`, `message_read`,
`resend_requested`, `resend_request_resolved`.

> **Socket path gotcha:** connect with `io({ path: '/socket.io', auth })`.
> `io('/socket.io')` treats the argument as a *namespace* and fails with
> "Invalid namespace".

## Crypto tools (`/crypto`)

`/crypto` is a client-side toolbox for encrypting and decrypting messages and
files for another Kryptic user.

* **Encrypt** takes a message textarea or a **Choose file** picker. Any file
  format is accepted for local encryption (text, media, archives and binary
  files included), up to 50 MB, and encrypted as raw bytes. The recipient's
  RSA-4096 public key wraps a fresh AES-256-GCM session key; the displayable
  format keeps the standard `kryptic-encrypted-message` JSON envelope for text
  and uses a `kryptic-encrypted-file` v1 envelope for files (file name, MIME
  type, byte size, ciphertext, wrapped session key, IV and auth tag). File
  name/MIME/size are also authenticated as AES-GCM additional data, so metadata
  tampering fails decryption. File results are downloaded as `<name>.kryptic`
  JSON blocks; message results can be copied as JSON.
* **Decrypt** accepts either a pasted encrypted block or a **Choose file**
  picker for a `.kryptic`/encrypted JSON file. It uses the signed-in account's
  private key already stored in IndexedDB (never uploaded or exported), checks
  the envelope and file size, and shows text in the output box or offers a
  download for decrypted files. Nothing on this page is uploaded to the
  server, and files are not opened automatically.

## Themes, backgrounds, and preferences

Settings live under `/settings` (the hub with links, short descriptions, and a
language picker for **Account**, **Preferences**, and **Language**):

* `/account` — profile, avatar, password, recovery codes, and encryption-key
  backup/restore.
* `/settings/preferences` — everything visual:
  * **Eight colour themes**: the original `Violet Cipher`, default `Cipher
    Terminal`, `Arctic Ledger`, `Ember Vault`, plus `Abyssal Tide` (deep teal),
    `Sakura Paper` (soft blush), `Moss & Parchment` (warm earthy), and
    `Obsidian Noir` (monochrome with crimson). Each card reports its measured
    WCAG contrast, and every palette passes AA (`src/app/core/utils/contrast.spec.ts`).
  * **Four animated backgrounds**: `Cipher Rain` (default animated encrypted
    characters), `Aurora Veil`, `Pulse Grid`, and `Cipher Orbits`. All four are
    optimized compositor-only CSS animations (transform/opacity on a few layers,
    no canvas or per-frame JavaScript), pause while the browser tab is hidden,
    drop secondary layers on low-memory devices, and stop under
    `prefers-reduced-motion`.
  * **Animate background** switch: one on/off control that applies to whichever
    background is selected. Turning it off hides the decorative layer for all
    styles without changing the chosen theme or background; page transitions
    stay governed by the system reduced-motion setting.

Theme, background style, and motion preferences are stored per browser in
`localStorage` (`kryptic.theme`, `kryptic.background.id`, and
`kryptic.background`). The inline script in `src/index.html` applies the saved
theme before Angular boots to avoid a palette flash.

## Languages and right-to-left support

The interface ships in **English** (LTR) and **Farsi/Persian** (RTL). The
language selector lives on `/settings` below the Preferences card and stores
the choice per browser in `localStorage` (`kryptic.language`); routes never
carry a locale prefix. The inline script in `src/index.html` applies the saved
`lang` and `dir` before Angular boots, and `LanguageService` loads the locale
before the first route renders.

* **Translations** use [Transloco](https://jsverse.github.io/transloco/)
  (`@jsverse/transloco`), loaded over HTTP from `public/i18n/en.json` and
  `public/i18n/fa.json`. Templates use the `transloco` pipe; TypeScript calls
  `LanguageService.translate(key, params)`. To add a language, add its entry
  in `src/app/core/i18n/languages.ts` (id, locale, direction, native label),
  register it in `availableLangs` in `src/app/app.config.ts`, and add the
  matching JSON file. `src/app/core/i18n/locales.spec.ts` checks that every
  locale has the same keys and interpolation placeholders and no empty values.
* **Numbers** use localized digits (Persian `۰-۹`, with `٬`/`٫` separators)
  via `Intl.NumberFormat` and the impure `localNumber` pipe /
  `LanguageService.formatNumber`. Existing date formats are unchanged; only
  their digits are localized.
* **Backend errors** stay in English on the server. The frontend maps known
  backend messages and fallback keys through `src/app/core/i18n/error-translator.ts`
  and `LanguageService.errorMessage(...)`, so Farsi users see translated
  errors without changing the backend. Unknown messages fall back to the
  localized generic error instead of leaking English text.
* **RTL layout** is automatic: physical CSS rules are converted to logical
  properties (`inset-inline-*`, `margin-inline-*`, `text-align: start`, …)
  and the remainder is flipped at build time by `postcss-rtlcss`
  (`.postcssrc.json`, combined `[dir]` mode after Tailwind). Wrap technical
  content that must remain LTR with `.ltr-inline` (inline values such as
  usernames, fingerprints, keys, codes) or `.ltr-field` (editable technical
  inputs/blocks). `Vazirmatn` (SIL OFL, bundled in `public/fonts/vazirmatn/`)
  is used for Farsi text.

## Running locally (without Docker)

1. Start the backend (from `../kryptic-backend`):
   ```sh
   npm run dev        # needs PostgreSQL running on localhost:5432
   ```
2. Start the frontend:
   ```sh
   npm start          # ng serve with proxy.conf.json -> http://localhost:3000
   ```
3. Open http://localhost:4200

The `proxy.conf.json` forwards `/api` and `/socket.io` to the backend so the
frontend is CORS-free in dev too.

## Running everything with Docker Compose (single command)

The compose file lives in the **parent** `kryptic/` folder, one level above the
separate backend and frontend projects. All environment values (database
credentials, JWT secrets, bootstrap super-admin login, ports) come from a single
`.env` file there; copy the template first:

```sh
cd ..                      # -> kryptic/
cp .env.example .env       # first run only; then edit .env
docker compose up -d --build
```

Set at least `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`,
`ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env` before starting (see the
comments in `.env.example`). Then open http://localhost (or
`http://localhost:<FRONTEND_PORT>`).

To stop:
```sh
docker compose down
```

### Updating `.env` or the code later

From the `kryptic/` folder, edit `.env` (or pull the new code) and run:

```sh
docker compose up -d --build
```

`docker compose up -d` recreates containers so updated `.env` values take
effect; `docker compose restart` does **not** reload `.env`. Changing
`ADMIN_PASSWORD` updates the bootstrap super admin's password on the next
backend start (and invalidates old tokens). Changing `ADMIN_USERNAME` promotes
the new account to `super_admin` and demotes the previous one to a regular
`admin`. `ADMIN_USERNAME` / `ADMIN_PASSWORD` can be any credentials you choose
(username 3-50 characters, password at least 8).
`POSTGRES_PASSWORD` is only applied when the database volume is first created:
use `docker compose down -v` (wipes data) or update the password inside
PostgreSQL if you change it later.

### How docker-compose works from a different folder

Docker Compose resolves every **relative path** (build context, volumes, and
the `.env` file it loads automatically) relative to the folder that **contains
the compose file** - here `kryptic/` - **not** relative to the folder you run
the command from. The compose file sits next to the two project folders, so it
is intentionally outside both git repositories.

So `docker compose up` uses:

* `build: context: ./kryptic-backend` -> `kryptic/kryptic-backend`
* `build: context: ./kryptic-frontend` -> `kryptic/kryptic-frontend`
* `volumes: - postgres_data:/var/lib/postgresql/data`

All three services share the `kryptic-network` bridge, so they reach each other
by service name. Inside the network the frontend reaches the backend at
`http://backend:3000`; the backend reaches PostgreSQL at `postgres:5432`
(that's why the compose overrides `DB_HOST=postgres` - inside Docker,
`localhost` would mean the container itself).

The frontend (nginx) proxies `/api` and `/socket.io` to the backend container,
so the browser talks to the frontend on the same origin - no CORS issues.

Only the frontend is published (`http://localhost:80` by default). Backend and
database stay on the internal network, so the stack does not clash with a
local dev server or database. The backend container applies migrations on
start, and the bootstrap super admin configured through `.env` is created/promoted
before the API starts accepting requests. Missing required values stop Compose
with a `Set ... in kryptic/.env` message instead of falling back to hardcoded
credentials.

To wipe the database and start over:

```sh
docker compose down -v
```

## Testing

```sh
npm test           # unit tests (vitest via ng test)
npm run test:e2e   # protocol e2e against http://localhost:3000
E2E_BASE=http://localhost npm run test:e2e   # ...or the Docker stack
```

The e2e script creates throwaway users each run and is safe to repeat.

## Branch strategy

`master` is never touched directly. `main` is the integration branch. Each area
of work was developed on its own feature branch and merged into `main`:

* `feature/infrastructure` — docker-compose, Dockerfile, nginx proxy, core
  layer (config, models, services, guards, interceptors, storage)
* `feature/auth` — login/register, RSA key pair generation
* `feature/user-profile` — user search + account page
* `feature/chat` / `feature/chat-real` — conversation list, conversation view,
  real-time encrypted messaging
* `feature/frontend-rebuild` — clean rewrite of the rendering layer for
  reliable, Signal-based state
* `feature/encrypted-media` — client-side media encryption, upload/download,
  attachment rendering and secure storage
* `feature/image-viewer` — in-app full-screen image viewer with gallery
  navigation and keyboard support
* `feature/multi-file-send` — queue and send up to 10 attachments in one batch
* `feature/username-totp` — username-only accounts with mandatory Google
  Authenticator (TOTP) enrolment at registration and on every login; QR code
  plus copyable setup key

The backend mirrors this on its own `main` branch.

## Project structure (frontend)

```
src/
  app/
    app.ts, app.html, app.scss          - root shell (navbar + router-outlet)
    app.routes.ts, app.config.ts         - routes + providers
    core/
      config/        - environment config + injection token
      i18n/          - languages, digits, error-translator, Transloco loaders
      pipes/         - LocalNumberPipe (localized digits)
      models/        - domain models (user, message, conversation, auth)
      services/      - ApiService, AuthService, EncryptionService, SocketService, UserService, MessageService, MediaService, LanguageService
      storage/       - TokenStorage, IndexedDB keychain
      guards/        - authGuard, guestGuard
      interceptors/  - tokenInterceptor, errorInterceptor
    features/
      auth/          - login, register, account (profile view/edit)
      settings/      - settings hub (with language picker) + preferences (themes, backgrounds, motion)
      users/         - user-search
      chat/          - conversation-list, conversation-view
      crypto/        - stand-alone message/file encrypt and decrypt tools
      admin/         - admin overview, users, messages
    shared/
      components/    - navbar, animated background, avatar
```

## Tech stack

Angular 22 (standalone components, functional HTTP interceptors, built-in
control flow `@if/@for`), TypeScript, SCSS, RxJS, Socket.io-client, Web Crypto
API (AES-GCM + RSA-OAEP), Transloco (`@jsverse/transloco`) with
`postcss-rtlcss` for English/Farsi localization and RTL.
