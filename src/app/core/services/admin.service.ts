import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { normaliseAvatarId } from '../models/avatar';
import { UserRole, UserStatus } from '../models/user';

/** A user row as shown in the admin panel (never includes secrets). */
export interface AdminUser {
  id: string;
  username: string;
  role: UserRole;
  publicKey: string;
  avatarId?: ReturnType<typeof normaliseAvatarId>;
  status: UserStatus;
  twoFactorEnabled: boolean;
  lastSeenAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminStats {
  totalUsers: number;
  adminUsers: number;
  totalMessages: number;
}

export interface AdminSystemStatus {
  status: string;
  timestamp: string;
  uptimeSeconds: number;
  database: { up: boolean; latencyMs: number | null };
  memory: {
    totalBytes: number;
    freeBytes: number;
    usedPercent: number;
    processRssBytes: number;
  };
  cpu: { usagePercent: number; cores: number; loadAverage: number[] };
  disk: {
    path: string;
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usedPercent: number;
  } | null;
}

/** Encrypted message row: the server only stores ciphertext and wrapped keys. */
export interface AdminEncryptedMessage {
  id: string;
  senderId: string;
  senderUsername: string | null;
  receiverId: string;
  receiverUsername: string | null;
  content: string;
  sessionKey: string;
  senderKey: string | null;
  iv: string;
  authTag: string;
  mediaId: string | null;
  mediaType: string | null;
  mediaPath: string | null;
  mediaEncKey: string | null;
  isRead: boolean;
  isDelivered: boolean;
  isDeleted: boolean;
  createdAt: string | null;
}

export interface AdminUserPage {
  users: AdminUser[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminMessagePage {
  messages: AdminEncryptedMessage[];
  total: number;
  limit: number;
  offset: number;
}

export interface CreateAdminUserInput {
  username: string;
  password: string;
  /** New accounts can only be regular users or simple admins. */
  role: 'user' | 'admin';
  publicKey?: string;
}

interface WireAdminUser {
  id: string;
  username: string;
  role?: string;
  public_key?: string;
  avatar_id?: string | null;
  status?: string;
  two_factor_enabled?: boolean;
  last_seen_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

interface WireAdminMessage {
  id: string;
  sender_id: string;
  sender_username?: string | null;
  receiver_id: string;
  receiver_username?: string | null;
  content: string;
  session_key: string;
  sender_key?: string | null;
  iv: string;
  auth_tag: string;
  media_id?: string | null;
  media_type?: string | null;
  media_path?: string | null;
  media_enc_key?: string | null;
  is_read?: boolean;
  is_delivered?: boolean;
  is_deleted?: boolean;
  created_at?: string | null;
}

interface WireStats {
  totalUsers?: number;
  adminUsers?: number;
  totalMessages?: number;
}

interface WireMessagePage {
  messages?: WireAdminMessage[];
  total?: number;
  limit?: number;
  offset?: number;
}

interface WireUserPage {
  users?: WireAdminUser[];
  total?: number;
  limit?: number;
  offset?: number;
}

interface WireUserResponse {
  user?: WireAdminUser;
}

interface WireErrorBody {
  message?: unknown;
  error?: unknown;
}

function normaliseRole(role: string | undefined): UserRole {
  if (role === 'super_admin') {
    return 'super_admin';
  }
  return role === 'admin' ? 'admin' : 'user';
}

function normaliseStatus(status: string | undefined): UserStatus {
  if (status === 'online' || status === 'away' || status === 'busy') {
    return status;
  }
  return 'offline';
}

function optionalIso(value: string | null | undefined): string | undefined {
  return value ? value : undefined;
}

function mapAdminUser(data: WireAdminUser): AdminUser {
  return {
    id: data.id,
    username: data.username,
    role: normaliseRole(data.role),
    publicKey: data.public_key ?? '',
    avatarId: normaliseAvatarId(data.avatar_id),
    status: normaliseStatus(data.status),
    twoFactorEnabled: data.two_factor_enabled === true,
    lastSeenAt: optionalIso(data.last_seen_at),
    createdAt: optionalIso(data.created_at),
    updatedAt: optionalIso(data.updated_at),
  };
}

function mapAdminMessage(data: WireAdminMessage): AdminEncryptedMessage {
  return {
    id: data.id,
    senderId: data.sender_id,
    senderUsername: data.sender_username ?? null,
    receiverId: data.receiver_id,
    receiverUsername: data.receiver_username ?? null,
    content: data.content,
    sessionKey: data.session_key,
    senderKey: data.sender_key ?? null,
    iv: data.iv,
    authTag: data.auth_tag,
    mediaId: data.media_id ?? null,
    mediaType: data.media_type ?? null,
    mediaPath: data.media_path ?? null,
    mediaEncKey: data.media_enc_key ?? null,
    isRead: data.is_read === true,
    isDelivered: data.is_delivered === true,
    isDeleted: data.is_deleted === true,
    createdAt: optionalIso(data.created_at) ?? null,
  };
}

/** Pull the backend's message out of an HttpErrorResponse-like object. */
function httpErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const body = (error as { error?: unknown }).error;
    if (body && typeof body === 'object') {
      const message = (body as WireErrorBody).message;
      if (typeof message === 'string' && message.trim()) {
        return message;
      }
      const nested = (body as WireErrorBody).error;
      if (typeof nested === 'string' && nested.trim()) {
        return nested;
      }
    }
    if (typeof body === 'string' && body.trim()) {
      return body;
    }
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }
  return fallback;
}

type AdminMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Admin-only API client (`/api/admin`). The backend requires an `admin` or
 * `super_admin` role; role changes are restricted to the super admin.
 */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly api = inject(ApiService);

  private async request<T>(
    method: AdminMethod,
    path: string,
    body: unknown,
    fallback: string,
  ): Promise<T> {
    try {
      return await firstValueFrom(this.api.request<T>(method, `/admin${path}`, body));
    } catch (error: unknown) {
      throw new Error(httpErrorMessage(error, fallback));
    }
  }

  async getStats(): Promise<AdminStats> {
    const response = await this.request<{ stats?: WireStats }>(
      'GET',
      '/stats',
      undefined,
      'Could not load user statistics',
    );
    return {
      totalUsers: response?.stats?.totalUsers ?? 0,
      adminUsers: response?.stats?.adminUsers ?? 0,
      totalMessages: response?.stats?.totalMessages ?? 0,
    };
  }

  async getSystemStatus(): Promise<AdminSystemStatus> {
    const response = await this.request<{ system?: AdminSystemStatus }>(
      'GET',
      '/system',
      undefined,
      'Could not load backend status',
    );
    if (!response?.system) {
      throw new Error('Backend status unavailable');
    }
    return response.system;
  }

  /**
   * One page of users. `search` is applied by the backend to the whole table,
   * so results are not limited to the accounts already loaded in the browser.
   */
  async listUsers(limit = 10, offset = 0, search = ''): Promise<AdminUserPage> {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    const term = search.trim();
    if (term) {
      params.set('search', term);
    }
    const response = await this.request<WireUserPage>(
      'GET',
      `/users?${params.toString()}`,
      undefined,
      'Could not load users',
    );
    return {
      users: (response?.users ?? []).map(mapAdminUser),
      total: response?.total ?? 0,
      limit: response?.limit ?? limit,
      offset: response?.offset ?? offset,
    };
  }

  async createUser(input: CreateAdminUserInput): Promise<AdminUser> {
    const response = await this.request<WireUserResponse>(
      'POST',
      '/users',
      {
        username: input.username,
        password: input.password,
        role: input.role,
        ...(input.publicKey?.trim() ? { public_key: input.publicKey } : {}),
      },
      'Could not create user',
    );
    if (!response?.user) {
      throw new Error('Could not create user');
    }
    return mapAdminUser(response.user);
  }

  async updateRole(userId: string, role: 'user' | 'admin'): Promise<AdminUser> {
    const response = await this.request<WireUserResponse>(
      'PATCH',
      `/users/${encodeURIComponent(userId)}/role`,
      { role },
      'Could not update role',
    );
    if (!response?.user) {
      throw new Error('Could not update role');
    }
    return mapAdminUser(response.user);
  }

  async updatePublicKey(userId: string, publicKey: string): Promise<AdminUser> {
    const response = await this.request<WireUserResponse>(
      'PUT',
      `/users/${encodeURIComponent(userId)}/public-key`,
      { public_key: publicKey },
      'Could not import public key',
    );
    if (!response?.user) {
      throw new Error('Could not import public key');
    }
    return mapAdminUser(response.user);
  }

  async deleteUser(userId: string): Promise<void> {
    await this.request<void>(
      'DELETE',
      `/users/${encodeURIComponent(userId)}`,
      undefined,
      'Could not delete user',
    );
  }

  async listMessages(limit = 20, offset = 0): Promise<AdminMessagePage> {
    const response = await this.request<WireMessagePage>(
      'GET',
      `/messages?limit=${limit}&offset=${offset}`,
      undefined,
      'Could not load encrypted messages',
    );
    return {
      messages: (response?.messages ?? []).map(mapAdminMessage),
      total: response?.total ?? 0,
      limit: response?.limit ?? limit,
      offset: response?.offset ?? offset,
    };
  }
}
