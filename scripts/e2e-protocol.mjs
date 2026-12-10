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
import { webcrypto } from 'node:crypto';

const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const subtle = webcrypto.subtle;

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const suffix = Math.random().toString(36).slice(2, 8);
const password = 'password123';

const toB64 = (data) =>
  Buffer.from(data instanceof Uint8Array ? data : new Uint8Array(data)).toString('base64');
const fromB64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));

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

  const userA = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `alice_${suffix}`,
      email: `alice_${suffix}@test.dev`,
      password,
      public_key: await publicKeyPem(keysA.publicKey),
    }),
  });
  const userB = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `bob_${suffix}`,
      email: `bob_${suffix}@test.dev`,
      password,
      public_key: await publicKeyPem(keysB.publicKey),
    }),
  });
  const keysC = await generateKeys();
  const userC = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `carol_${suffix}`,
      email: `carol_${suffix}@test.dev`,
      password,
      public_key: await publicKeyPem(keysC.publicKey),
    }),
  });
  check('register two users', !!userA.user?.id && !!userB.user?.id);

  const loginA = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: `alice_${suffix}@test.dev`, password }),
  });
  const loginB = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: `bob_${suffix}`, password }),
  });
  const loginC = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: `carol_${suffix}@test.dev`, password }),
  });
  check('login returns tokens', !!loginA.tokens?.accessToken && !!loginB.tokens?.accessToken);
  check('login by email matches the user', loginA.user?.id === userA.user.id);
  check('login by username matches the user', loginB.user?.id === userB.user.id);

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

  const profile = await api(`/api/users/${userB.user.id}`, {}, loginA.tokens.accessToken);
  check('get user profile endpoint', profile.user?.id === userB.user.id, `status=${profile.user?.status}`);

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
