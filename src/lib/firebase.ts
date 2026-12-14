import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCJnNC6xAuSyWraTIPfsGo6siR3A0R4tG0',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'buildmining.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'buildmining',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'buildmining.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '199970152973',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:199970152973:web:7f022f93eb0d27d0522b44',
};

const firestoreDatabaseId =
  import.meta.env.VITE_FIREBASE_DATABASE_ID ||
  'ai-studio-buildmining-f441e023-3613-4cb6-aa25-2fb8020dd874';

export const ACTIVE_FIREBASE_TARGET = `${firebaseConfig.projectId}:${firestoreDatabaseId}`;

const app = initializeApp(firebaseConfig);
export const db =
  firestoreDatabaseId === '(default)'
    ? initializeFirestore(app, { experimentalForceLongPolling: true })
    : initializeFirestore(app, { experimentalForceLongPolling: true }, firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let quotaLimitReached = false;

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Quota limit exceeded') ||
    msg.includes('Quota exceeded') ||
    msg.includes('resource-exhausted')
  );
}

export function isClientOfflineError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('NOT_FOUND')
  );
}

export function isFirestoreQuotaExhausted(): boolean {
  return quotaLimitReached;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isQuotaExceededError(error)) {
    quotaLimitReached = true;
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return;
    }
    if (isClientOfflineError(error)) {
      console.warn(
        'Firestore database is currently offline or not yet created for project:',
        firebaseConfig.projectId
      );
    }
  }
}
void testConnection();

export type CloudTelegramTaskStatus = 'idle' | 'ready_to_claim' | 'claimed';

export interface CloudMinerProfile {
  uid: string;
  baseBalance: number;
  miningStartTime: number;
  dailyCheckinLastClaim: number;
  dailyCheckinStreak: number;
  freeStarterNft: boolean;
  referralNft: boolean;
  boostPack1: boolean;
  boostPack2: boolean;
  boostPack3: boolean;
  boostPack4: boolean;
  boostPack5: boolean;
  taskJoinBuildmining: CloudTelegramTaskStatus;
  taskJoinBuilders: CloudTelegramTaskStatus;
  taskVisitDedust: CloudTelegramTaskStatus;
  taskVisitStonfi: CloudTelegramTaskStatus;
  telegramUsername: string;
  telegramId: string;
  referredBy: string;
  referralBonusClaimed: boolean;
  tonWallet: string;
}

export interface CloudReferralRecord {
  inviteeUid: string;
  referrerTgId: string;
  inviteeTgId: string;
  inviteeName: string;
  inviteeUsername: string;
  rewardAmount: number;
  createdAtMs: number;
}

export type ActivityType =
  | 'mining_claim'
  | 'daily_checkin'
  | 'telegram_task'
  | 'website_task'
  | 'boost_purchase'
  | 'free_nft_claim'
  | 'referral_nft_claim'
  | 'referral_bonus'
  | 'withdraw_request';

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned.length > 0 && ID_PATTERN.test(cleaned) ? cleaned : 'item';
}

function sanitizeTgId(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/[^0-9]/g, '').slice(0, 20);
}

function sanitizeString(value: string | null | undefined, maxLength: number): string {
  if (!value) return '';
  return value.trim().slice(0, maxLength);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export async function signInWithGoogle(): Promise<User | null> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function ensureMinerProfile(
  uid: string,
  telegramUsername = '',
  tonWallet = '',
  telegramId = ''
): Promise<CloudMinerProfile | null> {
  if (quotaLimitReached) return null;
  const safeUid = sanitizeId(uid);
  const path = `miners/${safeUid}`;
  const ref = doc(db, 'miners', safeUid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: safeUid,
        baseBalance: typeof data.baseBalance === 'number' ? data.baseBalance : 0,
        miningStartTime: typeof data.miningStartTime === 'number' ? data.miningStartTime : 0,
        dailyCheckinLastClaim:
          typeof data.dailyCheckinLastClaim === 'number' ? data.dailyCheckinLastClaim : 0,
        dailyCheckinStreak:
          typeof data.dailyCheckinStreak === 'number' ? data.dailyCheckinStreak : 0,
        freeStarterNft: Boolean(data.freeStarterNft),
        referralNft: Boolean(data.referralNft),
        boostPack1: Boolean(data.boostPack1),
        boostPack2: Boolean(data.boostPack2),
        boostPack3: Boolean(data.boostPack3),
        boostPack4: Boolean(data.boostPack4),
        boostPack5: Boolean(data.boostPack5),
        taskJoinBuildmining:
          data.taskJoinBuildmining === 'claimed' || data.taskJoinBuildmining === 'ready_to_claim'
            ? data.taskJoinBuildmining
            : 'idle',
        taskJoinBuilders:
          data.taskJoinBuilders === 'claimed' || data.taskJoinBuilders === 'ready_to_claim'
            ? data.taskJoinBuilders
            : 'idle',
        taskVisitDedust:
          data.taskVisitDedust === 'claimed' || data.taskVisitDedust === 'ready_to_claim'
            ? data.taskVisitDedust
            : 'idle',
        taskVisitStonfi:
          data.taskVisitStonfi === 'claimed' || data.taskVisitStonfi === 'ready_to_claim'
            ? data.taskVisitStonfi
            : 'idle',
        telegramUsername: typeof data.telegramUsername === 'string' ? data.telegramUsername : '',
        telegramId: typeof data.telegramId === 'string' ? data.telegramId : '',
        referredBy: typeof data.referredBy === 'string' ? data.referredBy : '',
        referralBonusClaimed: Boolean(data.referralBonusClaimed),
        tonWallet: typeof data.tonWallet === 'string' ? data.tonWallet : '',
      };
    }
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  // Fresh user strictly starts at 0 BUILD balance
  const freshProfile: CloudMinerProfile = {
    uid: safeUid,
    baseBalance: 0,
    miningStartTime: 0,
    dailyCheckinLastClaim: 0,
    dailyCheckinStreak: 0,
    freeStarterNft: false,
    referralNft: false,
    boostPack1: false,
    boostPack2: false,
    boostPack3: false,
    boostPack4: false,
    boostPack5: false,
    taskJoinBuildmining: 'idle',
    taskJoinBuilders: 'idle',
    taskVisitDedust: 'idle',
    taskVisitStonfi: 'idle',
    telegramUsername: sanitizeString(telegramUsername, 64),
    telegramId: sanitizeString(telegramId.replace(/[^0-9]/g, ''), 32),
    referredBy: '',
    referralBonusClaimed: false,
    tonWallet: sanitizeString(tonWallet, 128),
  };

  try {
    await setDoc(ref, {
      ...freshProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return freshProfile;
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return null;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToMinerProfile(
  uid: string,
  onUpdate: (profile: CloudMinerProfile) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const safeUid = sanitizeId(uid);
  const path = `miners/${safeUid}`;
  const ref = doc(db, 'miners', safeUid);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      onUpdate({
        uid: safeUid,
        baseBalance: typeof data.baseBalance === 'number' ? data.baseBalance : 0,
        miningStartTime: typeof data.miningStartTime === 'number' ? data.miningStartTime : 0,
        dailyCheckinLastClaim:
          typeof data.dailyCheckinLastClaim === 'number' ? data.dailyCheckinLastClaim : 0,
        dailyCheckinStreak:
          typeof data.dailyCheckinStreak === 'number' ? data.dailyCheckinStreak : 0,
        freeStarterNft: Boolean(data.freeStarterNft),
        referralNft: Boolean(data.referralNft),
        boostPack1: Boolean(data.boostPack1),
        boostPack2: Boolean(data.boostPack2),
        boostPack3: Boolean(data.boostPack3),
        boostPack4: Boolean(data.boostPack4),
        boostPack5: Boolean(data.boostPack5),
        taskJoinBuildmining:
          data.taskJoinBuildmining === 'claimed' || data.taskJoinBuildmining === 'ready_to_claim'
            ? data.taskJoinBuildmining
            : 'idle',
        taskJoinBuilders:
          data.taskJoinBuilders === 'claimed' || data.taskJoinBuilders === 'ready_to_claim'
            ? data.taskJoinBuilders
            : 'idle',
        taskVisitDedust:
          data.taskVisitDedust === 'claimed' || data.taskVisitDedust === 'ready_to_claim'
            ? data.taskVisitDedust
            : 'idle',
        taskVisitStonfi:
          data.taskVisitStonfi === 'claimed' || data.taskVisitStonfi === 'ready_to_claim'
            ? data.taskVisitStonfi
            : 'idle',
        telegramUsername: typeof data.telegramUsername === 'string' ? data.telegramUsername : '',
        telegramId: typeof data.telegramId === 'string' ? data.telegramId : '',
        referredBy: typeof data.referredBy === 'string' ? data.referredBy : '',
        referralBonusClaimed: Boolean(data.referralBonusClaimed),
        tonWallet: typeof data.tonWallet === 'string' ? data.tonWallet : '',
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function updateMinerFields(
  uid: string,
  fields: Partial<Omit<CloudMinerProfile, 'uid'>>
): Promise<void> {
  if (quotaLimitReached) return;
  const safeUid = sanitizeId(uid);
  const path = `miners/${safeUid}`;
  const ref = doc(db, 'miners', safeUid);

  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof fields.baseBalance === 'number') {
    sanitized.baseBalance = clampNumber(fields.baseBalance, 0, 1000000000);
  }
  if (typeof fields.miningStartTime === 'number') {
    sanitized.miningStartTime = clampNumber(Math.floor(fields.miningStartTime), 0, Number.MAX_SAFE_INTEGER);
  }
  if (typeof fields.dailyCheckinLastClaim === 'number') {
    sanitized.dailyCheckinLastClaim = clampNumber(
      Math.floor(fields.dailyCheckinLastClaim),
      0,
      Number.MAX_SAFE_INTEGER
    );
  }
  if (typeof fields.dailyCheckinStreak === 'number') {
    sanitized.dailyCheckinStreak = clampNumber(Math.floor(fields.dailyCheckinStreak), 0, 10000);
  }
  if (typeof fields.freeStarterNft === 'boolean') sanitized.freeStarterNft = fields.freeStarterNft;
  if (typeof fields.referralNft === 'boolean') sanitized.referralNft = fields.referralNft;
  if (typeof fields.boostPack1 === 'boolean') sanitized.boostPack1 = fields.boostPack1;
  if (typeof fields.boostPack2 === 'boolean') sanitized.boostPack2 = fields.boostPack2;
  if (typeof fields.boostPack3 === 'boolean') sanitized.boostPack3 = fields.boostPack3;
  if (typeof fields.boostPack4 === 'boolean') sanitized.boostPack4 = fields.boostPack4;
  if (typeof fields.boostPack5 === 'boolean') sanitized.boostPack5 = fields.boostPack5;
  if (fields.taskJoinBuildmining) sanitized.taskJoinBuildmining = fields.taskJoinBuildmining;
  if (fields.taskJoinBuilders) sanitized.taskJoinBuilders = fields.taskJoinBuilders;
  if (fields.taskVisitDedust) sanitized.taskVisitDedust = fields.taskVisitDedust;
  if (fields.taskVisitStonfi) sanitized.taskVisitStonfi = fields.taskVisitStonfi;
  if (typeof fields.telegramUsername === 'string') {
    sanitized.telegramUsername = sanitizeString(fields.telegramUsername, 64);
  }
  if (typeof fields.telegramId === 'string') {
    sanitized.telegramId = sanitizeString(fields.telegramId.replace(/[^0-9]/g, ''), 32);
  }
  if (typeof fields.referredBy === 'string') {
    sanitized.referredBy = sanitizeString(fields.referredBy.replace(/[^0-9]/g, ''), 32);
  }
  if (typeof fields.referralBonusClaimed === 'boolean') {
    sanitized.referralBonusClaimed = fields.referralBonusClaimed;
  }
  if (typeof fields.tonWallet === 'string') {
    sanitized.tonWallet = sanitizeString(fields.tonWallet, 128);
  }

  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordMinerActivity(
  uid: string,
  type: ActivityType,
  amount: number,
  label: string
): Promise<void> {
  if (quotaLimitReached) return;
  const safeUid = sanitizeId(uid);
  const activityId = sanitizeId(`${type}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `miners/${safeUid}/activity/${activityId}`;
  const ref = doc(db, 'miners', safeUid, 'activity', activityId);

  try {
    await setDoc(ref, {
      uid: safeUid,
      type,
      amount: clampNumber(amount, 0, 1000000),
      label: sanitizeString(label, 80) || type,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export type RegisterReferralResult =
  | { status: 'created'; referrerTgId: string }
  | { status: 'already_exists'; referrerTgId: string }
  | { status: 'invalid' }
  | { status: 'failed' };

function mapReferralDoc(
  docId: string,
  data: Record<string, unknown>,
  fallbackReferrerTgId = ''
): CloudReferralRecord {
  const rawCreatedAt = data.createdAt as { toMillis?: () => number } | undefined;
  const createdAtMs =
    rawCreatedAt && typeof rawCreatedAt.toMillis === 'function'
      ? rawCreatedAt.toMillis()
      : Date.now();
  return {
    inviteeUid: typeof data.inviteeUid === 'string' ? data.inviteeUid : docId,
    referrerTgId:
      typeof data.referrerTgId === 'string' ? data.referrerTgId : fallbackReferrerTgId,
    inviteeTgId: typeof data.inviteeTgId === 'string' ? data.inviteeTgId : '',
    inviteeName: typeof data.inviteeName === 'string' ? data.inviteeName : 'Telegram User',
    inviteeUsername: typeof data.inviteeUsername === 'string' ? data.inviteeUsername : '',
    rewardAmount: typeof data.rewardAmount === 'number' ? data.rewardAmount : 10,
    createdAtMs,
  };
}

export async function getExistingReferralRecord(
  inviteeTgId: string
): Promise<CloudReferralRecord | null> {
  if (quotaLimitReached) return null;
  const cleanInviteeTgId = sanitizeTgId(inviteeTgId);
  if (!cleanInviteeTgId) return null;

  const docId = `tg_${cleanInviteeTgId}`;
  const path = `referrals/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'referrals', docId));
    if (!snap.exists()) return null;
    return mapReferralDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return null;
    }
    if (isClientOfflineError(error)) {
      return null;
    }
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      return null;
    }
  }
}

export async function registerTelegramReferral(payload: {
  referrerTgId: string;
  inviteeTgId: string;
  inviteeName: string;
  inviteeUsername: string;
}): Promise<RegisterReferralResult> {
  if (quotaLimitReached) return { status: 'failed' };
  const cleanReferrerId = sanitizeTgId(payload.referrerTgId);
  const cleanInviteeTgId = sanitizeTgId(payload.inviteeTgId);
  if (!cleanReferrerId || !cleanInviteeTgId || cleanReferrerId === cleanInviteeTgId) {
    return { status: 'invalid' };
  }

  // Check global 1-per-user lock first to avoid duplicate writes
  const existing = await getExistingReferralRecord(cleanInviteeTgId);
  if (existing) {
    return { status: 'already_exists', referrerTgId: existing.referrerTgId };
  }

  const docId = `tg_${cleanInviteeTgId}`;
  const globalRef = doc(db, 'referrals', docId);
  const referrerInvitedRef = doc(db, 'referrers', cleanReferrerId, 'invited', cleanInviteeTgId);
  const path = `referrals/${docId}`;

  const recordPayload = {
    inviteeUid: docId,
    referrerTgId: cleanReferrerId,
    inviteeTgId: cleanInviteeTgId,
    inviteeName: sanitizeString(payload.inviteeName, 64) || 'Telegram Miner',
    inviteeUsername: sanitizeString(payload.inviteeUsername, 64),
    rewardAmount: 10,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(globalRef, recordPayload);
    batch.set(referrerInvitedRef, recordPayload);
    await batch.commit();
    return { status: 'created', referrerTgId: cleanReferrerId };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return { status: 'failed' };
    }
    if (isClientOfflineError(error)) {
      return { status: 'failed' };
    }

    // Handle concurrent creation race cleanly
    const raceExisting = await getExistingReferralRecord(cleanInviteeTgId);
    if (raceExisting) {
      return { status: 'already_exists', referrerTgId: raceExisting.referrerTgId };
    }

    try {
      handleFirestoreError(error, OperationType.CREATE, path);
    } catch {
      return { status: 'failed' };
    }
  }
}

export async function fetchInvitedFriends(referrerTgId: string): Promise<CloudReferralRecord[]> {
  if (quotaLimitReached) return [];
  const cleanReferrerId = sanitizeTgId(referrerTgId);
  if (!cleanReferrerId) return [];

  const path = `referrers/${cleanReferrerId}/invited`;
  try {
    const q = query(
      collection(db, 'referrers', cleanReferrerId, 'invited'),
      where('referrerTgId', '==', cleanReferrerId),
      limit(100)
    );
    const snap = await getDocs(q);
    const records: CloudReferralRecord[] = snap.docs.map((d) =>
      mapReferralDoc(d.id, d.data() as Record<string, unknown>, cleanReferrerId)
    );
    return records.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return [];
    }
    if (isClientOfflineError(error)) {
      return [];
    }
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      return [];
    }
  }
}

export function subscribeToInvitedFriends(
  referrerTgId: string,
  onUpdate: (records: CloudReferralRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const cleanReferrerId = sanitizeTgId(referrerTgId);
  if (!cleanReferrerId || quotaLimitReached) {
    return () => {};
  }

  const path = `referrers/${cleanReferrerId}/invited`;
  const q = query(
    collection(db, 'referrers', cleanReferrerId, 'invited'),
    where('referrerTgId', '==', cleanReferrerId),
    limit(100)
  );

  return onSnapshot(
    q,
    (snap) => {
      const records: CloudReferralRecord[] = snap.docs
        .map((d) => mapReferralDoc(d.id, d.data() as Record<string, unknown>, cleanReferrerId))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(records);
    },
    (error) => {
      if (isQuotaExceededError(error)) {
        quotaLimitReached = true;
        return;
      }
      if (isClientOfflineError(error)) {
        if (onError && error instanceof Error) {
          onError(error);
        }
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export interface CloudWithdrawalRecord {
  id: string;
  tonAddress: string;
  amount: number;
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  createdAtMs: number;
}

export async function createWithdrawalRequest(
  uid: string,
  payload: { tonAddress: string; amount: number }
): Promise<CloudWithdrawalRecord | null> {
  if (quotaLimitReached) return null;
  if (!Number.isFinite(payload.amount) || payload.amount < 10000) return null;
  const safeUid = sanitizeId(uid);
  const withdrawalId = sanitizeId(`wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `miners/${safeUid}/withdrawals/${withdrawalId}`;
  const ref = doc(db, 'miners', safeUid, 'withdrawals', withdrawalId);
  const cleanAddress = sanitizeString(payload.tonAddress, 128);
  const cleanAmount = clampNumber(payload.amount, 10000, 1000000000);

  try {
    await setDoc(ref, {
      uid: safeUid,
      tonAddress: cleanAddress,
      amount: cleanAmount,
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    return {
      id: withdrawalId,
      tonAddress: cleanAddress,
      amount: cleanAmount,
      status: 'pending',
      createdAtMs: Date.now(),
    };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return null;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserWithdrawals(uid: string): Promise<CloudWithdrawalRecord[]> {
  if (quotaLimitReached) return [];
  const safeUid = sanitizeId(uid);
  const path = `miners/${safeUid}/withdrawals`;

  try {
    const q = query(
      collection(db, 'miners', safeUid, 'withdrawals'),
      where('uid', '==', safeUid),
      limit(50)
    );
    const snap = await getDocs(q);
    const records: CloudWithdrawalRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs =
        data.createdAt && typeof data.createdAt.toMillis === 'function'
          ? data.createdAt.toMillis()
          : Date.now();
      const rawStatus = data.status;
      const status: CloudWithdrawalRecord['status'] =
        rawStatus === 'processing' || rawStatus === 'completed' || rawStatus === 'rejected'
          ? rawStatus
          : 'pending';
      return {
        id: d.id,
        tonAddress: typeof data.tonAddress === 'string' ? data.tonAddress : '',
        amount: typeof data.amount === 'number' ? data.amount : 0,
        status,
        createdAtMs,
      };
    });
    return records.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return [];
    }
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Missing or insufficient permissions')) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export const ADMIN_TELEGRAM_USERNAME = 'sekanedr_is';
export const ADMIN_EMAIL = 'sekanedrmessaif@gmail.com';

export function isTelegramAdminUsername(username: string | null | undefined): boolean {
  if (!username) return false;
  return username.replace(/^@/, '').trim().toLowerCase() === ADMIN_TELEGRAM_USERNAME;
}

export function isVerifiedAdminAuth(user: User | null | undefined): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return user.email.trim().toLowerCase() === ADMIN_EMAIL;
}

export interface CloudTelegramUserEntry {
  tgDocId: string;
  telegramId: string;
  displayName: string;
  username: string;
  isPremium: boolean;
  referredBy: string;
  baseBalance: number;
  tonWallet: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
}

export interface CloudGlobalWithdrawalRecord {
  requestId: string;
  telegramId: string;
  displayName: string;
  username: string;
  tonAddress: string;
  amount: number;
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  txHash: string;
  adminNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

function mapTelegramUserDoc(docId: string, data: Record<string, unknown>): CloudTelegramUserEntry {
  const rawFirst = data.firstSeenAt as { toMillis?: () => number } | undefined;
  const rawLast = data.lastSeenAt as { toMillis?: () => number } | undefined;
  const now = Date.now();
  const firstSeenAtMs =
    rawFirst && typeof rawFirst.toMillis === 'function' ? rawFirst.toMillis() : now;
  const lastSeenAtMs =
    rawLast && typeof rawLast.toMillis === 'function' ? rawLast.toMillis() : firstSeenAtMs;
  return {
    tgDocId: typeof data.tgDocId === 'string' ? data.tgDocId : docId,
    telegramId: typeof data.telegramId === 'string' ? data.telegramId : docId.replace(/^tg_/, ''),
    displayName: typeof data.displayName === 'string' ? data.displayName : 'Telegram User',
    username: typeof data.username === 'string' ? data.username : '',
    isPremium: Boolean(data.isPremium),
    referredBy: typeof data.referredBy === 'string' ? data.referredBy : '',
    baseBalance: typeof data.baseBalance === 'number' ? data.baseBalance : 0,
    tonWallet: typeof data.tonWallet === 'string' ? data.tonWallet : '',
    firstSeenAtMs,
    lastSeenAtMs,
  };
}

function mapGlobalWithdrawalDoc(
  docId: string,
  data: Record<string, unknown>
): CloudGlobalWithdrawalRecord {
  const rawCreated = data.createdAt as { toMillis?: () => number } | undefined;
  const rawUpdated = data.updatedAt as { toMillis?: () => number } | undefined;
  const now = Date.now();
  const createdAtMs =
    rawCreated && typeof rawCreated.toMillis === 'function' ? rawCreated.toMillis() : now;
  const updatedAtMs =
    rawUpdated && typeof rawUpdated.toMillis === 'function' ? rawUpdated.toMillis() : createdAtMs;
  const rawStatus = data.status;
  const status: CloudGlobalWithdrawalRecord['status'] =
    rawStatus === 'processing' || rawStatus === 'completed' || rawStatus === 'rejected'
      ? rawStatus
      : 'pending';
  return {
    requestId: typeof data.requestId === 'string' ? data.requestId : docId,
    telegramId: typeof data.telegramId === 'string' ? data.telegramId : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : 'Telegram Miner',
    username: typeof data.username === 'string' ? data.username : '',
    tonAddress: typeof data.tonAddress === 'string' ? data.tonAddress : '',
    amount: typeof data.amount === 'number' ? data.amount : 0,
    status,
    txHash: typeof data.txHash === 'string' ? data.txHash : '',
    adminNote: typeof data.adminNote === 'string' ? data.adminNote : '',
    createdAtMs,
    updatedAtMs,
  };
}

export async function registerOrUpdateTelegramUser(payload: {
  telegramId: string;
  displayName: string;
  username: string;
  isPremium: boolean;
  referredBy: string;
  baseBalance: number;
  tonWallet: string;
}): Promise<boolean> {
  if (quotaLimitReached) return false;
  const cleanTgId = sanitizeTgId(payload.telegramId);
  if (!cleanTgId) return false;

  const tgDocId = `tg_${cleanTgId}`;
  const path = `telegram_users/${tgDocId}`;
  const ref = doc(db, 'telegram_users', tgDocId);

  const mutableFields = {
    displayName: sanitizeString(payload.displayName, 64) || 'Telegram Miner',
    username: sanitizeString(payload.username, 64),
    isPremium: Boolean(payload.isPremium),
    referredBy: sanitizeTgId(payload.referredBy),
    baseBalance: clampNumber(payload.baseBalance, 0, 1000000000),
    tonWallet: sanitizeString(payload.tonWallet, 128),
    lastSeenAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, mutableFields);
    return true;
  } catch (updateError) {
    if (isQuotaExceededError(updateError)) {
      quotaLimitReached = true;
      return false;
    }
    if (isClientOfflineError(updateError)) {
      return false;
    }

    const code = (updateError as { code?: string })?.code ?? '';
    const msg = updateError instanceof Error ? updateError.message : String(updateError);
    const isNotFound =
      code === 'not-found' ||
      msg.includes('No document to update') ||
      msg.includes('NOT_FOUND') ||
      msg.includes('not-found');

    if (!isNotFound) {
      if (msg.includes('Missing or insufficient permissions')) {
        return false;
      }
      try {
        handleFirestoreError(updateError, OperationType.UPDATE, path);
      } catch {
        return false;
      }
    }

    try {
      await setDoc(ref, {
        tgDocId,
        telegramId: cleanTgId,
        ...mutableFields,
        firstSeenAt: serverTimestamp(),
      });
      return true;
    } catch (createError) {
      if (isQuotaExceededError(createError)) {
        quotaLimitReached = true;
        return false;
      }
      if (isClientOfflineError(createError)) {
        return false;
      }
      const createMsg = createError instanceof Error ? createError.message : String(createError);
      if (createMsg.includes('Missing or insufficient permissions')) {
        return false;
      }
      try {
        handleFirestoreError(createError, OperationType.CREATE, path);
      } catch {
        return false;
      }
    }
  }
}

export async function submitGlobalWithdrawalRequest(payload: {
  requestId?: string;
  telegramId: string;
  displayName: string;
  username: string;
  tonAddress: string;
  amount: number;
}): Promise<CloudGlobalWithdrawalRecord | null> {
  if (quotaLimitReached) return null;
  if (!Number.isFinite(payload.amount) || payload.amount < 10000) return null;
  const cleanTgId = sanitizeTgId(payload.telegramId);
  if (!cleanTgId) return null;

  const cleanAddress = sanitizeString(payload.tonAddress, 128);
  if (cleanAddress.length < 20) return null;

  const requestId = sanitizeId(
    payload.requestId || `wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const path = `withdrawal_requests/${requestId}`;
  const ref = doc(db, 'withdrawal_requests', requestId);
  const cleanAmount = clampNumber(payload.amount, 10000, 1000000000);
  const cleanName = sanitizeString(payload.displayName, 64) || 'Telegram Miner';
  const cleanUsername = sanitizeString(payload.username, 64);

  try {
    await setDoc(ref, {
      requestId,
      telegramId: cleanTgId,
      displayName: cleanName,
      username: cleanUsername,
      tonAddress: cleanAddress,
      amount: cleanAmount,
      status: 'pending',
      txHash: '',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      requestId,
      telegramId: cleanTgId,
      displayName: cleanName,
      username: cleanUsername,
      tonAddress: cleanAddress,
      amount: cleanAmount,
      status: 'pending',
      txHash: '',
      adminNote: '',
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return null;
    }
    if (isClientOfflineError(error)) {
      return null;
    }
    try {
      handleFirestoreError(error, OperationType.CREATE, path);
    } catch {
      return null;
    }
  }
}

export async function fetchAdminTelegramUsers(
  adminUsername: string | null | undefined
): Promise<CloudTelegramUserEntry[]> {
  if (quotaLimitReached || !isTelegramAdminUsername(adminUsername)) return [];
  const path = 'telegram_users';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapTelegramUserDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.firstSeenAtMs - a.firstSeenAtMs);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeToAdminTelegramUsers(
  adminUsername: string | null | undefined,
  onUpdate: (users: CloudTelegramUserEntry[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (quotaLimitReached || !isTelegramAdminUsername(adminUsername)) {
    return () => {};
  }
  const path = 'telegram_users';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const users = snap.docs
        .map((d) => mapTelegramUserDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.firstSeenAtMs - a.firstSeenAtMs);
      onUpdate(users);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function fetchAdminWithdrawalRequests(
  adminUsername: string | null | undefined
): Promise<CloudGlobalWithdrawalRecord[]> {
  if (quotaLimitReached || !isTelegramAdminUsername(adminUsername)) return [];
  const path = 'withdrawal_requests';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapGlobalWithdrawalDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeToAdminWithdrawalRequests(
  adminUsername: string | null | undefined,
  onUpdate: (records: CloudGlobalWithdrawalRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (quotaLimitReached || !isTelegramAdminUsername(adminUsername)) {
    return () => {};
  }
  const path = 'withdrawal_requests';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs
        .map((d) => mapGlobalWithdrawalDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function updateAdminWithdrawalStatus(
  adminUsername: string | null | undefined,
  requestId: string,
  status: CloudGlobalWithdrawalRecord['status'],
  txHash = '',
  adminNote = ''
): Promise<boolean> {
  if (quotaLimitReached || !isTelegramAdminUsername(adminUsername)) return false;
  const safeId = sanitizeId(requestId);
  const path = `withdrawal_requests/${safeId}`;
  const ref = doc(db, 'withdrawal_requests', safeId);

  try {
    await updateDoc(ref, {
      status,
      txHash: sanitizeString(txHash, 128),
      adminNote: sanitizeString(adminNote, 160),
      reviewedBy: ADMIN_TELEGRAM_USERNAME,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    if (isQuotaExceededError(error)) {
      quotaLimitReached = true;
      return false;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}


