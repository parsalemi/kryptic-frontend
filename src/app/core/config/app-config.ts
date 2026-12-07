/**
 * Kryptic application configuration.
 *
 * The API is reached through a same-origin proxy:
 *   * Local development (`ng serve`): proxy.conf.json forwards /api and
 *     /socket.io to http://localhost:3000.
 *   * Docker/production: nginx forwards /api and /socket.io to the backend.
 *
 * A relative base URL keeps the frontend CORS-free.
 */
export const environment = {
  production: false,
  appName: 'Kryptic',
  apiBase: '/api',
  socketPath: '/socket.io',
  accessTokenKey: 'kryptic_access_token',
  refreshTokenKey: 'kryptic_refresh_token',
  tokenExpiryBufferMs: 60 * 1000,
} as const;

export type Environment = typeof environment;
