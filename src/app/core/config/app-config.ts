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
