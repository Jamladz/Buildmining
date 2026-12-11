/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  TonConnectUIProvider,
  useTonAddress,
  useTonConnectUI,
  useTonWallet,
} from '@tonconnect/ui-react';
import {
  Pickaxe,
  ClipboardList,
  Users,
  Gem,
  Bell,
  Trophy,
  Clock,
  CheckCircle2,
  ArrowRight,
  LogOut,
  Loader2,
  Zap,
  Snowflake,
  Crown,
  X,
  CalendarCheck2,
  Globe,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import './types/telegram';
import type { TelegramWebAppUser } from './types/telegram';
import { APP_IMAGES, LOGO_GIF_CANDIDATES } from './config/images';
import {
  auth,
  ensureMinerProfile,
  recordMinerActivity,
  updateMinerFields,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';

type MainTab = 'mining' | 'tasks' | 'referral' | 'nft';

type BoostPackId = 1 | 2 | 3 | 4 | 5;

const MINING_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
const MINING_REWARD_PER_24H = 10; // Base free plan: 10 BUILD per 24 hours
const INITIAL_USER_BALANCE = 0; // Every new user starts at 0 BUILD
const STORAGE_KEY_MINING = 'build_mining_state_v2';
const LEGACY_STORAGE_KEY_MINING = 'build_mining_state_v1';
const DAILY_CHECKIN_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
const DAILY_CHECKIN_REWARD = 1; // +1 BUILD daily check-in reward
const STORAGE_KEY_DAILY_CHECKIN = 'build_mining_daily_checkin_v1';
const STORAGE_KEY_TELEGRAM_TASKS = 'build_mining_telegram_tasks_v1';
const STORAGE_KEY_WEBSITE_TASKS = 'build_mining_website_tasks_v1';
const TON_PAYMENT_RECEIVER = 'UQCTZAMbXoN5T43K9gJXH8GYWBmIstXrUrdoV9kv3btN1Ad3';

type TelegramTaskId = 'join_buildmining' | 'join_builders';
type WebsiteTaskId = 'visit_dedust' | 'visit_stonfi';
type TelegramTaskStatus = 'idle' | 'ready_to_claim' | 'claimed';

interface TelegramChannelTask {
  id: TelegramTaskId;
  title: string;
  handle: string;
  url: string;
  reward: number;
}

interface WebsiteVisitTask {
  id: WebsiteTaskId;
  title: string;
  domain: string;
  url: string;
  reward: number;
  imagePrimary: string;
  imageFallback: string;
}

const TELEGRAM_CHANNEL_TASKS: TelegramChannelTask[] = [
  {
    id: 'join_buildmining',
    title: 'Join Build Mining Channel',
    handle: '@buildmining',
    url: 'https://t.me/buildmining',
    reward: 7,
  },
  {
    id: 'join_builders',
    title: 'Join Builders Channel',
    handle: '@builders',
    url: 'https://t.me/builders',
    reward: 7,
  },
];

const WEBSITE_VISIT_TASKS: WebsiteVisitTask[] = [
  {
    id: 'visit_dedust',
    title: 'Visit DeDust Swap',
    domain: 'dedust.io',
    url: 'https://dedust.io/swap/BUILD/GRAM?amount=1000000000',
    reward: 2,
    imagePrimary: APP_IMAGES.taskDedust.primary,
    imageFallback: APP_IMAGES.taskDedust.fallback,
  },
  {
    id: 'visit_stonfi',
    title: 'Visit STON.fi Swap',
    domain: 'app.ston.fi',
    url: 'https://app.ston.fi/swap?chartVisible=false&tt=GRAM&ft=BUILD&fa=%2210%22',
    reward: 2,
    imagePrimary: APP_IMAGES.taskStonfi.primary,
    imageFallback: APP_IMAGES.taskStonfi.fallback,
  },
];

interface BoostPackMeta {
  amountNanoton: string;
  priceTon: number;
  storageKey: string;
  bonusPer24h: number;
  title: string;
  speedLabel: string;
  description: string;
  headerGradientClass: string;
  isLightHeader: boolean;
  particleType: 'stars' | 'snowflakes';
  particleColorClass: string;
  imagePrimary: string;
  imageFallback: string;
}

const NFT_BOOST_PACK_CONFIG: Record<BoostPackId, BoostPackMeta> = {
  1: {
    amountNanoton: '1000000000', // 1 TON
    priceTon: 1,
    storageKey: 'build_mining_nft_boost_pack_1_v1',
    bonusPer24h: 10,
    title: 'Mining Boost Package',
    speedLabel: '2x',
    description:
      'Adds +10 BUILD every 24 hours (2x base mining speed) permanently with automatic TON activation.',
    headerGradientClass:
      'bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)]',
    isLightHeader: false,
    particleType: 'stars',
    particleColorClass: 'text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]',
    imagePrimary: APP_IMAGES.nftBoostPack1.primary,
    imageFallback: APP_IMAGES.nftBoostPack1.fallback,
  },
  2: {
    amountNanoton: '2000000000', // 2 TON
    priceTon: 2,
    storageKey: 'build_mining_nft_boost_pack_2_v1',
    bonusPer24h: 20,
    title: 'Pro Mining Boost',
    speedLabel: '3x',
    description:
      'Adds +20 BUILD every 24-hour cycle (3x base mining speed) permanently with instant TON confirmation.',
    headerGradientClass:
      'bg-[linear-gradient(135deg,#FFFFFF_0%,#F4F7FB_52%,#E5EFFA_100%)]',
    isLightHeader: true,
    particleType: 'snowflakes',
    particleColorClass: 'text-sky-500/80',
    imagePrimary: APP_IMAGES.nftBoostPack2.primary,
    imageFallback: APP_IMAGES.nftBoostPack2.fallback,
  },
  3: {
    amountNanoton: '5000000000', // 5 TON
    priceTon: 5,
    storageKey: 'build_mining_nft_boost_pack_3_v1',
    bonusPer24h: 40,
    title: 'Gold Mining Boost',
    speedLabel: '5x',
    description:
      'Unlocks +40 BUILD per 24 hours (5x base mining speed) permanently and stacks with all other active boosts.',
    headerGradientClass:
      'bg-[linear-gradient(135deg,#8F5B08_0%,#D49514_48%,#F5C84B_100%)]',
    isLightHeader: false,
    particleType: 'stars',
    particleColorClass: 'text-yellow-100 drop-shadow-[0_0_8px_rgba(254,240,138,0.95)]',
    imagePrimary: APP_IMAGES.nftBoostPack3.primary,
    imageFallback: APP_IMAGES.nftBoostPack3.fallback,
  },
  4: {
    amountNanoton: '6000000000', // 6 TON
    priceTon: 6,
    storageKey: 'build_mining_nft_boost_pack_4_v1',
    bonusPer24h: 50,
    title: 'Silver Mining Boost',
    speedLabel: '6x',
    description:
      'Boosts daily cloud mining yield by +50 BUILD (6x base mining speed) permanently upon TON confirmation.',
    headerGradientClass:
      'bg-[linear-gradient(135deg,#525B69_0%,#8A95A5_46%,#D3DCE6_100%)]',
    isLightHeader: false,
    particleType: 'stars',
    particleColorClass: 'text-slate-100 drop-shadow-[0_0_8px_rgba(241,245,249,0.95)]',
    imagePrimary: APP_IMAGES.nftBoostPack4.primary,
    imageFallback: APP_IMAGES.nftBoostPack4.fallback,
  },
  5: {
    amountNanoton: '8000000000', // 8 TON
    priceTon: 8,
    storageKey: 'build_mining_nft_boost_pack_5_v1',
    bonusPer24h: 70,
    title: 'Bronze Mining Boost',
    speedLabel: '8x',
    description:
      'Maximum +70 BUILD daily mining boost (8x base mining speed) activated permanently via automatic TON payment.',
    headerGradientClass:
      'bg-[linear-gradient(135deg,#4E2A14_0%,#7C4422_48%,#B87344_100%)]',
    isLightHeader: false,
    particleType: 'stars',
    particleColorClass: 'text-orange-100 drop-shadow-[0_0_8px_rgba(254,215,170,0.95)]',
    imagePrimary: APP_IMAGES.nftBoostPack5.primary,
    imageFallback: APP_IMAGES.nftBoostPack5.fallback,
  },
};

interface MiningPersistedState {
  baseBalance: number;
  miningStartTime: number | null;
}

interface DailyCheckinPersistedState {
  lastClaimTime: number | null;
  streak: number;
}

function getOfficialTelegramUser(): TelegramWebAppUser | null {
  if (typeof window === 'undefined') return null;

  const webApp = window.Telegram?.WebApp;
  const unsafeUser = webApp?.initDataUnsafe?.user;
  if (unsafeUser && typeof unsafeUser.id === 'number') {
    return {
      id: unsafeUser.id,
      first_name: unsafeUser.first_name || '',
      last_name: unsafeUser.last_name,
      username: unsafeUser.username,
      language_code: unsafeUser.language_code,
      photo_url: unsafeUser.photo_url || undefined,
      is_premium: unsafeUser.is_premium,
    };
  }

  // Official fallback: parse signed initData or URL tgWebAppData parameter if provided by Telegram client
  try {
    const rawInitData =
      webApp?.initData ||
      new URLSearchParams(window.location.search).get('tgWebAppData') ||
      new URLSearchParams(window.location.hash.replace(/^#/, '')).get('tgWebAppData');

    if (rawInitData) {
      const params = new URLSearchParams(rawInitData);
      const userJson = params.get('user');
      if (userJson) {
        const parsedUser = JSON.parse(userJson);
        if (parsedUser && typeof parsedUser.id === 'number') {
          return {
            id: parsedUser.id,
            first_name: parsedUser.first_name || '',
            last_name: parsedUser.last_name,
            username: parsedUser.username,
            language_code: parsedUser.language_code,
            photo_url: parsedUser.photo_url || undefined,
            is_premium: parsedUser.is_premium,
          };
        }
      }
    }
  } catch {
    // ignore parse errors
  }

  return null;
}

function getFirstTwoUsernameChars(user: TelegramWebAppUser | null): string {
  const source = (user?.username || user?.first_name || 'telegram_user')
    .replace(/^@/, '')
    .trim();
  const chars = Array.from(source).slice(0, 2).join('').toUpperCase();
  return chars || 'TG';
}

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [
    hours.toString().padStart(2, '0'),
    minutes.toString().padStart(2, '0'),
    seconds.toString().padStart(2, '0'),
  ].join(':');
}

function shortenTonAddress(address: string): string {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

function BuildMiningApp() {
  const [activeTab, setActiveTab] = useState<MainTab>('mining');
  const [tgUser, setTgUser] = useState<TelegramWebAppUser | null>(() => getOfficialTelegramUser());
  const [avatarError, setAvatarError] = useState(false);
  const [topIcon1Error, setTopIcon1Error] = useState(false);
  const [topIcon1UseFallback, setTopIcon1UseFallback] = useState(false);
  const [topIcon2Error, setTopIcon2Error] = useState(false);
  const [topIcon2UseFallback, setTopIcon2UseFallback] = useState(false);
  const [dailyCheckinIconError, setDailyCheckinIconError] = useState(false);
  const [dailyCheckinIconUseFallback, setDailyCheckinIconUseFallback] = useState(false);
  const [telegramTaskIconError, setTelegramTaskIconError] = useState(false);
  const [telegramTaskIconUseFallback, setTelegramTaskIconUseFallback] = useState(false);
  const [websiteTaskIconErrors, setWebsiteTaskIconErrors] = useState<
    Record<WebsiteTaskId, boolean>
  >({ visit_dedust: false, visit_stonfi: false });
  const [websiteTaskIconFallbacks, setWebsiteTaskIconFallbacks] = useState<
    Record<WebsiteTaskId, boolean>
  >({ visit_dedust: false, visit_stonfi: false });
  const [logoError, setLogoError] = useState(false);
  const [logoCandidateIdx, setLogoCandidateIdx] = useState(0);
  const [nftImgError, setNftImgError] = useState(false);
  const [nftImgUseFallback, setNftImgUseFallback] = useState(false);
  const [boostPack1ImgError, setBoostPack1ImgError] = useState(false);
  const [boostPack1ImgUseFallback, setBoostPack1ImgUseFallback] = useState(false);
  const [boostPack2ImgError, setBoostPack2ImgError] = useState(false);
  const [boostPack2ImgUseFallback, setBoostPack2ImgUseFallback] = useState(false);
  const [boostPack3ImgError, setBoostPack3ImgError] = useState(false);
  const [boostPack3ImgUseFallback, setBoostPack3ImgUseFallback] = useState(false);
  const [boostPack4ImgError, setBoostPack4ImgError] = useState(false);
  const [boostPack4ImgUseFallback, setBoostPack4ImgUseFallback] = useState(false);
  const [boostPack5ImgError, setBoostPack5ImgError] = useState(false);
  const [boostPack5ImgUseFallback, setBoostPack5ImgUseFallback] = useState(false);
  const [activeBoostPacks, setActiveBoostPacks] = useState<Record<BoostPackId, boolean>>(() => {
    const readFlag = (key: string) => {
      try {
        return localStorage.getItem(key) === 'true';
      } catch {
        return false;
      }
    };
    return {
      1: readFlag(NFT_BOOST_PACK_CONFIG[1].storageKey),
      2: readFlag(NFT_BOOST_PACK_CONFIG[2].storageKey),
      3: readFlag(NFT_BOOST_PACK_CONFIG[3].storageKey),
      4: readFlag(NFT_BOOST_PACK_CONFIG[4].storageKey),
      5: readFlag(NFT_BOOST_PACK_CONFIG[5].storageKey),
    };
  });
  const [payingPackId, setPayingPackId] = useState<BoostPackId | null>(null);
  const [pendingPaymentPackId, setPendingPaymentPackId] = useState<BoostPackId | null>(null);
  const [packErrors, setPackErrors] = useState<Partial<Record<BoostPackId, string>>>({});
  const [selectedPackId, setSelectedPackId] = useState<BoostPackId | null>(null);
  const [sheetImgError, setSheetImgError] = useState(false);
  const [sheetImgUseFallback, setSheetImgUseFallback] = useState(false);
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const sliderRef = useRef<HTMLDivElement | null>(null);

  // TON Connect hooks
  const [tonConnectUI] = useTonConnectUI();
  const userFriendlyAddress = useTonAddress();
  const wallet = useTonWallet();

  // Firebase Auth & Firestore cloud sync state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [cloudProfileReady, setCloudProfileReady] = useState(false);
  const lastSyncedMetaRef = useRef<string>('');

  // Persisted 24h mining state (always starts at 0 BUILD for new users)
  const [miningState, setMiningState] = useState<MiningPersistedState>(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY_MINING);
      const saved = localStorage.getItem(STORAGE_KEY_MINING);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          baseBalance:
            typeof parsed.baseBalance === 'number' && parsed.baseBalance >= 0
              ? parsed.baseBalance
              : INITIAL_USER_BALANCE,
          miningStartTime: typeof parsed.miningStartTime === 'number' ? parsed.miningStartTime : null,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      baseBalance: INITIAL_USER_BALANCE,
      miningStartTime: null,
    };
  });

  // Persisted Daily Check-in task state
  const [dailyCheckinState, setDailyCheckinState] = useState<DailyCheckinPersistedState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DAILY_CHECKIN);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          lastClaimTime: typeof parsed.lastClaimTime === 'number' ? parsed.lastClaimTime : null,
          streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      lastClaimTime: null,
      streak: 0,
    };
  });

  // Persisted Telegram channel join tasks state
  const [telegramTaskStatuses, setTelegramTaskStatuses] = useState<
    Record<TelegramTaskId, TelegramTaskStatus>
  >(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TELEGRAM_TASKS);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          join_buildmining:
            parsed.join_buildmining === 'claimed' || parsed.join_buildmining === 'ready_to_claim'
              ? parsed.join_buildmining
              : 'idle',
          join_builders:
            parsed.join_builders === 'claimed' || parsed.join_builders === 'ready_to_claim'
              ? parsed.join_builders
              : 'idle',
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      join_buildmining: 'idle',
      join_builders: 'idle',
    };
  });

  // Persisted website visit tasks state
  const [websiteTaskStatuses, setWebsiteTaskStatuses] = useState<
    Record<WebsiteTaskId, TelegramTaskStatus>
  >(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_WEBSITE_TASKS);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          visit_dedust:
            parsed.visit_dedust === 'claimed' || parsed.visit_dedust === 'ready_to_claim'
              ? parsed.visit_dedust
              : 'idle',
          visit_stonfi:
            parsed.visit_stonfi === 'claimed' || parsed.visit_stonfi === 'ready_to_claim'
              ? parsed.visit_stonfi
              : 'idle',
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      visit_dedust: 'idle',
      visit_stonfi: 'idle',
    };
  });

  const [now, setNow] = useState<number>(() => Date.now());

  // Initialize Official Telegram WebApp SDK and read live Telegram User profile
  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (webApp) {
      try {
        webApp.ready();
        webApp.expand();
      } catch {
        // ignore outside Telegram environment
      }
    }
    const officialUser = getOfficialTelegramUser();
    if (officialUser) {
      setTgUser(officialUser);
      setAvatarError(false);
    }
  }, []);

  // Subscribe to Firebase Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Hydrate Firestore miner profile once on sign-in (single quota-efficient getDoc read)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    setCloudProfileReady(false);
    if (!authReady || !uid) return;

    let cancelled = false;

    const startSync = async () => {
      try {
        const tgHandle = tgUser?.username
          ? `@${tgUser.username}`
          : tgUser?.first_name || '';
        const initialProfile = await ensureMinerProfile(uid, tgHandle, userFriendlyAddress || '');
        if (cancelled || !initialProfile) return;

        // Seed metadata fingerprint from cloud doc so we skip no-op writes on mount
        lastSyncedMetaRef.current = `${uid}|${initialProfile.telegramUsername}|${initialProfile.tonWallet}`;

        setMiningState({
          baseBalance: initialProfile.baseBalance,
          miningStartTime:
            initialProfile.miningStartTime > 0 ? initialProfile.miningStartTime : null,
        });
        setDailyCheckinState({
          lastClaimTime:
            initialProfile.dailyCheckinLastClaim > 0
              ? initialProfile.dailyCheckinLastClaim
              : null,
          streak: initialProfile.dailyCheckinStreak,
        });
        setTelegramTaskStatuses({
          join_buildmining: initialProfile.taskJoinBuildmining,
          join_builders: initialProfile.taskJoinBuilders,
        });
        setWebsiteTaskStatuses({
          visit_dedust: initialProfile.taskVisitDedust,
          visit_stonfi: initialProfile.taskVisitStonfi,
        });
        setActiveBoostPacks({
          1: initialProfile.boostPack1,
          2: initialProfile.boostPack2,
          3: initialProfile.boostPack3,
          4: initialProfile.boostPack4,
          5: initialProfile.boostPack5,
        });
        setCloudProfileReady(true);
      } catch {
        // errors are logged by handleFirestoreError
      }
    };

    void startSync();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid]);

  // Sync non-sensitive profile metadata (Telegram handle & TON wallet) ONLY after cloud doc exists and values actually change
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !cloudProfileReady) return;
    const tgHandle = tgUser?.username ? `@${tgUser.username}` : '';
    const tonAddr = userFriendlyAddress || '';
    const fingerprint = `${uid}|${tgHandle}|${tonAddr}`;
    if (lastSyncedMetaRef.current === fingerprint) return;
    lastSyncedMetaRef.current = fingerprint;

    void updateMinerFields(uid, {
      telegramUsername: tgHandle,
      tonWallet: tonAddr,
    }).catch(() => {
      // handled cleanly by handleFirestoreError logging
    });
  }, [authReady, cloudProfileReady, firebaseUser?.uid, tgUser?.username, userFriendlyAddress]);

  // Save mining state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_MINING, JSON.stringify(miningState));
    } catch {
      // ignore storage errors
    }
  }, [miningState]);

  // Save Daily Check-in state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DAILY_CHECKIN, JSON.stringify(dailyCheckinState));
    } catch {
      // ignore storage errors
    }
  }, [dailyCheckinState]);

  // Save Telegram channel tasks state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_TELEGRAM_TASKS, JSON.stringify(telegramTaskStatuses));
    } catch {
      // ignore storage errors
    }
  }, [telegramTaskStatuses]);

  // Save website visit tasks state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_WEBSITE_TASKS, JSON.stringify(websiteTaskStatuses));
    } catch {
      // ignore storage errors
    }
  }, [websiteTaskStatuses]);

  // Real-time ticker for 24-hour mining countdown and live balance accumulation
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => clearInterval(interval);
  }, []);

  const effectiveRewardPer24h =
    MINING_REWARD_PER_24H +
    (activeBoostPacks[1] ? NFT_BOOST_PACK_CONFIG[1].bonusPer24h : 0) +
    (activeBoostPacks[2] ? NFT_BOOST_PACK_CONFIG[2].bonusPer24h : 0) +
    (activeBoostPacks[3] ? NFT_BOOST_PACK_CONFIG[3].bonusPer24h : 0) +
    (activeBoostPacks[4] ? NFT_BOOST_PACK_CONFIG[4].bonusPer24h : 0) +
    (activeBoostPacks[5] ? NFT_BOOST_PACK_CONFIG[5].bonusPer24h : 0);

  // Calculate mining progress, remaining time, and live accumulated balance
  const miningMetrics = useMemo(() => {
    if (!miningState.miningStartTime) {
      return {
        isMining: false,
        isCompleted: false,
        elapsedMs: 0,
        remainingMs: MINING_DURATION_MS,
        progressPct: 0,
        earnedThisSession: 0,
        displayBalance: miningState.baseBalance,
      };
    }

    const elapsedMs = Math.max(0, now - miningState.miningStartTime);
    const clampedElapsed = Math.min(elapsedMs, MINING_DURATION_MS);
    const remainingMs = Math.max(0, MINING_DURATION_MS - elapsedMs);
    const isCompleted = elapsedMs >= MINING_DURATION_MS;
    const isMining = !isCompleted;
    const progressPct = Math.min(100, (clampedElapsed / MINING_DURATION_MS) * 100);
    const earnedThisSession = (clampedElapsed / MINING_DURATION_MS) * effectiveRewardPer24h;
    const displayBalance = miningState.baseBalance + earnedThisSession;

    return {
      isMining,
      isCompleted,
      elapsedMs: clampedElapsed,
      remainingMs,
      progressPct,
      earnedThisSession,
      displayBalance,
    };
  }, [miningState, now, effectiveRewardPer24h]);

  const triggerHaptic = (style: 'light' | 'medium' | 'heavy' = 'medium') => {
    try {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred(style);
    } catch {
      // ignore
    }
  };

  const handleMiningAction = () => {
    triggerHaptic('heavy');
    const currentTime = Date.now();
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;

    if (!miningState.miningStartTime) {
      // Start a new 24-hour mining cycle
      setMiningState((prev) => ({
        ...prev,
        miningStartTime: currentTime,
      }));
      setNow(currentTime);
      if (uid) {
        void updateMinerFields(uid, { miningStartTime: currentTime }).catch(() => {});
      }
    } else if (miningMetrics.isCompleted) {
      // Claim completed 24-hour reward and immediately start the next 24-hour cycle
      const nextBalance = Number((miningState.baseBalance + effectiveRewardPer24h).toFixed(4));
      setMiningState({
        baseBalance: nextBalance,
        miningStartTime: currentTime,
      });
      setNow(currentTime);
      if (uid) {
        void updateMinerFields(uid, {
          baseBalance: nextBalance,
          miningStartTime: currentTime,
        })
          .then(() =>
            recordMinerActivity(uid, 'mining_claim', effectiveRewardPer24h, '24h Mining Reward')
          )
          .catch(() => {});
      }
    }
  };

  // Daily Check-in task availability and live 24h countdown
  const dailyCheckinMetrics = useMemo(() => {
    if (!dailyCheckinState.lastClaimTime) {
      return {
        canClaim: true,
        remainingMs: 0,
        streak: dailyCheckinState.streak,
      };
    }
    const elapsedMs = Math.max(0, now - dailyCheckinState.lastClaimTime);
    const remainingMs = Math.max(0, DAILY_CHECKIN_COOLDOWN_MS - elapsedMs);
    return {
      canClaim: remainingMs === 0,
      remainingMs,
      streak: dailyCheckinState.streak,
    };
  }, [dailyCheckinState, now]);

  const handleDailyCheckin = () => {
    if (!dailyCheckinMetrics.canClaim) return;
    triggerHaptic('heavy');
    const currentTime = Date.now();
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
    const nextBalance = Number((miningState.baseBalance + DAILY_CHECKIN_REWARD).toFixed(4));
    const withinStreakWindow =
      dailyCheckinState.lastClaimTime !== null &&
      currentTime - dailyCheckinState.lastClaimTime <= DAILY_CHECKIN_COOLDOWN_MS * 2;
    const nextStreak = withinStreakWindow ? dailyCheckinState.streak + 1 : 1;

    setMiningState((prev) => ({
      ...prev,
      baseBalance: nextBalance,
    }));

    setDailyCheckinState({
      lastClaimTime: currentTime,
      streak: nextStreak,
    });
    setNow(currentTime);

    if (uid) {
      void updateMinerFields(uid, {
        baseBalance: nextBalance,
        dailyCheckinLastClaim: currentTime,
        dailyCheckinStreak: nextStreak,
      })
        .then(() =>
          recordMinerActivity(uid, 'daily_checkin', DAILY_CHECKIN_REWARD, `Daily Check-in Day ${nextStreak}`)
        )
        .catch(() => {});
    }
  };

  const handleJoinTelegramTask = (
    event: React.MouseEvent<HTMLAnchorElement>,
    task: TelegramChannelTask
  ) => {
    triggerHaptic('light');
    const webApp = window.Telegram?.WebApp;
    if (webApp?.openTelegramLink) {
      event.preventDefault();
      try {
        webApp.openTelegramLink(task.url);
      } catch {
        // fallback ignored
      }
    }
    if (telegramTaskStatuses[task.id] === 'idle') {
      setTelegramTaskStatuses((prev) => ({ ...prev, [task.id]: 'ready_to_claim' }));
      const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
      if (uid) {
        const field = task.id === 'join_buildmining' ? 'taskJoinBuildmining' : 'taskJoinBuilders';
        void updateMinerFields(uid, { [field]: 'ready_to_claim' }).catch(() => {});
      }
    }
  };

  const handleClaimTelegramTask = (task: TelegramChannelTask) => {
    if (telegramTaskStatuses[task.id] !== 'ready_to_claim') return;
    triggerHaptic('heavy');
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
    const nextBalance = Number((miningState.baseBalance + task.reward).toFixed(4));

    setMiningState((prev) => ({
      ...prev,
      baseBalance: nextBalance,
    }));
    setTelegramTaskStatuses((prev) => ({
      ...prev,
      [task.id]: 'claimed',
    }));

    if (uid) {
      const field = task.id === 'join_buildmining' ? 'taskJoinBuildmining' : 'taskJoinBuilders';
      void updateMinerFields(uid, {
        baseBalance: nextBalance,
        [field]: 'claimed',
      })
        .then(() => recordMinerActivity(uid, 'telegram_task', task.reward, task.title))
        .catch(() => {});
    }
  };

  const handleVisitWebsiteTask = (
    event: React.MouseEvent<HTMLAnchorElement>,
    task: WebsiteVisitTask
  ) => {
    triggerHaptic('light');
    const webApp = window.Telegram?.WebApp;
    if (webApp?.openLink) {
      event.preventDefault();
      try {
        webApp.openLink(task.url);
      } catch {
        // fallback ignored
      }
    }
    if (websiteTaskStatuses[task.id] === 'idle') {
      setWebsiteTaskStatuses((prev) => ({ ...prev, [task.id]: 'ready_to_claim' }));
      const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
      if (uid) {
        const field = task.id === 'visit_dedust' ? 'taskVisitDedust' : 'taskVisitStonfi';
        void updateMinerFields(uid, { [field]: 'ready_to_claim' }).catch(() => {});
      }
    }
  };

  const handleClaimWebsiteTask = (task: WebsiteVisitTask) => {
    if (websiteTaskStatuses[task.id] !== 'ready_to_claim') return;
    triggerHaptic('heavy');
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
    const nextBalance = Number((miningState.baseBalance + task.reward).toFixed(4));

    setMiningState((prev) => ({
      ...prev,
      baseBalance: nextBalance,
    }));
    setWebsiteTaskStatuses((prev) => ({
      ...prev,
      [task.id]: 'claimed',
    }));

    if (uid) {
      const field = task.id === 'visit_dedust' ? 'taskVisitDedust' : 'taskVisitStonfi';
      void updateMinerFields(uid, {
        baseBalance: nextBalance,
        [field]: 'claimed',
      })
        .then(() => recordMinerActivity(uid, 'website_task', task.reward, task.title))
        .catch(() => {});
    }
  };

  const handleWalletButtonClick = async () => {
    triggerHaptic('light');
    if (wallet) {
      await tonConnectUI.disconnect();
    } else {
      await tonConnectUI.openModal();
    }
  };

  // Automatic TON payment to activate NFT Boost Packages without exposing receiver address
  const executeBoostPackPayment = useCallback(
    async (packId: BoostPackId) => {
      if (activeBoostPacks[packId] || payingPackId !== null) return;

      setPackErrors((prev) => ({ ...prev, [packId]: undefined }));
      setPayingPackId(packId);

      const { amountNanoton, storageKey, priceTon, title } = NFT_BOOST_PACK_CONFIG[packId];

      try {
        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 600,
          messages: [
            {
              address: TON_PAYMENT_RECEIVER,
              amount: amountNanoton,
            },
          ],
        };

        await tonConnectUI.sendTransaction(transaction);
        setActiveBoostPacks((prev) => ({ ...prev, [packId]: true }));
        try {
          localStorage.setItem(storageKey, 'true');
        } catch {
          // ignore storage errors
        }

        const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
        if (uid) {
          const packField = `boostPack${packId}` as
            | 'boostPack1'
            | 'boostPack2'
            | 'boostPack3'
            | 'boostPack4'
            | 'boostPack5';
          void updateMinerFields(uid, { [packField]: true })
            .then(() => recordMinerActivity(uid, 'boost_purchase', priceTon, title))
            .catch(() => {});
        }
      } catch {
        setPackErrors((prev) => ({
          ...prev,
          [packId]: 'Payment cancelled or not completed',
        }));
      } finally {
        setPayingPackId(null);
      }
    },
    [activeBoostPacks, payingPackId, tonConnectUI, cloudProfileReady, firebaseUser?.uid]
  );

  const handleBuyBoostPack = async (packId: BoostPackId) => {
    if (activeBoostPacks[packId] || payingPackId !== null) return;
    triggerHaptic('medium');
    setPackErrors((prev) => ({ ...prev, [packId]: undefined }));

    if (!wallet) {
      setPendingPaymentPackId(packId);
      await tonConnectUI.openModal();
      return;
    }

    await executeBoostPackPayment(packId);
  };

  // Auto-trigger TON payment immediately after wallet connects if user clicked Buy first
  useEffect(() => {
    if (wallet && pendingPaymentPackId !== null) {
      const targetPack = pendingPaymentPackId;
      setPendingPaymentPackId(null);
      void executeBoostPackPayment(targetPack);
    }
  }, [wallet, pendingPaymentPackId, executeBoostPackPayment]);

  // Clear pending purchase flag if user closes TON Connect modal without connecting
  useEffect(() => {
    const unsubscribe = tonConnectUI.onModalStateChange((state) => {
      if (
        state.status === 'closed' &&
        state.closeReason !== 'wallet-selected' &&
        !tonConnectUI.connected
      ) {
        setPendingPaymentPackId(null);
      }
    });
    return () => unsubscribe();
  }, [tonConnectUI]);

  const openBoostPackSheet = (packId: BoostPackId) => {
    triggerHaptic('light');
    setSheetImgError(false);
    setSheetImgUseFallback(false);
    setPackErrors((prev) => ({ ...prev, [packId]: undefined }));
    setSelectedPackId(packId);
  };

  const closeBoostPackSheet = useCallback(() => {
    setSelectedPackId(null);
  }, []);

  // Close half-page package sheet on Escape key
  useEffect(() => {
    if (selectedPackId === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeBoostPackSheet();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPackId, closeBoostPackSheet]);

  const selectedPack = selectedPackId ? NFT_BOOST_PACK_CONFIG[selectedPackId] : null;

  const officialUsername = tgUser?.username
    ? `@${tgUser.username}`
    : tgUser
    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
    : '@telegram_user';

  const userTwoLetterInitials = getFirstTwoUsernameChars(tgUser);

  return (
    <div className="min-h-screen bg-[#05080f] text-slate-100 flex flex-col justify-between selection:bg-amber-500/30 selection:text-amber-200">
      {/* Main Responsive Shell: Mobile-native feel on phones, centered high-craft frame on larger screens */}
      <div className="w-full max-w-md mx-auto min-h-screen flex flex-col justify-between border-x border-white/[0.06] bg-[#070b14] relative pt-14 pb-20 overflow-x-clip shadow-[0_0_80px_rgba(0,0,0,0.85)]">
        {/* Subtle Ambient Background Lighting */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-56 rounded-full bg-[#0098EA]/10 blur-[80px] z-0"
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-[44%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 rounded-full blur-[90px] transition-opacity duration-700 z-0 ${
            miningMetrics.isMining
              ? 'bg-amber-500/18 opacity-100'
              : 'bg-amber-500/10 opacity-75'
          }`}
        />

        {/* 1. FIXED TOP HEADER: App Name ("Build Mining") + TON Connect Wallet Button */}
        <header className="fixed top-0 left-0 right-0 z-40 max-w-md mx-auto h-14 px-4 bg-[#070b14]/90 backdrop-blur-xl border-b border-white/[0.07] border-x border-x-white/[0.06] flex items-center justify-between gap-4 shadow-[0_6px_20px_rgba(0,0,0,0.35)]">
          {/* Brand Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-display text-[17px] font-bold tracking-tight bg-gradient-to-r from-white via-slate-100 to-amber-200/90 bg-clip-text text-transparent whitespace-nowrap shrink-0">
              Build Mining
            </span>
          </div>

          {/* TON Connect Button with Official TON Diamond Emblem */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleWalletButtonClick}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer ${
                wallet && userFriendlyAddress
                  ? 'bg-slate-900/90 hover:bg-slate-800/90 text-amber-300 border border-amber-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_4px_14px_rgba(0,152,234,0.35),inset_0_1px_0_rgba(255,255,255,0.28)]'
              }`}
              title={wallet ? 'Disconnect TON Wallet' : 'Connect TON Wallet'}
            >
              {/* Official TON Diamond SVG Icon */}
              <svg
                className="w-3.5 h-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 4V21.2"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              {wallet && userFriendlyAddress ? (
                <>
                  <span className="font-mono-tabular">
                    {shortenTonAddress(userFriendlyAddress)}
                  </span>
                  <LogOut className="w-3.5 h-3.5 text-slate-400 ms-0.5" />
                </>
              ) : (
                <span>Connect Wallet</span>
              )}
            </button>
          </div>
        </header>

        {/* 2. SUB-HEADER BAR (Mining Page Only — Unframed): Telegram User Photo & Username + Two Frameless Icons */}
        {activeTab === 'mining' && (
          <section
            aria-label="User and actions bar"
            className="relative z-10 px-4 pt-3 pb-1 flex items-center justify-between gap-3"
          >
            {/* Side A: Official Telegram User Avatar (no outer frame) + Telegram Username */}
            <div className="flex items-center gap-3 min-h-[40px] text-left">
              <div className="relative w-9 h-9 rounded-full overflow-hidden bg-white/[0.06] flex items-center justify-center shrink-0">
                {!avatarError && tgUser?.photo_url ? (
                  <img
                    src={tgUser.photo_url}
                    alt={officialUsername}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-xs font-bold tracking-wider text-amber-300 uppercase select-none">
                    {userTwoLetterInitials}
                  </span>
                )}
              </div>
              <div className="flex flex-col items-start overflow-hidden">
                <span className="text-[13px] font-semibold text-white font-mono-tabular truncate max-w-[175px] leading-tight">
                  {officialUsername}
                </span>
                <span className="text-[11px] text-slate-400 truncate max-w-[175px] leading-tight mt-0.5">
                  {tgUser && (tgUser.first_name || tgUser.last_name)
                    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
                    : 'Telegram Miner'}
                </span>
              </div>
            </div>

            {/* Side B: Two Frameless Custom Icon Images (no pages yet — to be added later) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => triggerHaptic('light')}
                aria-label="Top Action 1"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-amber-400 transition-all duration-150 active:scale-90 cursor-pointer"
              >
                {!topIcon1Error ? (
                  <img
                    src={
                      topIcon1UseFallback
                        ? APP_IMAGES.topIcon1.fallback
                        : APP_IMAGES.topIcon1.primary
                    }
                    alt="Top Action Icon 1"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (!topIcon1UseFallback) {
                        setTopIcon1UseFallback(true);
                      } else {
                        setTopIcon1Error(true);
                      }
                    }}
                    className="w-7 h-7 object-contain select-none"
                  />
                ) : (
                  <Trophy className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => triggerHaptic('light')}
                aria-label="Top Action 2"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-amber-400 transition-all duration-150 active:scale-90 cursor-pointer"
              >
                {!topIcon2Error ? (
                  <img
                    src={
                      topIcon2UseFallback
                        ? APP_IMAGES.topIcon2.fallback
                        : APP_IMAGES.topIcon2.primary
                    }
                    alt="Top Action Icon 2"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (!topIcon2UseFallback) {
                        setTopIcon2UseFallback(true);
                      } else {
                        setTopIcon2Error(true);
                      }
                    }}
                    className="w-7 h-7 object-contain select-none"
                  />
                ) : (
                  <Bell className="w-5 h-5" />
                )}
              </button>
            </div>
          </section>
        )}

        {/* 3. MAIN CONTENT AREA */}
        <main className="relative z-10 flex-1 flex flex-col px-4 py-4">
          {activeTab === 'mining' && (
            <div className="flex-1 flex flex-col items-center justify-between gap-4">
              {/* 1. DISPLAY CARDS SLIDER AT THE TOP BEFORE THE LOGO */}
              <section
                aria-label="Display Cards Slider"
                className="w-full space-y-1.5"
              >
                <div
                  ref={sliderRef}
                  onScroll={() => {
                    const container = sliderRef.current;
                    if (!container) return;
                    const containerRect = container.getBoundingClientRect();
                    const containerCenter = containerRect.left + containerRect.width / 2;
                    let closestIdx = 0;
                    let minDistance = Infinity;
                    Array.from(container.children).forEach((child, idx) => {
                      const rect = child.getBoundingClientRect();
                      const childCenter = rect.left + rect.width / 2;
                      const dist = Math.abs(containerCenter - childCenter);
                      if (dist < minDistance) {
                        minDistance = dist;
                        closestIdx = idx;
                      }
                    });
                    if (closestIdx !== activeCardIndex) {
                      setActiveCardIndex(closestIdx);
                    }
                  }}
                  className="w-full flex items-stretch gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar touch-pan-x pt-7 pb-1.5"
                >
                  {/* Card 1: Telegram Blue — Buy NFT Card to Boost Mining + Buy Now with Arrow + Unframed Top-Breakout Transparent Image */}
                  <div
                    onClick={() => {
                      triggerHaptic('medium');
                      setActiveCardIndex(0);
                      setActiveTab('nft');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveTab('nft');
                      }
                    }}
                    className="group relative overflow-visible w-full shrink-0 snap-center min-h-[118px] rounded-2xl bg-[linear-gradient(135deg,#0077B5_0%,#0098EA_52%,#29B6F6_100%)] border border-sky-200/35 px-4 py-3.5 flex items-center justify-between gap-2 shadow-[0_10px_28px_-6px_rgba(0,152,234,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)] cursor-pointer active:scale-[0.99] transition-all duration-150"
                  >
                    {/* White Stars Background Layer */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-0"
                    >
                      {/* Subtle glossy top-left sheen */}
                      <div className="absolute -top-12 -left-12 w-40 h-40 rounded-full bg-white/15 blur-2xl" />
                      {/* 4-Point & 5-Point White Stars across the card */}
                      <svg
                        className="absolute top-2.5 left-3 w-3.5 h-3.5 text-white/75 drop-shadow-[0_0_4px_rgba(255,255,255,0.6)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="absolute top-4 left-[38%] w-4 h-4 text-white/90 drop-shadow-[0_0_6px_rgba(255,255,255,0.8)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="absolute bottom-3 left-[46%] w-3 h-3 text-white/80 drop-shadow-[0_0_5px_rgba(255,255,255,0.7)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <svg
                        className="absolute top-2.5 right-[34%] w-5 h-5 text-white/95 drop-shadow-[0_0_8px_rgba(255,255,255,0.85)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="absolute bottom-4 right-[30%] w-3.5 h-3.5 text-white/85 drop-shadow-[0_0_5px_rgba(255,255,255,0.7)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="absolute top-1/2 left-[24%] w-2.5 h-2.5 text-white/70"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <svg
                        className="absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white/75"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="absolute top-3 right-3 w-4 h-4 text-white/90 drop-shadow-[0_0_6px_rgba(255,255,255,0.8)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="absolute bottom-2.5 right-4 w-3 h-3 text-white/85"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                    </div>

                    {/* Left Content: Heading + "Buy Now" with Arrow */}
                    <div className="flex flex-col justify-between items-start space-y-2.5 text-left flex-1 min-w-0 z-10 pr-32 sm:pr-36">
                      <h3 className="font-display text-[15px] sm:text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                        Buy NFT Card to Boost Mining
                      </h3>
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0077B5] bg-white hover:bg-sky-50 px-3.5 py-1.5 rounded-xl shadow-sm transition-all whitespace-nowrap">
                        <span>Buy Now</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </span>
                    </div>

                    {/* Side Unframed Transparent Image: Larger and breaking out above the top edge of the card */}
                    <div className="absolute -top-7 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                      {!nftImgError ? (
                        <img
                          src={
                            nftImgUseFallback
                              ? APP_IMAGES.nftBoosterCard.fallback
                              : APP_IMAGES.nftBoosterCard.primary
                          }
                          alt="NFT Mining Booster Card"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            if (!nftImgUseFallback) {
                              setNftImgUseFallback(true);
                            } else {
                              setNftImgError(true);
                            }
                          }}
                          className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <Gem className="w-16 h-16 text-amber-300 drop-shadow-md" />
                      )}
                    </div>
                  </div>

                  {/* Cards 2, 3, 4: Sleek Glassmorphic Empty Display Cards ready for upcoming content */}
                  {[1, 2, 3].map((cardIdx) => (
                    <div
                      key={cardIdx}
                      className="w-full shrink-0 snap-center min-h-[118px] rounded-2xl bg-gradient-to-b from-white/[0.04] to-white/[0.015] border border-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-4 flex flex-col justify-between transition-colors"
                    />
                  ))}
                </div>

                {/* Interactive Slider Pagination Indicators */}
                <div className="flex items-center justify-center gap-1.5">
                  {[0, 1, 2, 3].map((cardIdx) => (
                    <button
                      key={cardIdx}
                      type="button"
                      aria-label={`Card ${cardIdx + 1}`}
                      onClick={() => {
                        triggerHaptic('light');
                        setActiveCardIndex(cardIdx);
                        const container = sliderRef.current;
                        const targetCard = container?.children[cardIdx] as HTMLElement | undefined;
                        targetCard?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'nearest',
                          inline: 'center',
                        });
                      }}
                      className="min-w-[26px] min-h-[24px] flex items-center justify-center cursor-pointer focus:outline-none"
                    >
                      <span
                        className={`h-1.5 rounded-full transition-all duration-200 ${
                          activeCardIndex === cardIdx
                            ? 'w-6 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                            : 'w-2 bg-slate-700/90 hover:bg-slate-500'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </section>

              {/* 2. CENTER LOGO / EMBLEM (Unframed Transparent Logo with Ambient Backlight) */}
              <div className="relative flex flex-col items-center justify-center my-0.5">
                {/* Soft Pedestal Glow behind transparent logo */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute w-52 h-52 sm:w-56 sm:h-56 rounded-full blur-2xl transition-all duration-700 ${
                    miningMetrics.isMining
                      ? 'bg-amber-400/20 scale-110'
                      : 'bg-amber-500/10 scale-100'
                  }`}
                />

                {!logoError ? (
                  <img
                    src={LOGO_GIF_CANDIDATES[logoCandidateIdx]}
                    alt="Build Mining Animated Logo"
                    loading="eager"
                    decoding="async"
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (logoCandidateIdx < LOGO_GIF_CANDIDATES.length - 1) {
                        setLogoCandidateIdx((prev) => prev + 1);
                      } else {
                        setLogoError(true);
                      }
                    }}
                    className={`relative z-10 w-56 h-56 sm:w-64 sm:h-64 object-contain drop-shadow-[0_20px_36px_rgba(0,0,0,0.6)] select-none transition-transform duration-700 ${
                      miningMetrics.isMining ? 'scale-105' : 'scale-100'
                    }`}
                  />
                ) : (
                  <div className="relative z-10 w-56 h-56 sm:w-64 sm:h-64 flex flex-col items-center justify-center text-amber-400">
                    <Pickaxe className="w-20 h-20 mb-2" />
                    <span className="font-display font-bold text-lg">BUILD</span>
                  </div>
                )}
              </div>

              {/* 3. BALANCE BELOW LOGO */}
              <div className="text-center space-y-1">
                <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-400">
                  <span>Total Balance</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-amber-400/90">
                    +{effectiveRewardPer24h} BUILD / 24h
                  </span>
                </div>

                <div className="flex items-baseline justify-center gap-2 font-mono-tabular">
                  <span className="text-3xl sm:text-4xl font-bold tracking-tight bg-gradient-to-b from-white via-white to-slate-300 bg-clip-text text-transparent drop-shadow-sm">
                    {miningMetrics.displayBalance.toLocaleString('en-US', {
                      minimumFractionDigits: 4,
                      maximumFractionDigits: 4,
                    })}
                  </span>
                  <span className="text-sm font-bold tracking-wider text-amber-400">
                    BUILD
                  </span>
                </div>

                <p className="text-xs text-slate-400 font-mono-tabular">
                  {miningMetrics.isMining
                    ? `Session Earned: +${miningMetrics.earnedThisSession.toFixed(4)} BUILD`
                    : miningMetrics.isCompleted
                    ? `Cycle Completed · Claim +${effectiveRewardPer24h} BUILD`
                    : '24-Hour Cloud Mining Ready'}
                </p>
              </div>

              {/* 4. START 24-HOUR MINING BUTTON BELOW BALANCE */}
              <div className="w-full space-y-2.5">
                <button
                  type="button"
                  onClick={handleMiningAction}
                  disabled={miningMetrics.isMining}
                  className={`relative overflow-hidden w-full min-h-[54px] px-6 py-3.5 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center gap-3 transition-all duration-150 whitespace-nowrap shrink-0 ${
                    miningMetrics.isMining
                      ? 'bg-white/[0.04] text-slate-100 border border-amber-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] cursor-default'
                      : miningMetrics.isCompleted
                      ? 'bg-gradient-to-b from-emerald-400 to-emerald-500 hover:from-emerald-300 hover:to-emerald-400 text-slate-950 shadow-[0_8px_24px_-4px_rgba(16,185,129,0.45),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-[0.98] cursor-pointer'
                      : 'bg-gradient-to-b from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_8px_24px_-4px_rgba(245,158,11,0.45),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-[0.98] cursor-pointer'
                  }`}
                >
                  {miningMetrics.isMining ? (
                    <>
                      <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                      <span>Mining Active</span>
                      <span aria-hidden="true" className="text-slate-500">
                        ·
                      </span>
                      <span className="font-mono-tabular text-amber-300 tracking-wide">
                        {formatCountdown(miningMetrics.remainingMs)}
                      </span>
                    </>
                  ) : miningMetrics.isCompleted ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span>Claim &amp; Start New 24h Cycle</span>
                    </>
                  ) : (
                    <>
                      <Pickaxe className="w-5 h-5 shrink-0" />
                      <span>Start Mining (Every 24h)</span>
                    </>
                  )}
                </button>

                {/* Sleek illuminated progress bar under button */}
                <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden p-[1px]">
                  <div
                    className="bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 h-full rounded-full transition-all duration-300 shadow-[0_0_10px_rgba(245,158,11,0.6)]"
                    style={{ width: `${miningMetrics.progressPct}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TASKS PAGE */}
          {activeTab === 'tasks' && (
            <section aria-label="Tasks" className="flex-1 w-full flex flex-col pt-1 pb-4">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <h1 className="font-display text-lg font-bold tracking-tight text-white">
                  Tasks
                </h1>
                <span className="text-xs text-slate-400">Earn extra BUILD</span>
              </div>

              {/* Frameless Daily Check-in Task Row (no outer box/border frame) */}
              <div className="w-full py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  {/* Frameless Custom Icon */}
                  <div className="w-11 h-11 flex items-center justify-center shrink-0">
                    {!dailyCheckinIconError ? (
                      <img
                        src={
                          dailyCheckinIconUseFallback
                            ? APP_IMAGES.taskDailyCheckin.fallback
                            : APP_IMAGES.taskDailyCheckin.primary
                        }
                        alt="Daily Check-in"
                        referrerPolicy="no-referrer"
                        onError={() => {
                          if (!dailyCheckinIconUseFallback) {
                            setDailyCheckinIconUseFallback(true);
                          } else {
                            setDailyCheckinIconError(true);
                          }
                        }}
                        className="w-11 h-11 object-contain select-none"
                      />
                    ) : (
                      <CalendarCheck2 className="w-8 h-8 text-amber-400" />
                    )}
                  </div>

                  {/* Task Title & Reward Info */}
                  <div className="min-w-0 flex-1 text-left">
                    <h2 className="font-display text-[15px] font-semibold text-white truncate leading-snug">
                      Daily Check-in
                    </h2>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 font-mono-tabular">
                      <span className="font-semibold text-amber-400">
                        +{DAILY_CHECKIN_REWARD} BUILD
                      </span>
                      {dailyCheckinMetrics.streak > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Day {dailyCheckinMetrics.streak}</span>
                        </>
                      )}
                      {!dailyCheckinMetrics.canClaim && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatCountdown(dailyCheckinMetrics.remainingMs)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Check-in Action Button */}
                <button
                  type="button"
                  onClick={handleDailyCheckin}
                  disabled={!dailyCheckinMetrics.canClaim}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all duration-150 whitespace-nowrap shrink-0 ${
                    dailyCheckinMetrics.canClaim
                      ? 'bg-gradient-to-b from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_6px_16px_-4px_rgba(245,158,11,0.45)] active:scale-[0.97] cursor-pointer'
                      : 'bg-emerald-500/15 text-emerald-300 cursor-default'
                  }`}
                >
                  {dailyCheckinMetrics.canClaim ? (
                    <span>Check in</span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Done</span>
                    </>
                  )}
                </button>
              </div>

              {/* Frameless Join Telegram Channel Task Rows */}
              {TELEGRAM_CHANNEL_TASKS.map((task) => {
                const status = telegramTaskStatuses[task.id];
                return (
                  <div
                    key={task.id}
                    className="w-full py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      {/* Frameless Custom Telegram Icon */}
                      <div className="w-11 h-11 flex items-center justify-center shrink-0">
                        {!telegramTaskIconError ? (
                          <img
                            src={
                              telegramTaskIconUseFallback
                                ? APP_IMAGES.taskTelegram.fallback
                                : APP_IMAGES.taskTelegram.primary
                            }
                            alt={task.title}
                            referrerPolicy="no-referrer"
                            onError={() => {
                              if (!telegramTaskIconUseFallback) {
                                setTelegramTaskIconUseFallback(true);
                              } else {
                                setTelegramTaskIconError(true);
                              }
                            }}
                            className="w-11 h-11 object-contain select-none"
                          />
                        ) : (
                          <svg
                            className="w-8 h-8 text-[#29B6F6]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden="true"
                          >
                            <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
                          </svg>
                        )}
                      </div>

                      {/* Task Title, Reward & Channel Handle */}
                      <div className="min-w-0 flex-1 text-left">
                        <h2 className="font-display text-[15px] font-semibold text-white truncate leading-snug">
                          {task.title}
                        </h2>
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 font-mono-tabular">
                          <span className="font-semibold text-amber-400">
                            +{task.reward} BUILD
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{task.handle}</span>
                        </div>
                      </div>
                    </div>

                    {/* Action Control: Join -> Claim -> Done */}
                    {status === 'idle' ? (
                      <a
                        href={task.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => handleJoinTelegramTask(e, task)}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_6px_16px_-4px_rgba(0,152,234,0.45)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0"
                      >
                        <span>Join</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ) : status === 'ready_to_claim' ? (
                      <button
                        type="button"
                        onClick={() => handleClaimTelegramTask(task)}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-gradient-to-b from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_6px_16px_-4px_rgba(245,158,11,0.45)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Claim</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-emerald-500/15 text-emerald-300 cursor-default whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Done</span>
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Frameless Website Visit Task Rows (DeDust & STON.fi) */}
              {WEBSITE_VISIT_TASKS.map((task) => {
                const status = websiteTaskStatuses[task.id];
                const hasIconError = websiteTaskIconErrors[task.id];
                const useIconFallback = websiteTaskIconFallbacks[task.id];
                return (
                  <div
                    key={task.id}
                    className="w-full py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      {/* Frameless Custom Website Icon */}
                      <div className="w-11 h-11 flex items-center justify-center shrink-0">
                        {!hasIconError ? (
                          <img
                            src={useIconFallback ? task.imageFallback : task.imagePrimary}
                            alt={task.title}
                            referrerPolicy="no-referrer"
                            onError={() => {
                              if (!useIconFallback) {
                                setWebsiteTaskIconFallbacks((prev) => ({
                                  ...prev,
                                  [task.id]: true,
                                }));
                              } else {
                                setWebsiteTaskIconErrors((prev) => ({
                                  ...prev,
                                  [task.id]: true,
                                }));
                              }
                            }}
                            className="w-11 h-11 object-contain select-none"
                          />
                        ) : (
                          <Globe className="w-8 h-8 text-sky-400" />
                        )}
                      </div>

                      {/* Task Title, Reward & Website Domain */}
                      <div className="min-w-0 flex-1 text-left">
                        <h2 className="font-display text-[15px] font-semibold text-white truncate leading-snug">
                          {task.title}
                        </h2>
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 font-mono-tabular">
                          <span className="font-semibold text-amber-400">
                            +{task.reward} BUILD
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{task.domain}</span>
                        </div>
                      </div>
                    </div>

                    {/* Action Control: Visit -> Claim -> Done */}
                    {status === 'idle' ? (
                      <a
                        href={task.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => handleVisitWebsiteTask(e, task)}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_6px_16px_-4px_rgba(0,152,234,0.45)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0"
                      >
                        <span>Visit</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ) : status === 'ready_to_claim' ? (
                      <button
                        type="button"
                        onClick={() => handleClaimWebsiteTask(task)}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-gradient-to-b from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_6px_16px_-4px_rgba(245,158,11,0.45)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Claim</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-emerald-500/15 text-emerald-300 cursor-default whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Done</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {activeTab === 'referral' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16">
              {/* Intentionally left empty per user request */}
            </div>
          )}

          {/* NFT PAGE: Card 1 (Blue Mining Boost Package - 1 TON) + 4 empty cards below */}
          {activeTab === 'nft' && (
            <section
              aria-label="NFT Cards"
              className="flex-1 w-full flex flex-col gap-3.5 pt-7 pb-4"
            >
              {/* Card 1: Blue Mining Boost Package — Twinkling White Stars + Auto 1 TON Payment + Top-Breakout Transparent Image */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet(1)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet(1);
                  }
                }}
                className="group relative overflow-visible w-full min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)] border border-sky-200/35 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(0,152,234,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Animated Twinkling White Stars Layer (appear & disappear smoothly) */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-white/15 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-2.5 left-4 w-3.5 h-3.5 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-4 left-[42%] w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-3.5 left-[48%] w-3 h-3 text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-3 right-[34%] w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 left-[28%] w-2.5 h-2.5 text-white"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-2.5 right-3.5 w-4 h-4 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3 h-3 text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Left Content: Package Title + Speed Boost Subtitle + Auto 1 TON Pay Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      Mining Boost Package
                    </h3>
                    <p className="text-xs text-sky-100/90 font-medium mt-0.5">
                      {NFT_BOOST_PACK_CONFIG[1].speedLabel} Mining Speed · +{NFT_BOOST_PACK_CONFIG[1].bonusPer24h} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openBoostPackSheet(1);
                      }}
                      disabled={activeBoostPacks[1] || payingPackId !== null}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        activeBoostPacks[1]
                          ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-200/45 cursor-default'
                          : payingPackId === 1
                          ? 'bg-white/85 text-[#0077B5] cursor-wait'
                          : 'bg-white hover:bg-sky-50 text-[#0077B5] shadow-[0_4px_14px_rgba(0,0,0,0.18)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {activeBoostPacks[1] ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Package Activated</span>
                        </>
                      ) : payingPackId === 1 ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Confirming...</span>
                        </>
                      ) : (
                        <>
                          <svg
                            className="w-3.5 h-3.5 shrink-0"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M12 4V21.2"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="font-mono-tabular">1 TON</span>
                        </>
                      )}
                    </button>

                    {packErrors[1] && (
                      <span className="text-[11px] text-amber-200 font-medium">
                        {packErrors[1]}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right Side: Larger Unframed Transparent Image breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!boostPack1ImgError ? (
                    <img
                      src={
                        boostPack1ImgUseFallback
                          ? APP_IMAGES.nftBoostPack1.fallback
                          : APP_IMAGES.nftBoostPack1.primary
                      }
                      alt="Mining Boost Package"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!boostPack1ImgUseFallback) {
                          setBoostPack1ImgUseFallback(true);
                        } else {
                          setBoostPack1ImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Zap className="w-16 h-16 text-white/90 drop-shadow-[0_8px_18px_rgba(255,255,255,0.35)]" />
                  )}
                </div>
              </div>

              {/* Card 2: Milky White Pro Boost Package — Harmonious Twinkling Snowflakes + Auto 2 TON Payment + Top-Breakout Transparent Image */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet(2)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet(2);
                  }
                }}
                className="group relative overflow-visible w-full mt-6 min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#FFFFFF_0%,#F4F7FB_52%,#E5EFFA_100%)] border border-white/85 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(203,225,248,0.32),inset_0_1px_1px_rgba(255,255,255,1)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Animated Harmonious Snowflakes Background Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-sky-200/35 blur-2xl" />
                  <div className="absolute -bottom-10 right-12 w-36 h-36 rounded-full bg-blue-100/50 blur-2xl" />
                  <Snowflake className="animate-star-twinkle-1 absolute top-2.5 left-4 w-3.5 h-3.5 text-sky-400/80" />
                  <Snowflake className="animate-star-twinkle-2 absolute top-4 left-[42%] w-4 h-4 text-sky-500/75" />
                  <Snowflake className="animate-star-twinkle-3 absolute bottom-3 left-[47%] w-3.5 h-3.5 text-blue-400/70" />
                  <Snowflake className="animate-star-twinkle-4 absolute top-3 right-[35%] w-5 h-5 text-sky-400/85" />
                  <Snowflake className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-4 h-4 text-slate-400/70" />
                  <Snowflake className="animate-star-twinkle-6 absolute top-1/2 left-[27%] w-3 h-3 text-sky-400/70" />
                  <Snowflake className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-3 h-3 text-blue-400/65" />
                  <Snowflake className="animate-star-twinkle-5 absolute top-2.5 right-3.5 w-4 h-4 text-sky-500/75" />
                  <Snowflake className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3.5 h-3.5 text-sky-400/80" />
                </div>

                {/* Left Content: Package Title + Speed Boost Subtitle + Auto 2 TON Pay Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 leading-snug tracking-tight">
                      Pro Mining Boost
                    </h3>
                    <p className="text-xs text-slate-600 font-medium mt-0.5">
                      {NFT_BOOST_PACK_CONFIG[2].speedLabel} Mining Speed · +{NFT_BOOST_PACK_CONFIG[2].bonusPer24h} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openBoostPackSheet(2);
                      }}
                      disabled={activeBoostPacks[2] || payingPackId !== null}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        activeBoostPacks[2]
                          ? 'bg-emerald-600/15 text-emerald-800 border border-emerald-600/30 cursor-default'
                          : payingPackId === 2
                          ? 'bg-slate-800 text-white cursor-wait'
                          : 'bg-gradient-to-r from-slate-900 to-slate-800 hover:from-slate-800 hover:to-slate-700 text-white shadow-[0_6px_16px_rgba(15,23,42,0.22)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {activeBoostPacks[2] ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span>Package Activated</span>
                        </>
                      ) : payingPackId === 2 ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Confirming...</span>
                        </>
                      ) : (
                        <>
                          <svg
                            className="w-3.5 h-3.5 shrink-0 text-sky-400"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M12 4V21.2"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="font-mono-tabular">2 TON</span>
                        </>
                      )}
                    </button>

                    {packErrors[2] && (
                      <span className="text-[11px] text-rose-600 font-medium">
                        {packErrors[2]}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right Side: Larger Unframed Transparent Image breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!boostPack2ImgError ? (
                    <img
                      src={
                        boostPack2ImgUseFallback
                          ? APP_IMAGES.nftBoostPack2.fallback
                          : APP_IMAGES.nftBoostPack2.primary
                      }
                      alt="Pro Mining Boost Package"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!boostPack2ImgUseFallback) {
                          setBoostPack2ImgUseFallback(true);
                        } else {
                          setBoostPack2ImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(15,23,42,0.3)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Snowflake className="w-16 h-16 text-sky-500/85 drop-shadow-[0_8px_18px_rgba(56,189,248,0.35)]" />
                  )}
                </div>
              </div>

              {/* Card 3: Gold Mining Boost Package — Harmonious Twinkling Golden Stars + Auto 5 TON Payment + Top-Breakout Transparent Image */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet(3)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet(3);
                  }
                }}
                className="group relative overflow-visible w-full mt-6 min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#8F5B08_0%,#D49514_48%,#F5C84B_100%)] border border-amber-200/50 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(245,158,11,0.45),inset_0_1px_1px_rgba(255,248,214,0.55)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Animated Harmonious Golden Stars Background Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-amber-200/25 blur-2xl" />
                  <div className="absolute -bottom-10 right-12 w-36 h-36 rounded-full bg-yellow-300/20 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-2.5 left-4 w-3.5 h-3.5 text-yellow-200 drop-shadow-[0_0_7px_rgba(254,240,138,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-4 left-[42%] w-4 h-4 text-amber-100 drop-shadow-[0_0_8px_rgba(253,224,71,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-3.5 left-[48%] w-3.5 h-3.5 text-yellow-300 drop-shadow-[0_0_6px_rgba(250,204,21,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-3 right-[35%] w-5 h-5 text-yellow-100 drop-shadow-[0_0_9px_rgba(254,240,138,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-amber-200 drop-shadow-[0_0_7px_rgba(253,224,71,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 left-[27%] w-3 h-3 text-yellow-200 drop-shadow-[0_0_6px_rgba(254,240,138,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-amber-100"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-2.5 right-3.5 w-4 h-4 text-yellow-200 drop-shadow-[0_0_7px_rgba(254,240,138,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3.5 h-3.5 text-yellow-100 drop-shadow-[0_0_6px_rgba(253,224,71,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Left Content: Package Title + Speed Boost Subtitle + Auto 5 TON Pay Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      Gold Mining Boost
                    </h3>
                    <p className="text-xs text-amber-50/95 font-medium mt-0.5">
                      {NFT_BOOST_PACK_CONFIG[3].speedLabel} Mining Speed · +{NFT_BOOST_PACK_CONFIG[3].bonusPer24h} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openBoostPackSheet(3);
                      }}
                      disabled={activeBoostPacks[3] || payingPackId !== null}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        activeBoostPacks[3]
                          ? 'bg-emerald-950/45 text-emerald-100 border border-emerald-200/45 cursor-default'
                          : payingPackId === 3
                          ? 'bg-slate-900/90 text-amber-200 cursor-wait'
                          : 'bg-slate-950 hover:bg-slate-900 text-amber-300 border border-amber-200/35 shadow-[0_6px_16px_rgba(0,0,0,0.28)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {activeBoostPacks[3] ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Package Activated</span>
                        </>
                      ) : payingPackId === 3 ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Confirming...</span>
                        </>
                      ) : (
                        <>
                          <svg
                            className="w-3.5 h-3.5 shrink-0 text-amber-300"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M12 4V21.2"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="font-mono-tabular">5 TON</span>
                        </>
                      )}
                    </button>

                    {packErrors[3] && (
                      <span className="text-[11px] text-white font-medium drop-shadow-sm">
                        {packErrors[3]}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right Side: Larger Unframed Transparent Image breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!boostPack3ImgError ? (
                    <img
                      src={
                        boostPack3ImgUseFallback
                          ? APP_IMAGES.nftBoostPack3.fallback
                          : APP_IMAGES.nftBoostPack3.primary
                      }
                      alt="Gold Mining Boost Package"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!boostPack3ImgUseFallback) {
                          setBoostPack3ImgUseFallback(true);
                        } else {
                          setBoostPack3ImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.42)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Crown className="w-16 h-16 text-amber-100 drop-shadow-[0_8px_18px_rgba(253,224,71,0.45)]" />
                  )}
                </div>
              </div>

              {/* Card 4: Silver Mining Boost Package — Harmonious Twinkling Silver Stars + Auto 6 TON Payment + Top-Breakout Transparent Image */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet(4)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet(4);
                  }
                }}
                className="group relative overflow-visible w-full mt-6 min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#525B69_0%,#8A95A5_46%,#D3DCE6_100%)] border border-slate-200/55 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(148,163,184,0.42),inset_0_1px_1px_rgba(255,255,255,0.65)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Animated Harmonious Silver Stars Background Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-white/20 blur-2xl" />
                  <div className="absolute -bottom-10 right-12 w-36 h-36 rounded-full bg-slate-200/25 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-2.5 left-4 w-3.5 h-3.5 text-slate-100 drop-shadow-[0_0_7px_rgba(226,232,240,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-4 left-[42%] w-4 h-4 text-white drop-shadow-[0_0_8px_rgba(241,245,249,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-3.5 left-[48%] w-3.5 h-3.5 text-slate-200 drop-shadow-[0_0_6px_rgba(226,232,240,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-3 right-[35%] w-5 h-5 text-white drop-shadow-[0_0_9px_rgba(248,250,252,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-slate-100 drop-shadow-[0_0_7px_rgba(226,232,240,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 left-[27%] w-3 h-3 text-slate-200 drop-shadow-[0_0_6px_rgba(241,245,249,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white/90"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-2.5 right-3.5 w-4 h-4 text-slate-100 drop-shadow-[0_0_7px_rgba(241,245,249,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3.5 h-3.5 text-white drop-shadow-[0_0_6px_rgba(226,232,240,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Left Content: Package Title + Speed Boost Subtitle + Auto 6 TON Pay Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      Silver Mining Boost
                    </h3>
                    <p className="text-xs text-slate-100/95 font-medium mt-0.5">
                      {NFT_BOOST_PACK_CONFIG[4].speedLabel} Mining Speed · +{NFT_BOOST_PACK_CONFIG[4].bonusPer24h} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openBoostPackSheet(4);
                      }}
                      disabled={activeBoostPacks[4] || payingPackId !== null}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        activeBoostPacks[4]
                          ? 'bg-emerald-950/45 text-emerald-100 border border-emerald-200/45 cursor-default'
                          : payingPackId === 4
                          ? 'bg-slate-900/90 text-slate-200 cursor-wait'
                          : 'bg-slate-950 hover:bg-slate-900 text-slate-100 border border-slate-200/35 shadow-[0_6px_16px_rgba(0,0,0,0.28)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {activeBoostPacks[4] ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Package Activated</span>
                        </>
                      ) : payingPackId === 4 ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Confirming...</span>
                        </>
                      ) : (
                        <>
                          <svg
                            className="w-3.5 h-3.5 shrink-0 text-slate-200"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M12 4V21.2"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="font-mono-tabular">6 TON</span>
                        </>
                      )}
                    </button>

                    {packErrors[4] && (
                      <span className="text-[11px] text-white font-medium drop-shadow-sm">
                        {packErrors[4]}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right Side: Larger Unframed Transparent Image breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!boostPack4ImgError ? (
                    <img
                      src={
                        boostPack4ImgUseFallback
                          ? APP_IMAGES.nftBoostPack4.fallback
                          : APP_IMAGES.nftBoostPack4.primary
                      }
                      alt="Silver Mining Boost Package"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!boostPack4ImgUseFallback) {
                          setBoostPack4ImgUseFallback(true);
                        } else {
                          setBoostPack4ImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.42)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Gem className="w-16 h-16 text-slate-100 drop-shadow-[0_8px_18px_rgba(226,232,240,0.45)]" />
                  )}
                </div>
              </div>

              {/* Card 5: Brown / Bronze Mining Boost Package — Harmonious Twinkling Stars + Auto 8 TON Payment + Top-Breakout Transparent Image */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet(5)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet(5);
                  }
                }}
                className="group relative overflow-visible w-full mt-6 min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#4E2A14_0%,#7C4422_48%,#B87344_100%)] border border-orange-200/45 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(124,68,34,0.48),inset_0_1px_1px_rgba(255,228,196,0.45)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Animated Harmonious Stars Background Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-orange-200/20 blur-2xl" />
                  <div className="absolute -bottom-10 right-12 w-36 h-36 rounded-full bg-amber-300/15 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-2.5 left-4 w-3.5 h-3.5 text-orange-100 drop-shadow-[0_0_7px_rgba(254,215,170,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-4 left-[42%] w-4 h-4 text-amber-100 drop-shadow-[0_0_8px_rgba(253,186,116,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-3.5 left-[48%] w-3.5 h-3.5 text-orange-200 drop-shadow-[0_0_6px_rgba(254,215,170,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-3 right-[35%] w-5 h-5 text-orange-50 drop-shadow-[0_0_9px_rgba(254,215,170,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-amber-200 drop-shadow-[0_0_7px_rgba(253,186,116,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 left-[27%] w-3 h-3 text-orange-200 drop-shadow-[0_0_6px_rgba(254,215,170,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-orange-100"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-2.5 right-3.5 w-4 h-4 text-orange-100 drop-shadow-[0_0_7px_rgba(254,215,170,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3.5 h-3.5 text-amber-100 drop-shadow-[0_0_6px_rgba(253,186,116,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Left Content: Package Title + Speed Boost Subtitle + Auto 8 TON Pay Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      Bronze Mining Boost
                    </h3>
                    <p className="text-xs text-orange-100/95 font-medium mt-0.5">
                      {NFT_BOOST_PACK_CONFIG[5].speedLabel} Mining Speed · +{NFT_BOOST_PACK_CONFIG[5].bonusPer24h} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openBoostPackSheet(5);
                      }}
                      disabled={activeBoostPacks[5] || payingPackId !== null}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        activeBoostPacks[5]
                          ? 'bg-emerald-950/50 text-emerald-100 border border-emerald-200/45 cursor-default'
                          : payingPackId === 5
                          ? 'bg-[#2B170C] text-orange-200 cursor-wait'
                          : 'bg-[#1E1008] hover:bg-[#2B170C] text-orange-200 border border-orange-200/35 shadow-[0_6px_16px_rgba(0,0,0,0.32)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {activeBoostPacks[5] ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Package Activated</span>
                        </>
                      ) : payingPackId === 5 ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Confirming...</span>
                        </>
                      ) : (
                        <>
                          <svg
                            className="w-3.5 h-3.5 shrink-0 text-orange-200"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M12 4V21.2"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="font-mono-tabular">8 TON</span>
                        </>
                      )}
                    </button>

                    {packErrors[5] && (
                      <span className="text-[11px] text-white font-medium drop-shadow-sm">
                        {packErrors[5]}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right Side: Larger Unframed Transparent Image breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!boostPack5ImgError ? (
                    <img
                      src={
                        boostPack5ImgUseFallback
                          ? APP_IMAGES.nftBoostPack5.fallback
                          : APP_IMAGES.nftBoostPack5.primary
                      }
                      alt="Bronze Mining Boost Package"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!boostPack5ImgUseFallback) {
                          setBoostPack5ImgUseFallback(true);
                        } else {
                          setBoostPack5ImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Crown className="w-16 h-16 text-orange-100 drop-shadow-[0_8px_18px_rgba(254,215,170,0.45)]" />
                  )}
                </div>
              </div>
            </section>
          )}
        </main>

        {/* 4. FIXED BOTTOM NAVIGATION BAR (Mining, Tasks, Referral, NFT) */}
        <nav
          aria-label="Main Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 max-w-md mx-auto h-16 bg-[#070b14]/90 backdrop-blur-xl border-t border-white/[0.07] grid grid-cols-4 items-center px-2 shadow-[0_-8px_24px_rgba(0,0,0,0.4)]"
        >
          {(
            [
              { id: 'mining', label: 'Mining', Icon: Pickaxe },
              { id: 'tasks', label: 'Tasks', Icon: ClipboardList },
              { id: 'referral', label: 'Referral', Icon: Users },
              { id: 'nft', label: 'NFT', Icon: Gem },
            ] as const
          ).map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab(id);
                }}
                className={`relative min-h-[48px] flex flex-col items-center justify-center rounded-xl transition-all duration-150 cursor-pointer ${
                  isActive
                    ? 'text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-2 w-6 h-0.5 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]"
                  />
                )}
                <Icon
                  className={`w-5 h-5 transition-transform duration-150 ${
                    isActive ? '-translate-y-0.5 drop-shadow-[0_0_8px_rgba(251,191,36,0.35)]' : ''
                  }`}
                />
                <span className="text-[11px] font-semibold mt-1 whitespace-nowrap tracking-tight">
                  {label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* 5. HALF-PAGE BOTTOM SHEET FOR NFT BOOST PACKAGES */}
        {selectedPackId !== null && selectedPack && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedPack.title}
            onClick={closeBoostPackSheet}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-t-[28px] overflow-hidden shadow-[0_-20px_60px_rgba(0,0,0,0.85)] animate-sheet-slide-up border-t border-white/15"
            >
              {/* Upper Colored Section: Matches Selected Package Color + Animated Particles + Large Transparent Image */}
              <div
                className={`relative px-5 pt-3 pb-10 flex flex-col items-center justify-center overflow-hidden ${selectedPack.headerGradientClass}`}
              >
                {/* Ambient Twinkling Particles matching the selected package */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div
                    className={`absolute -top-12 -left-10 w-44 h-44 rounded-full blur-2xl ${
                      selectedPack.isLightHeader ? 'bg-sky-200/40' : 'bg-white/15'
                    }`}
                  />
                  {selectedPack.particleType === 'snowflakes' ? (
                    <>
                      <Snowflake className={`animate-star-twinkle-1 absolute top-6 left-7 w-4 h-4 ${selectedPack.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-2 absolute top-10 right-16 w-4 h-4 ${selectedPack.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-3 absolute bottom-12 left-12 w-3.5 h-3.5 ${selectedPack.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-4 absolute top-16 left-20 w-5 h-5 ${selectedPack.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-5 absolute bottom-14 right-10 w-4 h-4 ${selectedPack.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-6 absolute top-1/2 right-24 w-3 h-3 ${selectedPack.particleColorClass}`} />
                    </>
                  ) : (
                    <>
                      <svg
                        className={`animate-star-twinkle-1 absolute top-6 left-7 w-4 h-4 ${selectedPack.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-2 absolute top-10 right-16 w-4 h-4 ${selectedPack.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-3 absolute bottom-12 left-12 w-3.5 h-3.5 ${selectedPack.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-4 absolute top-16 left-20 w-5 h-5 ${selectedPack.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-5 absolute bottom-14 right-10 w-4 h-4 ${selectedPack.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-6 absolute top-1/2 right-24 w-3 h-3 ${selectedPack.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                    </>
                  )}
                </div>

                {/* Top Drag Handle + Close Button */}
                <div className="relative z-10 w-full flex items-center justify-center mb-2">
                  <span
                    aria-hidden="true"
                    className={`w-10 h-1 rounded-full ${
                      selectedPack.isLightHeader ? 'bg-slate-900/20' : 'bg-white/40'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={closeBoostPackSheet}
                    aria-label="Close package details"
                    className={`absolute right-0 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center transition-all duration-150 active:scale-90 cursor-pointer ${
                      selectedPack.isLightHeader
                        ? 'bg-slate-900/10 hover:bg-slate-900/15 text-slate-800'
                        : 'bg-black/25 hover:bg-black/40 text-white'
                    }`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Prominent Centered Transparent Package Image */}
                <div className="relative z-10 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center">
                  {!sheetImgError ? (
                    <img
                      src={
                        sheetImgUseFallback
                          ? selectedPack.imageFallback
                          : selectedPack.imagePrimary
                      }
                      alt={selectedPack.title}
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!sheetImgUseFallback) {
                          setSheetImgUseFallback(true);
                        } else {
                          setSheetImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_18px_28px_rgba(0,0,0,0.45)] select-none"
                    />
                  ) : (
                    <Gem
                      className={`w-16 h-16 ${
                        selectedPack.isLightHeader ? 'text-sky-500' : 'text-white/90'
                      }`}
                    />
                  )}
                </div>
              </div>

              {/* Lower App-Colored Rounded Section: Package Details & Professional TON Payment Button */}
              <div className="relative z-10 -mt-6 rounded-t-[26px] bg-[#070b14] border-t border-white/[0.08] px-5 pt-5 pb-7 space-y-4">
                <div className="text-center space-y-1">
                  <h2 className="font-display text-xl font-bold text-white tracking-tight">
                    {selectedPack.title}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Permanent Cloud Mining Boost · TON Network
                  </p>
                </div>

                {/* Structured Package Specs Strip */}
                <div className="grid grid-cols-3 divide-x divide-white/[0.07] border-y border-white/[0.07] py-3.5 text-center">
                  <div className="px-2">
                    <div className="text-[11px] text-slate-400">Speed</div>
                    <div className="font-mono-tabular text-sm font-bold text-white mt-0.5">
                      {selectedPack.speedLabel}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[11px] text-slate-400">Daily Bonus</div>
                    <div className="font-mono-tabular text-sm font-bold text-amber-400 mt-0.5">
                      +{selectedPack.bonusPer24h} BUILD
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[11px] text-slate-400">Duration</div>
                    <div className="font-display text-sm font-bold text-emerald-400 mt-0.5">
                      Lifetime
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-300/90 text-center leading-relaxed px-2">
                  {selectedPack.description}
                </p>

                {/* Primary Professional Automatic TON Payment Button */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleBuyBoostPack(selectedPackId)}
                    disabled={activeBoostPacks[selectedPackId] || payingPackId !== null}
                    className={`w-full min-h-[54px] px-6 py-3.5 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center gap-2.5 transition-all duration-150 whitespace-nowrap ${
                      activeBoostPacks[selectedPackId]
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 cursor-default'
                        : payingPackId === selectedPackId
                        ? 'bg-[#0088CC]/80 text-white cursor-wait'
                        : 'bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_8px_24px_-4px_rgba(0,152,234,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    {activeBoostPacks[selectedPackId] ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>Package Activated</span>
                      </>
                    ) : payingPackId === selectedPackId ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                        <span>Confirming in Wallet...</span>
                      </>
                    ) : (
                      <>
                        <svg
                          className="w-4 h-4 shrink-0"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg"
                        >
                          <path
                            d="M19.01 4H4.99C3.23 4 2.13 5.91 3.02 7.43L10.82 20.77C11.35 21.67 12.65 21.67 13.18 20.77L20.98 7.43C21.87 5.91 20.77 4 19.01 4Z"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M12 4V21.2"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span>Pay {selectedPack.priceTon} TON &amp; Activate</span>
                      </>
                    )}
                  </button>

                  {packErrors[selectedPackId] && (
                    <p className="text-xs text-amber-300 text-center font-medium">
                      {packErrors[selectedPackId]}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const manifestUrl = useMemo(() => {
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/tonconnect-manifest.json`;
    }
    return 'https://ais-dev-qxdrlwowsr4pzy7jvbdnch-224035158297.europe-west3.run.app/tonconnect-manifest.json';
  }, []);

  return (
    <ErrorBoundary>
      <TonConnectUIProvider manifestUrl={manifestUrl}>
        <BuildMiningApp />
      </TonConnectUIProvider>
    </ErrorBoundary>
  );
}
