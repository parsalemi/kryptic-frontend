/**
 * Profile avatars.
 *
 * The database stores a stable id (see the backend's `configs/avatars.ts`); the
 * artwork is bundled under `public/avatars/` so no remote URL is ever loaded.
 * `isAvatarId` guards every value that comes from storage or the network.
 */
export const AVATAR_IDS = [
  'cipher',
  'ghost',
  'terminal',
  'shield',
  'mask',
  'vault',
  'network',
  'signal',
  'analyst',
  'operator',
  'engineer',
  'runner',
  'cryptographer',
  'guardian',
  'archivist',
  'scout',
] as const;

export type AvatarId = (typeof AVATAR_IDS)[number];

export const DEFAULT_AVATAR_ID: AvatarId = 'cipher';

export interface AvatarOption {
  id: AvatarId;
  label: string;
  /** Short description used as the option's accessible hint. */
  hint: string;
}

export const AVATAR_OPTIONS: readonly AvatarOption[] = [
  { id: 'cipher', label: 'Cipher lock', hint: 'A sealed padlock' },
  { id: 'ghost', label: 'Ghost', hint: 'A hooded figure in the machine' },
  { id: 'terminal', label: 'Terminal', hint: 'A command prompt' },
  { id: 'shield', label: 'Sentinel', hint: 'A shield with a keyhole' },
  { id: 'mask', label: 'Anonymous', hint: 'A masked face' },
  { id: 'vault', label: 'Vault', hint: 'A combination safe' },
  { id: 'network', label: 'Mesh', hint: 'Connected network nodes' },
  { id: 'signal', label: 'Signal', hint: 'An encrypted transmission' },
  { id: 'analyst', label: 'Analyst', hint: 'Glasses and a sharp bob' },
  { id: 'operator', label: 'Operator', hint: 'Headset and hoodie' },
  { id: 'engineer', label: 'Engineer', hint: 'Beard and work jacket' },
  { id: 'runner', label: 'Runner', hint: 'Beanie and field jacket' },
  { id: 'cryptographer', label: 'Keymaker', hint: 'Long hair and a key pendant' },
  { id: 'guardian', label: 'Guardian', hint: 'Blazer and earpiece' },
  { id: 'archivist', label: 'Archivist', hint: 'Grey bun and round glasses' },
  { id: 'scout', label: 'Scout', hint: 'Curly hair, freckles and a field strap' },
];

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && (AVATAR_IDS as readonly string[]).includes(value);
}

/** Keep validated ids, otherwise fall back to the initials avatar. */
export function normaliseAvatarId(value: unknown): AvatarId | undefined {
  return isAvatarId(value) ? value : undefined;
}

/** Bundled artwork URL for a validated id, or an empty string. */
export function avatarSrc(value: unknown): string {
  return isAvatarId(value) ? `avatars/${value}.svg` : '';
}
