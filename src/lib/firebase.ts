import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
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
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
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
  tonWallet: string;
}

export type ActivityType =
  | 'mining_claim'
  | 'daily_checkin'
  | 'telegram_task'
  | 'website_task'
  | 'boost_purchase';

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned.length > 0 && ID_PATTERN.test(cleaned) ? cleaned : 'item';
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
  tonWallet = ''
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
