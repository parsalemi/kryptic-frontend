import { TranslocoService } from '@jsverse/transloco';
import { localizeNumericText } from './digits';

/**
 * Error thrown with an already localized message. Callers can simply display
 * `error.message` without translating it a second time.
 */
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

/**
 * Map backend / client English messages to locale keys.
 *
 * The backend is intentionally unchanged and keeps returning English messages.
 * The frontend recognizes them here and renders the translated equivalent.
 */
export const ERROR_MESSAGE_KEYS: Readonly<Record<string, string>> = {
  // ---------- generic / auth middleware ----------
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

  // ---------- auth ----------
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

  // ---------- validation / messages ----------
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

  // ---------- admin ----------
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

  // ---------- media ----------
  'Query parameter "type" must be image, video, audio or file.':
    'errors.backend.mediaTypeQueryInvalid',
  'Send the encrypted file as an application/octet-stream body.':
    'errors.backend.mediaBodyInvalid',
  'Media ID required': 'errors.backend.mediaIdRequired',
  'Media not found': 'errors.backend.mediaNotFound',

  // ---------- frontend services / pages ----------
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

interface ErrorMatch {
  key: string;
  params?: Record<string, string>;
}

function matchDynamicError(message: string, activeLang: string): ErrorMatch | null {
  let match = /^Media files must be (\d+) MB or smaller\.$/.exec(message);
  if (match) {
    return {
      key: 'errors.backend.mediaTooLarge',
      params: { max: localizeNumericText(match[1], activeLang) },
    };
  }
  match = /^Attachments must be (.+) or smaller\.$/.exec(message);
  if (match) {
    return {
      key: 'errors.client.mediaTooLarge',
      params: { max: localizeNumericText(match[1], activeLang) },
    };
  }
  match = /^Missing required fields: (.+)$/.exec(message);
  if (match) {
    return {
      key: 'errors.backend.missingFields',
      params: { fields: match[1] },
    };
  }
  match = /^Invalid (.+)$/.exec(message);
  if (match) {
    return {
      key: 'errors.backend.invalidField',
      params: { field: match[1] },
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

/** Pull a raw API body message out of an HttpErrorResponse-like object. */
export function extractHttpErrorMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const body = (error as { error?: unknown }).error;
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (trimmed && !trimmed.startsWith('<')) {
      return trimmed;
    }
  }
  if (body && typeof body === 'object') {
    const record = body as {
      message?: unknown;
      error?: unknown;
      errors?: unknown;
    };
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message.trim();
    }
    if (typeof record.error === 'string' && record.error.trim()) {
      return record.error.trim();
    }
    if (Array.isArray(record.errors)) {
      for (const item of record.errors) {
        if (typeof item === 'string' && item.trim()) {
          return item.trim();
        }
        if (item && typeof item === 'object') {
          const msg = (item as { msg?: unknown; message?: unknown }).msg ??
            (item as { msg?: unknown; message?: unknown }).message;
          if (typeof msg === 'string' && msg.trim()) {
            return msg.trim();
          }
        }
      }
    }
  }
  const status = (error as { status?: unknown }).status;
  if (status === 0) {
    return null;
  }
  return null;
}

export function translateRawErrorMessage(
  i18n: TranslocoService,
  raw: string | null | undefined,
  fallbackKey: string,
  params: Record<string, unknown> = {},
): string {
  if (!raw || !raw.trim()) {
    return i18n.translate(fallbackKey, params);
  }
  const activeLang = i18n.getActiveLang();
  if (raw.startsWith('errors.')) {
    return i18n.translate(raw, params);
  }
  const match = keyForMessage(raw, activeLang);
  if (match) {
    return i18n.translate(match.key, { ...params, ...match.params });
  }
  // Never leak an unknown English server message into the Farsi UI.
  return activeLang === 'en' ? raw : i18n.translate(fallbackKey, params);
}

/** Translate an HttpErrorResponse into a ready-to-display LocalizedError. */
export function localizeHttpError(
  i18n: TranslocoService,
  error: unknown,
  fallbackKey: string,
  params: Record<string, unknown> = {},
): LocalizedError {
  if (isLocalizedError(error)) {
    return new LocalizedError(error.message, error.name);
  }
  const raw = extractHttpErrorMessage(error);
  if (raw) {
    return new LocalizedError(translateRawErrorMessage(i18n, raw, fallbackKey, params));
  }
  const message = error instanceof Error ? error.message.trim() : '';
  if (message) {
    return new LocalizedError(translateRawErrorMessage(i18n, message, fallbackKey, params));
  }
  return new LocalizedError(i18n.translate(fallbackKey, params));
}

/** Create an error whose message is translated from a locale key. */
export function localizeClientError(
  i18n: TranslocoService,
  key: string,
  params: Record<string, unknown> = {},
): LocalizedError {
  return new LocalizedError(i18n.translate(key, params));
}

/** Best-effort display text for any caught error. */
export function displayError(
  i18n: TranslocoService,
  error: unknown,
  fallbackKey: string,
  params: Record<string, unknown> = {},
): string {
  if (isLocalizedError(error)) {
    return error.message;
  }
  if (error instanceof Error) {
    return translateRawErrorMessage(i18n, error.message, fallbackKey, params);
  }
  return i18n.translate(fallbackKey, params);
}
