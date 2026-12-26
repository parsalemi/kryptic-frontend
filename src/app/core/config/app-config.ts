export const environment = {
  apiBase: '/api',
  socketPath: '/socket.io',
  accessTokenKey: 'kryptic_access_token',
  refreshTokenKey: 'kryptic_refresh_token',
} as const;

export type Environment = typeof environment;
