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
  IndexedDB).
* To send a message: encrypt text with AES, wrap the AES key with the
  recipient's RSA public key, send `{content, sessionKey, iv, authTag}`.
* To receive: unwrap the session key with your private key, then decrypt the
  AES content.

Backend routes consumed (see `../kryptic-backend`):

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/auth/register` | register (needs `public_key`) |
| POST | `/auth/login` | login (returns access + refresh tokens) |
| POST | `/auth/refresh` | refresh access token |
| POST | `/auth/logout` | revoke refresh token |
| GET | `/auth/me` | own profile |
| GET/POST | `/users/…` | profile, search, public key, status |
| POST | `/messages` | send an encrypted message |
| GET | `/messages/:userId` | message history |
| GET | `/messages/unread` | unread messages |
| POST | `/messages/:id/read` | mark read |

Socket.io (authenticated via `auth:{token}`): `join_conversation`,
`send_message`, `message_received`, `new_message`, `mark_read`,
`typing_start/stop`.

> **Backend wiring note:** the backend `src/app.ts` mounts `/messages`,
> `/users`, `/media` but does **not** mount the auth router. For
> `/auth/register`, `/auth/login`, etc. to work, add to
> `kryptic-backend/src/app.ts`:
> ```ts
> import authRoute from './routes/auth.route.js';
> ...
> app.use('/auth', authRoute);
> ```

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
separate backend and frontend projects:

```sh
cd ../                      # -> kryptic/
docker compose up -d --build
```

Then open http://localhost (frontend on port 80, proxied to the backend).

To stop:
```sh
docker compose down
```

### How docker-compose works from a different folder

Docker Compose resolves every **relative path** (build context, volumes,
`env_file`) relative to the folder that **contains the compose file** — here
`kryptic/` — **not** relative to the folder you run the command from.

So `docker compose up` run from `kryptic/` uses:

* `build: context: ./kryptic-backend` -> `kryptic/kryptic-backend`
* `build: context: ./kryptic-frontend` -> `kryptic/kryptic-frontend`
* `env_file: ./kryptic-backend/.env.development` -> backend env
* `volumes: - postgres_data:/var/lib/postgresql/data`

All three services share the `kryptic-network` bridge, so they reach each other
by service name. Inside the network the frontend reaches the backend at
`http://backend:3000`; the backend reaches PostgreSQL at `postgres:5432`
(that's why the compose overrides `DB_HOST=postgres` — inside Docker,
`localhost` would mean the container itself).

The frontend (nginx) proxies `/api` and `/socket.io` to the backend container,
so the browser talks to the frontend on the same origin — no CORS issues.
Published ports: frontend `80`, backend `3000`, postgres `5432`.

## Branch strategy

`master` is never touched directly. `main` is the integration branch. Each area
of work was developed on its own feature branch and merged into `main` with
`--no-ff` (preserving branch history):

* `feature/infrastructure` — docker-compose, Dockerfile, nginx proxy, core
  layer (config, models, services, guards, interceptors, storage)
* `feature/auth` — login/register, RSA key pair generation
* `feature/user-profile` — user search + profile pages
* `feature/chat` — conversation list, conversation view, real-time messaging

## Project structure (frontend)

```
src/
  app/
    app.ts, app.html, app.scss          - root shell (navbar + router-outlet)
    app.routes.ts, app.config.ts         - routes + providers
    core/
      config/        - environment config + injection token
      models/        - domain models (user, message, conversation, auth)
      services/      - ApiService, AuthService, EncryptionService, SocketService, UserService, MessageService
      storage/       - TokenStorage, IndexedDB keychain
      guards/        - authGuard, guestGuard
      interceptors/  - tokenInterceptor, errorInterceptor
    features/
      auth/          - login, register
      users/         - user-search, user-profile
      chat/          - conversation-list, conversation-view
    shared/
      components/    - navbar
```

## Tech stack

Angular 22 (standalone components, functional HTTP interceptors, built-in
control flow `@if/@for`), TypeScript, SCSS, RxJS, Socket.io-client, Web Crypto
API (AES-GCM + RSA-OAEP), nginx (production serving + proxy).
