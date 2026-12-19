/**
 * Protocol-level end-to-end check for the Kryptic stack.
 *
 * Runs against a live backend (dev server or the Docker stack) and exercises
 * the real wire protocol: registration, login, key exchange, socket handshake,
 * encrypted send/receive, sender history decryption, read receipts and profile
 * updates.
 *
 * Usage:
 *   npm run test:e2e                            # http://localhost:3000 (dev backend)
 *   E2E_BASE=http://localhost npm run test:e2e  # Docker stack via nginx
 *
 * Each run creates two throwaway users; it never touches existing accounts.
 */
import { createRequire } from 'node:module';
import { createHmac, webcrypto } from 'node:crypto';

const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const subtle = webcrypto.subtle;

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const suffix = Math.random().toString(36).slice(2, 8);
const password = 'password123';

const toB64 = (data) =>
  Buffer.from(data instanceof Uint8Array ? data : new Uint8Array(data)).toString('base64');
const fromB64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));

// ---------------------------------------------------------------------------
// Minimal RFC 6238 TOTP generator so the script can act like the authenticator
// app. The backend uses `speakeasy`; both must agree on Base32 + SHA-1 + 30s.
// ---------------------------------------------------------------------------
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input) {
  const clean = input.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const output = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error(`Invalid Base32 character: ${char}`);
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function generateTotp(secret, timestamp = Date.now()) {
  const counter = Math.floor(timestamp / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buffer.writeUInt32BE(counter % 0x100000000, 4);

  const hmac = createHmac('sha1', base32Decode(secret)).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

async function api(path, options = {}, token) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`${options.method || 'GET'} ${path} -> ${res.status}: ${text}`);
  }
  return body;
}

async function uploadMedia(token, bytes, type) {
  const res = await fetch(`${BASE}/api/media?type=${type}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream',
      authorization: `Bearer ${token}`,
    },
    body: bytes,
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`POST /api/media -> ${res.status}: ${text}`);
  }
  return body;
}

async function downloadMedia(token, mediaId) {
  const res = await fetch(`${BASE}/api/media/${mediaId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`GET /api/media/${mediaId} -> ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function statusOf(path, token) {
  const res = await fetch(BASE + path, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return res.status;
}

async function aesEncrypt(keyBytes, ivBytes, plain) {
  const key = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
  ]);
  return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, key, plain));
}

async function aesDecrypt(keyBytes, ivBytes, cipher) {
  const key = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM', length: 256 }, false, [
    'decrypt',
  ]);
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, key, cipher));
}

async function generateKeys() {
  return subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );
}

async function publicKeyPem(key) {
  const spki = await subtle.exportKey('spki', key);
  const body = toB64(spki).match(/.{1,64}/g).join('\n');
  return `-----BEGIN PUBLIC KEY-----\n${body}\n-----END PUBLIC KEY-----`;
}

async function privateKeyPem(key) {
  const pkcs8 = await subtle.exportKey('pkcs8', key);
  const body = toB64(pkcs8).match(/.{1,64}/g).join('\n');
  return `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
}

async function importPublic(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  return subtle.importKey('spki', fromB64(body), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, [
    'encrypt',
  ]);
}

async function importPrivate(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  return subtle.importKey('pkcs8', fromB64(body), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, [
    'decrypt',
  ]);
}

/**
 * Encrypt like the browser does: AES-256-GCM content, session key wrapped for
 * the recipient and (optionally) for the sender.
 */
async function encryptFor(recipientPem, plaintext, senderPem) {
  const sessionKey = webcrypto.getRandomValues(new Uint8Array(32));
  const iv = webcrypto.getRandomValues(new Uint8Array(16));
  const aesKey = await subtle.importKey('raw', sessionKey, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
  ]);
  const encrypted = new Uint8Array(
    await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, new TextEncoder().encode(plaintext)),
  );
  const cipherText = encrypted.slice(0, encrypted.length - 16);
  const authTag = encrypted.slice(encrypted.length - 16);
  const recipientKey = await importPublic(recipientPem);
  const wrapped = new Uint8Array(
    await subtle.encrypt({ name: 'RSA-OAEP', hash: 'SHA-256' }, recipientKey, sessionKey),
  );
  let senderKey;
  if (senderPem) {
    const senderPublicKey = await importPublic(senderPem);
    const wrappedForSender = new Uint8Array(
      await subtle.encrypt({ name: 'RSA-OAEP', hash: 'SHA-256' }, senderPublicKey, sessionKey),
    );
    senderKey = toB64(wrappedForSender);
  }
  return {
    content: toB64(cipherText),
    sessionKey: toB64(wrapped),
    ...(senderKey ? { senderKey } : {}),
    iv: toB64(iv),
    authTag: toB64(authTag),
  };
}

async function decryptWith(privatePem, payload) {
  const privateKey = await importPrivate(privatePem);
  const sessionKey = new Uint8Array(
    await subtle.decrypt(
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      privateKey,
      fromB64(payload.session_key),
    ),
  );
  const aesKey = await subtle.importKey('raw', sessionKey, { name: 'AES-GCM', length: 256 }, false, [
    'decrypt',
  ]);
  const combined = new Uint8Array([...fromB64(payload.content), ...fromB64(payload.auth_tag)]);
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(payload.iv) }, aesKey, combined);
  return new TextDecoder().decode(plain);
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, {
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      timeout: 8000,
      reconnection: false,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => reject(new Error(`connect_error: ${error.message}`)));
  });
}

function once(socket, event, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function waitForPresence(socket, userId, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('presence_update', listener);
      reject(new Error('timed out waiting for presence of ' + userId));
    }, timeoutMs);
    const listener = (payload) => {
      if (payload.userId !== userId) return;
      clearTimeout(timer);
      socket.off('presence_update', listener);
      resolve(payload);
    };
    socket.on('presence_update', listener);
  });
}

function emitAck(socket, event, payload, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} ack timed out`)), timeoutMs);
    socket.emit(event, payload, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: !!condition, detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const keysA = await generateKeys();
  const keysB = await generateKeys();
  const keysC = await generateKeys();

  const aliceUsername = `alice_${suffix}`;
  const bobUsername = `bob_${suffix}`;
  const carolUsername = `carol_${suffix}`;

  /**
   * Register + finish mandatory authenticator enrolment. Returns the enrolled
   * user, the session tokens from enrolment and the Base32 secret so the script
   * can later generate valid codes for `loginAccount` (a real user would read
   * them from Google Authenticator).
   */
  async function registerAccount(username, publicKeyValue) {
    const registration = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, public_key: publicKeyValue }),
    });
    if (!registration.user?.id) {
      throw new Error(`registration failed: ${JSON.stringify(registration)}`);
    }
    if (!registration.challengeToken || !registration.two_factor?.secret) {
      throw new Error(`registration did not return 2FA setup: ${JSON.stringify(registration)}`);
    }

    const code = generateTotp(registration.two_factor.secret);
    const session = await api('/api/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify({ challengeToken: registration.challengeToken, code }),
    });

    return { user: registration.user, secret: registration.two_factor.secret, session };
  }

  /** Password step must not issue tokens; the TOTP step completes the login. */
  async function loginAccount(username, secret) {
    const challenge = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (challenge.requires_2fa !== true || !challenge.challengeToken) {
      throw new Error(`expected a 2FA challenge, got: ${JSON.stringify(challenge)}`);
    }

    const code = generateTotp(secret);
    return api('/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeToken: challenge.challengeToken, code }),
    });
  }

  const userA = await registerAccount(aliceUsername, await publicKeyPem(keysA.publicKey));
  const userB = await registerAccount(bobUsername, await publicKeyPem(keysB.publicKey));
  const userC = await registerAccount(carolUsername, await publicKeyPem(keysC.publicKey));
  check(
    'registration enrols 2FA and returns a session',
    !!userA.user?.id &&
      !!userB.user?.id &&
      userA.session?.tokens?.accessToken != null &&
      userA.session?.user?.two_factor_enabled === true,
  );
  check(
    'registration assigns the default avatar',
    userA.user?.avatar_id === 'cipher',
    String(userA.user?.avatar_id),
  );

  const duplicateRejected = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: aliceUsername,
      password,
      public_key: await publicKeyPem(keysA.publicKey),
    }),
  }).then(
    () => false,
    () => true,
  );
  check('duplicate username is rejected', duplicateRejected);

  // Passwords alone must never be enough.
  const passwordOnly = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: aliceUsername, password }),
  });
  check(
    'login requires a TOTP code',
    passwordOnly.requires_2fa === true && !passwordOnly.tokens,
    JSON.stringify(passwordOnly),
  );

  // A guard against the old "code accepted but never checked" bug.
  const wrongCodeRejected = await api('/api/auth/2fa/verify', {
    method: 'POST',
    body: JSON.stringify({
      challengeToken: passwordOnly.challengeToken,
      code: generateTotp(userA.secret) === '000000' ? '111111' : '000000',
    }),
  }).then(
    () => false,
    () => true,
  );
  check('an incorrect TOTP code is rejected', wrongCodeRejected);

  const loginA = await loginAccount(aliceUsername, userA.secret);
  const loginB = await loginAccount(bobUsername, userB.secret);
  const loginC = await loginAccount(carolUsername, userC.secret);
  check('login returns tokens', !!loginA.tokens?.accessToken && !!loginB.tokens?.accessToken);
  check('login resolves the username to the same user', loginA.user?.id === userA.user.id);
  check('username-only accounts have no email field', !('email' in (loginA.user ?? {})));

  // Registration without finishing enrolment should resume setup at login.
  const daveUsername = `dave_${suffix}`;
  const keysD = await generateKeys();
  const abandoned = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: daveUsername,
      password,
      public_key: await publicKeyPem(keysD.publicKey),
    }),
  });
  const resume = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: daveUsername, password }),
  });
  check(
    'an unfinished enrolment resumes at login with QR material',
    resume.requires_2fa_setup === true &&
      typeof resume.two_factor?.qrDataUrl === 'string' &&
      resume.two_factor.qrDataUrl.startsWith('data:image/png;base64,'),
    JSON.stringify({ requires: resume.requires_2fa_setup, hasQr: !!resume.two_factor?.qrDataUrl }),
  );
  check(
    'the resumed setup reuses the secret from registration',
    resume.two_factor?.secret === abandoned.two_factor?.secret,
  );

  const daveCode = generateTotp(resume.two_factor.secret);
  const daveSession = await api('/api/auth/2fa/enable', {
    method: 'POST',
    body: JSON.stringify({ challengeToken: resume.challengeToken, code: daveCode }),
  });
  check('resumed setup can be completed', !!daveSession.tokens?.accessToken);

  // ---------------------------------------------------------------
  // Password recovery with one-time backup codes (dedicated user so the
  // reset does not disturb the sessions used by the message checks).
  // ---------------------------------------------------------------
  const erinUsername = `erin_${suffix}`;
  const keysE = await generateKeys();
  const userE = await registerAccount(erinUsername, await publicKeyPem(keysE.publicKey));
  const enrolmentCodes = userE.session?.recovery_codes ?? [];
  check(
    'enrolment returns ten unique recovery codes',
    enrolmentCodes.length === 10 &&
      new Set(enrolmentCodes).size === 10 &&
      enrolmentCodes.every((code) => /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)),
    JSON.stringify(enrolmentCodes.slice(0, 1)),
  );

  const recoveryStatus = await api('/api/auth/recovery-codes', {}, userE.session.tokens.accessToken);
  check('recovery status starts at ten', recoveryStatus.remaining === 10, JSON.stringify(recoveryStatus));

  const regenerationNeedsPassword = await api(
    '/api/auth/recovery-codes',
    { method: 'POST', body: JSON.stringify({ password: 'wrong-password' }) },
    userE.session.tokens.accessToken,
  ).then(
    () => false,
    () => true,
  );
  check('regenerating codes requires the current password', regenerationNeedsPassword);

  const regenerated = await api(
    '/api/auth/recovery-codes',
    { method: 'POST', body: JSON.stringify({ password }) },
    userE.session.tokens.accessToken,
  );
  const freshCodes = regenerated.recovery_codes ?? [];
  check(
    'regenerating issues a brand-new set',
    freshCodes.length === 10 &&
      freshCodes.every((code) => !enrolmentCodes.includes(code)),
  );

  const invalidRecovery = await api('/api/auth/recover/verify', {
    method: 'POST',
    body: JSON.stringify({ username: erinUsername, recoveryCode: 'AAAA-BBBB-CCCC' }),
  }).then(
    () => false,
    () => true,
  );
  check('an invalid recovery code is rejected', invalidRecovery);

  const wrongUsername = await api('/api/auth/recover/verify', {
    method: 'POST',
    body: JSON.stringify({ username: `nobody_${suffix}`, recoveryCode: freshCodes[0] }),
  }).then(
    () => false,
    () => true,
  );
  check('a recovery code is bound to its username', wrongUsername);

  const verifiedCode = await api('/api/auth/recover/verify', {
    method: 'POST',
    body: JSON.stringify({ username: erinUsername, recoveryCode: freshCodes[0] }),
  });
  check('a valid recovery code returns a reset token', typeof verifiedCode.resetToken === 'string');

  const newPassword = 'newpassword456';
  const resetResult = await api('/api/auth/recover/reset', {
    method: 'POST',
    body: JSON.stringify({ resetToken: verifiedCode.resetToken, newPassword }),
  });
  check('password reset succeeds', resetResult === null);

  const staleTokenStatus = await statusOf('/api/users/me', userE.session.tokens.accessToken);
  check('reset invalidates existing access tokens', staleTokenStatus === 401, `status=${staleTokenStatus}`);

  const oldPasswordRejected = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: erinUsername, password }),
  }).then(
    () => false,
    () => true,
  );
  check('the old password no longer works', oldPasswordRejected);

  const reusedCodeRejected = await api('/api/auth/recover/verify', {
    method: 'POST',
    body: JSON.stringify({ username: erinUsername, recoveryCode: freshCodes[0] }),
  }).then(
    () => false,
    () => true,
  );
  check('a used recovery code cannot be reused', reusedCodeRejected);

  const newPasswordChallenge = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: erinUsername, password: newPassword }),
  });
  const newPasswordSession = await api('/api/auth/2fa/verify', {
    method: 'POST',
    body: JSON.stringify({
      challengeToken: newPasswordChallenge.challengeToken,
      code: generateTotp(userE.secret),
    }),
  });
  check('new password plus the existing authenticator works', !!newPasswordSession.tokens?.accessToken);

  const afterResetStatus = await api(
    '/api/auth/recovery-codes',
    {},
    newPasswordSession.tokens.accessToken,
  );
  check('one recovery code was consumed', afterResetStatus.remaining === 9, JSON.stringify(afterResetStatus));

  const pubA = await api(`/api/users/${userA.user.id}/public-key`, {}, loginA.tokens.accessToken);
  check(
    'getPublicKey endpoint',
    typeof (pubA.publicKey ?? pubA.public_key) === 'string' &&
      (pubA.publicKey ?? pubA.public_key).includes('BEGIN PUBLIC KEY'),
  );

  const search = await api(
    `/api/users/search?username=bob_${suffix}`,
    {},
    loginA.tokens.accessToken,
  );
  check('user search endpoint', search.user?.id === userB.user.id);
  check('user search returns the avatar id', search.user?.avatar_id === 'cipher');

  const profile = await api(`/api/users/${userB.user.id}`, {}, loginA.tokens.accessToken);
  check('get user profile endpoint', profile.user?.id === userB.user.id, `status=${profile.user?.status}`);
  check(
    'public profile exposes only safe fields',
    !!profile.user &&
      !('email' in profile.user) &&
      !('password' in profile.user) &&
      !('two_factor_secret' in profile.user) &&
      !('token_version' in profile.user) &&
      !('last_seen_at' in profile.user) &&
      !('avatar_url' in profile.user) &&
      typeof profile.user.avatar_id === 'string' &&
      typeof profile.user.created_at === 'string',
    JSON.stringify(Object.keys(profile.user ?? {})),
  );

  const avatarUpdate = await api(
    '/api/users/me',
    { method: 'PUT', body: JSON.stringify({ avatar_id: 'vault' }) },
    loginB.tokens.accessToken,
  );
  check('avatar update persists the chosen id', avatarUpdate.user?.avatar_id === 'vault');

  const profileAfterAvatar = await api(
    `/api/users/${userB.user.id}`,
    {},
    loginA.tokens.accessToken,
  );
  check(
    'the chosen avatar is visible on the public profile',
    profileAfterAvatar.user?.avatar_id === 'vault',
  );

  let invalidAvatarRejected = false;
  try {
    await api(
      '/api/users/me',
      { method: 'PUT', body: JSON.stringify({ avatar_id: 'not-a-real-avatar' }) },
      loginB.tokens.accessToken,
    );
  } catch (error) {
    invalidAvatarRejected = /-> 400:/.test(error.message);
  }
  check('invalid avatar ids are rejected', invalidAvatarRejected);

  const clearedAvatar = await api(
    '/api/users/me',
    { method: 'PUT', body: JSON.stringify({ avatar_id: null }) },
    loginB.tokens.accessToken,
  );
  check('avatar can be cleared to no avatar', clearedAvatar.user?.avatar_id === null);

  const profileWithoutAvatar = await api(
    `/api/users/${userB.user.id}`,
    {},
    loginA.tokens.accessToken,
  );
  check(
    'the cleared avatar is visible on the public profile',
    profileWithoutAvatar.user?.avatar_id === null,
  );

  let socketA;
  try {
    socketA = await connect(loginA.tokens.accessToken);
    check('socket connects with path option (no invalid namespace)', socketA.connected);
  } catch (error) {
    check('socket connects with path option (no invalid namespace)', false, error.message);
    throw error;
  }

  const presencePromise = waitForPresence(socketA, userB.user.id, 8000).catch(() => null);
  const socketB = await connect(loginB.tokens.accessToken);
  check('second socket connects', socketB.connected);

  const presence = await presencePromise;
  check(
    'presence_update broadcast on connect',
    presence?.userId === userB.user.id && presence?.status === 'online',
    JSON.stringify(presence),
  );

  const statusAfter = await api(`/api/users/${userB.user.id}`, {}, loginA.tokens.accessToken);
  check('DB status updated to online', statusAfter.user?.status === 'online', `status=${statusAfter.user?.status}`);

  socketA.emit('join_conversation', userB.user.id);
  socketB.emit('join_conversation', userA.user.id);

  const newMessagePromise = once(socketB, 'new_message');
  const receivedByBPromise = once(socketB, 'message_received');
  const receivedByAPromise = once(socketA, 'message_received');

  const plaintext = `hello from alice ${suffix}`;
  const payload = await encryptFor(
    await publicKeyPem(keysB.publicKey),
    plaintext,
    await publicKeyPem(keysA.publicKey),
  );
  const ack = await emitAck(socketA, 'send_message', { receiverId: userB.user.id, ...payload });
  check('send_message ack ok', ack?.ok === true, JSON.stringify(ack));

  const newMessage = await newMessagePromise;
  check('recipient receives new_message', newMessage?.message?.id === ack.messageId);
  const receivedB = await receivedByBPromise;
  check('recipient receives message_received', receivedB?.message?.id === ack.messageId);
  const receivedA = await receivedByAPromise;
  check('sender receives message_received echo', receivedA?.message?.id === ack.messageId);

  const decrypted = await decryptWith(await privateKeyPem(keysB.privateKey), receivedB.message);
  check('recipient decrypts message', decrypted === plaintext, decrypted);

  const conversations = await api('/api/messages/conversations', {}, loginA.tokens.accessToken);
  check(
    'conversations endpoint returns latest per counterpart',
    conversations.messages?.length === 1 && conversations.messages[0].id === ack.messageId,
  );

  const history = await api(`/api/messages/${userB.user.id}`, {}, loginA.tokens.accessToken);
  check('message history contains sent message', history.messages?.some((m) => m.id === ack.messageId));

  const ownCopy = history.messages.find((m) => m.id === ack.messageId);
  check('sent message stores a sender-wrapped key', !!ownCopy?.sender_key);
  const ownDecrypted = ownCopy
    ? await decryptWith(await privateKeyPem(keysA.privateKey), {
        ...ownCopy,
        session_key: ownCopy.sender_key,
      })
    : '';
  check('sender decrypts own history message', ownDecrypted === plaintext, ownDecrypted);

  const readReceiptPromise = once(socketA, 'message_read');
  const ackRead = await emitAck(socketB, 'mark_read', { messageId: ack.messageId });
  check('mark_read ack ok', ackRead?.ok === true, JSON.stringify(ackRead));
  const readReceipt = await readReceiptPromise;
  check(
    'sender receives live read receipt',
    readReceipt?.messageId === ack.messageId && readReceipt?.readerId === userB.user.id,
    JSON.stringify(readReceipt),
  );

  // ---------------------------------------------------------------
  // Encrypted media: encrypt locally, upload ciphertext, attach to a
  // message, then download and decrypt as the recipient.
  // ---------------------------------------------------------------
  const senderPem = await publicKeyPem(keysA.publicKey);
  const recipientPem = await publicKeyPem(keysB.publicKey);

  const mediaBytes = webcrypto.getRandomValues(new Uint8Array(4096));
  const mediaKey = webcrypto.getRandomValues(new Uint8Array(32));
  const mediaIv = webcrypto.getRandomValues(new Uint8Array(16));
  const cipherMedia = await aesEncrypt(mediaKey, mediaIv, mediaBytes);
  const uploaded = await uploadMedia(loginA.tokens.accessToken, cipherMedia, 'image');
  check(
    'media upload returns an id',
    typeof uploaded?.id === 'string' && uploaded?.type === 'image',
    JSON.stringify(uploaded),
  );

  const mediaMetadata = {
    id: uploaded.id,
    type: 'image',
    mime: 'image/png',
    name: 'secret.png',
    size: mediaBytes.length,
    key: toB64(mediaKey),
    iv: toB64(mediaIv),
  };
  const envelope = JSON.stringify({ v: 2, text: 'look at this', media: mediaMetadata });
  const mediaPayload = await encryptFor(recipientPem, envelope, senderPem);

  const mediaEventPromise = once(socketB, 'new_message');
  const mediaAck = await emitAck(socketA, 'send_message', {
    receiverId: userB.user.id,
    ...mediaPayload,
    mediaId: uploaded.id,
    mediaType: 'image',
  });
  check('media message send ack ok', mediaAck?.ok === true, JSON.stringify(mediaAck));

  const mediaEvent = await mediaEventPromise;
  const mediaMessage = mediaEvent?.message;
  check(
    'recipient receives media message fields',
    mediaMessage?.media_id === uploaded.id &&
      mediaMessage?.media_type === 'image' &&
      typeof mediaMessage?.media_path === 'string' &&
      mediaMessage.media_path.includes('media/'),
    JSON.stringify({
      media_id: mediaMessage?.media_id,
      media_type: mediaMessage?.media_type,
      media_path: mediaMessage?.media_path,
    }),
  );

  const mediaPlain = await decryptWith(await privateKeyPem(keysB.privateKey), mediaMessage);
  const mediaEnvelope = JSON.parse(mediaPlain);
  check(
    'recipient decrypts media envelope',
    mediaEnvelope.media?.id === uploaded.id && mediaEnvelope.media?.key === mediaMetadata.key,
  );

  const downloaded = await downloadMedia(loginB.tokens.accessToken, uploaded.id);
  const decryptedBytes = await aesDecrypt(mediaKey, mediaIv, downloaded);
  check(
    'recipient downloads and decrypts the file',
    Buffer.compare(Buffer.from(decryptedBytes), Buffer.from(mediaBytes)) === 0,
  );

  const ownDownload = await downloadMedia(loginA.tokens.accessToken, uploaded.id);
  check('sender can download their own media', ownDownload.length === cipherMedia.length);

  const unauthorizedStatus = await statusOf(`/api/media/${uploaded.id}`, loginC.tokens.accessToken);
  check(
    'unrelated user cannot download media',
    unauthorizedStatus === 404,
    `status=${unauthorizedStatus}`,
  );

  const publicStatus = await statusOf(`/uploads/${mediaMessage.media_path}`, null);
  check('encrypted media is not publicly served', publicStatus === 404, `status=${publicStatus}`);

  // Generic safe files use the same encrypted upload flow with type=file.
  const genericUpload = await uploadMedia(
    loginA.tokens.accessToken,
    cipherMedia,
    'file',
  );
  check(
    'generic file upload returns file type',
    typeof genericUpload?.id === 'string' && genericUpload?.type === 'file',
    JSON.stringify(genericUpload),
  );
  const genericEnvelope = JSON.stringify({
    v: 2,
    text: 'report attached',
    media: {
      ...mediaMetadata,
      id: genericUpload.id,
      type: 'file',
      mime: 'application/pdf',
      name: 'report.pdf',
    },
  });
  const genericPayload = await encryptFor(recipientPem, genericEnvelope, senderPem);
  const genericEventPromise = once(socketB, 'new_message');
  const genericAck = await emitAck(socketA, 'send_message', {
    receiverId: userB.user.id,
    ...genericPayload,
    mediaId: genericUpload.id,
    mediaType: 'file',
  });
  const genericEvent = await genericEventPromise;
  check(
    'generic file message is accepted with media_type file',
    genericAck?.ok === true &&
      genericEvent?.message?.media_type === 'file' &&
      genericEvent?.message?.media_id === genericUpload.id,
    JSON.stringify({ ack: genericAck, type: genericEvent?.message?.media_type }),
  );
  const genericDownload = await downloadMedia(
    loginB.tokens.accessToken,
    genericUpload.id,
  );
  check(
    'recipient downloads encrypted generic file bytes',
    genericDownload.length === cipherMedia.length,
  );

  // ---------------------------------------------------------------
  // Resend requests: the recipient replaced their key pair and can no
  // longer read old messages, so they ask the sender to resend them
  // encrypted for the recipient's current public key.
  // ---------------------------------------------------------------
  const keysBNew = await generateKeys();
  const bobNewPublicPem = await publicKeyPem(keysBNew.publicKey);
  const bobKeyUpdate = await api(
    '/api/users/me',
    { method: 'PUT', body: JSON.stringify({ public_key: bobNewPublicPem }) },
    loginB.tokens.accessToken,
  );
  check(
    'recipient can publish a replacement public key',
    bobKeyUpdate.user?.public_key === bobNewPublicPem,
  );

  const newKeyReadsOld = await decryptWith(
    await privateKeyPem(keysBNew.privateKey),
    receivedB.message,
  ).then(
    () => true,
    () => false,
  );
  check('old message is unreadable with the replacement key', !newKeyReadsOld);

  const carolResendStatus = await fetch(
    `${BASE}/api/messages/${ack.messageId}/resend-request`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${loginC.tokens.accessToken}` },
    },
  ).then((res) => res.status);
  check(
    'only the recipient can request a resend',
    carolResendStatus === 403,
    `status=${carolResendStatus}`,
  );

  const aliceResendStatus = await fetch(
    `${BASE}/api/messages/${ack.messageId}/resend-request`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${loginA.tokens.accessToken}` },
    },
  ).then((res) => res.status);
  check(
    'the sender cannot ask for a resend of their own message',
    aliceResendStatus === 403,
    `status=${aliceResendStatus}`,
  );

  const requestedOnA = once(socketA, 'resend_requested');
  const resendRequest = (
    await api(
      `/api/messages/${ack.messageId}/resend-request`,
      { method: 'POST' },
      loginB.tokens.accessToken,
    )
  ).request;
  check(
    'recipient can ask the sender to resend an unreadable message',
    resendRequest?.status === 'pending' &&
      resendRequest?.message_id === ack.messageId &&
      resendRequest?.sender_id === userA.user.id &&
      resendRequest?.requester_id === userB.user.id &&
      resendRequest?.requester_username === bobUsername,
    JSON.stringify({ status: resendRequest?.status, requester: resendRequest?.requester_username }),
  );
  const requestedEvent = await requestedOnA;
  check(
    'sender receives live resend_requested with the source message',
    requestedEvent?.request?.id === resendRequest.id &&
      requestedEvent?.request?.message?.id === ack.messageId,
  );

  const senderPending = await api(
    '/api/messages/resend-requests',
    {},
    loginA.tokens.accessToken,
  );
  const pendingEntry = senderPending.requests?.find((r) => r.id === resendRequest.id);
  check(
    'sender pending list includes the request and source message',
    pendingEntry?.message?.id === ack.messageId && !!pendingEntry?.message?.sender_key,
  );
  check(
    'sender pending list does not expose the request to other users',
    (await api('/api/messages/resend-requests', {}, loginC.tokens.accessToken)).requests
      ?.length === 0,
  );

  const recipientRequested = await api(
    '/api/messages/resend-requests/requested',
    {},
    loginB.tokens.accessToken,
  );
  check(
    'recipient requested list shows the pending request',
    recipientRequested.requests?.some(
      (r) => r.id === resendRequest.id && r.status === 'pending',
    ),
  );

  const ownPlain = await decryptWith(await privateKeyPem(keysA.privateKey), {
    ...pendingEntry.message,
    session_key: pendingEntry.message.sender_key,
  });
  check('sender can recover their own copy for the request', ownPlain === plaintext, ownPlain);

  const resentEncrypted = await encryptFor(
    bobNewPublicPem,
    ownPlain,
    await publicKeyPem(keysA.publicKey),
  );
  const resentOnB = once(socketB, 'new_message');
  const resolvedOnA = once(socketA, 'resend_request_resolved');
  const resolvedOnB = once(socketB, 'resend_request_resolved');
  const resentAck = await emitAck(socketA, 'send_message', {
    receiverId: userB.user.id,
    ...resentEncrypted,
    resentFromMessageId: ack.messageId,
  });
  check(
    'resent message send ack ok',
    resentAck?.ok === true && resentAck.messageId !== ack.messageId,
    JSON.stringify(resentAck),
  );

  const resentEvent = await resentOnB;
  check(
    'recipient receives the resent message tagged with the source id',
    resentEvent?.message?.id === resentAck.messageId &&
      resentEvent?.message?.resent_from_message_id === ack.messageId,
  );
  const resentPlain = await decryptWith(
    await privateKeyPem(keysBNew.privateKey),
    resentEvent.message,
  );
  check(
    'recipient decrypts the resent message with the replacement key',
    resentPlain === plaintext,
    resentPlain,
  );

  const resolvedForA = await resolvedOnA;
  const resolvedForB = await resolvedOnB;
  check(
    'both parties receive live resend_request_resolved with sent state',
    resolvedForA?.request?.id === resendRequest.id &&
      resolvedForA?.request?.status === 'sent' &&
      resolvedForB?.request?.id === resendRequest.id &&
      resolvedForB?.request?.status === 'sent',
  );

  const senderPendingAfter = await api(
    '/api/messages/resend-requests',
    {},
    loginA.tokens.accessToken,
  );
  check(
    'fulfilled request leaves the sender pending list',
    senderPendingAfter.requests?.length === 0,
  );
  const requestedAfter = await api(
    '/api/messages/resend-requests/requested',
    {},
    loginB.tokens.accessToken,
  );
  check(
    'recipient sees the fulfilled request as sent',
    requestedAfter.requests?.find((r) => r.message_id === ack.messageId)?.status === 'sent',
  );

  // Dismiss a media resend request, ask again, then resend reusing the
  // existing uploaded file by its mediaId/mediaType.
  const mediaRequestOnA = once(socketA, 'resend_requested');
  const mediaRequest = (
    await api(
      `/api/messages/${mediaAck.messageId}/resend-request`,
      { method: 'POST' },
      loginB.tokens.accessToken,
    )
  ).request;
  const mediaRequestedEvent = await mediaRequestOnA;
  check(
    'recipient can request a resend for a media message',
    mediaRequest?.status === 'pending' &&
      mediaRequestedEvent?.request?.message?.id === mediaAck.messageId &&
      mediaRequestedEvent?.request?.message?.media_id === uploaded.id,
  );

  const dismissedOnB = once(socketB, 'resend_request_resolved');
  const dismissedOnA = once(socketA, 'resend_request_resolved');
  const dismissResponse = await api(
    `/api/messages/resend-requests/${mediaRequest.id}/dismiss`,
    { method: 'POST' },
    loginA.tokens.accessToken,
  );
  check(
    'sender can dismiss a pending resend request',
    dismissResponse.request?.status === 'dismissed',
  );
  const dismissedEventB = await dismissedOnB;
  const dismissedEventA = await dismissedOnA;
  check(
    'both parties receive live resend_request_resolved with dismissed state',
    dismissedEventB?.request?.id === mediaRequest.id &&
      dismissedEventB?.request?.status === 'dismissed' &&
      dismissedEventA?.request?.id === mediaRequest.id,
  );
  const pendingAfterDismiss = await api(
    '/api/messages/resend-requests',
    {},
    loginA.tokens.accessToken,
  );
  check(
    'dismissed request leaves the sender pending list',
    pendingAfterDismiss.requests?.length === 0,
  );

  const reRequestedOnA = once(socketA, 'resend_requested');
  const reopened = (
    await api(
      `/api/messages/${mediaAck.messageId}/resend-request`,
      { method: 'POST' },
      loginB.tokens.accessToken,
    )
  ).request;
  await reRequestedOnA;
  check(
    'recipient can ask again after a dismissal and the same request reopens',
    reopened?.id === mediaRequest.id && reopened?.status === 'pending',
  );

  const mediaOwnPlain = await decryptWith(await privateKeyPem(keysA.privateKey), {
    ...reopened.message,
    session_key: reopened.message.sender_key,
  });
  const recoveredEnvelope = JSON.parse(mediaOwnPlain);
  check(
    'sender can recover the original media envelope from their own copy',
    mediaOwnPlain === envelope && recoveredEnvelope.media?.id === uploaded.id,
  );

  const resentMediaEncrypted = await encryptFor(
    bobNewPublicPem,
    mediaOwnPlain,
    await publicKeyPem(keysA.publicKey),
  );
  const resentMediaOnB = once(socketB, 'new_message');
  const mediaResolvedOnA = once(socketA, 'resend_request_resolved');
  const mediaResolvedOnB = once(socketB, 'resend_request_resolved');
  const resentMediaAck = await emitAck(socketA, 'send_message', {
    receiverId: userB.user.id,
    ...resentMediaEncrypted,
    resentFromMessageId: mediaAck.messageId,
    mediaId: recoveredEnvelope.media.id,
    mediaType: recoveredEnvelope.media.type,
  });
  check(
    'resent media message send ack ok',
    resentMediaAck?.ok === true && resentMediaAck.messageId !== mediaAck.messageId,
    JSON.stringify(resentMediaAck),
  );
  const resentMediaEvent = await resentMediaOnB;
  check(
    'resent media message reuses the uploaded file id and type',
    resentMediaEvent?.message?.id === resentMediaAck.messageId &&
      resentMediaEvent?.message?.resent_from_message_id === mediaAck.messageId &&
      resentMediaEvent?.message?.media_id === uploaded.id &&
      resentMediaEvent?.message?.media_type === 'image' &&
      resentMediaEvent?.message?.media_path === mediaMessage?.media_path,
  );
  const resentMediaPlain = await decryptWith(
    await privateKeyPem(keysBNew.privateKey),
    resentMediaEvent.message,
  );
  check(
    'recipient decrypts the resent media envelope with the replacement key',
    resentMediaPlain === envelope && JSON.parse(resentMediaPlain).media?.id === uploaded.id,
  );
  const resentDownload = await downloadMedia(loginB.tokens.accessToken, uploaded.id);
  check(
    'recipient can still download and decrypt the reused media file',
    Buffer.compare(
      Buffer.from(await aesDecrypt(mediaKey, mediaIv, resentDownload)),
      Buffer.from(mediaBytes),
    ) === 0,
  );
  const mediaResolvedA = await mediaResolvedOnA;
  const mediaResolvedB = await mediaResolvedOnB;
  check(
    'resent media fulfils the reopened request for both parties',
    mediaResolvedA?.request?.id === mediaRequest.id &&
      mediaResolvedA?.request?.status === 'sent' &&
      mediaResolvedB?.request?.id === mediaRequest.id &&
      mediaResolvedB?.request?.status === 'sent',
  );

  const updated = await api(
    '/api/users/me',
    { method: 'PUT', body: JSON.stringify({ username: `alice_${suffix}_x` }) },
    loginA.tokens.accessToken,
  );
  check('profile update endpoint', updated.user?.username === `alice_${suffix}_x`, updated.user?.username);

  const logoutSockets = await Promise.all(
    [socketA, socketB].map(
      (s) =>
        new Promise((r) => {
          s.once('disconnect', r);
          s.disconnect();
        }),
    ),
  );
  check('both sockets disconnect cleanly', logoutSockets.length === 2);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILED:', failed.map((f) => f.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('E2E ERROR:', error);
  process.exitCode = 1;
});
