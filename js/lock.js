// Locking an account on this device (what "Sign out" does now).
//
// Signing out no longer throws the account away. Everything the account keeps on this device
// (profile, sync key, device list, likes, order details, the codes of collected posters) is sealed
// into a vault with a random 256-bit key K, and the readable copies are removed. K itself is stored
// only in wrapped form:
//   - wrapped with the collector's password (PBKDF2-SHA256, 310 000 rounds → AES-GCM)
//   - wrapped with face recognition: a passkey on this device (WebAuthn, Face ID / face unlock /
//     fingerprint, user verification required). Where the browser supports the passkey PRF extension
//     the wrapping key comes from the passkey itself, so the vault can only be opened by the face
//     check. Where it doesn't, the wrapping key is a non-extractable key kept in this browser and the
//     face check is what releases it.
// The main device (the one that created the account) must set up face recognition before it can
// lock, so a forgotten password never loses the account. Linked devices can also ask the main
// device to approve them instead (see account.js: requestApproval / answerApproval).
import { db } from './db.js';

const VAULT = 'ex-locked';
const PBKDF2_ROUNDS = 310000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u8 => { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64url = u8 => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = s => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

// ---------------------------------------------------------------- vault record (localStorage)
const readVault = () => { try { return JSON.parse(localStorage.getItem(VAULT) || 'null'); } catch { return null; } };
const writeVault = v => { try { v ? localStorage.setItem(VAULT, JSON.stringify(v)) : localStorage.removeItem(VAULT); } catch {} };
export const hasVault = () => !!readVault();
/** What the lock screen may show without opening the vault. */
export function vaultInfo() {
  const v = readVault(); if (!v) return null;
  return { name: v.name, picture: v.picture, main: !!v.main, face: !!v.face, topicId: v.topicId, lockedAt: v.lockedAt };
}
/** Forget the locked account on this device (the account stays on the user's other devices). */
export async function discardVault() { writeVault(null); await db.del('kv', 'lock-pw'); await db.del('kv', 'lock-face'); }

// ---------------------------------------------------------------- AES helpers
async function aesKey(raw, usages = ['encrypt', 'decrypt']) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, usages); }
async function sealBytes(key, bytes) { const iv = rand(12); return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)) }; }
async function openBytes(key, box) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct))); }

// ---------------------------------------------------------------- password
async function passwordKey(password, salt, rounds = PBKDF2_ROUNDS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Has this device got a password ready for the next lock? */
export async function passwordSet() { return !!(await db.get('kv', 'lock-pw'))?.key; }
/** Set (or replace) the password used the next time this device locks. */
export async function setPassword(password) {
  if (String(password).length < 6) throw new Error('Use at least 6 characters.');
  const salt = rand(16);
  await db.put('kv', 'lock-pw', { salt: b64(salt), rounds: PBKDF2_ROUNDS, key: await passwordKey(password, salt) });
}
export async function clearPassword() { await db.del('kv', 'lock-pw'); }

// ---------------------------------------------------------------- face recognition (WebAuthn passkey)
export async function faceAvailable() {
  try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
}
export async function faceSet() { return !!(await db.get('kv', 'lock-face'))?.credId; }
/** A friendly name for the face/biometric check on this device. */
export function faceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'Face ID';
  if (/Mac/.test(ua)) return 'Touch ID';
  if (/Android/.test(ua)) return 'face unlock';
  if (/Windows/.test(ua)) return 'Windows Hello';
  return 'face recognition';
}
const PRF_SALT = enc.encode('exhibit-lock-prf-v1');
const userVerified = authData => !!(new Uint8Array(authData)[32] & 0x04);   // flags byte, UV bit

async function prfKey(prfOutput) {
  const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('exhibit-lock'), info: enc.encode('vault-key') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Register face recognition on this device. Throws if the user cancels or the device can't. */
export async function setupFace({ name = 'EXHIBIT collector' } = {}) {
  if (!(await faceAvailable())) throw Object.assign(new Error(`This device can't use ${faceLabel()} here.`), { code: 'unavailable' });
  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey: {
      challenge: rand(32),
      rp: { name: 'EXHIBIT' },
      user: { id: rand(16), name: `${name} · EXHIBIT`, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 120000, attestation: 'none',
      extensions: { prf: { eval: { first: PRF_SALT } } },
    } });
  } catch (e) { throw Object.assign(new Error(e?.name === 'NotAllowedError' ? `${faceLabel()} was cancelled.` : `${faceLabel()} couldn't be set up.`), { code: e?.name || 'failed' }); }
  if (!cred) throw new Error(`${faceLabel()} couldn't be set up.`);
  const credId = b64url(cred.rawId);
  // PRF: some authenticators return the value at creation, others only on the first sign-in
  let out = cred.getClientExtensionResults?.()?.prf;
  let prfOut = out?.results?.first || null;
  if (!prfOut && out?.enabled) { try { prfOut = (await assertFace(credId)).prf; } catch {} }
  const key = prfOut ? await prfKey(prfOut) : await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await db.put('kv', 'lock-face', { credId, prf: !!prfOut, key, createdAt: Date.now() });
  return { prf: !!prfOut };
}

/** Ask for the face check. Resolves { prf } (the PRF output, if any) once the user is verified. */
export async function assertFace(credId) {
  if (!credId) credId = (await db.get('kv', 'lock-face'))?.credId || readVault()?.face?.credId;
  if (!credId) throw new Error('Face recognition isn\'t set up on this device.');
  let a;
  try {
    a = await navigator.credentials.get({ publicKey: {
      challenge: rand(32), timeout: 120000, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: unb64url(credId), transports: ['internal'] }],
      extensions: { prf: { eval: { first: PRF_SALT } } },
    } });
  } catch (e) { throw new Error(e?.name === 'NotAllowedError' ? `${faceLabel()} was cancelled or didn't match.` : `${faceLabel()} didn't work.`); }
  if (!a || !userVerified(a.response.authenticatorData)) throw new Error(`${faceLabel()} didn't confirm it was you.`);
  return { prf: a.getClientExtensionResults?.()?.prf?.results?.first || null };
}

// ---------------------------------------------------------------- lock / unlock
/**
 * Seal `state` (the account's data on this device) into the vault.
 * meta: { name, picture, main, topicId }. Needs a password already set (setPassword).
 */
export async function lock(state, meta) {
  const pw = await db.get('kv', 'lock-pw');
  if (!pw?.key) throw new Error('Set a password first.');
  const K = rand(32);
  const data = await sealBytes(await aesKey(K), enc.encode(JSON.stringify(state)));
  const v = { v: 1, ...meta, lockedAt: Date.now(), data, pw: { salt: pw.salt, rounds: pw.rounds, ...(await sealBytes(pw.key, K)) }, face: null };
  const face = await db.get('kv', 'lock-face');
  // PRF passkeys keep no usable key while locked, so after a password unlock the face check is
  // asked for again here to rebuild it (one extra Face ID prompt while signing out)
  if (face?.credId && face.prf && !face.key) {
    const { prf } = await assertFace(face.credId);
    if (prf) face.key = await prfKey(prf);
  }
  if (face?.key) {
    v.face = { credId: face.credId, prf: face.prf, ...(await sealBytes(face.key, K)) };
    // with PRF the passkey can rebuild its key, so don't keep a usable copy while locked
    if (face.prf) await db.put('kv', 'lock-face', { ...face, key: null });
  }
  await db.put('kv', 'lock-pw', { salt: pw.salt, rounds: pw.rounds, key: null });   // the password is needed to open it again
  writeVault(v);
  K.fill(0);
}

async function openWithK(K) {
  const v = readVault();
  const state = JSON.parse(dec.decode(await openBytes(await aesKey(K), v.data)));
  return state;
}

/** Open the vault with the password. Returns the sealed state (the vault stays until finish()). */
export async function unlockWithPassword(password) {
  const v = readVault(); if (!v) throw new Error('Nothing is locked on this device.');
  const key = await passwordKey(password, unb64(v.pw.salt), v.pw.rounds || PBKDF2_ROUNDS);
  let K;
  try { K = await openBytes(key, v.pw); } catch { throw new Error('That password isn\'t right.'); }
  const state = await openWithK(K);
  await db.put('kv', 'lock-pw', { salt: v.pw.salt, rounds: v.pw.rounds, key });   // ready for the next lock
  return state;
}

/** Open the vault with face recognition (the "forgot password" route). */
export async function unlockWithFace() {
  const v = readVault(); if (!v?.face) throw new Error('Face recognition isn\'t set up on this device.');
  const { prf } = await assertFace(v.face.credId);
  const stored = await db.get('kv', 'lock-face');
  let key = null;
  if (v.face.prf) { if (!prf) throw new Error(`${faceLabel()} didn't return its key. Try again.`); key = await prfKey(prf); }
  else key = stored?.key;
  if (!key) throw new Error('Face recognition data for this vault is missing on this device.');
  let K;
  try { K = await openBytes(key, v.face); } catch { throw new Error(`${faceLabel()} couldn't open the vault.`); }
  const state = await openWithK(K);
  await db.put('kv', 'lock-face', { credId: v.face.credId, prf: v.face.prf, key, createdAt: stored?.createdAt || Date.now() });
  return state;
}

/** The account is back: remove the sealed copy. */
export function finish() { writeVault(null); }
