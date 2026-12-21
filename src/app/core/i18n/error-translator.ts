import { TranslocoService } from '@jsverse/transloco';
import { localizeNumericText } from './digits';

export class LocalizedError extends Error {
  readonly localized = true;

  constructor(message: string, name = 'LocalizedError') {
    super(message);
    this.name = name;
  }
}

export function isLocalizedError(error: unknown): error is LocalizedError {
  return (
    error instanceof LocalizedError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { localized?: unknown }).localized === true)
  );
}

// Structured error thrown by services after an HTTP failure. It keeps the sanitized
// backend code and message so the UI can localize without showing raw server text.
export class ApiRequestError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly serverMessage: string | undefined;

  constructor(
    fallbackMessage: string,
    info: { status?: number; code?: string; serverMessage?: string } = {},
  ) {
    super(fallbackMessage);
    this.name = 'ApiRequestError';
    this.status = info.status;
    this.code = info.code;
    this.serverMessage = info.serverMessage;
  }
}

// Backend and client errors stay English and are mapped to locale keys when displayed.
export const ERROR_MESSAGE_KEYS: Readonly<Record<string, string>> = {
  'Route not found': 'errors.backend.routeNotFound',
  'Internal server error': 'errors.backend.internalServerError',
  Unauthorized: 'errors.backend.unauthorized',
  'Authorization token required': 'errors.backend.tokenRequired',
  'Authentication token required': 'errors.backend.tokenRequired',
  'Invalid authorization format': 'errors.backend.invalidAuthorizationFormat',
  'Invalid or expired access token': 'errors.backend.invalidAccessToken',
  'Invalid or expired refresh token': 'errors.backend.invalidRefreshToken',
  'Refresh token expired': 'errors.backend.refreshTokenExpired',
  'Invalid or expired verification session': 'errors.backend.invalidVerificationSession',
  'Invalid or expired reset session': 'errors.backend.invalidResetSession',
  'Admin access required': 'errors.backend.adminAccessRequired',
  'Super admin access required': 'errors.backend.superAdminAccessRequired',

  'Username already taken': 'errors.backend.usernameTaken',
  'Username must be 3-50 characters': 'errors.backend.usernameLength',
  'Username is required': 'errors.backend.usernameRequired',
  'Password must be at least 8 characters': 'errors.backend.passwordMin',
  'Password required': 'errors.backend.passwordRequired',
  'Public key required': 'errors.backend.publicKeyRequired',
  'Verification session required': 'errors.backend.verificationSessionRequired',
  'Enter the 6-digit code': 'errors.backend.codeSixDigits',
  'Reset session required': 'errors.backend.resetSessionRequired',
  'Recovery code is required': 'errors.backend.recoveryCodeRequired',
  'Recovery code already used': 'errors.backend.recoveryCodeAlreadyUsed',
  'Invalid credentials': 'errors.backend.invalidCredentials',
  'Invalid password': 'errors.backend.invalidPassword',
  'Invalid 2FA code': 'errors.backend.invalidTwoFactorCode',
  'Two-factor authentication is not configured for this account':
    'errors.backend.twoFactorNotConfigured',
  'Two-factor setup has expired. Sign in again to restart it.':
    'errors.backend.twoFactorSetupExpired',
  'Invalid username or recovery code': 'errors.backend.invalidRecovery',
  'Failed to create user': 'errors.backend.userCreateFailed',
  'Failed to generate a two-factor secret': 'errors.backend.twoFactorSecretFailed',
  'User not found': 'errors.backend.userNotFound',
  'User ID required': 'errors.backend.userIdRequired',
  'Username query parameter required': 'errors.backend.usernameQueryRequired',
  'Valid status required': 'errors.backend.statusRequired',
  'Status must be online, offline, busy, or away': 'errors.backend.statusInvalid',
  'Unknown avatar': 'errors.backend.unknownAvatar',
  'Avatar must be one of the supported ids, or null': 'errors.backend.avatarInvalid',

  'receiverId is required': 'errors.backend.receiverIdRequired',
  'content is required': 'errors.backend.contentRequired',
  'sessionKey is required': 'errors.backend.sessionKeyRequired',
  'senderKey must be a string': 'errors.backend.senderKeyString',
  'resentFromMessageId must be a valid UUID': 'errors.backend.resentFromIdUuid',
  'iv is required': 'errors.backend.ivRequired',
  'authTag is required': 'errors.backend.authTagRequired',
  'mediaId must be a valid UUID': 'errors.backend.mediaIdUuid',
  'mediaType must be image, video, audio or file': 'errors.backend.mediaTypeInvalid',
  'Message content is required': 'errors.backend.messageContentRequired',
  'Message content too long': 'errors.backend.messageContentTooLong',
  'Limit must be between 1 and 100': 'errors.backend.limitRange',
  'Offset must be non-negative': 'errors.backend.offsetNegative',
  'Message ID required': 'errors.backend.messageIdRequired',
  'Resend request ID required': 'errors.backend.resendRequestIdRequired',
  'Recipient not found': 'errors.backend.recipientNotFound',
  'Recipient has no public key': 'errors.backend.recipientNoPublicKey',
  'The original message is no longer available to resend':
    'errors.backend.originalUnavailable',
  'You can only resend your own message to the same recipient':
    'errors.backend.resendOwnOnly',
  'Failed to create message': 'errors.backend.messageCreateFailed',
  'Message not found': 'errors.backend.messageNotFound',
  'Only the recipient can mark a message as read': 'errors.backend.onlyRecipientMarkRead',
  'Failed to mark message as read': 'errors.backend.markReadFailed',
  'Not authorized to delete this message': 'errors.backend.notAuthorizedDeleteMessage',
  'This message is no longer available to resend': 'errors.backend.resendUnavailable',
  'You can only ask to resend messages sent to you': 'errors.backend.resendOwnMessagesOnly',
  'Generate a new key pair before asking for a resend':
    'errors.backend.generateKeyBeforeResend',
  'Failed to create the resend request': 'errors.backend.resendCreateFailed',
  'Resend request not found': 'errors.backend.resendRequestNotFound',
  'Not authorized to update this resend request':
    'errors.backend.notAuthorizedUpdateResend',
  'Failed to update the resend request': 'errors.backend.resendUpdateFailed',

  'Role must be user or admin': 'errors.backend.roleInvalid',
  'Only the super admin can add admins': 'errors.backend.onlySuperAdminAddAdmins',
  'Only the super admin can change roles': 'errors.backend.onlySuperAdminChangeRoles',
  'Only the super admin can remove admins': 'errors.backend.onlySuperAdminRemoveAdmins',
  'You cannot change your own role': 'errors.backend.cannotChangeOwnRole',
  'You cannot delete your own account': 'errors.backend.cannotDeleteOwnAccount',
  'The super admin role is managed through ADMIN_USERNAME':
    'errors.backend.superAdminManaged',
  'The super admin cannot be deleted': 'errors.backend.superAdminCannotBeDeleted',
  'Public key is not a valid PEM key': 'errors.backend.publicKeyNotPem',
  'Public key must be an RSA key': 'errors.backend.publicKeyNotRsa',
  'Public key must be a PEM string': 'errors.backend.publicKeyInvalidPem',
  'Public key is required': 'errors.backend.publicKeyFieldRequired',

  'Query parameter "type" must be image, video, audio or file.':
    'errors.backend.mediaTypeQueryInvalid',
  'Send the encrypted file as an application/octet-stream body.':
    'errors.backend.mediaBodyInvalid',
  'Media ID required': 'errors.backend.mediaIdRequired',
  'Media not found': 'errors.backend.mediaNotFound',
  'Media type must be image, video, audio or file':
    'errors.backend.mediaTypeInvalid',

  'Registration failed': 'errors.client.registrationFailed',
  'Registration failed. Please try again.': 'errors.client.registrationFailed',
  'Login failed': 'errors.client.loginFailed',
  'Login failed. Please try again.': 'errors.client.loginFailed',
  'Login failed: invalid response': 'errors.client.loginInvalidResponse',
  'Invalid code. Please try again.': 'errors.client.invalidCodeRetry',
  'Could not verify the code. Please try again.': 'errors.client.verifyCodeRetry',
  'Recovery codes were not returned. Please contact support.':
    'errors.client.recoveryCodesNotReturned',
  'Could not load recovery codes': 'errors.client.recoveryCodesLoadFailed',
  'Could not generate recovery codes': 'errors.client.recoveryCodesGenerateFailed',
  'Could not reset your password': 'errors.client.passwordResetFailed',
  'Could not reset your password.': 'errors.client.passwordResetFailed',
  'Invalid username or recovery code.': 'errors.backend.invalidRecovery',
  'Public key not available for this user': 'errors.client.publicKeyUnavailable',
  'Unsupported file type. Choose a safe document, image, audio or video file.':
    'errors.client.mediaUnsupportedType',
  'The selected file is empty.': 'errors.client.mediaEmpty',
  'Attachment upload failed.': 'errors.client.mediaUploadFailed',
  'The private key has no RSA public component.': 'errors.client.invalidRsaPrivateKey',
  'This message can no longer be recovered from this browser.':
    'errors.client.resendSourceUnavailable',
  'Could not fetch the recipient’s current public key. They may need to open the app once so a key is published.':
    'errors.client.recipientKeyFetchFailed',
  'The recipient has no public key yet.': 'errors.client.recipientNoPublicKeyYet',
  'Chat connection is unavailable. Please refresh and try again.':
    'errors.client.chatUnavailable',
  'Resend timed out. Please try again.': 'errors.client.resendTimeout',
  'Failed to resend the message.': 'errors.client.resendFailed',
  'The resend request was not saved.': 'errors.client.resendRequestNotSaved',
  'The resend request was not updated.': 'errors.client.resendRequestNotUpdated',
  'Could not load user statistics': 'errors.client.statsLoadFailed',
  'Could not load overview': 'errors.client.statsLoadFailed',
  'Could not load backend status': 'errors.client.systemStatusLoadFailed',
  'Backend status unavailable': 'errors.client.backendStatusUnavailable',
  'Could not load users': 'errors.client.usersLoadFailed',
  'Could not create user': 'errors.client.userCreateFailed',
  'Could not update role': 'errors.client.roleUpdateFailed',
  'Could not import public key': 'errors.client.publicKeyImportFailed',
  'Could not delete user': 'errors.client.userDeleteFailed',
  'Could not load encrypted messages': 'errors.client.messagesLoadFailed',
  'No conversation selected.': 'errors.client.noConversationSelected',
  'Could not load your profile. Please log in again.': 'errors.client.profileLoadLogin',
  'Failed to load conversation.': 'errors.client.conversationLoadFailed',
  'The server did not return the updated profile.': 'errors.client.profileUpdateMissing',
  'Failed to create a new key pair.': 'errors.client.newKeyPairFailed',
  'Cannot recover this message from this browser.': 'errors.client.messageUnrecoverable',
  'Could not ask for a resend.': 'errors.client.resendAskFailed',
  'Could not resend the message.': 'errors.client.resendFailed',
  'Could not dismiss the resend request.': 'errors.client.resendDismissFailed',
  'Message send timed out. Please try again.': 'errors.client.sendTimeout',
  'Failed to send message.': 'errors.client.sendFailed',
  'Could not load conversations.': 'errors.client.conversationsLoadFailed',
  'Could not load this profile.': 'errors.client.profileLoadFailed',
  'Search failed.': 'errors.client.searchFailed',
  'No user data available. Please log in again.': 'errors.client.noUserData',
  'Unable to load account. Please log in again.': 'errors.client.accountLoadFailed',
  'Profile update returned no user.': 'errors.client.profileUpdateNoUser',
  'Failed to update profile.': 'errors.client.profileUpdateFailed',
  'Could not update your avatar.': 'errors.client.avatarUpdateFailed',
  'Could not load recovery codes.': 'errors.client.recoveryCodesLoadFailed',
  'Could not generate recovery codes.': 'errors.client.recoveryCodesGenerateFailed',
  'Could not read the stored private key.': 'errors.client.privateKeyReadFailed',
  'That is not a valid RSA private key.': 'errors.client.invalidRsaPrivateKey',
  'The private key could not be imported.': 'errors.client.privateKeyImportFailed',
  'Decrypted file size does not match its envelope.':
    'errors.client.decryptedSizeMismatch',
  'Resend request could not be loaded.': 'errors.client.resendRequestsLoadFailed',
  'Socket not connected': 'errors.client.socketNotConnected',
  'Socket not connected. Please try again.': 'errors.client.socketNotConnectedRetry',
  'Unable to connect to chat': 'errors.client.socketUnableToConnect',
  'Unknown error': 'errors.client.socketUnknownError',
  'IndexedDB is not available in this environment': 'errors.client.indexedDbUnavailable',
};

// Stable, sanitized backend error codes mapped to localized text.
export const BACKEND_ERROR_CODE_KEYS: Readonly<Record<string, string>> = {
  ROUTE_NOT_FOUND: 'errors.backend.routeNotFound',
  INTERNAL_SERVER_ERROR: 'errors.backend.internalServerError',
  INVALID_REQUEST: 'errors.backend.invalidRequest',
  VALIDATION_ERROR: 'errors.backend.invalidRequest',
  PAYLOAD_TOO_LARGE: 'errors.backend.payloadTooLarge',
  UNAUTHORIZED: 'errors.backend.unauthorized',
  AUTH_TOKEN_REQUIRED: 'errors.backend.tokenRequired',
  INVALID_AUTHORIZATION_FORMAT: 'errors.backend.invalidAuthorizationFormat',
  INVALID_ACCESS_TOKEN: 'errors.backend.invalidAccessToken',
  INVALID_REFRESH_TOKEN: 'errors.backend.invalidRefreshToken',
  REFRESH_TOKEN_REQUIRED: 'errors.backend.refreshTokenRequired',
  INVALID_VERIFICATION_SESSION: 'errors.backend.invalidVerificationSession',
  INVALID_RESET_SESSION: 'errors.backend.invalidResetSession',
  ADMIN_ACCESS_REQUIRED: 'errors.backend.adminAccessRequired',
  SUPER_ADMIN_ACCESS_REQUIRED: 'errors.backend.superAdminAccessRequired',
  USERNAME_TAKEN: 'errors.backend.usernameTaken',
  USERNAME_LENGTH: 'errors.backend.usernameLength',
  PASSWORD_MIN: 'errors.backend.passwordMin',
  PUBLIC_KEY_NOT_PEM: 'errors.backend.publicKeyNotPem',
  PUBLIC_KEY_NOT_RSA: 'errors.backend.publicKeyNotRsa',
  INVALID_CREDENTIALS: 'errors.backend.invalidCredentials',
  INVALID_PASSWORD: 'errors.backend.invalidPassword',
  INVALID_TWO_FACTOR_CODE: 'errors.backend.invalidTwoFactorCode',
  TWO_FACTOR_NOT_CONFIGURED: 'errors.backend.twoFactorNotConfigured',
  TWO_FACTOR_SETUP_EXPIRED: 'errors.backend.twoFactorSetupExpired',
  INVALID_RECOVERY: 'errors.backend.invalidRecovery',
  RECOVERY_CODE_ALREADY_USED: 'errors.backend.recoveryCodeAlreadyUsed',
  USER_NOT_FOUND: 'errors.backend.userNotFound',
  USER_ID_REQUIRED: 'errors.backend.userIdRequired',
  USERNAME_QUERY_REQUIRED: 'errors.backend.usernameQueryRequired',
  STATUS_INVALID: 'errors.backend.statusInvalid',
  UNKNOWN_AVATAR: 'errors.backend.unknownAvatar',
  MISSING_REQUIRED_FIELDS: 'errors.backend.missingRequiredFields',
  RECIPIENT_NOT_FOUND: 'errors.backend.recipientNotFound',
  RECIPIENT_NO_PUBLIC_KEY: 'errors.backend.recipientNoPublicKey',
  ORIGINAL_UNAVAILABLE: 'errors.backend.originalUnavailable',
  RESEND_OWN_ONLY: 'errors.backend.resendOwnOnly',
  MESSAGE_NOT_FOUND: 'errors.backend.messageNotFound',
  ONLY_RECIPIENT_MARK_READ: 'errors.backend.onlyRecipientMarkRead',
  NOT_AUTHORIZED_DELETE_MESSAGE: 'errors.backend.notAuthorizedDeleteMessage',
  RESEND_UNAVAILABLE: 'errors.backend.resendUnavailable',
  RESEND_OWN_MESSAGES_ONLY: 'errors.backend.resendOwnMessagesOnly',
  GENERATE_KEY_BEFORE_RESEND: 'errors.backend.generateKeyBeforeResend',
  RESEND_REQUEST_NOT_FOUND: 'errors.backend.resendRequestNotFound',
  NOT_AUTHORIZED_UPDATE_RESEND: 'errors.backend.notAuthorizedUpdateResend',
  MESSAGE_ID_REQUIRED: 'errors.backend.messageIdRequired',
  RESEND_REQUEST_ID_REQUIRED: 'errors.backend.resendRequestIdRequired',
  ROLE_INVALID: 'errors.backend.roleInvalid',
  ONLY_SUPER_ADMIN_ADD_ADMINS: 'errors.backend.onlySuperAdminAddAdmins',
  ONLY_SUPER_ADMIN_CHANGE_ROLES: 'errors.backend.onlySuperAdminChangeRoles',
  ONLY_SUPER_ADMIN_REMOVE_ADMINS: 'errors.backend.onlySuperAdminRemoveAdmins',
  CANNOT_CHANGE_OWN_ROLE: 'errors.backend.cannotChangeOwnRole',
  CANNOT_DELETE_OWN_ACCOUNT: 'errors.backend.cannotDeleteOwnAccount',
  SUPER_ADMIN_MANAGED: 'errors.backend.superAdminManaged',
  SUPER_ADMIN_CANNOT_BE_DELETED: 'errors.backend.superAdminCannotBeDeleted',
  MEDIA_TYPE_INVALID: 'errors.backend.mediaTypeInvalid',
  MEDIA_TYPE_QUERY_INVALID: 'errors.backend.mediaTypeQueryInvalid',
  MEDIA_EMPTY: 'errors.client.mediaEmpty',
  MEDIA_ID_INVALID: 'errors.backend.mediaIdInvalid',
  MEDIA_ID_REQUIRED: 'errors.backend.mediaIdRequired',
  MEDIA_NOT_FOUND: 'errors.backend.mediaNotFound',
  MEDIA_TOO_LARGE: 'errors.backend.mediaTooLarge',
};

interface ErrorMatch {
  key: string;
  params?: Record<string, string>;
}

interface ErrorInfo {
  status?: number;
  code?: string;
  serverMessage?: string;
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function extractErrorInfo(error: unknown): ErrorInfo {
  const info: ErrorInfo = {};
  if (!error || typeof error !== 'object') {
    return info;
  }
  if (error instanceof ApiRequestError) {
    if (error.status !== undefined) {
      info.status = error.status;
    }
    if (error.code) {
      info.code = error.code;
    }
    if (error.serverMessage) {
      info.serverMessage = error.serverMessage;
    }
    return info;
  }

  const record = error as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
    error?: unknown;
  };
  const status = record.status;
  if (typeof status === 'number') {
    info.status = status;
    if (status === 0) {
      return info;
    }
  }

  const directCode = nonEmptyString(record.code);
  if (directCode) {
    info.code = directCode;
  }

  const body = record.error;
  if (typeof body === 'string') {
    const message = nonEmptyString(body);
    if (message && !message.startsWith('<')) {
      info.serverMessage = message;
    }
  } else if (body && typeof body === 'object') {
    const bodyRecord = body as {
      code?: unknown;
      message?: unknown;
      error?: unknown;
      errors?: unknown;
    };
    if (!info.code) {
      const bodyCode = nonEmptyString(bodyRecord.code);
      if (bodyCode) {
        info.code = bodyCode;
      }
    }
    const bodyMessage =
      nonEmptyString(bodyRecord.message) ?? nonEmptyString(bodyRecord.error);
    if (bodyMessage) {
      info.serverMessage = bodyMessage;
    } else if (Array.isArray(bodyRecord.errors)) {
      for (const item of bodyRecord.errors) {
        let candidate: string | undefined;
        if (typeof item === 'string') {
          candidate = nonEmptyString(item);
        } else if (item && typeof item === 'object') {
          const itemRecord = item as { msg?: unknown; message?: unknown };
          candidate =
            nonEmptyString(itemRecord.msg) ?? nonEmptyString(itemRecord.message);
        }
        if (candidate) {
          info.serverMessage = candidate;
          break;
        }
      }
    }
  }

  if (!info.serverMessage && typeof status !== 'number') {
    const message = nonEmptyString(record.message);
    if (message) {
      info.serverMessage = message;
    }
  }

  return info;
}

export function errorStatus(error: unknown): number | null {
  return extractErrorInfo(error).status ?? null;
}

export function errorCode(error: unknown): string | null {
  return extractErrorInfo(error).code ?? null;
}

// Wrap an HTTP or unknown failure while preserving the sanitized backend code.
export function toApiRequestError(error: unknown, fallbackMessage: string): Error {
  if (isLocalizedError(error) || error instanceof ApiRequestError) {
    return error;
  }
  const info = extractErrorInfo(error);
  return new ApiRequestError(fallbackMessage, {
    ...(info.status !== undefined && { status: info.status }),
    ...(info.code !== undefined && { code: info.code }),
    ...(info.serverMessage !== undefined && { serverMessage: info.serverMessage }),
  });
}

function matchDynamicError(message: string, activeLang: string): ErrorMatch | null {
  let match = /^Media files must be (\d+) MB or smaller\.?$/.exec(message);
  if (match) {
    return {
      key: 'errors.backend.mediaTooLarge',
      params: { max: localizeNumericText(match[1] ?? '', activeLang) },
    };
  }
  match = /^Attachments must be (\d+(?:\.\d+)?\s*[A-Za-z]+) or smaller\.$/.exec(message);
  if (match) {
    return {
      key: 'errors.client.mediaTooLarge',
      params: { max: localizeNumericText(match[1] ?? '', activeLang) },
    };
  }
  match = /^Missing required fields: ([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)$/.exec(
    message,
  );
  if (match) {
    return {
      key: 'errors.backend.missingFields',
      params: { fields: match[1] ?? '' },
    };
  }
  match = /^Invalid ([A-Za-z_][A-Za-z0-9_.-]{0,39})$/.exec(message);
  if (match) {
    return {
      key: 'errors.backend.invalidField',
      params: { field: match[1] ?? '' },
    };
  }
  return null;
}

function keyForMessage(message: string, activeLang: string): ErrorMatch | null {
  const normalised = message.trim();
  const key = ERROR_MESSAGE_KEYS[normalised];
  if (key) {
    return { key };
  }
  return matchDynamicError(normalised, activeLang);
}

function matchCode(
  code: string,
  activeLang: string,
  messages: string[],
): ErrorMatch | null {
  if (code === 'MEDIA_TOO_LARGE') {
    for (const message of messages) {
      const match = /(\d+)\s*MB/i.exec(message);
      if (match && match[1]) {
        return {
          key: 'errors.backend.mediaTooLarge',
          params: { max: localizeNumericText(match[1], activeLang) },
        };
      }
    }
    return { key: 'errors.client.mediaUploadFailed' };
  }
  const key = BACKEND_ERROR_CODE_KEYS[code];
  return key ? { key } : null;
}

export function extractHttpErrorMessage(error: unknown): string | null {
  const info = extractErrorInfo(error);
  return info.serverMessage ?? null;
}

// Translate an error key only when it resolves to real copy; never echo a
// missing key (which may be raw server text) back to the user.
function translateKnownKey(
  i18n: TranslocoService,
  key: string,
  params: Record<string, unknown>,
  fallbackKey: string,
): string {
  const translated = i18n.translate(key, params);
  if (typeof translated === 'string' && translated.trim() && translated !== key) {
    return translated;
  }
  return i18n.translate(fallbackKey, params);
}

export function translateRawErrorMessage(
  i18n: TranslocoService,
  raw: string | null | undefined,
  fallbackKey: string,
  params: Record<string, unknown> = {},
): string {
  const normalised = raw?.trim();
  if (!normalised) {
    return i18n.translate(fallbackKey, params);
  }
  const activeLang = i18n.getActiveLang();
  if (normalised.startsWith('errors.')) {
    return translateKnownKey(i18n, normalised, params, fallbackKey);
  }
  const match = keyForMessage(normalised, activeLang);
  if (match) {
    return i18n.translate(match.key, { ...params, ...match.params });
  }
  return i18n.translate(fallbackKey, params);
}

function resolveErrorMessage(
  i18n: TranslocoService,
  error: unknown,
  fallbackKey: string,
  params: Record<string, unknown>,
): string {
  const activeLang = i18n.getActiveLang();
  const info = extractErrorInfo(error);
  const messages: string[] = [];
  if (info.serverMessage) {
    messages.push(info.serverMessage);
  }
  if (error instanceof Error) {
    const ownMessage = error.message.trim();
    if (ownMessage && !messages.includes(ownMessage)) {
      messages.push(ownMessage);
    }
  }

  if (info.code) {
    const match = matchCode(info.code, activeLang, messages);
    if (match) {
      return i18n.translate(match.key, { ...params, ...match.params });
    }
  }

  for (const message of messages) {
    if (message.startsWith('errors.')) {
      return translateKnownKey(i18n, message, params, fallbackKey);
    }
    const match = keyForMessage(message, activeLang);
    if (match) {
      return i18n.translate(match.key, { ...params, ...match.params });
    }
  }

  return i18n.translate(fallbackKey, params);
}

export function localizeHttpError(
  i18n: TranslocoService,
  error: unknown,
  fallbackKey: string,
  params: Record<string, unknown> = {},
): LocalizedError {
  if (isLocalizedError(error)) {
    return new LocalizedError(error.message, error.name);
  }
  return new LocalizedError(resolveErrorMessage(i18n, error, fallbackKey, params));
}

export function localizeClientError(
  i18n: TranslocoService,
  key: string,
  params: Record<string, unknown> = {},
): LocalizedError {
  return new LocalizedError(i18n.translate(key, params));
}

export function displayError(
  i18n: TranslocoService,
  error: unknown,
  fallbackKey: string,
  params: Record<string, unknown> = {},
): string {
  if (isLocalizedError(error)) {
    return error.message;
  }
  return resolveErrorMessage(i18n, error, fallbackKey, params);
}
