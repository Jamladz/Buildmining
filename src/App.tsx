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
  ArrowLeft,
  LogOut,
  Loader2,
  Zap,
  Snowflake,
  Crown,
  X,
  CalendarCheck2,
  Globe,
  Copy,
  Check,
  Share2,
  Gift,
  UserPlus,
  RefreshCw,
  Wallet,
  ArrowUpRight,
  History,
  Hourglass,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import './types/telegram';
import type { TelegramWebAppUser } from './types/telegram';
import { APP_IMAGES, LOGO_GIF_CANDIDATES } from './config/images';
import {
  fetchLiveBuildTokenPrice,
  formatTokenUsdPrice,
  loadCachedBuildPrice,
  type BuildTokenMarketData,
} from './lib/buildPrice';
import {
  ACTIVE_FIREBASE_TARGET,
  auth,
  createWithdrawalRequest,
  ensureMinerProfile,
  fetchInvitedFriends,
  fetchUserWithdrawals,
  getExistingReferralRecord,
  isTelegramAdminUsername,
  recordMinerActivity,
  registerOrUpdateTelegramUser,
  registerTelegramReferral,
  submitGlobalWithdrawalRequest,
  subscribeToInvitedFriends,
  updateMinerFields,
  type CloudReferralRecord,
  type CloudWithdrawalRecord,
} from './lib/firebase';
import { AdminPanel } from './components/AdminPanel';
import { ErrorBoundary } from './components/ErrorBoundary';

type MainTab = 'mining' | 'tasks' | 'referral' | 'nft' | 'profile' | 'contest' | 'admin';

type BoostPackId = 1 | 2 | 3 | 4 | 5;
type SheetPackId = 'free' | 'referral' | BoostPackId;

const MINING_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
const MINING_REWARD_PER_24H = 10; // Base free plan: 10 BUILD per 24 hours
const INITIAL_USER_BALANCE = 0; // Every new user starts at 0 BUILD
const STORAGE_KEY_MINING = 'build_mining_state_v2';
const LEGACY_STORAGE_KEY_MINING = 'build_mining_state_v1';
const FREE_STARTER_NFT_STORAGE_KEY = 'build_mining_nft_free_starter_v1';
const REFERRAL_NFT_STORAGE_KEY = 'build_mining_nft_referral_3_v1';
const REFERRAL_NFT_REQUIRED_FRIENDS = 3;
const DAILY_CHECKIN_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
const DAILY_CHECKIN_REWARD = 1; // +1 BUILD daily check-in reward
const STORAGE_KEY_DAILY_CHECKIN = 'build_mining_daily_checkin_v1';
const STORAGE_KEY_WITHDRAWALS = 'build_mining_withdrawals_v1';
const STORAGE_KEY_TELEGRAM_TASKS = 'build_mining_telegram_tasks_v1';
const STORAGE_KEY_WEBSITE_TASKS = 'build_mining_website_tasks_v1';
const REFERRAL_APP_URL = 'https://t.me/Buildmining_app';
const REFERRAL_WELCOME_REWARD = 10; // +10 BUILD for each successful referral (both referrer & invited friend)
const STORAGE_KEY_REFERRAL_STATE = 'build_mining_referral_state_v1';
const STORAGE_KEY_PENDING_REFERRER = 'build_mining_pending_referrer_v1';
const STORAGE_KEY_CREDITED_REFERRALS_PREFIX = 'build_mining_credited_referrals_v1_';
const STORAGE_KEY_INVITED_FRIENDS_CACHE_PREFIX = 'build_mining_invited_friends_v1_';
const STORAGE_KEY_TG_FALLBACK_ID = 'build_mining_tg_fallback_id_v1';
const MIN_WITHDRAWAL_BUILD = 10000; // Minimum withdrawal amount: 10,000 BUILD
const STORAGE_KEY_BOT_NOTIF_GRANTED = 'build_mining_bot_notif_granted_v1';
const STORAGE_KEY_BOT_NOTIF_DISMISSED_AT = 'build_mining_bot_notif_dismissed_at_v1';
const BOT_NOTIF_REPROMPT_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000; // 3 days cooldown if declined
const SLIDER_CARD_COUNT = 4;
const SLIDER_AUTOPLAY_MS = 4000;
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

const FREE_STARTER_NFT_META = {
  title: 'Genesis Core NFT',
  speedLabel: '1x',
  dailyYield: MINING_REWARD_PER_24H, // 10 BUILD / 24h
  description:
    'Claim your free Genesis Core NFT to activate 24-hour cloud mining and earn 10 BUILD every day automatically.',
  headerGradientClass:
    'bg-[linear-gradient(135deg,#C2410C_0%,#EA580C_48%,#FB923C_100%)]',
  isLightHeader: false,
  particleType: 'stars' as const,
  particleColorClass: 'text-orange-100 drop-shadow-[0_0_8px_rgba(254,215,170,0.95)]',
  imagePrimary: APP_IMAGES.nftFreeStarter.primary,
  imageFallback: APP_IMAGES.nftFreeStarter.fallback,
};

const REFERRAL_NFT_META = {
  title: 'Vanguard Nexus NFT',
  speedLabel: '+1x',
  bonusPer24h: 10, // +10 BUILD / 24h permanent mining boost
  requiredFriends: REFERRAL_NFT_REQUIRED_FRIENDS,
  description:
    'Invite 3 friends using your unique referral link to unlock Vanguard Nexus NFT and permanently boost your daily cloud mining by +10 BUILD every 24 hours.',
  headerGradientClass:
    'bg-[linear-gradient(135deg,#047857_0%,#10B981_48%,#34D399_100%)]',
  isLightHeader: false,
  particleType: 'stars' as const,
  particleColorClass: 'text-emerald-50 drop-shadow-[0_0_8px_rgba(209,250,229,0.95)]',
  imagePrimary: APP_IMAGES.nftReferralMilestone.primary,
  imageFallback: APP_IMAGES.nftReferralMilestone.fallback,
};

const NFT_BOOST_PACK_CONFIG: Record<BoostPackId, BoostPackMeta> = {
  1: {
    amountNanoton: '1000000000', // 1 TON
    priceTon: 1,
    storageKey: 'build_mining_nft_boost_pack_1_v1',
    bonusPer24h: 10,
    title: 'Aether Pulse NFT',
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
    title: 'Polaris Prism NFT',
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
    title: 'Helios Crown NFT',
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
    title: 'Quantum Aegis NFT',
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
    title: 'Sovereign Apex NFT',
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

function getOrCreateFallbackTelegramId(): string {
  if (typeof window === 'undefined') return '1000000001';
  try {
    const stored = localStorage.getItem(STORAGE_KEY_TG_FALLBACK_ID);
    if (stored && /^\d{6,20}$/.test(stored)) {
      return stored;
    }
    const generated = String(1000000000 + Math.floor(Math.random() * 8999999999));
    localStorage.setItem(STORAGE_KEY_TG_FALLBACK_ID, generated);
    return generated;
  } catch {
    return '1000000001';
  }
}

function parseReferrerIdFromRaw(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  try {
    cleaned = decodeURIComponent(cleaned).trim();
  } catch {
    // keep raw string if malformed URI component
  }
  const match = cleaned.match(/^(?:ref_tg_|ref_?)?(\d{1,20})$/i);
  return match?.[1] || null;
}

function extractIncomingReferrerTgIdFromEnvironment(): string | null {
  if (typeof window === 'undefined') return null;
  const webApp = window.Telegram?.WebApp;
  const searchParams = new URLSearchParams(window.location.search);
  const hashString = window.location.hash.replace(/^#/, '');
  const hashParams = new URLSearchParams(hashString);

  const candidates: (string | null | undefined)[] = [
    webApp?.initDataUnsafe?.start_param,
    searchParams.get('tgWebAppStartParam'),
    searchParams.get('startapp'),
    searchParams.get('start_param'),
    searchParams.get('start'),
    searchParams.get('ref'),
    hashParams.get('tgWebAppStartParam'),
    hashParams.get('startapp'),
    hashParams.get('start_param'),
    hashParams.get('start'),
    hashParams.get('ref'),
  ];

  // Also extract start_param from signed Telegram initData (SDK, search, or hash)
  const rawInitDataSources = [
    webApp?.initData,
    searchParams.get('tgWebAppData'),
    hashParams.get('tgWebAppData'),
  ];

  for (const rawInitData of rawInitDataSources) {
    if (!rawInitData) continue;
    try {
      candidates.push(new URLSearchParams(rawInitData).get('start_param'));
    } catch {
      // ignore parse errors
    }
  }

  for (const raw of candidates) {
    const parsed = parseReferrerIdFromRaw(raw);
    if (parsed) {
      return parsed;
    }
  }
  return null;
}

// Capture incoming Telegram referral parameter immediately on module load before any library mutates URL/hash
const EARLY_CAPTURED_REFERRER_ID: string | null = (() => {
  if (typeof window === 'undefined') return null;
  const detected = extractIncomingReferrerTgIdFromEnvironment();
  if (detected) {
    try {
      sessionStorage.setItem(STORAGE_KEY_PENDING_REFERRER, detected);
    } catch {
      // ignore sessionStorage errors
    }
    return detected;
  }
  try {
    return parseReferrerIdFromRaw(sessionStorage.getItem(STORAGE_KEY_PENDING_REFERRER));
  } catch {
    return null;
  }
})();

function getIncomingReferrerTgId(): string | null {
  const liveDetected = extractIncomingReferrerTgIdFromEnvironment();
  if (liveDetected) {
    try {
      sessionStorage.setItem(STORAGE_KEY_PENDING_REFERRER, liveDetected);
    } catch {
      // ignore sessionStorage errors
    }
    return liveDetected;
  }
  if (EARLY_CAPTURED_REFERRER_ID) return EARLY_CAPTURED_REFERRER_ID;
  try {
    return parseReferrerIdFromRaw(sessionStorage.getItem(STORAGE_KEY_PENDING_REFERRER));
  } catch {
    return null;
  }
}

function getInitialsFromName(name: string): string {
  const cleaned = name.replace(/^@/, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${Array.from(parts[0])[0] || ''}${Array.from(parts[1])[0] || ''}`.toUpperCase();
  }
  return Array.from(cleaned).slice(0, 2).join('').toUpperCase() || 'TG';
}

interface ReferralPersistedState {
  referredBy: string | null;
  bonusClaimed: boolean;
  syncedToCloud: boolean;
  syncedTarget: string | null;
}

function BuildMiningApp() {
  const [activeTab, setActiveTab] = useState<MainTab>('mining');
  const [tgUser, setTgUser] = useState<TelegramWebAppUser | null>(() => getOfficialTelegramUser());
  const [tgInitialized, setTgInitialized] = useState(false);
  const [referralLogoError, setReferralLogoError] = useState(false);
  const [referralLogoUseFallback, setReferralLogoUseFallback] = useState(false);
  const [referralBadgeError, setReferralBadgeError] = useState(false);
  const [referralBadgeUseFallback, setReferralBadgeUseFallback] = useState(false);
  const [referralLinkCopied, setReferralLinkCopied] = useState(false);
  const [referralState, setReferralState] = useState<ReferralPersistedState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_REFERRAL_STATE);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          referredBy: typeof parsed.referredBy === 'string' ? parsed.referredBy : null,
          bonusClaimed: Boolean(parsed.bonusClaimed),
          syncedToCloud: Boolean(parsed.syncedToCloud),
          syncedTarget: typeof parsed.syncedTarget === 'string' ? parsed.syncedTarget : null,
        };
      }
    } catch {
      // ignore storage errors
    }
    return { referredBy: null, bonusClaimed: false, syncedToCloud: false, syncedTarget: null };
  });
  const [invitedFriends, setInvitedFriends] = useState<CloudReferralRecord[]>([]);
  const [loadingReferrals, setLoadingReferrals] = useState(false);
  const referralProcessingRef = useRef(false);
  const [profileWithdrawImgError, setProfileWithdrawImgError] = useState(false);
  const [profileWithdrawImgUseFallback, setProfileWithdrawImgUseFallback] = useState(false);
  const [withdrawSheetOpen, setWithdrawSheetOpen] = useState(false);
  const [withdrawTonAddress, setWithdrawTonAddress] = useState('');
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<{
    amount: number;
    address: string;
  } | null>(null);
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);
  const [profileWithdrawHistoryImgError, setProfileWithdrawHistoryImgError] = useState(false);
  const [profileWithdrawHistoryImgUseFallback, setProfileWithdrawHistoryImgUseFallback] =
    useState(false);
  const [withdrawHistorySheetOpen, setWithdrawHistorySheetOpen] = useState(false);
  const [withdrawalRecords, setWithdrawalRecords] = useState<CloudWithdrawalRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_WITHDRAWALS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is CloudWithdrawalRecord =>
              item &&
              typeof item.id === 'string' &&
              typeof item.tonAddress === 'string' &&
              typeof item.amount === 'number'
          );
        }
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const [loadingWithdrawals, setLoadingWithdrawals] = useState(false);
  const [botNotifGranted, setBotNotifGranted] = useState<boolean>(() => {
    try {
      const tgAllowed = Boolean(window.Telegram?.WebApp?.initDataUnsafe?.user?.allows_write_to_pm);
      return tgAllowed || localStorage.getItem(STORAGE_KEY_BOT_NOTIF_GRANTED) === 'true';
    } catch {
      return false;
    }
  });
  const [botNotifSheetOpen, setBotNotifSheetOpen] = useState(false);
  const [botNotifRequesting, setBotNotifRequesting] = useState(false);
  const [botNotifFeedback, setBotNotifFeedback] = useState<
    'granted' | 'declined' | 'outside_tg' | null
  >(null);
  const botNotifAutoPromptedRef = useRef(false);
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
  const [slider2ImgStage, setSlider2ImgStage] = useState<0 | 1 | 2 | 3>(0);
  const [slider3ImgStage, setSlider3ImgStage] = useState<0 | 1 | 2 | 3>(0);
  const [slider4ImgStage, setSlider4ImgStage] = useState<0 | 1 | 2>(0);
  const [contestLogoStage, setContestLogoStage] = useState<0 | 1 | 2>(0);
  const [contestHourglassStage, setContestHourglassStage] = useState<0 | 1 | 2>(0);
  const [miningActiveClockStage, setMiningActiveClockStage] = useState<0 | 1 | 2>(0);
  const [referralEmptyIconStage, setReferralEmptyIconStage] = useState<0 | 1 | 2>(0);
  const [buildPriceCardStage, setBuildPriceCardStage] = useState<0 | 1 | 2 | 3>(0);
  const [buildMarketData, setBuildMarketData] = useState<BuildTokenMarketData | null>(() =>
    loadCachedBuildPrice()
  );
  const [loadingBuildPrice, setLoadingBuildPrice] = useState(false);
  const [freeStarterImgError, setFreeStarterImgError] = useState(false);
  const [freeStarterImgUseFallback, setFreeStarterImgUseFallback] = useState(false);
  const [hasFreeStarterNft, setHasFreeStarterNft] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FREE_STARTER_NFT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [referralNftImgError, setReferralNftImgError] = useState(false);
  const [referralNftImgUseFallback, setReferralNftImgUseFallback] = useState(false);
  const [hasReferralNft, setHasReferralNft] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REFERRAL_NFT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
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
  const [selectedPackId, setSelectedPackId] = useState<SheetPackId | null>(null);
  const [sheetImgError, setSheetImgError] = useState(false);
  const [sheetImgUseFallback, setSheetImgUseFallback] = useState(false);
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const [sliderDragOffset, setSliderDragOffset] = useState<number>(0);
  const [isSliderDragging, setIsSliderDragging] = useState<boolean>(false);
  const [isSliderHovered, setIsSliderHovered] = useState<boolean>(false);
  const [sliderCycleKey, setSliderCycleKey] = useState<number>(0);
  const sliderDragRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    isHorizontal: boolean;
    moved: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    isHorizontal: false,
    moved: false,
  });
  const suppressCardClickRef = useRef<boolean>(false);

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

  // Initialize Official Telegram WebApp SDK (Fullscreen Mode + Safe Area + User Profile)
  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    const rootStyle = document.documentElement.style;

    const syncTelegramSafeArea = () => {
      if (!webApp) return;
      try {
        const deviceInset = webApp.safeAreaInset;
        const contentInset = webApp.contentSafeAreaInset;
        if (deviceInset || contentInset) {
          const topInset = Math.max(0, (deviceInset?.top ?? 0) + (contentInset?.top ?? 0));
          const bottomInset = Math.max(
            0,
            deviceInset?.bottom ?? 0,
            contentInset?.bottom ?? 0
          );
          if (topInset > 0) {
            rootStyle.setProperty('--app-safe-top', `${topInset}px`);
          } else {
            rootStyle.removeProperty('--app-safe-top');
          }
          if (bottomInset > 0) {
            rootStyle.setProperty('--app-safe-bottom', `${bottomInset}px`);
          } else {
            rootStyle.removeProperty('--app-safe-bottom');
          }
        }
      } catch {
        // ignore safe area read errors outside Telegram
      }
    };

    if (webApp) {
      try {
        webApp.ready();
        webApp.expand();

        // Match Telegram native chrome bars to dark app background
        webApp.setHeaderColor?.('#070b14');
        webApp.setBackgroundColor?.('#05080f');
        webApp.setBottomBarColor?.('#070b14');

        // Prevent accidental swipe-down closing in fullscreen (Bot API 7.7+)
        if (
          (!webApp.isVersionAtLeast || webApp.isVersionAtLeast('7.7')) &&
          typeof webApp.disableVerticalSwipes === 'function'
        ) {
          webApp.disableVerticalSwipes();
        }

        // Request official Telegram Mini App Fullscreen Mode (Bot API 8.0+)
        const supportsFullscreen =
          typeof webApp.requestFullscreen === 'function' &&
          (!webApp.isVersionAtLeast || webApp.isVersionAtLeast('8.0'));
        if (supportsFullscreen && !webApp.isFullscreen) {
          webApp.requestFullscreen?.();
        }

        // Lock portrait orientation on mobile Telegram clients when supported
        if (
          (webApp.platform === 'ios' || webApp.platform === 'android') &&
          typeof webApp.lockOrientation === 'function' &&
          (!webApp.isVersionAtLeast || webApp.isVersionAtLeast('8.0'))
        ) {
          webApp.lockOrientation();
        }

        syncTelegramSafeArea();
        webApp.onEvent?.('fullscreenChanged', syncTelegramSafeArea);
        webApp.onEvent?.('safeAreaChanged', syncTelegramSafeArea);
        webApp.onEvent?.('contentSafeAreaChanged', syncTelegramSafeArea);
        webApp.onEvent?.('viewportChanged', syncTelegramSafeArea);
      } catch {
        // ignore outside Telegram environment
      }
    }

    const officialUser = getOfficialTelegramUser();
    if (officialUser) {
      setTgUser(officialUser);
      setAvatarError(false);
    }
    setTgInitialized(true);

    return () => {
      if (webApp?.offEvent) {
        try {
          webApp.offEvent('fullscreenChanged', syncTelegramSafeArea);
          webApp.offEvent('safeAreaChanged', syncTelegramSafeArea);
          webApp.offEvent('contentSafeAreaChanged', syncTelegramSafeArea);
          webApp.offEvent('viewportChanged', syncTelegramSafeArea);
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  // Automatically prompt Telegram users to enable official Bot Notifications on entry when not yet granted
  useEffect(() => {
    if (!tgInitialized || botNotifAutoPromptedRef.current) return;

    const webApp = window.Telegram?.WebApp;
    const tgUserData = webApp?.initDataUnsafe?.user ?? tgUser;

    // Sync immediately if Telegram already reports write access is granted
    if (tgUserData?.allows_write_to_pm === true) {
      botNotifAutoPromptedRef.current = true;
      setBotNotifGranted(true);
      try {
        localStorage.setItem(STORAGE_KEY_BOT_NOTIF_GRANTED, 'true');
      } catch {
        // ignore storage errors
      }
      return;
    }

    if (botNotifGranted) {
      botNotifAutoPromptedRef.current = true;
      return;
    }

    // Only auto-prompt on entry inside an actual Telegram Mini App session
    const isInsideTelegram = Boolean(
      webApp && (webApp.initData || webApp.initDataUnsafe?.user || tgUser)
    );
    if (!isInsideTelegram) return;

    // Respect cooldown if the user previously dismissed or declined
    try {
      const dismissedRaw = localStorage.getItem(STORAGE_KEY_BOT_NOTIF_DISMISSED_AT);
      if (dismissedRaw) {
        const dismissedAt = Number(dismissedRaw);
        if (
          Number.isFinite(dismissedAt) &&
          Date.now() - dismissedAt < BOT_NOTIF_REPROMPT_COOLDOWN_MS
        ) {
          botNotifAutoPromptedRef.current = true;
          return;
        }
      }
    } catch {
      // ignore storage errors
    }

    botNotifAutoPromptedRef.current = true;
    const timer = window.setTimeout(() => {
      setBotNotifFeedback(null);
      setBotNotifSheetOpen(true);
    }, 900);

    return () => {
      window.clearTimeout(timer);
    };
  }, [tgInitialized, tgUser, botNotifGranted]);

  const handleDismissBotNotifSheet = useCallback(() => {
    triggerHaptic('light');
    setBotNotifSheetOpen(false);
    setBotNotifRequesting(false);
    if (!botNotifGranted) {
      try {
        localStorage.setItem(STORAGE_KEY_BOT_NOTIF_DISMISSED_AT, String(Date.now()));
      } catch {
        // ignore storage errors
      }
    }
  }, [botNotifGranted]);

  const handleRequestBotNotifications = useCallback(() => {
    triggerHaptic('medium');
    const webApp = window.Telegram?.WebApp;
    const supportsWriteAccess =
      Boolean(webApp) &&
      typeof webApp?.requestWriteAccess === 'function' &&
      (!webApp.isVersionAtLeast || webApp.isVersionAtLeast('6.9'));

    if (!supportsWriteAccess || !webApp?.requestWriteAccess) {
      setBotNotifFeedback('outside_tg');
      return;
    }

    setBotNotifRequesting(true);
    setBotNotifFeedback(null);

    let settled = false;
    const safetyTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        setBotNotifRequesting(false);
      }
    }, 15000);

    try {
      webApp.requestWriteAccess((granted) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        setBotNotifRequesting(false);

        if (granted) {
          try {
            webApp.HapticFeedback?.notificationOccurred('success');
            localStorage.setItem(STORAGE_KEY_BOT_NOTIF_GRANTED, 'true');
            localStorage.removeItem(STORAGE_KEY_BOT_NOTIF_DISMISSED_AT);
          } catch {
            // ignore storage errors
          }
          setBotNotifGranted(true);
          setBotNotifFeedback('granted');
          window.setTimeout(() => {
            setBotNotifSheetOpen(false);
          }, 1100);
        } else {
          try {
            webApp.HapticFeedback?.notificationOccurred('warning');
            localStorage.setItem(STORAGE_KEY_BOT_NOTIF_DISMISSED_AT, String(Date.now()));
          } catch {
            // ignore storage errors
          }
          setBotNotifFeedback('declined');
        }
      });
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(safetyTimer);
        setBotNotifRequesting(false);
        setBotNotifFeedback('outside_tg');
      }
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

  const myTelegramId = useMemo(
    () => (tgUser?.id ? String(tgUser.id) : getOrCreateFallbackTelegramId()),
    [tgUser?.id]
  );

  const uniqueReferralLink = `${REFERRAL_APP_URL}?startapp=ref_tg_${myTelegramId}`;
  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(
    uniqueReferralLink
  )}&text=${encodeURIComponent(
    '\n\nJoin Build Mining via my invite link and get +10 BUILD instantly!'
  )}`;

  const myDisplayName = useMemo(() => {
    if (tgUser) {
      const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim();
      if (fullName) return fullName;
      if (tgUser.username) return `@${tgUser.username}`;
    }
    return firebaseUser?.displayName || 'Telegram Miner';
  }, [tgUser, firebaseUser?.displayName]);

  const isTelegramAdmin = useMemo(
    () => isTelegramAdminUsername(tgUser?.username),
    [tgUser?.username]
  );

  // Register/refresh this Telegram user once per session in Firestore so the Admin Panel sees new users who opened the app
  const telegramUserRegisteredRef = useRef(false);
  useEffect(() => {
    if (!tgInitialized || !myTelegramId || telegramUserRegisteredRef.current) return;
    // Only record real Telegram Mini App sessions (avoids polluting with empty non-Telegram visits unless tgUser exists)
    if (!tgUser && !window.Telegram?.WebApp?.initData) return;

    const sessionKey = `build_mining_tg_user_synced_${ACTIVE_FIREBASE_TARGET}_${myTelegramId}`;
    try {
      if (sessionStorage.getItem(sessionKey) === '1') {
        telegramUserRegisteredRef.current = true;
        return;
      }
    } catch {
      // ignore sessionStorage errors
    }

    telegramUserRegisteredRef.current = true;
    void registerOrUpdateTelegramUser({
      telegramId: myTelegramId,
      displayName: myDisplayName,
      username: tgUser?.username ? `@${tgUser.username}` : '',
      isPremium: Boolean(tgUser?.is_premium),
      referredBy: referralState.referredBy || '',
      baseBalance: Number(miningState.baseBalance.toFixed(4)),
      tonWallet: userFriendlyAddress || '',
    }).then((ok) => {
      if (ok) {
        try {
          sessionStorage.setItem(sessionKey, '1');
        } catch {
          // ignore sessionStorage errors
        }
      } else {
        telegramUserRegisteredRef.current = false;
      }
    });
  }, [
    tgInitialized,
    myTelegramId,
    tgUser,
    myDisplayName,
    referralState.referredBy,
    miningState.baseBalance,
    userFriendlyAddress,
  ]);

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
        const initialProfile = await ensureMinerProfile(
          uid,
          tgHandle,
          userFriendlyAddress || '',
          myTelegramId
        );
        if (cancelled || !initialProfile) return;

        // Seed metadata fingerprint from cloud doc so we skip no-op writes on mount
        lastSyncedMetaRef.current = `${uid}|${initialProfile.telegramUsername}|${initialProfile.telegramId}|${initialProfile.tonWallet}`;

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
        const cloudFreeStarter =
          initialProfile.freeStarterNft || initialProfile.miningStartTime > 0;
        setHasFreeStarterNft(cloudFreeStarter);
        if (cloudFreeStarter) {
          try {
            localStorage.setItem(FREE_STARTER_NFT_STORAGE_KEY, 'true');
          } catch {
            // ignore storage errors
          }
        }
        const cloudReferralNft = Boolean(initialProfile.referralNft);
        setHasReferralNft(cloudReferralNft);
        if (cloudReferralNft) {
          try {
            localStorage.setItem(REFERRAL_NFT_STORAGE_KEY, 'true');
          } catch {
            // ignore storage errors
          }
        }
        if (initialProfile.referralBonusClaimed) {
          setReferralState((prev) => ({
            referredBy: initialProfile.referredBy || prev.referredBy || null,
            bonusClaimed: true,
            syncedToCloud: prev.syncedToCloud,
            syncedTarget: prev.syncedTarget,
          }));
        }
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

  // Sync non-sensitive profile metadata (Telegram handle, Telegram ID & TON wallet) ONLY after cloud doc exists and values actually change
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !cloudProfileReady) return;
    const tgHandle = tgUser?.username ? `@${tgUser.username}` : '';
    const tonAddr = userFriendlyAddress || '';
    const fingerprint = `${uid}|${tgHandle}|${myTelegramId}|${tonAddr}`;
    if (lastSyncedMetaRef.current === fingerprint) return;
    lastSyncedMetaRef.current = fingerprint;

    void updateMinerFields(uid, {
      telegramUsername: tgHandle,
      telegramId: myTelegramId,
      tonWallet: tonAddr,
    }).catch(() => {
      // handled cleanly by handleFirestoreError logging
    });
  }, [
    authReady,
    cloudProfileReady,
    firebaseUser?.uid,
    tgUser?.username,
    myTelegramId,
    userFriendlyAddress,
  ]);

  // Persist referral state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_REFERRAL_STATE, JSON.stringify(referralState));
    } catch {
      // ignore storage errors
    }
  }, [referralState]);

  // Register incoming Telegram referral atomically in Firestore (works natively for all Telegram users without Google sign-in)
  useEffect(() => {
    if (!tgInitialized || !myTelegramId) return;
    const isSyncedToActiveDb =
      referralState.syncedToCloud && referralState.syncedTarget === ACTIVE_FIREBASE_TARGET;
    if (isSyncedToActiveDb && referralState.bonusClaimed) return;
    if (referralProcessingRef.current) return;

    const incomingReferrerId = getIncomingReferrerTgId();
    const candidateReferrerId =
      (incomingReferrerId && incomingReferrerId !== myTelegramId ? incomingReferrerId : null) ||
      referralState.referredBy ||
      incomingReferrerId;

    // If no referrer link detected, check once if this Telegram user already has a cloud referral lock
    if (!candidateReferrerId || candidateReferrerId === myTelegramId) {
      if (!isSyncedToActiveDb) {
        let cancelled = false;
        void getExistingReferralRecord(myTelegramId).then((existing) => {
          if (cancelled || !existing) return;
          setReferralState({
            referredBy: existing.referrerTgId,
            bonusClaimed: true,
            syncedToCloud: true,
            syncedTarget: ACTIVE_FIREBASE_TARGET,
          });
        });
        return () => {
          cancelled = true;
        };
      }
      return;
    }

    referralProcessingRef.current = true;
    let cancelled = false;

    const processReferral = async () => {
      try {
        const result = await registerTelegramReferral({
          referrerTgId: candidateReferrerId,
          inviteeTgId: myTelegramId,
          inviteeName: myDisplayName,
          inviteeUsername: tgUser?.username ? `@${tgUser.username}` : '',
        });

        if (cancelled) {
          referralProcessingRef.current = false;
          return;
        }

        if (result.status === 'created' || result.status === 'already_exists') {
          const confirmedReferrerId = result.referrerTgId;
          const shouldAwardWelcomeBonus = !referralState.bonusClaimed;

          if (shouldAwardWelcomeBonus) {
            setMiningState((prev) => {
              const nextBalance = Number((prev.baseBalance + REFERRAL_WELCOME_REWARD).toFixed(4));
              const uid = auth.currentUser?.uid;
              if (uid) {
                void updateMinerFields(uid, {
                  baseBalance: nextBalance,
                  referredBy: confirmedReferrerId,
                  referralBonusClaimed: true,
                })
                  .then(() =>
                    recordMinerActivity(
                      uid,
                      'referral_bonus',
                      REFERRAL_WELCOME_REWARD,
                      'Referral Welcome Bonus'
                    )
                  )
                  .catch(() => {});
              }
              return {
                ...prev,
                baseBalance: nextBalance,
              };
            });
          }

          setReferralState({
            referredBy: confirmedReferrerId,
            bonusClaimed: true,
            syncedToCloud: true,
            syncedTarget: ACTIVE_FIREBASE_TARGET,
          });

          try {
            sessionStorage.removeItem(STORAGE_KEY_PENDING_REFERRER);
          } catch {
            // ignore sessionStorage errors
          }
        } else {
          // Allow clean retry on transient failure
          referralProcessingRef.current = false;
        }
      } catch {
        referralProcessingRef.current = false;
      }
    };

    void processReferral();

    return () => {
      cancelled = true;
    };
  }, [
    tgInitialized,
    myTelegramId,
    myDisplayName,
    tgUser?.username,
    referralState.referredBy,
    referralState.bonusClaimed,
    referralState.syncedToCloud,
    referralState.syncedTarget,
  ]);

  // Helper to apply incoming invited friends list, cache locally, and credit +10 BUILD per newly invited friend idempotently
  const applyInvitedFriendsSnapshot = useCallback(
    (records: CloudReferralRecord[]) => {
      setInvitedFriends(records);

      if (!myTelegramId) return;

      // Persist lightweight local cache for instant render on reopen
      try {
        localStorage.setItem(
          `${STORAGE_KEY_INVITED_FRIENDS_CACHE_PREFIX}${myTelegramId}`,
          JSON.stringify(records)
        );
      } catch {
        // ignore storage errors
      }

      if (records.length === 0) return;

      // Credit +10 BUILD to the referrer for any newly verified invited friend not yet credited
      const creditedStorageKey = `${STORAGE_KEY_CREDITED_REFERRALS_PREFIX}${myTelegramId}`;
      let creditedSet = new Set<string>();
      try {
        const rawCredited = localStorage.getItem(creditedStorageKey);
        if (rawCredited) {
          const parsed = JSON.parse(rawCredited);
          if (Array.isArray(parsed)) {
            creditedSet = new Set(parsed.filter((item): item is string => typeof item === 'string'));
          }
        }
      } catch {
        // ignore storage errors
      }

      let newlyEarnedBuild = 0;
      const newlyCreditedIds: string[] = [];

      for (const friend of records) {
        const friendKey = friend.inviteeTgId || friend.inviteeUid;
        if (!friendKey || friendKey === myTelegramId) continue;
        if (!creditedSet.has(friendKey)) {
          creditedSet.add(friendKey);
          newlyCreditedIds.push(friendKey);
          newlyEarnedBuild +=
            typeof friend.rewardAmount === 'number' && friend.rewardAmount > 0
              ? friend.rewardAmount
              : REFERRAL_WELCOME_REWARD;
        }
      }

      if (newlyCreditedIds.length > 0 && newlyEarnedBuild > 0) {
        try {
          localStorage.setItem(creditedStorageKey, JSON.stringify(Array.from(creditedSet)));
        } catch {
          // ignore storage errors
        }

        setMiningState((prev) => ({
          ...prev,
          baseBalance: Number((prev.baseBalance + newlyEarnedBuild).toFixed(4)),
        }));
      }
    },
    [myTelegramId]
  );

  // Hydrate cached invited friends immediately and subscribe to live Firestore updates for myTelegramId
  useEffect(() => {
    if (!tgInitialized || !myTelegramId) return;

    try {
      const cachedRaw = localStorage.getItem(
        `${STORAGE_KEY_INVITED_FRIENDS_CACHE_PREFIX}${myTelegramId}`
      );
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed)) {
          setInvitedFriends(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }

    setLoadingReferrals(true);
    const unsubscribe = subscribeToInvitedFriends(
      myTelegramId,
      (records) => {
        applyInvitedFriendsSnapshot(records);
        setLoadingReferrals(false);
      },
      () => {
        setLoadingReferrals(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [tgInitialized, myTelegramId, applyInvitedFriendsSnapshot]);

  const refreshInvitedFriends = useCallback(async () => {
    if (!myTelegramId) return;
    setLoadingReferrals(true);
    try {
      const records = await fetchInvitedFriends(myTelegramId);
      applyInvitedFriendsSnapshot(records);
    } catch {
      // ignore transient errors
    } finally {
      setLoadingReferrals(false);
    }
  }, [myTelegramId, applyInvitedFriendsSnapshot]);

  useEffect(() => {
    if ((activeTab !== 'referral' && activeTab !== 'nft') || !tgInitialized || !myTelegramId) return;
    void refreshInvitedFriends();
  }, [activeTab, tgInitialized, myTelegramId, refreshInvitedFriends]);

  // Fetch live BUILD token price on the TON network (auto-refreshes every 30s while on Mining page)
  const refreshBuildTokenPrice = useCallback(async (signal?: AbortSignal) => {
    setLoadingBuildPrice(true);
    try {
      const liveData = await fetchLiveBuildTokenPrice(signal);
      if (liveData && !signal?.aborted) {
        setBuildMarketData(liveData);
      }
    } finally {
      if (!signal?.aborted) {
        setLoadingBuildPrice(false);
      }
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'mining') return;
    const controller = new AbortController();
    void refreshBuildTokenPrice(controller.signal);
    const intervalId = window.setInterval(() => {
      void refreshBuildTokenPrice(controller.signal);
    }, 30000);
    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [activeTab, refreshBuildTokenPrice]);

  const handleCopyReferralLink = async () => {
    triggerHaptic('medium');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(uniqueReferralLink);
      } else {
        const tempInput = document.createElement('textarea');
        tempInput.value = uniqueReferralLink;
        tempInput.style.position = 'fixed';
        tempInput.style.opacity = '0';
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }
      setReferralLinkCopied(true);
      window.setTimeout(() => setReferralLinkCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShareReferralLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
    triggerHaptic('medium');
    const webApp = window.Telegram?.WebApp;
    if (webApp?.openTelegramLink) {
      event.preventDefault();
      try {
        webApp.openTelegramLink(telegramShareUrl);
      } catch {
        // fallback ignored
      }
    }
  };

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

  const isSliderPaused =
    activeTab !== 'mining' ||
    isSliderDragging ||
    isSliderHovered ||
    selectedPackId !== null;

  // Automatic 4-second smooth slider cycling on Mining tab
  useEffect(() => {
    if (isSliderPaused) return;
    const timer = window.setTimeout(() => {
      setActiveCardIndex((prev) => (prev + 1) % SLIDER_CARD_COUNT);
    }, SLIDER_AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [activeCardIndex, isSliderPaused, sliderCycleKey]);

  const goToSlide = (targetIndex: number) => {
    const normalized =
      ((targetIndex % SLIDER_CARD_COUNT) + SLIDER_CARD_COUNT) % SLIDER_CARD_COUNT;
    setActiveCardIndex(normalized);
    setSliderCycleKey((prev) => prev + 1);
  };

  const handleSliderPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    sliderDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: Date.now(),
      isHorizontal: false,
      moved: false,
    };
  };

  const handleSliderPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDragRef.current;
    if (drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.isHorizontal) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        // Vertical scroll intent: release horizontal swipe tracking
        drag.pointerId = null;
        return;
      }
      drag.isHorizontal = true;
      drag.moved = true;
      setIsSliderDragging(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // ignore pointer capture issues
      }
    }

    // Apply tactile rubber-band resistance at first/last edges
    const isAtEdge =
      (activeCardIndex === 0 && dx > 0) ||
      (activeCardIndex === SLIDER_CARD_COUNT - 1 && dx < 0);
    setSliderDragOffset(isAtEdge ? dx * 0.32 : dx);
  };

  const finishSliderDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const drag = sliderDragRef.current;
    if (drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const elapsed = Math.max(1, Date.now() - drag.startTime);
    const velocity = Math.abs(dx) / elapsed;
    const wasHorizontal = drag.isHorizontal;
    const hadMoved = drag.moved;

    drag.pointerId = null;
    drag.isHorizontal = false;
    drag.moved = false;

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }

    if (wasHorizontal) {
      setIsSliderDragging(false);
      setSliderDragOffset(0);

      if (!cancelled) {
        const shouldAdvance = dx <= -42 || (dx < -18 && velocity > 0.35);
        const shouldRetreat = dx >= 42 || (dx > 18 && velocity > 0.35);

        if (shouldAdvance) {
          triggerHaptic('light');
          goToSlide(activeCardIndex + 1);
        } else if (shouldRetreat) {
          triggerHaptic('light');
          goToSlide(activeCardIndex - 1);
        } else {
          setSliderCycleKey((prev) => prev + 1);
        }
      }
    }

    if (hadMoved) {
      suppressCardClickRef.current = true;
      window.setTimeout(() => {
        suppressCardClickRef.current = false;
      }, 140);
    }
  };

  const effectiveRewardPer24h =
    MINING_REWARD_PER_24H +
    (hasReferralNft ? REFERRAL_NFT_META.bonusPer24h : 0) +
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

  const isMiningUnlocked =
    hasFreeStarterNft ||
    hasReferralNft ||
    miningState.miningStartTime !== null ||
    activeBoostPacks[1] ||
    activeBoostPacks[2] ||
    activeBoostPacks[3] ||
    activeBoostPacks[4] ||
    activeBoostPacks[5];

  const referralFriendsProgress = Math.min(invitedFriends.length, REFERRAL_NFT_REQUIRED_FRIENDS);
  const canClaimReferralNft =
    !hasReferralNft && invitedFriends.length >= REFERRAL_NFT_REQUIRED_FRIENDS;

  const handleClaimFreeStarterNft = () => {
    if (hasFreeStarterNft) return;
    triggerHaptic('heavy');
    const currentTime = Date.now();
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
    const shouldStartMining = !miningState.miningStartTime;

    setHasFreeStarterNft(true);
    try {
      localStorage.setItem(FREE_STARTER_NFT_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }

    if (shouldStartMining) {
      setMiningState((prev) => ({
        ...prev,
        miningStartTime: currentTime,
      }));
      setNow(currentTime);
    }

    if (uid) {
      const fieldsToUpdate = shouldStartMining
        ? { freeStarterNft: true, miningStartTime: currentTime }
        : { freeStarterNft: true };
      void updateMinerFields(uid, fieldsToUpdate)
        .then(() =>
          recordMinerActivity(uid, 'free_nft_claim', MINING_REWARD_PER_24H, FREE_STARTER_NFT_META.title)
        )
        .catch(() => {});
    }
  };

  const handleClaimReferralNft = () => {
    if (hasReferralNft) return;
    if (invitedFriends.length < REFERRAL_NFT_REQUIRED_FRIENDS) {
      triggerHaptic('medium');
      setSelectedPackId(null);
      setActiveTab('referral');
      return;
    }

    triggerHaptic('heavy');
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;

    setHasReferralNft(true);
    try {
      localStorage.setItem(REFERRAL_NFT_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }

    if (uid) {
      void updateMinerFields(uid, { referralNft: true })
        .then(() =>
          recordMinerActivity(
            uid,
            'referral_nft_claim',
            REFERRAL_NFT_META.bonusPer24h,
            REFERRAL_NFT_META.title
          )
        )
        .catch(() => {});
    }
  };

  const handleMiningAction = () => {
    if (!isMiningUnlocked && !miningState.miningStartTime) {
      triggerHaptic('medium');
      setActiveTab('nft');
      setSheetImgError(false);
      setSheetImgUseFallback(false);
      setSelectedPackId('free');
      return;
    }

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

  const openBoostPackSheet = (packId: SheetPackId) => {
    triggerHaptic('light');
    setSheetImgError(false);
    setSheetImgUseFallback(false);
    if (packId !== 'free') {
      setPackErrors((prev) => ({ ...prev, [packId]: undefined }));
    }
    setSelectedPackId(packId);
  };

  const closeBoostPackSheet = useCallback(() => {
    setSelectedPackId(null);
  }, []);

  // Close half-page sheets on Escape key
  useEffect(() => {
    if (selectedPackId === null && !withdrawSheetOpen && !withdrawHistorySheetOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (withdrawHistorySheetOpen) {
          setWithdrawHistorySheetOpen(false);
        } else if (withdrawSheetOpen) {
          setWithdrawSheetOpen(false);
        } else {
          closeBoostPackSheet();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPackId, withdrawSheetOpen, withdrawHistorySheetOpen, closeBoostPackSheet]);

  const loadWithdrawalsList = useCallback(async () => {
    const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
    if (!uid) return;
    setLoadingWithdrawals(true);
    try {
      const cloudList = await fetchUserWithdrawals(uid);
      setWithdrawalRecords((prev) => {
        const mergedMap = new Map<string, CloudWithdrawalRecord>();
        for (const item of cloudList) {
          mergedMap.set(item.id, item);
        }
        for (const item of prev) {
          if (!mergedMap.has(item.id)) {
            mergedMap.set(item.id, item);
          }
        }
        const merged = Array.from(mergedMap.values()).sort(
          (a, b) => b.createdAtMs - a.createdAtMs
        );
        try {
          localStorage.setItem(STORAGE_KEY_WITHDRAWALS, JSON.stringify(merged.slice(0, 50)));
        } catch {
          // Ignore storage errors
        }
        return merged;
      });
    } catch {
      // Handled inside firebase.ts
    } finally {
      setLoadingWithdrawals(false);
    }
  }, [cloudProfileReady, firebaseUser?.uid]);

  useEffect(() => {
    if (activeTab === 'profile' && cloudProfileReady && firebaseUser?.uid) {
      loadWithdrawalsList();
    }
  }, [activeTab, cloudProfileReady, firebaseUser?.uid, loadWithdrawalsList]);

  const openWithdrawHistorySheet = () => {
    triggerHaptic('medium');
    setWithdrawHistorySheetOpen(true);
    if (cloudProfileReady && firebaseUser?.uid) {
      loadWithdrawalsList();
    }
  };

  const closeWithdrawHistorySheet = useCallback(() => {
    setWithdrawHistorySheetOpen(false);
  }, []);

  const openWithdrawSheet = () => {
    triggerHaptic('medium');
    setWithdrawError(null);
    setWithdrawSuccess(null);
    if (!withdrawTonAddress && userFriendlyAddress) {
      setWithdrawTonAddress(userFriendlyAddress);
    }
    setWithdrawSheetOpen(true);
  };

  const closeWithdrawSheet = useCallback(() => {
    if (withdrawSubmitting) return;
    setWithdrawSheetOpen(false);
  }, [withdrawSubmitting]);

  const handleWithdrawSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (withdrawSubmitting) return;

    const cleanAddress = withdrawTonAddress.trim();
    const parsedAmount = Number(withdrawAmountInput.replace(',', '.'));
    const availableBalance = Number(miningState.baseBalance.toFixed(4));

    const isValidTonAddr =
      /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(cleanAddress) ||
      /^-?\d+:[0-9a-fA-F]{64}$/.test(cleanAddress);

    if (!cleanAddress || !isValidTonAddr) {
      triggerHaptic('light');
      setWithdrawError('Please enter a valid TON wallet address (e.g. UQ... or EQ...)');
      return;
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      triggerHaptic('light');
      setWithdrawError('Please enter a valid BUILD amount');
      return;
    }

    if (parsedAmount < MIN_WITHDRAWAL_BUILD) {
      triggerHaptic('light');
      setWithdrawError(
        `Minimum withdrawal is ${MIN_WITHDRAWAL_BUILD.toLocaleString('en-US')} BUILD`
      );
      return;
    }

    if (parsedAmount > availableBalance) {
      triggerHaptic('light');
      setWithdrawError(`Insufficient confirmed balance (Available: ${availableBalance.toFixed(4)} BUILD)`);
      return;
    }

    setWithdrawError(null);
    setWithdrawSubmitting(true);
    triggerHaptic('heavy');

    const amountRounded = Number(parsedAmount.toFixed(4));
    const nextBalance = Number(Math.max(0, availableBalance - amountRounded).toFixed(4));

    try {
      setMiningState((prev) => ({
        ...prev,
        baseBalance: nextBalance,
      }));

      const requestId = `wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let createdRecord: CloudWithdrawalRecord = {
        id: requestId,
        tonAddress: cleanAddress,
        amount: amountRounded,
        status: 'pending',
        createdAtMs: Date.now(),
      };

      // Always submit to the centralized global withdrawal queue for Admin confirmation
      const globalSubmitted = await submitGlobalWithdrawalRequest({
        requestId,
        telegramId: myTelegramId,
        displayName: myDisplayName,
        username: tgUser?.username ? `@${tgUser.username}` : '',
        tonAddress: cleanAddress,
        amount: amountRounded,
      });
      if (globalSubmitted) {
        createdRecord = {
          id: globalSubmitted.requestId,
          tonAddress: globalSubmitted.tonAddress,
          amount: globalSubmitted.amount,
          status: globalSubmitted.status,
          createdAtMs: globalSubmitted.createdAtMs,
        };
      }

      const uid = cloudProfileReady ? firebaseUser?.uid : undefined;
      if (uid) {
        await updateMinerFields(uid, { baseBalance: nextBalance });
        const [savedRecord] = await Promise.all([
          createWithdrawalRequest(uid, {
            tonAddress: cleanAddress,
            amount: amountRounded,
          }),
          recordMinerActivity(
            uid,
            'withdraw_request',
            amountRounded,
            `Withdraw to ${shortenTonAddress(cleanAddress)}`
          ),
        ]);
        if (savedRecord && !globalSubmitted) {
          createdRecord = savedRecord;
        }
      }

      setWithdrawalRecords((prev) => {
        const next = [createdRecord, ...prev.filter((r) => r.id !== createdRecord.id)].slice(0, 50);
        try {
          localStorage.setItem(STORAGE_KEY_WITHDRAWALS, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });

      setWithdrawSuccess({
        amount: amountRounded,
        address: cleanAddress,
      });
      setWithdrawAmountInput('');
    } catch {
      setWithdrawError('Unable to process withdrawal right now. Please try again.');
    } finally {
      setWithdrawSubmitting(false);
    }
  };

  const selectedPaidPack =
    selectedPackId !== null && selectedPackId !== 'free' && selectedPackId !== 'referral'
      ? NFT_BOOST_PACK_CONFIG[selectedPackId]
      : null;
  const selectedSheetMeta =
    selectedPackId === 'free'
      ? FREE_STARTER_NFT_META
      : selectedPackId === 'referral'
        ? REFERRAL_NFT_META
        : selectedPaidPack;

  const ownedProfileNfts = useMemo(() => {
    const items: Array<{
      id: SheetPackId;
      title: string;
      subtitle: string;
      gradientClass: string;
      borderShadowClass: string;
      isLight: boolean;
      particleType: 'stars' | 'snowflakes';
      particleColorClass: string;
      imagePrimary: string;
      imageFallback: string;
      imgError: boolean;
      imgUseFallback: boolean;
      onImgError: () => void;
    }> = [];

    if (hasFreeStarterNft) {
      items.push({
        id: 'free',
        title: FREE_STARTER_NFT_META.title,
        subtitle: `${FREE_STARTER_NFT_META.speedLabel} Speed · ${FREE_STARTER_NFT_META.dailyYield} BUILD / 24h`,
        gradientClass: FREE_STARTER_NFT_META.headerGradientClass,
        borderShadowClass:
          'border-orange-200/40 shadow-[0_10px_26px_-8px_rgba(234,88,12,0.52),inset_0_1px_1px_rgba(255,255,255,0.38)]',
        isLight: false,
        particleType: 'stars',
        particleColorClass: FREE_STARTER_NFT_META.particleColorClass,
        imagePrimary: FREE_STARTER_NFT_META.imagePrimary,
        imageFallback: FREE_STARTER_NFT_META.imageFallback,
        imgError: freeStarterImgError,
        imgUseFallback: freeStarterImgUseFallback,
        onImgError: () => {
          if (!freeStarterImgUseFallback) {
            setFreeStarterImgUseFallback(true);
          } else {
            setFreeStarterImgError(true);
          }
        },
      });
    }

    if (hasReferralNft) {
      items.push({
        id: 'referral',
        title: REFERRAL_NFT_META.title,
        subtitle: `${REFERRAL_NFT_META.speedLabel} Speed · +${REFERRAL_NFT_META.bonusPer24h} BUILD / 24h`,
        gradientClass: REFERRAL_NFT_META.headerGradientClass,
        borderShadowClass:
          'border-emerald-200/40 shadow-[0_10px_26px_-8px_rgba(16,185,129,0.5),inset_0_1px_1px_rgba(255,255,255,0.38)]',
        isLight: false,
        particleType: 'stars',
        particleColorClass: REFERRAL_NFT_META.particleColorClass,
        imagePrimary: REFERRAL_NFT_META.imagePrimary,
        imageFallback: REFERRAL_NFT_META.imageFallback,
        imgError: referralNftImgError,
        imgUseFallback: referralNftImgUseFallback,
        onImgError: () => {
          if (!referralNftImgUseFallback) {
            setReferralNftImgUseFallback(true);
          } else {
            setReferralNftImgError(true);
          }
        },
      });
    }

    const paidConfigs: Array<{
      id: BoostPackId;
      borderShadowClass: string;
      imgError: boolean;
      imgUseFallback: boolean;
      setImgError: React.Dispatch<React.SetStateAction<boolean>>;
      setImgUseFallback: React.Dispatch<React.SetStateAction<boolean>>;
    }> = [
      {
        id: 1,
        borderShadowClass:
          'border-sky-200/35 shadow-[0_10px_26px_-8px_rgba(0,152,234,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)]',
        imgError: boostPack1ImgError,
        imgUseFallback: boostPack1ImgUseFallback,
        setImgError: setBoostPack1ImgError,
        setImgUseFallback: setBoostPack1ImgUseFallback,
      },
      {
        id: 2,
        borderShadowClass:
          'border-white/80 shadow-[0_10px_26px_-8px_rgba(148,163,184,0.35),inset_0_1px_1px_rgba(255,255,255,0.9)]',
        imgError: boostPack2ImgError,
        imgUseFallback: boostPack2ImgUseFallback,
        setImgError: setBoostPack2ImgError,
        setImgUseFallback: setBoostPack2ImgUseFallback,
      },
      {
        id: 3,
        borderShadowClass:
          'border-yellow-200/50 shadow-[0_10px_26px_-8px_rgba(234,179,8,0.48),inset_0_1px_1px_rgba(255,255,255,0.45)]',
        imgError: boostPack3ImgError,
        imgUseFallback: boostPack3ImgUseFallback,
        setImgError: setBoostPack3ImgError,
        setImgUseFallback: setBoostPack3ImgUseFallback,
      },
      {
        id: 4,
        borderShadowClass:
          'border-slate-200/55 shadow-[0_10px_26px_-8px_rgba(148,163,184,0.42),inset_0_1px_1px_rgba(255,255,255,0.65)]',
        imgError: boostPack4ImgError,
        imgUseFallback: boostPack4ImgUseFallback,
        setImgError: setBoostPack4ImgError,
        setImgUseFallback: setBoostPack4ImgUseFallback,
      },
      {
        id: 5,
        borderShadowClass:
          'border-amber-200/40 shadow-[0_10px_26px_-8px_rgba(180,83,9,0.48),inset_0_1px_1px_rgba(255,255,255,0.35)]',
        imgError: boostPack5ImgError,
        imgUseFallback: boostPack5ImgUseFallback,
        setImgError: setBoostPack5ImgError,
        setImgUseFallback: setBoostPack5ImgUseFallback,
      },
    ];

    for (const cfg of paidConfigs) {
      if (!activeBoostPacks[cfg.id]) continue;
      const meta = NFT_BOOST_PACK_CONFIG[cfg.id];
      items.push({
        id: cfg.id,
        title: meta.title,
        subtitle: `${meta.speedLabel} Speed · +${meta.bonusPer24h} BUILD / 24h`,
        gradientClass: meta.headerGradientClass,
        borderShadowClass: cfg.borderShadowClass,
        isLight: meta.isLightHeader,
        particleType: meta.particleType,
        particleColorClass: meta.particleColorClass,
        imagePrimary: meta.imagePrimary,
        imageFallback: meta.imageFallback,
        imgError: cfg.imgError,
        imgUseFallback: cfg.imgUseFallback,
        onImgError: () => {
          if (!cfg.imgUseFallback) {
            cfg.setImgUseFallback(true);
          } else {
            cfg.setImgError(true);
          }
        },
      });
    }

    return items;
  }, [
    hasFreeStarterNft,
    hasReferralNft,
    activeBoostPacks,
    freeStarterImgError,
    freeStarterImgUseFallback,
    referralNftImgError,
    referralNftImgUseFallback,
    boostPack1ImgError,
    boostPack1ImgUseFallback,
    boostPack2ImgError,
    boostPack2ImgUseFallback,
    boostPack3ImgError,
    boostPack3ImgUseFallback,
    boostPack4ImgError,
    boostPack4ImgUseFallback,
    boostPack5ImgError,
    boostPack5ImgUseFallback,
  ]);

  const officialUsername = tgUser?.username
    ? `@${tgUser.username}`
    : tgUser
    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
    : '@telegram_user';

  const userTwoLetterInitials = getFirstTwoUsernameChars(tgUser);

  return (
    <div className="tg-app-viewport bg-[#05080f] text-slate-100 flex flex-col justify-between selection:bg-amber-500/30 selection:text-amber-200">
      {/* Main Responsive Shell: Mobile-native feel on phones, centered high-craft frame on larger screens */}
      <div className="tg-app-viewport tg-app-shell w-full max-w-md mx-auto flex flex-col justify-between border-x border-white/[0.06] bg-[#070b14] relative overflow-x-clip shadow-[0_0_80px_rgba(0,0,0,0.85)]">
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

        {/* 1. FIXED TOP HEADER: App Name ("Build Mining") + TON Connect Wallet Button (Telegram Fullscreen Safe-Area Aware) */}
        <header className="tg-app-header fixed top-0 left-0 right-0 z-40 max-w-md mx-auto bg-[#070b14]/90 backdrop-blur-xl border-b border-white/[0.07] border-x border-x-white/[0.06] shadow-[0_6px_20px_rgba(0,0,0,0.35)]">
          <div className="h-14 px-4 flex items-center justify-between gap-4">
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
          </div>
        </header>

        {/* 2. SUB-HEADER BAR (Mining Page Only — Unframed): Telegram User Photo & Username + Two Frameless Icons */}
        {activeTab === 'mining' && (
          <section
            aria-label="User and actions bar"
            className="relative z-10 px-4 pt-3 pb-1 flex items-center justify-between gap-3"
          >
            {/* Side A: Clickable Telegram User Avatar (no outer frame) + Telegram Username -> Opens Profile Page */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveTab('profile');
              }}
              aria-label="Open Profile"
              className="group flex items-center gap-3 min-h-[40px] text-left cursor-pointer active:scale-[0.98] transition-transform duration-150 focus:outline-none"
            >
              <div className="relative w-9 h-9 rounded-full overflow-hidden bg-white/[0.06] ring-1 ring-white/10 group-hover:ring-sky-400/50 transition-all flex items-center justify-center shrink-0">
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
                <span className="text-[13px] font-semibold text-white group-hover:text-sky-200 transition-colors font-mono-tabular truncate max-w-[175px] leading-tight">
                  {officialUsername}
                </span>
                <span className="text-[11px] text-slate-400 truncate max-w-[175px] leading-tight mt-0.5">
                  {tgUser && (tgUser.first_name || tgUser.last_name)
                    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
                    : 'Telegram Miner'}
                </span>
              </div>
            </button>

            {/* Side B: Admin Shield (strictly @sekanedr_is only) + Top Action Icons */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isTelegramAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    setActiveTab('admin');
                  }}
                  aria-label="Admin Panel"
                  title="Admin Panel"
                  className="min-w-[38px] min-h-[38px] rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 flex items-center justify-center text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.22)] transition-all duration-150 active:scale-90 cursor-pointer"
                >
                  <ShieldCheck className="w-5 h-5" />
                </button>
              )}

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
                onClick={() => {
                  triggerHaptic('light');
                  setBotNotifFeedback(null);
                  setBotNotifSheetOpen(true);
                }}
                aria-label="Bot Notifications"
                className="relative min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-amber-400 transition-all duration-150 active:scale-90 cursor-pointer"
              >
                {!topIcon2Error ? (
                  <img
                    src={
                      topIcon2UseFallback
                        ? APP_IMAGES.topIcon2.fallback
                        : APP_IMAGES.topIcon2.primary
                    }
                    alt="Bot Notifications"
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
                {!botNotifGranted && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-sky-400 ring-2 ring-[#070b14] shadow-[0_0_8px_rgba(56,189,248,0.9)]"
                  />
                )}
              </button>
            </div>
          </section>
        )}

        {/* 3. MAIN CONTENT AREA */}
        <main className="relative z-10 flex-1 flex flex-col px-4 py-4">
          {activeTab === 'mining' && (
            <div className="flex-1 flex flex-col items-center justify-between gap-4">
              {/* 1. PRO SMOOTH AUTO-PLAY DISPLAY CARDS SLIDER (4-SECOND INTERVAL) */}
              <section
                aria-label="Display Cards Slider"
                aria-roledescription="carousel"
                onMouseEnter={() => setIsSliderHovered(true)}
                onMouseLeave={() => setIsSliderHovered(false)}
                className="w-full space-y-2"
              >
                <div
                  onPointerDown={handleSliderPointerDown}
                  onPointerMove={handleSliderPointerMove}
                  onPointerUp={(e) => finishSliderDrag(e, false)}
                  onPointerCancel={(e) => finishSliderDrag(e, true)}
                  className="w-full overflow-hidden pt-7 pb-1.5 select-none touch-pan-y cursor-grab active:cursor-grabbing"
                >
                  <div
                    className={`flex will-change-transform ${
                      isSliderDragging
                        ? 'transition-none'
                        : 'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]'
                    }`}
                    style={{
                      transform: `translate3d(calc(-${activeCardIndex * 100}% + ${sliderDragOffset}px), 0, 0)`,
                    }}
                  >
                    {/* Slide 1: Telegram Blue — Buy NFT Card to Boost Mining + Buy Now with Arrow + Unframed Top-Breakout Transparent Image */}
                    <div
                      className={`w-full shrink-0 px-0.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        activeCardIndex === 0
                          ? 'scale-100 opacity-100'
                          : 'scale-[0.95] opacity-60'
                      }`}
                    >
                      <div
                        onClick={() => {
                          if (suppressCardClickRef.current) return;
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
                        className="group relative overflow-visible w-full min-h-[118px] rounded-2xl bg-[linear-gradient(135deg,#0077B5_0%,#0098EA_52%,#29B6F6_100%)] border border-sky-200/35 px-4 py-3.5 flex items-center justify-between gap-2 shadow-[0_10px_28px_-6px_rgba(0,152,234,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)] cursor-pointer active:scale-[0.99] transition-all duration-150"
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
                            className="animate-star-twinkle-1 absolute top-2.5 left-3 w-3.5 h-3.5 text-white/85 drop-shadow-[0_0_4px_rgba(255,255,255,0.7)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute top-4 left-[38%] w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-3 absolute bottom-3 left-[46%] w-3 h-3 text-white/85 drop-shadow-[0_0_5px_rgba(255,255,255,0.75)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-4 absolute top-2.5 right-[34%] w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-white/90 drop-shadow-[0_0_5px_rgba(255,255,255,0.75)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-6 absolute top-1/2 left-[24%] w-2.5 h-2.5 text-white/80"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white/80"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute top-3 right-3 w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-1 absolute bottom-2.5 right-4 w-3 h-3 text-white/85"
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
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onError={() => {
                                if (!nftImgUseFallback) {
                                  setNftImgUseFallback(true);
                                } else {
                                  setNftImgError(true);
                                }
                              }}
                              className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <Gem className="w-16 h-16 text-amber-300 drop-shadow-md" />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Slide 2: Orange — Invite Friends & Earn 10 BUILD + Invite Now with Arrow + Unframed Top-Breakout Transparent Image */}
                    <div
                      className={`w-full shrink-0 px-0.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        activeCardIndex === 1
                          ? 'scale-100 opacity-100'
                          : 'scale-[0.95] opacity-60'
                      }`}
                    >
                      <div
                        onClick={() => {
                          if (suppressCardClickRef.current) return;
                          triggerHaptic('medium');
                          setActiveCardIndex(1);
                          setActiveTab('referral');
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveTab('referral');
                          }
                        }}
                        className="group relative overflow-visible w-full min-h-[118px] rounded-2xl bg-[linear-gradient(135deg,#C2410C_0%,#EA580C_48%,#FB923C_100%)] border border-orange-200/40 px-4 py-3.5 flex items-center justify-between gap-2 shadow-[0_10px_28px_-6px_rgba(234,88,12,0.5),inset_0_1px_1px_rgba(255,255,255,0.35)] cursor-pointer active:scale-[0.99] transition-all duration-150"
                      >
                        {/* White Twinkling Stars Background Layer */}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-0"
                        >
                          <div className="absolute -top-12 -left-12 w-40 h-40 rounded-full bg-white/15 blur-2xl" />
                          <svg
                            className="animate-star-twinkle-1 absolute top-2.5 left-3 w-3.5 h-3.5 text-white/85 drop-shadow-[0_0_4px_rgba(255,255,255,0.7)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute top-4 left-[38%] w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-3 absolute bottom-3 left-[46%] w-3 h-3 text-white/85 drop-shadow-[0_0_5px_rgba(255,255,255,0.75)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-4 absolute top-2.5 right-[34%] w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-white/90 drop-shadow-[0_0_5px_rgba(255,255,255,0.75)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-6 absolute top-1/2 left-[24%] w-2.5 h-2.5 text-white/80"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white/80"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute top-3 right-3 w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-1 absolute bottom-2.5 right-4 w-3 h-3 text-white/85"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                        </div>

                        {/* Left Content: Heading + "Invite Now" with Arrow */}
                        <div className="flex flex-col justify-between items-start space-y-2.5 text-left flex-1 min-w-0 z-10 pr-32 sm:pr-36">
                          <h3 className="font-display text-[15px] sm:text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                            Invite Friends &amp; Earn 10 BUILD
                          </h3>
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#C2410C] bg-white hover:bg-orange-50 px-3.5 py-1.5 rounded-xl shadow-sm transition-all whitespace-nowrap">
                            <span>Invite Now</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                          </span>
                        </div>

                        {/* Side Unframed Transparent Image: Breaking out above the top edge */}
                        <div className="absolute -top-7 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                          {slider2ImgStage < 3 ? (
                            <img
                              src={
                                slider2ImgStage === 0
                                  ? APP_IMAGES.sliderCard2.primary
                                  : slider2ImgStage === 1
                                    ? APP_IMAGES.sliderCard2.fallback
                                    : APP_IMAGES.referralLogo.primary
                              }
                              alt="Invite Friends and Earn BUILD"
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onError={() => {
                                setSlider2ImgStage((prev) =>
                                  prev < 3 ? ((prev + 1) as 0 | 1 | 2 | 3) : 3
                                );
                              }}
                              className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <Gift className="w-16 h-16 text-amber-200 drop-shadow-md" />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Slide 3: Blue — Withdraw BUILD to TON Wallet + Withdraw Now with Arrow + Unframed Top-Breakout Transparent Image */}
                    <div
                      className={`w-full shrink-0 px-0.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        activeCardIndex === 2
                          ? 'scale-100 opacity-100'
                          : 'scale-[0.95] opacity-60'
                      }`}
                    >
                      <div
                        onClick={() => {
                          if (suppressCardClickRef.current) return;
                          setActiveCardIndex(2);
                          openWithdrawSheet();
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openWithdrawSheet();
                          }
                        }}
                        className="group relative overflow-visible w-full min-h-[118px] rounded-2xl bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)] border border-sky-200/40 px-4 py-3.5 flex items-center justify-between gap-2 shadow-[0_10px_28px_-6px_rgba(0,152,234,0.48),inset_0_1px_1px_rgba(255,255,255,0.35)] cursor-pointer active:scale-[0.99] transition-all duration-150"
                      >
                        {/* White Twinkling Stars Background Layer */}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-0"
                        >
                          <div className="absolute -top-12 -left-12 w-40 h-40 rounded-full bg-white/15 blur-2xl" />
                          <svg
                            className="animate-star-twinkle-1 absolute top-2.5 left-3 w-3.5 h-3.5 text-white/85 drop-shadow-[0_0_4px_rgba(255,255,255,0.7)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute top-4 left-[38%] w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-3 absolute bottom-3 left-[46%] w-3 h-3 text-white/85 drop-shadow-[0_0_5px_rgba(255,255,255,0.75)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-4 absolute top-2.5 right-[34%] w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-white/90 drop-shadow-[0_0_5px_rgba(255,255,255,0.75)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-6 absolute top-1/2 left-[24%] w-2.5 h-2.5 text-white/80"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white/80"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute top-3 right-3 w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-1 absolute bottom-2.5 right-4 w-3 h-3 text-white/85"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                        </div>

                        {/* Left Content: Heading + "Withdraw Now" with Arrow */}
                        <div className="flex flex-col justify-between items-start space-y-2.5 text-left flex-1 min-w-0 z-10 pr-32 sm:pr-36">
                          <h3 className="font-display text-[15px] sm:text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                            Withdraw BUILD to TON Wallet
                          </h3>
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0077B5] bg-white hover:bg-sky-50 px-3.5 py-1.5 rounded-xl shadow-sm transition-all whitespace-nowrap">
                            <span>Withdraw Now</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                          </span>
                        </div>

                        {/* Side Unframed Transparent Image: Breaking out above the top edge */}
                        <div className="absolute -top-7 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                          {slider3ImgStage < 3 ? (
                            <img
                              src={
                                slider3ImgStage === 0
                                  ? APP_IMAGES.sliderCard3.primary
                                  : slider3ImgStage === 1
                                    ? APP_IMAGES.sliderCard3.fallback
                                    : APP_IMAGES.profileWithdrawCard.primary
                              }
                              alt="Withdraw BUILD to TON Wallet"
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onError={() => {
                                setSlider3ImgStage((prev) =>
                                  prev < 3 ? ((prev + 1) as 0 | 1 | 2 | 3) : 3
                                );
                              }}
                              className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <Wallet className="w-16 h-16 text-sky-100 drop-shadow-md" />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Slide 4: Golden — Referral Contest + View Contest with Arrow + Unframed Top-Breakout Golden Emblem */}
                    <div
                      className={`w-full shrink-0 px-0.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        activeCardIndex === 3
                          ? 'scale-100 opacity-100'
                          : 'scale-[0.95] opacity-60'
                      }`}
                    >
                      <div
                        onClick={() => {
                          if (suppressCardClickRef.current) return;
                          triggerHaptic('medium');
                          setActiveCardIndex(3);
                          setActiveTab('contest');
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveCardIndex(3);
                            setActiveTab('contest');
                          }
                        }}
                        className="group relative overflow-visible w-full min-h-[118px] rounded-2xl bg-[linear-gradient(135deg,#8F5400_0%,#D48806_46%,#FACC15_100%)] border border-amber-200/55 px-4 py-3.5 flex items-center justify-between gap-2 shadow-[0_10px_28px_-6px_rgba(245,158,11,0.52),inset_0_1px_1px_rgba(255,255,255,0.45)] cursor-pointer active:scale-[0.99] transition-all duration-150"
                      >
                        {/* White & Gold Twinkling Stars Background Layer */}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-0"
                        >
                          <div className="absolute -top-12 -left-12 w-40 h-40 rounded-full bg-yellow-100/20 blur-2xl" />
                          <svg
                            className="animate-star-twinkle-1 absolute top-2.5 left-3 w-3.5 h-3.5 text-white/90 drop-shadow-[0_0_5px_rgba(255,255,255,0.8)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute top-4 left-[38%] w-4 h-4 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-3 absolute bottom-3 left-[46%] w-3 h-3 text-amber-50/90 drop-shadow-[0_0_5px_rgba(255,255,255,0.8)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-4 absolute top-2.5 right-[34%] w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-white/90 drop-shadow-[0_0_5px_rgba(255,255,255,0.8)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-6 absolute top-1/2 left-[24%] w-2.5 h-2.5 text-amber-50/85"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-2 absolute bottom-2.5 left-28 w-2.5 h-2.5 text-white/85"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-5 absolute top-3 right-3 w-4 h-4 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                          </svg>
                          <svg
                            className="animate-star-twinkle-1 absolute bottom-2.5 right-4 w-3 h-3 text-white/85"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                          </svg>
                        </div>

                        {/* Left Content: Heading + "View Contest" with Arrow */}
                        <div className="flex flex-col justify-between items-start space-y-2.5 text-left flex-1 min-w-0 z-10 pr-32 sm:pr-36">
                          <h3 className="font-display text-[15px] sm:text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                            Referral Contest &amp; Top Rewards
                          </h3>
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8F5400] bg-white hover:bg-amber-50 px-3.5 py-1.5 rounded-xl shadow-sm transition-all whitespace-nowrap">
                            <span>View Contest</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                          </span>
                        </div>

                        {/* Side Unframed Transparent Image / Gleaming Golden Trophy Emblem */}
                        <div className="absolute -top-7 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                          {slider4ImgStage < 2 ? (
                            <img
                              src={
                                slider4ImgStage === 0
                                  ? APP_IMAGES.sliderCard4.primary
                                  : APP_IMAGES.sliderCard4.fallback
                              }
                              alt="Referral Contest"
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onError={() => {
                                setSlider4ImgStage((prev) =>
                                  prev < 2 ? ((prev + 1) as 0 | 1 | 2) : 2
                                );
                              }}
                              className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[28px] bg-gradient-to-br from-yellow-200 via-amber-400 to-amber-700 border-2 border-yellow-100/75 flex items-center justify-center shadow-[0_16px_30px_rgba(0,0,0,0.42),inset_0_2px_4px_rgba(255,255,255,0.7)] transition-transform duration-300 group-hover:scale-[1.04]">
                              <div className="absolute inset-1.5 rounded-[22px] bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
                              <Trophy className="w-12 h-12 sm:w-14 sm:h-14 text-white drop-shadow-[0_6px_12px_rgba(120,53,15,0.55)]" />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Interactive Slider Pagination Indicators with Animated 4s Progress Bar */}
                <div className="flex items-center justify-center gap-1.5">
                  {[0, 1, 2, 3].map((cardIdx) => {
                    const isActive = activeCardIndex === cardIdx;
                    return (
                      <button
                        key={cardIdx}
                        type="button"
                        aria-label={`Card ${cardIdx + 1}`}
                        aria-current={isActive ? 'true' : 'false'}
                        onClick={() => {
                          triggerHaptic('light');
                          goToSlide(cardIdx);
                        }}
                        className="min-w-[26px] min-h-[24px] flex items-center justify-center cursor-pointer focus:outline-none"
                      >
                        {isActive ? (
                          <span className="relative w-8 h-1.5 rounded-full bg-white/15 overflow-hidden shadow-[0_0_10px_rgba(251,191,36,0.35)] transition-all duration-300">
                            <span
                              key={`${activeCardIndex}-${sliderCycleKey}`}
                              className="block w-full h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 animate-slider-progress"
                              style={{
                                animationPlayState: isSliderPaused ? 'paused' : 'running',
                              }}
                            />
                          </span>
                        ) : (
                          <span className="w-2 h-1.5 rounded-full bg-slate-700/90 hover:bg-slate-500 transition-all duration-300" />
                        )}
                      </button>
                    );
                  })}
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
                    : !isMiningUnlocked
                    ? `Claim ${FREE_STARTER_NFT_META.title} to Begin Mining`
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
                      : !isMiningUnlocked
                      ? 'bg-gradient-to-b from-orange-400 to-orange-500 hover:from-orange-300 hover:to-orange-400 text-slate-950 shadow-[0_8px_24px_-4px_rgba(234,88,12,0.5),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-[0.98] cursor-pointer'
                      : 'bg-gradient-to-b from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_8px_24px_-4px_rgba(245,158,11,0.45),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-[0.98] cursor-pointer'
                  }`}
                >
                  {miningMetrics.isMining ? (
                    <>
                      {miningActiveClockStage < 2 ? (
                        <img
                          src={
                            miningActiveClockStage === 0
                              ? APP_IMAGES.miningActiveClock.primary
                              : APP_IMAGES.miningActiveClock.fallback
                          }
                          alt="Mining Active Clock"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            setMiningActiveClockStage((prev) =>
                              prev < 2 ? ((prev + 1) as 0 | 1 | 2) : 2
                            );
                          }}
                          className="w-6 h-6 object-contain shrink-0 select-none"
                        />
                      ) : (
                        <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                      )}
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
                  ) : !isMiningUnlocked ? (
                    <>
                      <Gem className="w-5 h-5 shrink-0" />
                      <span>Claim Free NFT to Start</span>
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

              {/* 5. LIVE BUILD TOKEN PRICE CARD ON TON NETWORK */}
              <div className="w-full pt-6">
                <a
                  href={
                    buildMarketData?.chartUrl ||
                    'https://dexscreener.com/ton/EQBYnUrIlwBrWqp_rl-VxeSBvTR2VmTfC4ManQ657n_BUILD'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    triggerHaptic('light');
                    const url =
                      buildMarketData?.chartUrl ||
                      'https://dexscreener.com/ton/EQBYnUrIlwBrWqp_rl-VxeSBvTR2VmTfC4ManQ657n_BUILD';
                    const webApp = window.Telegram?.WebApp;
                    if (webApp?.openLink) {
                      e.preventDefault();
                      try {
                        webApp.openLink(url);
                      } catch {
                        // fallback to default anchor navigation
                      }
                    }
                  }}
                  className="group relative overflow-visible w-full min-h-[86px] rounded-2xl bg-[linear-gradient(135deg,#005C9E_0%,#0088CC_52%,#1EB0F6_100%)] border border-sky-200/35 px-4 py-2.5 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(0,136,204,0.48),inset_0_1px_1px_rgba(255,255,255,0.38)] active:scale-[0.99] transition-all duration-150"
                >
                  {/* Animated Twinkling Stars Layer matching display cards */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                  >
                    <div className="absolute -top-10 -left-8 w-36 h-36 rounded-full bg-white/15 blur-2xl" />
                    <div className="absolute -bottom-10 -right-6 w-36 h-36 rounded-full bg-cyan-200/20 blur-2xl" />
                    <svg
                      className="animate-star-twinkle-1 absolute top-2 left-4 w-3 h-3 text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.9)]"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                    </svg>
                    <svg
                      className="animate-star-twinkle-3 absolute top-3 left-[46%] w-3.5 h-3.5 text-sky-100 drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                    </svg>
                    <svg
                      className="animate-star-twinkle-4 absolute bottom-2.5 left-[54%] w-2.5 h-2.5 text-white/85"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                    </svg>
                    <svg
                      className="animate-star-twinkle-2 absolute top-2.5 right-[30%] w-3.5 h-3.5 text-white/90"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                    </svg>
                  </div>

                  {/* Left Content: BUILD / TON Live Price, 24h Change & Portfolio Estimate */}
                  <div className="relative z-10 flex flex-col items-start text-left min-w-0 flex-1 pr-28 sm:pr-32 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-display text-xs font-bold text-white tracking-tight drop-shadow-sm">
                        BUILD / TON
                      </span>
                      <span className="text-[10px] font-semibold text-sky-100/95 bg-slate-950/25 border border-white/20 px-1.5 py-0.5 rounded-md">
                        {buildMarketData?.dexName || 'TON Network'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          triggerHaptic('light');
                          void refreshBuildTokenPrice();
                        }}
                        aria-label="Refresh BUILD live price"
                        className="w-5 h-5 rounded-md bg-slate-950/25 hover:bg-slate-950/40 border border-white/20 flex items-center justify-center text-white/90 hover:text-white transition-all active:scale-95 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-2.5 h-2.5 ${loadingBuildPrice ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>

                    <div className="flex items-baseline gap-2 flex-wrap">
                      {buildMarketData ? (
                        <span className="font-mono-tabular text-xl sm:text-[22px] font-extrabold text-white tracking-tight leading-none drop-shadow-sm">
                          {formatTokenUsdPrice(buildMarketData.priceUsd)}
                        </span>
                      ) : (
                        <span className="font-mono-tabular text-base font-bold text-white/80 leading-none">
                          Loading price...
                        </span>
                      )}

                      {buildMarketData && buildMarketData.priceChange24h !== null && (
                        <span
                          className={`inline-flex items-center gap-0.5 font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                            buildMarketData.priceChange24h >= 0
                              ? 'bg-emerald-500/25 text-emerald-100 border-emerald-300/35'
                              : 'bg-rose-500/25 text-rose-100 border-rose-300/35'
                          }`}
                        >
                          {buildMarketData.priceChange24h >= 0 ? (
                            <TrendingUp className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <TrendingDown className="w-2.5 h-2.5 shrink-0" />
                          )}
                          <span>
                            {buildMarketData.priceChange24h >= 0 ? '+' : ''}
                            {buildMarketData.priceChange24h.toFixed(2)}%
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-sky-50/90 font-medium">
                      {buildMarketData ? (
                        <span className="font-mono-tabular truncate">
                          Balance ≈ $
                          {(miningMetrics.displayBalance * buildMarketData.priceUsd).toLocaleString(
                            'en-US',
                            { minimumFractionDigits: 2, maximumFractionDigits: 4 }
                          )}
                        </span>
                      ) : (
                        <span>Real-time TON DEX price</span>
                      )}
                    </div>
                  </div>

                  {/* Right Side: Oversized Unframed Transparent Image Breaking Out Above Top Edge */}
                  <div className="absolute -top-7 right-1 w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center overflow-visible pointer-events-none z-20">
                    {buildPriceCardStage < 3 ? (
                      <img
                        src={
                          buildPriceCardStage === 0
                            ? APP_IMAGES.buildPriceCard.primary
                            : buildPriceCardStage === 1
                              ? APP_IMAGES.buildPriceCard.fallback
                              : APP_IMAGES.mainLogo.primary
                        }
                        alt="BUILD Token TON Price"
                        draggable={false}
                        referrerPolicy="no-referrer"
                        onError={() => {
                          setBuildPriceCardStage((prev) =>
                            prev < 3 ? ((prev + 1) as 0 | 1 | 2 | 3) : 3
                          );
                        }}
                        className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                    ) : (
                      <TrendingUp className="w-14 h-14 text-white/90 drop-shadow-md" />
                    )}
                  </div>
                </a>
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
                      {/* Circular Framed Custom Website Icon (DeDust & STON.fi) */}
                      <div className="w-11 h-11 rounded-full overflow-hidden border border-white/20 bg-white/[0.04] ring-1 ring-sky-400/20 shadow-[0_4px_12px_rgba(0,0,0,0.35)] flex items-center justify-center shrink-0">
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
                            className="w-full h-full object-cover rounded-full select-none"
                          />
                        ) : (
                          <Globe className="w-6 h-6 text-sky-400" />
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

          {/* REFERRAL PAGE: Blue Starfield Upper Hero + Rounded App-Colored Lower Friends & Invite Section */}
          {activeTab === 'referral' && (
            <section
              aria-label="Referral System"
              className="flex-1 flex flex-col -mx-4 -mt-4 -mb-4"
            >
              {/* UPPER SECTION: Rich Blue Gradient + Harmonious Twinkling White Stars + Centered Logo & +10 BUILD Emblem */}
              <div className="relative overflow-hidden px-5 pt-7 pb-12 flex flex-col items-center text-center bg-[linear-gradient(135deg,#005B99_0%,#0088CC_48%,#22B3F4_100%)]">
                {/* Harmonious Twinkling White Stars Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-white/15 blur-3xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-5 left-6 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-8 right-8 w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute top-20 left-12 w-3 h-3 text-white/90 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-24 right-14 w-3.5 h-3.5 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-16 left-8 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute bottom-14 right-7 w-3.5 h-3.5 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-14 left-[28%] w-2.5 h-2.5 text-white/85"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-12 right-[28%] w-2.5 h-2.5 text-white/90"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-20 left-[22%] w-2.5 h-2.5 text-white/80"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute bottom-20 right-[22%] w-3 h-3 text-white/85"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                </div>

                {/* Centered Referral Hero Logo */}
                <div className="relative z-10 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center">
                  {!referralLogoError ? (
                    <img
                      src={
                        referralLogoUseFallback
                          ? APP_IMAGES.referralLogo.fallback
                          : APP_IMAGES.referralLogo.primary
                      }
                      alt="Build Mining Referral Logo"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!referralLogoUseFallback) {
                          setReferralLogoUseFallback(true);
                        } else {
                          setReferralLogoError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_16px_28px_rgba(0,0,0,0.4)] select-none"
                    />
                  ) : (
                    <div className="relative w-28 h-28 rounded-[30px] bg-white/18 backdrop-blur-md border border-white/35 flex items-center justify-center shadow-[0_16px_36px_rgba(0,48,88,0.45),inset_0_1px_1px_rgba(255,255,255,0.5)]">
                      <Users className="w-14 h-14 text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.3)]" />
                    </div>
                  )}
                </div>

                {/* Hero Title & Subtitle */}
                <h1 className="relative z-10 font-display text-2xl font-bold text-white tracking-tight mt-3 drop-shadow-sm">
                  Invite Friends
                </h1>
                <p className="relative z-10 text-xs text-sky-50/90 mt-1 max-w-[260px] leading-relaxed">
                  Share your unique Telegram link — everyone who joins gets an instant welcome reward
                </p>

                {/* Dedicated +10 BUILD Reward Emblem */}
                <div className="relative z-10 mt-4 inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-slate-950/30 backdrop-blur-md border border-white/30 shadow-[0_10px_24px_-6px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.3)]">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(245,158,11,0.45)] overflow-hidden">
                    {!referralBadgeError ? (
                      <img
                        src={
                          referralBadgeUseFallback
                            ? APP_IMAGES.referralRewardBadge.fallback
                            : APP_IMAGES.referralRewardBadge.primary
                        }
                        alt="+10 BUILD Bonus Emblem"
                        referrerPolicy="no-referrer"
                        onError={() => {
                          if (!referralBadgeUseFallback) {
                            setReferralBadgeUseFallback(true);
                          } else {
                            setReferralBadgeError(true);
                          }
                        }}
                        className="w-6 h-6 object-contain select-none"
                      />
                    ) : (
                      <Gift className="w-4 h-4 text-slate-950" />
                    )}
                  </div>
                  <div className="text-left leading-tight">
                    <div className="font-mono-tabular text-sm font-extrabold text-amber-300">
                      +{REFERRAL_WELCOME_REWARD} BUILD
                    </div>
                    <div className="text-[11px] font-medium text-white/90">
                      Link Join Bonus
                    </div>
                  </div>
                </div>
              </div>

              {/* LOWER SECTION: App Dark Background with Rounded Top Corners, Unique Link & Referred Friends List */}
              <div className="relative z-10 -mt-6 flex-1 rounded-t-[28px] bg-[#070b14] border-t border-white/[0.08] px-4 pt-5 pb-6 space-y-5 shadow-[0_-14px_38px_rgba(0,0,0,0.5)]">
                {/* Welcome Bonus Claimed Notice (for users who joined via a referral link) */}
                {referralState.bonusClaimed && (
                  <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-display text-xs font-bold text-emerald-200 truncate">
                          Referral Welcome Bonus Claimed
                        </p>
                        <p className="text-[11px] text-emerald-300/80 truncate">
                          Joined via invite link
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-tabular text-xs font-bold text-amber-300 shrink-0">
                      +{REFERRAL_WELCOME_REWARD} BUILD
                    </span>
                  </div>
                )}

                {/* Referral Summary Metrics */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
                    <p className="text-[11px] font-medium text-slate-400">Friends Invited</p>
                    <p className="font-mono-tabular text-lg font-extrabold text-white mt-0.5">
                      {invitedFriends.length}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
                    <p className="text-[11px] font-medium text-slate-400">Referral Rewards</p>
                    <p className="font-mono-tabular text-lg font-extrabold text-amber-300 mt-0.5">
                      +{invitedFriends.reduce((sum, f) => sum + (f.rewardAmount || REFERRAL_WELCOME_REWARD), 0)} BUILD
                    </p>
                  </div>
                </div>

                {/* Unique Referral Link Box & Actions */}
                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs font-semibold text-slate-300">
                      Your Referral Link
                    </span>
                    <span className="font-mono-tabular text-[11px] text-sky-400/90">
                      ID: {myTelegramId}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#05080f] border border-white/[0.07] px-3 py-2.5 flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-xs text-slate-200 truncate select-all">
                      {uniqueReferralLink}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <a
                      href={telegramShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={handleShareReferralLink}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl font-display font-bold text-xs flex items-center justify-center gap-2 bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_8px_20px_-6px_rgba(0,152,234,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] transition-all duration-150 whitespace-nowrap"
                    >
                      <Share2 className="w-4 h-4 shrink-0" />
                      <span>Share Link</span>
                    </a>

                    <button
                      type="button"
                      onClick={handleCopyReferralLink}
                      className={`min-h-[46px] px-4 py-2.5 rounded-xl font-display font-bold text-xs flex items-center justify-center gap-2 border transition-all duration-150 active:scale-[0.98] whitespace-nowrap cursor-pointer ${
                        referralLinkCopied
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                          : 'bg-white/[0.06] hover:bg-white/[0.1] text-white border-white/[0.1]'
                      }`}
                    >
                      {referralLinkCopied ? (
                        <>
                          <Check className="w-4 h-4 shrink-0" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 shrink-0" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Invited Friends List (Names of Users Referred by You) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-sm font-bold text-white tracking-tight">
                        Invited Friends
                      </h2>
                      <span className="font-mono-tabular text-xs font-bold text-sky-400">
                        ({invitedFriends.length})
                      </span>
                      {referralEmptyIconStage < 2 ? (
                        <img
                          src={
                            referralEmptyIconStage === 0
                              ? APP_IMAGES.referralEmptyIcon.primary
                              : APP_IMAGES.referralEmptyIcon.fallback
                          }
                          alt="Invited Friends"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            setReferralEmptyIconStage((prev) =>
                              prev < 2 ? ((prev + 1) as 0 | 1 | 2) : 2
                            );
                          }}
                          className="w-6 h-6 object-contain shrink-0 select-none"
                        />
                      ) : (
                        <div className="w-6 h-6 rounded-lg bg-sky-500/10 border border-sky-400/20 flex items-center justify-center text-sky-400 shrink-0">
                          <UserPlus className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        void refreshInvitedFriends();
                      }}
                      aria-label="Refresh invited friends"
                      className="min-w-[34px] min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] flex items-center justify-center text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingReferrals ? 'animate-spin' : ''}`}
                      />
                    </button>
                  </div>

                  {loadingReferrals && invitedFriends.length === 0 ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                      <span>Loading invited friends...</span>
                    </div>
                  ) : invitedFriends.length > 0 ? (
                    <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                      {invitedFriends.map((friend) => (
                        <div
                          key={friend.inviteeUid}
                          className="py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-500/25 via-blue-500/20 to-amber-400/20 border border-sky-400/30 flex items-center justify-center shrink-0">
                              <span className="font-display text-xs font-bold text-sky-200 tracking-wide">
                                {getInitialsFromName(friend.inviteeName)}
                              </span>
                            </div>
                            <div className="min-w-0 text-left">
                              <p className="font-display text-sm font-semibold text-white truncate leading-snug">
                                {friend.inviteeName}
                              </p>
                              <p className="text-[11px] text-slate-400 truncate">
                                {friend.inviteeUsername || `ID: ${friend.inviteeTgId || 'Member'}`}
                              </p>
                            </div>
                          </div>

                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-400/10 border border-amber-400/25 shrink-0">
                            <Gift className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="font-mono-tabular text-xs font-bold text-amber-300">
                              +{friend.rewardAmount} BUILD
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] px-4 py-8 flex flex-col items-center justify-center text-center space-y-2">
                      {referralEmptyIconStage < 2 ? (
                        <img
                          src={
                            referralEmptyIconStage === 0
                              ? APP_IMAGES.referralEmptyIcon.primary
                              : APP_IMAGES.referralEmptyIcon.fallback
                          }
                          alt="No invited friends yet"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            setReferralEmptyIconStage((prev) =>
                              prev < 2 ? ((prev + 1) as 0 | 1 | 2) : 2
                            );
                          }}
                          className="w-16 h-16 object-contain select-none"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-2xl bg-sky-500/10 border border-sky-400/20 flex items-center justify-center text-sky-400">
                          <UserPlus className="w-5 h-5" />
                        </div>
                      )}
                      <p className="font-display text-sm font-semibold text-slate-200">
                        No invited friends yet
                      </p>
                      <p className="text-xs text-slate-400 max-w-[260px] leading-relaxed">
                        Invite friends using your link above — you and each friend earn +{REFERRAL_WELCOME_REWARD} BUILD automatically.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* NFT PAGE: Top Orange Free Starter NFT Card + 5 Paid Boost Package Cards */}
          {activeTab === 'nft' && (
            <section
              aria-label="NFT Cards"
              className="flex-1 w-full flex flex-col gap-3.5 pt-7 pb-4"
            >
              {/* Top Orange Card: Free Starter NFT — Claim Free to Begin Mining (10 BUILD / 24h) + Top-Breakout Transparent Image */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet('free')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet('free');
                  }
                }}
                className="group relative overflow-visible w-full min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#C2410C_0%,#EA580C_48%,#FB923C_100%)] border border-orange-200/40 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(234,88,12,0.52),inset_0_1px_1px_rgba(255,255,255,0.38)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Animated Twinkling Warm Stars Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-amber-200/20 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-2.5 left-4 w-3.5 h-3.5 text-orange-100 drop-shadow-[0_0_6px_rgba(254,215,170,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-4 left-[42%] w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,237,213,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-3.5 left-[48%] w-3 h-3 text-orange-100 drop-shadow-[0_0_5px_rgba(254,215,170,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-3 right-[34%] w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,237,213,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-orange-100 drop-shadow-[0_0_6px_rgba(254,215,170,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 left-[28%] w-2.5 h-2.5 text-orange-50"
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
                    className="animate-star-twinkle-5 absolute top-2.5 right-3.5 w-4 h-4 text-white drop-shadow-[0_0_6px_rgba(255,237,213,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3 h-3 text-orange-100 drop-shadow-[0_0_5px_rgba(254,215,170,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Left Content: Starter Title + 10 BUILD / 24h Subtitle + Claim Free Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      {FREE_STARTER_NFT_META.title}
                    </h3>
                    <p className="text-xs text-orange-100/95 font-medium mt-0.5">
                      {FREE_STARTER_NFT_META.speedLabel} Mining Speed · {FREE_STARTER_NFT_META.dailyYield} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (hasFreeStarterNft) {
                          openBoostPackSheet('free');
                        } else {
                          handleClaimFreeStarterNft();
                        }
                      }}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        hasFreeStarterNft
                          ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-200/45 cursor-pointer'
                          : 'bg-white hover:bg-orange-50 text-[#C2410C] shadow-[0_4px_14px_rgba(0,0,0,0.18)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {hasFreeStarterNft ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Starter Activated</span>
                        </>
                      ) : (
                        <>
                          <Pickaxe className="w-3.5 h-3.5 shrink-0" />
                          <span>Claim Free</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Right Side Unframed Transparent Image: Breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!freeStarterImgError ? (
                    <img
                      src={
                        freeStarterImgUseFallback
                          ? APP_IMAGES.nftFreeStarter.fallback
                          : APP_IMAGES.nftFreeStarter.primary
                      }
                      alt="Free Starter Mining NFT"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!freeStarterImgUseFallback) {
                          setFreeStarterImgUseFallback(true);
                        } else {
                          setFreeStarterImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Pickaxe className="w-16 h-16 text-orange-100 drop-shadow-md" />
                  )}
                </div>
              </div>

              {/* Green Referral Milestone Card: Vanguard Nexus NFT — Invite 3 Friends to Unlock + Harmonious Twinkling White Stars */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => openBoostPackSheet('referral')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBoostPackSheet('referral');
                  }
                }}
                className="mt-6 group relative overflow-visible w-full min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#047857_0%,#10B981_48%,#34D399_100%)] border border-emerald-200/40 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(16,185,129,0.5),inset_0_1px_1px_rgba(255,255,255,0.38)] cursor-pointer active:scale-[0.99] transition-all duration-150"
              >
                {/* Harmonious Twinkling White Stars Background Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-0"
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
                    className="animate-star-twinkle-2 absolute top-4 left-[40%] w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-3.5 left-[46%] w-3 h-3 text-emerald-50 drop-shadow-[0_0_5px_rgba(209,250,229,0.85)]"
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
                    className="animate-star-twinkle-5 absolute bottom-4 right-[30%] w-3.5 h-3.5 text-emerald-50 drop-shadow-[0_0_6px_rgba(209,250,229,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 left-[24%] w-2.5 h-2.5 text-white"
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
                    className="animate-star-twinkle-1 absolute bottom-3 right-4 w-3 h-3 text-emerald-50 drop-shadow-[0_0_5px_rgba(209,250,229,0.85)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Left Content: Vanguard Nexus Title + 3-Friend Milestone Subtitle + Claim/Invite Button */}
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left pr-32 sm:pr-36">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      {REFERRAL_NFT_META.title}
                    </h3>
                    <p className="text-xs text-emerald-50/95 font-medium mt-0.5">
                      Invite 3 Friends · +{REFERRAL_NFT_META.bonusPer24h} BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (hasReferralNft) {
                          openBoostPackSheet('referral');
                        } else {
                          handleClaimReferralNft();
                        }
                      }}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        hasReferralNft
                          ? 'bg-white/20 text-white border border-white/40 cursor-pointer'
                          : canClaimReferralNft
                            ? 'bg-white hover:bg-emerald-50 text-[#047857] shadow-[0_4px_14px_rgba(0,0,0,0.18)] active:scale-[0.97] cursor-pointer'
                            : 'bg-white/95 hover:bg-white text-[#047857] shadow-[0_4px_14px_rgba(0,0,0,0.16)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {hasReferralNft ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-100 shrink-0" />
                          <span>NFT Activated</span>
                        </>
                      ) : canClaimReferralNft ? (
                        <>
                          <Gift className="w-4 h-4 text-[#047857] shrink-0" />
                          <span>Claim Free NFT</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4 text-[#047857] shrink-0" />
                          <span className="font-mono-tabular">
                            Invite ({referralFriendsProgress}/{REFERRAL_NFT_REQUIRED_FRIENDS})
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Right Side Unframed Transparent Image: Breaking out above the top edge */}
                <div className="absolute -top-8 right-1 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center overflow-visible pointer-events-none z-20">
                  {!referralNftImgError ? (
                    <img
                      src={
                        referralNftImgUseFallback
                          ? APP_IMAGES.nftReferralMilestone.fallback
                          : APP_IMAGES.nftReferralMilestone.primary
                      }
                      alt={REFERRAL_NFT_META.title}
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!referralNftImgUseFallback) {
                          setReferralNftImgUseFallback(true);
                        } else {
                          setReferralNftImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Users className="w-16 h-16 text-emerald-100 drop-shadow-md" />
                  )}
                </div>
              </div>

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
                className="mt-6 group relative overflow-visible w-full min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)] border border-sky-200/35 px-4 py-4 flex items-center justify-between gap-2 shadow-[0_12px_30px_-8px_rgba(0,152,234,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)] cursor-pointer active:scale-[0.99] transition-all duration-150"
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
                      {NFT_BOOST_PACK_CONFIG[1].title}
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
                      alt={NFT_BOOST_PACK_CONFIG[1].title}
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
                      {NFT_BOOST_PACK_CONFIG[2].title}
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
                      alt={NFT_BOOST_PACK_CONFIG[2].title}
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
                      {NFT_BOOST_PACK_CONFIG[3].title}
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
                      alt={NFT_BOOST_PACK_CONFIG[3].title}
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
                      {NFT_BOOST_PACK_CONFIG[4].title}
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
                      alt={NFT_BOOST_PACK_CONFIG[4].title}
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
                      {NFT_BOOST_PACK_CONFIG[5].title}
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
                      alt={NFT_BOOST_PACK_CONFIG[5].title}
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

          {/* PROFILE PAGE: Blue Twinkling-Star Upper Hero with User Avatar & Username + Empty Rounded App-Colored Lower Section */}
          {activeTab === 'profile' && (
            <section
              aria-label="User Profile"
              className="flex-1 flex flex-col -mx-4 -mt-4 -mb-4"
            >
              {/* UPPER SECTION: Blue Gradient + Harmonious Twinkling White Stars + User Photo & Username */}
              <div className="relative overflow-hidden px-5 pt-10 pb-14 flex flex-col items-center text-center bg-[linear-gradient(135deg,#005B99_0%,#0088CC_48%,#22B3F4_100%)]">
                {/* Back Button to Mining Page */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setActiveTab('mining');
                  }}
                  aria-label="Back to Mining"
                  className="absolute top-4 left-4 z-20 min-w-[38px] min-h-[38px] rounded-full bg-black/20 hover:bg-black/30 backdrop-blur-md border border-white/25 flex items-center justify-center text-white transition-all duration-150 active:scale-90 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                {/* Harmonious Twinkling White Stars Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-white/15 blur-3xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-6 left-16 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-7 right-8 w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute top-20 left-8 w-3.5 h-3.5 text-white/90 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-24 right-12 w-3.5 h-3.5 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-14 left-10 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute bottom-12 right-8 w-3.5 h-3.5 text-white/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-14 left-[27%] w-2.5 h-2.5 text-white/85"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-12 right-[26%] w-2.5 h-2.5 text-white/90"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-16 left-[24%] w-2.5 h-2.5 text-white/80"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute bottom-16 right-[23%] w-3 h-3 text-white/85"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                </div>

                {/* Centered User Avatar */}
                <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden border-[3px] border-white/55 bg-white/15 backdrop-blur-md flex items-center justify-center shadow-[0_16px_38px_rgba(0,42,80,0.48),inset_0_1px_2px_rgba(255,255,255,0.5)]">
                  {!avatarError && tgUser?.photo_url ? (
                    <img
                      src={tgUser.photo_url}
                      alt={officialUsername}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-3xl font-bold tracking-wider text-white uppercase select-none drop-shadow-sm">
                      {userTwoLetterInitials}
                    </span>
                  )}
                </div>

                {/* Centered Username */}
                <h1 className="relative z-10 font-display text-xl sm:text-2xl font-bold text-white tracking-tight mt-4 drop-shadow-sm max-w-[280px] truncate">
                  {officialUsername}
                </h1>
                {tgUser && (tgUser.first_name || tgUser.last_name) && tgUser.username && (
                  <p className="relative z-10 text-xs text-sky-50/90 mt-1 max-w-[260px] truncate">
                    {[tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')}
                  </p>
                )}
              </div>

              {/* LOWER SECTION: App Dark Background with Rounded Top Corners — Uniform Slim Cards Stack */}
              <div className="relative z-10 -mt-6 flex-1 rounded-t-[28px] bg-[#070b14] border-t border-white/[0.08] px-4 pt-8 pb-8 shadow-[0_-14px_38px_rgba(0,0,0,0.5)]">
                <div className="flex flex-col gap-7">
                  {/* Admin Panel Shortcut Card — Strictly visible ONLY for Telegram username @sekanedr_is */}
                  {isTelegramAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('medium');
                        setActiveTab('admin');
                      }}
                      className="w-full min-h-[68px] rounded-2xl bg-gradient-to-r from-amber-500/20 via-amber-400/12 to-orange-500/15 hover:from-amber-500/25 hover:to-orange-500/20 border border-amber-400/35 px-4 py-3 flex items-center justify-between gap-3 shadow-[0_10px_24px_-8px_rgba(245,158,11,0.3)] active:scale-[0.99] transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0 text-left">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 shrink-0 shadow-md">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-white leading-tight">
                            Admin Panel
                          </p>
                          <p className="text-[11px] text-amber-200/85 mt-0.5 truncate">
                            New Users &amp; Withdrawal Confirmations
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-amber-300 shrink-0" />
                    </button>
                  )}

                  {/* Blue BUILD Balance & Withdraw Card — Exact Same Slim Size as Owned NFT Cards */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={openWithdrawSheet}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openWithdrawSheet();
                      }
                    }}
                    className="group relative overflow-visible w-full min-h-[82px] rounded-2xl bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)] border border-sky-200/40 px-4 py-2.5 flex items-center justify-between gap-2 shadow-[0_10px_24px_-8px_rgba(0,152,234,0.48),inset_0_1px_1px_rgba(255,255,255,0.38)] cursor-pointer active:scale-[0.99] transition-all duration-150"
                  >
                    {/* Harmonious Twinkling White Stars Background Layer */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                    >
                      <div className="absolute -top-10 -left-8 w-32 h-32 rounded-full bg-white/15 blur-2xl" />
                      <svg
                        className="animate-star-twinkle-1 absolute top-2 left-4 w-3 h-3 text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.9)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-2 absolute top-3 left-[42%] w-3.5 h-3.5 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.95)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-4 absolute bottom-2 left-[52%] w-2.5 h-2.5 text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.85)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-5 absolute top-2 right-[32%] w-3.5 h-3.5 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-3 absolute bottom-2.5 right-[28%] w-2.5 h-2.5 text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.85)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                    </div>

                    {/* Left Slim Content: BUILD Balance + Compact Withdraw Button */}
                    <div className="relative z-10 flex flex-col items-start justify-center min-w-0 flex-1 text-left pr-24 sm:pr-28">
                      <span className="text-[10px] font-semibold text-sky-100/85 uppercase tracking-wider leading-none">
                        BUILD Balance
                      </span>
                      <div className="flex items-baseline gap-1 mt-1 font-mono-tabular leading-tight max-w-full">
                        <span className="text-[16px] font-bold text-white tracking-tight truncate drop-shadow-sm">
                          {miningMetrics.displayBalance.toLocaleString('en-US', {
                            minimumFractionDigits: 4,
                            maximumFractionDigits: 4,
                          })}
                        </span>
                        <span className="text-[11px] font-bold text-amber-200 tracking-wide shrink-0">
                          BUILD
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openWithdrawSheet();
                        }}
                        className="mt-1.5 h-[24px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 bg-white hover:bg-sky-50 text-[#0077B5] shadow-[0_3px_10px_rgba(0,0,0,0.18)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap cursor-pointer"
                      >
                        <span>Withdraw</span>
                        <ArrowUpRight className="w-3 h-3 shrink-0" />
                      </button>
                    </div>

                    {/* Right Side Unframed Transparent Image: Matching Slim NFT Card Breakout */}
                    <div className="absolute -top-6 right-2 w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center overflow-visible pointer-events-none z-20">
                      {!profileWithdrawImgError ? (
                        <img
                          src={
                            profileWithdrawImgUseFallback
                              ? APP_IMAGES.profileWithdrawCard.fallback
                              : APP_IMAGES.profileWithdrawCard.primary
                          }
                          alt="Withdraw BUILD Balance"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            if (!profileWithdrawImgUseFallback) {
                              setProfileWithdrawImgUseFallback(true);
                            } else {
                              setProfileWithdrawImgError(true);
                            }
                          }}
                          className="w-full h-full object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.05]"
                        />
                      ) : (
                        <Wallet className="w-12 h-12 text-white/90 drop-shadow-md" />
                      )}
                    </div>
                  </div>

                  {/* Silver Withdrawal History Card — Exact Same Slim Style as Other Profile Cards */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={openWithdrawHistorySheet}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openWithdrawHistorySheet();
                      }
                    }}
                    className="group relative overflow-visible w-full min-h-[82px] rounded-2xl bg-[linear-gradient(135deg,#525B69_0%,#8A95A5_46%,#D3DCE6_100%)] border border-slate-200/55 px-4 py-2.5 flex items-center justify-between gap-2 shadow-[0_10px_26px_-8px_rgba(148,163,184,0.42),inset_0_1px_1px_rgba(255,255,255,0.65)] cursor-pointer active:scale-[0.99] transition-all duration-150"
                  >
                    {/* Harmonious Twinkling Silver-White Stars Background Layer */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                    >
                      <div className="absolute -top-10 -left-8 w-32 h-32 rounded-full bg-white/20 blur-2xl" />
                      <svg
                        className="animate-star-twinkle-1 absolute top-2 left-4 w-3 h-3 text-slate-100 drop-shadow-[0_0_6px_rgba(241,245,249,0.95)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-2 absolute top-3 left-[42%] w-3.5 h-3.5 text-slate-100 drop-shadow-[0_0_7px_rgba(241,245,249,0.95)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-4 absolute bottom-2 left-[52%] w-2.5 h-2.5 text-slate-100 drop-shadow-[0_0_5px_rgba(241,245,249,0.9)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-5 absolute top-2 right-[32%] w-3.5 h-3.5 text-slate-100 drop-shadow-[0_0_6px_rgba(241,245,249,0.95)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className="animate-star-twinkle-3 absolute bottom-2.5 right-[28%] w-2.5 h-2.5 text-slate-100 drop-shadow-[0_0_5px_rgba(241,245,249,0.9)]"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                    </div>

                    {/* Left Slim Card Info */}
                    <div className="relative z-10 flex flex-col items-start justify-center min-w-0 flex-1 text-left pr-24 sm:pr-28">
                      <span className="text-[10px] font-semibold uppercase tracking-wider leading-none mb-1 font-mono-tabular text-white/85">
                        Records ({withdrawalRecords.length})
                      </span>
                      <div className="flex items-center gap-1.5 max-w-full">
                        <h3 className="font-display text-[15px] font-bold leading-tight tracking-tight truncate text-white drop-shadow-sm">
                          Withdrawal History
                        </h3>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 text-white/90 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </div>
                      <p className="text-xs font-mono-tabular font-semibold mt-1 truncate text-white/90 max-w-full">
                        {withdrawalRecords.length > 0
                          ? `Latest: ${withdrawalRecords[0].amount.toFixed(4)} BUILD`
                          : 'View your BUILD payout logs'}
                      </p>
                    </div>

                    {/* Right Side Unframed Transparent Image breaking cleanly above the top edge */}
                    <div className="absolute -top-6 right-2 w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center overflow-visible pointer-events-none z-20">
                      {!profileWithdrawHistoryImgError ? (
                        <img
                          src={
                            profileWithdrawHistoryImgUseFallback
                              ? APP_IMAGES.profileWithdrawHistory.fallback
                              : APP_IMAGES.profileWithdrawHistory.primary
                          }
                          alt="Withdrawal History"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            if (!profileWithdrawHistoryImgUseFallback) {
                              setProfileWithdrawHistoryImgUseFallback(true);
                            } else {
                              setProfileWithdrawHistoryImgError(true);
                            }
                          }}
                          className="w-full h-full object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.05]"
                        />
                      ) : (
                        <History className="w-12 h-12 text-white/90 drop-shadow-md" />
                      )}
                    </div>
                  </div>

                  {/* Owned Slim NFT Cards — No Floating Header Between Cards; "My NFT Cards (n)" Placed Inside Card */}
                  {ownedProfileNfts.length > 0 ? (
                    ownedProfileNfts.map((nft, index) => (
                      <div
                        key={String(nft.id)}
                        role="button"
                        tabIndex={0}
                        onClick={() => openBoostPackSheet(nft.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openBoostPackSheet(nft.id);
                          }
                        }}
                        className={`group relative overflow-visible w-full min-h-[82px] rounded-2xl border px-4 py-2.5 flex items-center justify-between gap-2 cursor-pointer active:scale-[0.99] transition-all duration-150 ${nft.gradientClass} ${nft.borderShadowClass}`}
                      >
                        {/* Ambient Twinkling Stars or Snowflakes matching each NFT card */}
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 rounded-2xl pointer-events-none z-0 overflow-hidden"
                        >
                          <div
                            className={`absolute -top-10 -left-8 w-32 h-32 rounded-full blur-2xl ${
                              nft.isLight ? 'bg-sky-200/35' : 'bg-white/15'
                            }`}
                          />
                          {nft.particleType === 'snowflakes' ? (
                            <>
                              <Snowflake
                                className={`animate-star-twinkle-1 absolute top-2 left-4 w-3 h-3 ${nft.particleColorClass}`}
                              />
                              <Snowflake
                                className={`animate-star-twinkle-3 absolute bottom-2 left-[44%] w-3 h-3 ${nft.particleColorClass}`}
                              />
                              <Snowflake
                                className={`animate-star-twinkle-4 absolute top-2.5 right-[34%] w-3.5 h-3.5 ${nft.particleColorClass}`}
                              />
                              <Snowflake
                                className={`animate-star-twinkle-6 absolute bottom-2.5 right-[28%] w-2.5 h-2.5 ${nft.particleColorClass}`}
                              />
                            </>
                          ) : (
                            <>
                              <svg
                                className={`animate-star-twinkle-1 absolute top-2 left-4 w-3 h-3 ${nft.particleColorClass}`}
                                viewBox="0 0 24 24"
                                fill="currentColor"
                              >
                                <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                              </svg>
                              <svg
                                className={`animate-star-twinkle-2 absolute top-3 left-[42%] w-3.5 h-3.5 ${nft.particleColorClass}`}
                                viewBox="0 0 24 24"
                                fill="currentColor"
                              >
                                <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                              </svg>
                              <svg
                                className={`animate-star-twinkle-4 absolute bottom-2 left-[52%] w-2.5 h-2.5 ${nft.particleColorClass}`}
                                viewBox="0 0 24 24"
                                fill="currentColor"
                              >
                                <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                              </svg>
                              <svg
                                className={`animate-star-twinkle-5 absolute top-2 right-[32%] w-3.5 h-3.5 ${nft.particleColorClass}`}
                                viewBox="0 0 24 24"
                                fill="currentColor"
                              >
                                <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                              </svg>
                            </>
                          )}
                        </div>

                        {/* Left Slim Card Info */}
                        <div className="relative z-10 flex flex-col items-start justify-center min-w-0 flex-1 text-left pr-24 sm:pr-28">
                          {index === 0 && (
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider leading-none mb-1 font-mono-tabular ${
                                nft.isLight ? 'text-slate-500' : 'text-white/80'
                              }`}
                            >
                              My NFT Cards ({ownedProfileNfts.length})
                            </span>
                          )}
                          <div className="flex items-center gap-1.5 max-w-full">
                            <h3
                              className={`font-display text-[15px] font-bold leading-tight tracking-tight truncate ${
                                nft.isLight ? 'text-slate-900' : 'text-white drop-shadow-sm'
                              }`}
                            >
                              {nft.title}
                            </h3>
                            <CheckCircle2
                              className={`w-3.5 h-3.5 shrink-0 ${
                                nft.isLight ? 'text-emerald-600' : 'text-emerald-200'
                              }`}
                            />
                          </div>
                          <p
                            className={`text-xs font-mono-tabular font-semibold mt-1 truncate ${
                              nft.isLight ? 'text-slate-600' : 'text-white/90'
                            }`}
                          >
                            {nft.subtitle}
                          </p>
                        </div>

                        {/* Right Side Unframed Transparent Image breaking cleanly above the top edge */}
                        <div className="absolute -top-6 right-2 w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center overflow-visible pointer-events-none z-20">
                          {!nft.imgError ? (
                            <img
                              src={nft.imgUseFallback ? nft.imageFallback : nft.imagePrimary}
                              alt={nft.title}
                              referrerPolicy="no-referrer"
                              onError={nft.onImgError}
                              className="w-full h-full object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.45)] select-none transition-transform duration-200 group-hover:scale-[1.05]"
                            />
                          ) : nft.id === 'free' ? (
                            <Pickaxe className="w-12 h-12 text-orange-100 drop-shadow-md" />
                          ) : (
                            <Gem
                              className={`w-12 h-12 drop-shadow-md ${
                                nft.isLight ? 'text-sky-500' : 'text-white/90'
                              }`}
                            />
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] px-4 py-7 flex flex-col items-center justify-center text-center space-y-3">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400 font-mono-tabular">
                        My NFT Cards (0)
                      </span>
                      <div className="w-11 h-11 rounded-2xl bg-orange-500/10 border border-orange-400/25 flex items-center justify-center text-orange-400">
                        <Gem className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-display text-sm font-semibold text-slate-200">
                          No NFT Cards Owned Yet
                        </p>
                        <p className="text-xs text-slate-400 max-w-[240px] leading-relaxed">
                          Claim your {FREE_STARTER_NFT_META.title} or activate a Boost NFT to see your cards here.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('medium');
                          setActiveTab('nft');
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 bg-gradient-to-r from-[#EA580C] to-[#F97316] hover:from-[#DC4F09] hover:to-[#EA580C] text-white shadow-[0_6px_18px_-4px_rgba(234,88,12,0.5)] active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <span>Explore NFT Cards</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* REFERRAL CONTEST PAGE: Golden Starfield Upper Hero + Emblem + Rounded App-Colored Lower Results Coming Soon Section */}
          {activeTab === 'contest' && (
            <section
              aria-label="Referral Contest"
              className="flex-1 flex flex-col -mx-4 -mt-4 -mb-4"
            >
              {/* UPPER SECTION: Royal Golden Gradient + Harmonious Twinkling Stars + Centered Contest Emblem */}
              <div className="relative overflow-hidden px-5 pt-10 pb-14 flex flex-col items-center text-center bg-[linear-gradient(135deg,#8A5200_0%,#D48806_45%,#FACC15_100%)]">
                {/* Back Button to Mining Page */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setActiveTab('mining');
                  }}
                  aria-label="Back to Mining"
                  className="absolute top-4 left-4 z-20 min-w-[38px] min-h-[38px] rounded-full bg-black/20 hover:bg-black/30 backdrop-blur-md border border-white/25 flex items-center justify-center text-white transition-all duration-150 active:scale-90 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                {/* Harmonious Twinkling Stars Layer */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-yellow-100/25 blur-3xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-6 left-16 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-7 right-8 w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute top-20 left-8 w-3.5 h-3.5 text-amber-50/90 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-24 right-12 w-3.5 h-3.5 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-14 left-10 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute bottom-12 right-8 w-3.5 h-3.5 text-amber-50/95 drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-14 left-[27%] w-2.5 h-2.5 text-white/85"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute top-12 right-[26%] w-2.5 h-2.5 text-white/90"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-1 absolute bottom-16 left-[24%] w-2.5 h-2.5 text-white/80"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute bottom-16 right-[23%] w-3 h-3 text-white/85"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                </div>

                {/* Centered Contest Logo / Emblem */}
                <div className="relative z-10 w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center">
                  {contestLogoStage < 2 ? (
                    <img
                      src={
                        contestLogoStage === 0
                          ? APP_IMAGES.contestLogo.primary
                          : APP_IMAGES.contestLogo.fallback
                      }
                      alt="Referral Contest Emblem"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        setContestLogoStage((prev) =>
                          prev < 2 ? ((prev + 1) as 0 | 1 | 2) : 2
                        );
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_16px_28px_rgba(0,0,0,0.42)] select-none"
                    />
                  ) : (
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[30px] bg-white/20 backdrop-blur-md border-2 border-yellow-100/55 flex items-center justify-center shadow-[0_18px_38px_rgba(120,53,15,0.48),inset_0_2px_4px_rgba(255,255,255,0.6)]">
                      <div className="absolute -top-2.5 right-2 w-7 h-7 rounded-full bg-gradient-to-br from-yellow-200 to-amber-500 border border-white/70 flex items-center justify-center shadow-md">
                        <Crown className="w-3.5 h-3.5 text-amber-950" />
                      </div>
                      <Trophy className="w-12 h-12 sm:w-14 sm:h-14 text-white drop-shadow-[0_6px_14px_rgba(120,53,15,0.45)]" />
                    </div>
                  )}
                </div>

                {/* Hero Title & Subtitle */}
                <h1 className="relative z-10 font-display text-2xl font-bold text-white tracking-tight mt-3 drop-shadow-sm">
                  Referral Contest
                </h1>
                <p className="relative z-10 text-xs text-amber-50/95 mt-1 max-w-[265px] leading-relaxed">
                  Invite friends to climb the leaderboard and compete for exclusive BUILD prizes
                </p>
              </div>

              {/* LOWER SECTION: App Dark Background with Rounded Top Corners + Centered Rotating Hourglass + Results Coming Soon */}
              <div className="relative z-10 -mt-6 flex-1 rounded-t-[28px] bg-[#070b14] border-t border-white/[0.08] px-5 pt-12 pb-10 flex flex-col items-center justify-center text-center shadow-[0_-14px_38px_rgba(0,0,0,0.5)]">
                {/* Frameless Animated Hourglass over Subtle Ambient Golden Glow */}
                <div className="relative flex items-center justify-center">
                  <div
                    aria-hidden="true"
                    className="absolute w-24 h-24 rounded-full bg-amber-400/18 blur-2xl animate-pulse pointer-events-none"
                  />
                  {contestHourglassStage < 2 ? (
                    <img
                      src={
                        contestHourglassStage === 0
                          ? APP_IMAGES.contestHourglass.primary
                          : APP_IMAGES.contestHourglass.fallback
                      }
                      alt="Contest Results Hourglass"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        setContestHourglassStage((prev) =>
                          prev < 2 ? ((prev + 1) as 0 | 1 | 2) : 2
                        );
                      }}
                      className="relative w-16 h-16 sm:w-20 sm:h-20 object-contain drop-shadow-[0_0_16px_rgba(251,191,36,0.5)] select-none"
                    />
                  ) : (
                    <Hourglass className="relative w-12 h-12 text-amber-300 drop-shadow-[0_0_16px_rgba(251,191,36,0.6)] animate-hourglass-flip" />
                  )}
                </div>

                {/* Professional Results Coming Soon Copy */}
                <h2 className="font-display text-xl sm:text-[22px] font-bold tracking-tight bg-gradient-to-r from-amber-100 via-amber-300 to-yellow-200 bg-clip-text text-transparent mt-6">
                  Results Coming Soon
                </h2>
                <p className="text-xs sm:text-[13px] text-slate-400 leading-relaxed max-w-[280px] mt-2.5">
                  Contest standings and top referral winners are being verified and will be published here shortly.
                </p>

                {/* Direct CTA to Keep Inviting Friends */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    setActiveTab('referral');
                  }}
                  className="mt-6 min-h-[42px] px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 bg-gradient-to-r from-[#D48806] via-[#F59E0B] to-[#FACC15] hover:brightness-105 text-slate-950 shadow-[0_10px_24px_-6px_rgba(245,158,11,0.5),inset_0_1px_0_rgba(255,255,255,0.5)] active:scale-[0.97] transition-all cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>Invite More Friends</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </section>
          )}

          {/* ADMIN PANEL: Strictly accessible ONLY for Telegram username @sekanedr_is */}
          {activeTab === 'admin' && isTelegramAdmin && (
            <AdminPanel
              onBack={() => setActiveTab('mining')}
              firebaseUser={firebaseUser}
              authReady={authReady}
              onTriggerHaptic={triggerHaptic}
            />
          )}
        </main>

        {/* 4. FIXED FLOATING ROUNDED BOTTOM NAVIGATION DOCK (Mining, Tasks, Referral, NFT) */}
        <div className="tg-app-dock fixed left-0 right-0 z-40 max-w-md mx-auto px-4 pointer-events-none">
          <nav
            aria-label="Main Navigation"
            className="pointer-events-auto w-full h-[64px] rounded-[26px] bg-[#0c1322]/90 backdrop-blur-2xl border border-white/[0.1] grid grid-cols-4 items-center gap-1 p-1.5 shadow-[0_14px_34px_-6px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)]"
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
                  className={`relative h-full min-h-[48px] flex flex-col items-center justify-center rounded-[20px] transition-all duration-150 active:scale-[0.95] cursor-pointer ${
                    isActive
                      ? 'bg-amber-400/[0.14] text-amber-300 shadow-[inset_0_1px_0_rgba(251,191,36,0.25)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 transition-transform duration-150 ${
                      isActive ? '-translate-y-0.5 drop-shadow-[0_0_8px_rgba(251,191,36,0.45)]' : ''
                    }`}
                  />
                  <span className="text-[11px] font-semibold mt-0.5 whitespace-nowrap tracking-tight">
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* 5. HALF-PAGE BOTTOM SHEET FOR NFT PACKAGES (FREE STARTER & PAID BOOSTS) */}
        {selectedPackId !== null && selectedSheetMeta && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedSheetMeta.title}
            onClick={closeBoostPackSheet}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-t-[28px] overflow-hidden shadow-[0_-20px_60px_rgba(0,0,0,0.85)] animate-sheet-slide-up border-t border-white/15"
            >
              {/* Upper Colored Section: Matches Selected Package Color + Animated Particles + Large Transparent Image */}
              <div
                className={`relative px-5 pt-3 pb-10 flex flex-col items-center justify-center overflow-hidden ${selectedSheetMeta.headerGradientClass}`}
              >
                {/* Ambient Twinkling Particles matching the selected package */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div
                    className={`absolute -top-12 -left-10 w-44 h-44 rounded-full blur-2xl ${
                      selectedSheetMeta.isLightHeader ? 'bg-sky-200/40' : 'bg-white/15'
                    }`}
                  />
                  {selectedSheetMeta.particleType === 'snowflakes' ? (
                    <>
                      <Snowflake className={`animate-star-twinkle-1 absolute top-6 left-7 w-4 h-4 ${selectedSheetMeta.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-2 absolute top-10 right-16 w-4 h-4 ${selectedSheetMeta.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-3 absolute bottom-12 left-12 w-3.5 h-3.5 ${selectedSheetMeta.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-4 absolute top-16 left-20 w-5 h-5 ${selectedSheetMeta.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-5 absolute bottom-14 right-10 w-4 h-4 ${selectedSheetMeta.particleColorClass}`} />
                      <Snowflake className={`animate-star-twinkle-6 absolute top-1/2 right-24 w-3 h-3 ${selectedSheetMeta.particleColorClass}`} />
                    </>
                  ) : (
                    <>
                      <svg
                        className={`animate-star-twinkle-1 absolute top-6 left-7 w-4 h-4 ${selectedSheetMeta.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-2 absolute top-10 right-16 w-4 h-4 ${selectedSheetMeta.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-3 absolute bottom-12 left-12 w-3.5 h-3.5 ${selectedSheetMeta.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-4 absolute top-16 left-20 w-5 h-5 ${selectedSheetMeta.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-5 absolute bottom-14 right-10 w-4 h-4 ${selectedSheetMeta.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                      </svg>
                      <svg
                        className={`animate-star-twinkle-6 absolute top-1/2 right-24 w-3 h-3 ${selectedSheetMeta.particleColorClass}`}
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                      </svg>
                    </>
                  )}
                </div>

                {/* Top Drag Handle */}
                <span
                  aria-hidden="true"
                  className={`relative z-10 w-10 h-1 rounded-full mt-0.5 mb-3 ${
                    selectedSheetMeta.isLightHeader ? 'bg-slate-900/20' : 'bg-white/40'
                  }`}
                />

                {/* Top-Right Close Button — Concentrically Inset Inside Sheet Corner */}
                <button
                  type="button"
                  onClick={closeBoostPackSheet}
                  aria-label="Close package details"
                  className={`absolute top-4 right-4 z-20 w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-md border shadow-sm transition-all duration-150 active:scale-90 cursor-pointer ${
                    selectedSheetMeta.isLightHeader
                      ? 'bg-slate-900/10 hover:bg-slate-900/15 border-slate-900/15 text-slate-800'
                      : 'bg-black/25 hover:bg-black/40 border-white/20 text-white'
                  }`}
                >
                  <X className="w-4 h-4 stroke-[2.25]" />
                </button>

                {/* Prominent Centered Transparent Package Image */}
                <div className="relative z-10 w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center">
                  {!sheetImgError ? (
                    <img
                      src={
                        sheetImgUseFallback
                          ? selectedSheetMeta.imageFallback
                          : selectedSheetMeta.imagePrimary
                      }
                      alt={selectedSheetMeta.title}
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
                  ) : selectedPackId === 'free' ? (
                    <Pickaxe className="w-16 h-16 text-orange-100" />
                  ) : selectedPackId === 'referral' ? (
                    <Users className="w-16 h-16 text-emerald-100" />
                  ) : (
                    <Gem
                      className={`w-16 h-16 ${
                        selectedSheetMeta.isLightHeader ? 'text-sky-500' : 'text-white/90'
                      }`}
                    />
                  )}
                </div>
              </div>

              {/* Lower App-Colored Rounded Section: Package Details & Action Button */}
              <div className="relative z-10 -mt-6 rounded-t-[26px] bg-[#070b14] border-t border-white/[0.08] px-5 pt-5 pb-7 space-y-4">
                <div className="text-center space-y-1">
                  <h2 className="font-display text-xl font-bold text-white tracking-tight">
                    {selectedSheetMeta.title}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {selectedPackId === 'free'
                      ? 'Free Cloud Mining Starter · Instant Activation'
                      : selectedPackId === 'referral'
                        ? 'Referral Milestone Reward · Invite 3 Friends'
                        : 'Permanent Cloud Mining Boost · TON Network'}
                  </p>
                </div>

                {/* Structured Package Specs Strip */}
                <div className="grid grid-cols-3 divide-x divide-white/[0.07] border-y border-white/[0.07] py-3.5 text-center">
                  <div className="px-2">
                    <div className="text-[11px] text-slate-400">Speed</div>
                    <div className="font-mono-tabular text-sm font-bold text-white mt-0.5">
                      {selectedSheetMeta.speedLabel}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[11px] text-slate-400">
                      {selectedPackId === 'free' ? 'Daily Yield' : 'Daily Bonus'}
                    </div>
                    <div className="font-mono-tabular text-sm font-bold text-amber-400 mt-0.5">
                      {selectedPackId === 'free'
                        ? `${FREE_STARTER_NFT_META.dailyYield} BUILD`
                        : selectedPackId === 'referral'
                          ? `+${REFERRAL_NFT_META.bonusPer24h} BUILD`
                          : `+${selectedPaidPack?.bonusPer24h ?? 0} BUILD`}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[11px] text-slate-400">
                      {selectedPackId === 'referral' ? 'Friends' : 'Duration'}
                    </div>
                    <div className="font-display font-mono-tabular text-sm font-bold text-emerald-400 mt-0.5">
                      {selectedPackId === 'referral'
                        ? `${referralFriendsProgress}/${REFERRAL_NFT_REQUIRED_FRIENDS}`
                        : 'Lifetime'}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-300/90 text-center leading-relaxed px-2">
                  {selectedSheetMeta.description}
                </p>

                {/* Primary CTA Button (Free Starter Claim OR Referral 3-Friends Claim OR Automatic TON Payment) */}
                {selectedPackId === 'free' ? (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={handleClaimFreeStarterNft}
                      disabled={hasFreeStarterNft}
                      className={`w-full min-h-[54px] px-6 py-3.5 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center gap-2.5 transition-all duration-150 whitespace-nowrap ${
                        hasFreeStarterNft
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 cursor-default'
                          : 'bg-gradient-to-r from-[#EA580C] to-[#F97316] hover:from-[#DC4F09] hover:to-[#EA580C] text-white shadow-[0_8px_24px_-4px_rgba(234,88,12,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] cursor-pointer'
                      }`}
                    >
                      {hasFreeStarterNft ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 shrink-0" />
                          <span>Starter NFT Activated</span>
                        </>
                      ) : (
                        <>
                          <Pickaxe className="w-5 h-5 shrink-0" />
                          <span>Claim Free NFT &amp; Start</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : selectedPackId === 'referral' ? (
                  <div className="space-y-3 pt-1">
                    {/* Live 3-Friend Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium">
                        <span className="text-slate-400">Referral Progress</span>
                        <span className="font-mono-tabular text-emerald-400 font-bold">
                          {referralFriendsProgress} / {REFERRAL_NFT_REQUIRED_FRIENDS} Friends
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all duration-500"
                          style={{
                            width: `${(referralFriendsProgress / REFERRAL_NFT_REQUIRED_FRIENDS) * 100}%`,
                          }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleClaimReferralNft}
                      disabled={hasReferralNft}
                      className={`w-full min-h-[54px] px-6 py-3.5 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center gap-2.5 transition-all duration-150 whitespace-nowrap ${
                        hasReferralNft
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 cursor-default'
                          : canClaimReferralNft
                            ? 'bg-gradient-to-r from-[#047857] to-[#10B981] hover:from-[#065F46] hover:to-[#059669] text-white shadow-[0_8px_24px_-4px_rgba(16,185,129,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] cursor-pointer'
                            : 'bg-gradient-to-r from-[#047857] to-[#10B981] hover:from-[#065F46] hover:to-[#059669] text-white shadow-[0_8px_24px_-4px_rgba(16,185,129,0.45),inset_0_1px_0_rgba(255,255,255,0.25)] active:scale-[0.98] cursor-pointer'
                      }`}
                    >
                      {hasReferralNft ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 shrink-0" />
                          <span>Vanguard Nexus Activated</span>
                        </>
                      ) : canClaimReferralNft ? (
                        <>
                          <Gift className="w-5 h-5 shrink-0" />
                          <span>Claim Free NFT Now</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-5 h-5 shrink-0" />
                          <span>
                            Invite {REFERRAL_NFT_REQUIRED_FRIENDS - referralFriendsProgress} More{' '}
                            {REFERRAL_NFT_REQUIRED_FRIENDS - referralFriendsProgress === 1
                              ? 'Friend'
                              : 'Friends'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  selectedPaidPack && (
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
                            <span>Pay {selectedPaidPack.priceTon} TON &amp; Activate</span>
                          </>
                        )}
                      </button>

                      {packErrors[selectedPackId] && (
                        <p className="text-xs text-amber-300 text-center font-medium">
                          {packErrors[selectedPackId]}
                        </p>
                      )}
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        )}

        {/* 6. HALF-PAGE BOTTOM SHEET FOR BUILD WITHDRAWAL */}
        {withdrawSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Withdraw BUILD"
            onClick={closeWithdrawSheet}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-t-[28px] overflow-hidden shadow-[0_-20px_60px_rgba(0,0,0,0.85)] animate-sheet-slide-up border-t border-white/15"
            >
              {/* Upper Blue Section: Matches Balance Card + Harmonious Twinkling Stars + Centered Logo */}
              <div className="relative px-5 pt-3 pb-10 flex flex-col items-center justify-center overflow-hidden bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)]">
                {/* Ambient Twinkling White Stars */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-white/15 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-6 left-7 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-10 right-16 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-12 left-12 w-3.5 h-3.5 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-16 left-20 w-5 h-5 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-14 right-10 w-4 h-4 text-white drop-shadow-[0_0_7px_rgba(255,255,255,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 right-24 w-3 h-3 text-white"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Top Drag Handle */}
                <span aria-hidden="true" className="relative z-10 w-10 h-1 rounded-full mt-0.5 mb-3 bg-white/40" />

                {/* Top-Right Close Button — Concentrically Inset Inside Sheet Corner */}
                <button
                  type="button"
                  onClick={closeWithdrawSheet}
                  aria-label="Close withdraw sheet"
                  className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-md border border-white/20 text-white shadow-sm flex items-center justify-center transition-all duration-150 active:scale-90 cursor-pointer"
                >
                  <X className="w-4 h-4 stroke-[2.25]" />
                </button>

                {/* Prominent Centered Transparent Logo */}
                <div className="relative z-10 w-32 h-32 sm:w-36 sm:h-36 flex items-center justify-center">
                  {!profileWithdrawImgError ? (
                    <img
                      src={
                        profileWithdrawImgUseFallback
                          ? APP_IMAGES.profileWithdrawCard.fallback
                          : APP_IMAGES.profileWithdrawCard.primary
                      }
                      alt="Withdraw BUILD Logo"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!profileWithdrawImgUseFallback) {
                          setProfileWithdrawImgUseFallback(true);
                        } else {
                          setProfileWithdrawImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_18px_28px_rgba(0,0,0,0.45)] select-none"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-[26px] bg-white/18 backdrop-blur-md border border-white/35 flex items-center justify-center shadow-[0_14px_32px_rgba(0,48,88,0.45)]">
                      <Wallet className="w-11 h-11 text-white" />
                    </div>
                  )}
                </div>
              </div>

              {/* Lower App-Colored Rounded Section: TON Wallet Input, Amount Input & Withdraw Button */}
              <div className="relative z-10 -mt-6 rounded-t-[26px] bg-[#070b14] border-t border-white/[0.08] px-5 pt-5 pb-7 space-y-4">
                <div className="text-center space-y-1">
                  <h2 className="font-display text-xl font-bold text-white tracking-tight">
                    Withdraw BUILD
                  </h2>
                  <p className="text-xs text-slate-400 font-mono-tabular">
                    Available Balance:{' '}
                    <span className="text-amber-400 font-semibold">
                      {miningState.baseBalance.toLocaleString('en-US', {
                        minimumFractionDigits: 4,
                        maximumFractionDigits: 4,
                      })}{' '}
                      BUILD
                    </span>
                  </p>
                </div>

                {withdrawSuccess ? (
                  <div className="space-y-4 pt-1">
                    <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-4 text-center space-y-2">
                      <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto" />
                      <p className="font-display text-sm font-bold text-emerald-200">
                        Withdrawal Request Submitted
                      </p>
                      <p className="text-xs text-slate-300 font-mono-tabular">
                        {withdrawSuccess.amount.toFixed(4)} BUILD →{' '}
                        {shortenTonAddress(withdrawSuccess.address)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeWithdrawSheet}
                      className="w-full min-h-[52px] px-6 py-3 rounded-2xl font-display font-bold text-[15px] bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_8px_24px_-4px_rgba(0,152,234,0.45)] active:scale-[0.98] transition-all cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
                    {/* TON Wallet Address Field */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="withdraw-ton-address"
                          className="text-xs font-semibold text-slate-300"
                        >
                          TON Wallet Address
                        </label>
                        {userFriendlyAddress && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              setWithdrawTonAddress(userFriendlyAddress);
                              setWithdrawError(null);
                            }}
                            className="text-[11px] font-semibold text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
                          >
                            Use Connected
                          </button>
                        )}
                      </div>
                      <input
                        id="withdraw-ton-address"
                        type="text"
                        value={withdrawTonAddress}
                        onChange={(e) => {
                          setWithdrawTonAddress(e.target.value);
                          setWithdrawError(null);
                        }}
                        placeholder="UQ... or EQ..."
                        autoComplete="off"
                        spellCheck={false}
                        className="w-full min-h-[48px] rounded-xl bg-[#0b1220] border border-white/[0.1] focus:border-sky-400/70 focus:outline-none px-3.5 py-2.5 text-xs font-mono-tabular text-white placeholder:text-slate-500 transition-colors"
                      />
                    </div>

                    {/* BUILD Amount Field */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="withdraw-amount"
                          className="text-xs font-semibold text-slate-300"
                        >
                          Amount{' '}
                          <span className="text-[11px] font-normal text-slate-400">
                            (Min {MIN_WITHDRAWAL_BUILD.toLocaleString('en-US')} BUILD)
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setWithdrawAmountInput(
                              miningState.baseBalance > 0
                                ? String(Number(miningState.baseBalance.toFixed(4)))
                                : '0'
                            );
                            setWithdrawError(null);
                          }}
                          className="text-[11px] font-bold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
                        >
                          MAX
                        </button>
                      </div>
                      <div className="relative flex items-center">
                        <input
                          id="withdraw-amount"
                          type="text"
                          inputMode="decimal"
                          value={withdrawAmountInput}
                          onChange={(e) => {
                            setWithdrawAmountInput(e.target.value);
                            setWithdrawError(null);
                          }}
                          placeholder={`Min ${MIN_WITHDRAWAL_BUILD.toLocaleString('en-US')}`}
                          className="w-full min-h-[48px] rounded-xl bg-[#0b1220] border border-white/[0.1] focus:border-sky-400/70 focus:outline-none pl-3.5 pr-16 py-2.5 text-sm font-mono-tabular text-white placeholder:text-slate-500 transition-colors"
                        />
                        <span className="absolute right-3.5 text-xs font-bold text-amber-400 pointer-events-none">
                          BUILD
                        </span>
                      </div>
                    </div>

                    {withdrawError && (
                      <p className="text-xs text-amber-300 text-center font-medium">
                        {withdrawError}
                      </p>
                    )}

                    {/* Primary Withdraw Submit Button */}
                    <button
                      type="submit"
                      disabled={withdrawSubmitting}
                      className={`w-full min-h-[54px] px-6 py-3.5 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        withdrawSubmitting
                          ? 'bg-[#0088CC]/75 text-white cursor-wait'
                          : 'bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_8px_24px_-4px_rgba(0,152,234,0.48),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] cursor-pointer'
                      }`}
                    >
                      {withdrawSubmitting ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                          <span>Processing...</span>
                        </>
                      ) : (
                        <>
                          <ArrowUpRight className="w-5 h-5 shrink-0" />
                          <span>Withdraw BUILD</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 7. HALF-PAGE BOTTOM SHEET FOR WITHDRAWAL HISTORY */}
        {withdrawHistorySheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Withdrawal History"
            onClick={closeWithdrawHistorySheet}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm animate-backdrop-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-t-[28px] overflow-hidden shadow-[0_-20px_60px_rgba(0,0,0,0.85)] animate-sheet-slide-up border-t border-white/15"
            >
              {/* Upper Silver Section: Matches Withdrawal History Card + Twinkling Stars + Centered Logo */}
              <div className="relative px-5 pt-3 pb-10 flex flex-col items-center justify-center overflow-hidden bg-[linear-gradient(135deg,#525B69_0%,#8A95A5_46%,#D3DCE6_100%)]">
                {/* Ambient Twinkling Silver-White Stars */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                >
                  <div className="absolute -top-12 -left-10 w-44 h-44 rounded-full bg-white/20 blur-2xl" />
                  <svg
                    className="animate-star-twinkle-1 absolute top-6 left-7 w-4 h-4 text-slate-100 drop-shadow-[0_0_7px_rgba(241,245,249,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-2 absolute top-10 right-16 w-4 h-4 text-slate-100 drop-shadow-[0_0_7px_rgba(241,245,249,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-3 absolute bottom-12 left-12 w-3.5 h-3.5 text-slate-100 drop-shadow-[0_0_6px_rgba(241,245,249,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-4 absolute top-16 left-20 w-5 h-5 text-slate-100 drop-shadow-[0_0_8px_rgba(241,245,249,0.95)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-5 absolute bottom-14 right-10 w-4 h-4 text-slate-100 drop-shadow-[0_0_7px_rgba(241,245,249,0.9)]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 0L14.8 9.2L24 12L14.8 14.8L12 24L9.2 14.8L0 12L9.2 9.2L12 0Z" />
                  </svg>
                  <svg
                    className="animate-star-twinkle-6 absolute top-1/2 right-24 w-3 h-3 text-slate-100"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                </div>

                {/* Top Drag Handle */}
                <span aria-hidden="true" className="relative z-10 w-10 h-1 rounded-full mt-0.5 mb-3 bg-white/50" />

                {/* Top-Right Close Button — Concentrically Inset Inside Sheet Corner */}
                <button
                  type="button"
                  onClick={closeWithdrawHistorySheet}
                  aria-label="Close withdrawal history"
                  className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-md border border-white/25 text-white shadow-sm flex items-center justify-center transition-all duration-150 active:scale-90 cursor-pointer"
                >
                  <X className="w-4 h-4 stroke-[2.25]" />
                </button>

                {/* Prominent Centered Transparent Logo */}
                <div className="relative z-10 w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center">
                  {!profileWithdrawHistoryImgError ? (
                    <img
                      src={
                        profileWithdrawHistoryImgUseFallback
                          ? APP_IMAGES.profileWithdrawHistory.fallback
                          : APP_IMAGES.profileWithdrawHistory.primary
                      }
                      alt="Withdrawal History"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!profileWithdrawHistoryImgUseFallback) {
                          setProfileWithdrawHistoryImgUseFallback(true);
                        } else {
                          setProfileWithdrawHistoryImgError(true);
                        }
                      }}
                      className="w-full h-full object-contain drop-shadow-[0_18px_28px_rgba(0,0,0,0.45)] select-none"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-[24px] bg-white/20 backdrop-blur-md border border-white/35 flex items-center justify-center shadow-[0_14px_32px_rgba(15,23,42,0.35)]">
                      <History className="w-10 h-10 text-white" />
                    </div>
                  )}
                </div>
              </div>

              {/* Lower App-Colored Rounded Section: Withdrawal History Records List */}
              <div className="relative z-10 -mt-6 rounded-t-[26px] bg-[#070b14] border-t border-white/[0.08] px-5 pt-5 pb-7 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-white tracking-tight">
                      Withdrawal History
                    </h2>
                    <p className="text-xs text-slate-400 font-mono-tabular">
                      {withdrawalRecords.length}{' '}
                      {withdrawalRecords.length === 1 ? 'record' : 'records'}
                    </p>
                  </div>
                  {cloudProfileReady && firebaseUser?.uid && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        loadWithdrawalsList();
                      }}
                      disabled={loadingWithdrawals}
                      aria-label="Refresh withdrawal history"
                      className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${loadingWithdrawals ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>

                {loadingWithdrawals && withdrawalRecords.length === 0 ? (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-slate-300" />
                    <span className="text-xs">Loading withdrawal records...</span>
                  </div>
                ) : withdrawalRecords.length > 0 ? (
                  <div className="max-h-[42vh] overflow-y-auto divide-y divide-white/[0.07] -mx-1 px-1">
                    {withdrawalRecords.map((record) => {
                      const statusLabel =
                        record.status === 'completed'
                          ? 'Completed'
                          : record.status === 'processing'
                            ? 'Processing'
                            : record.status === 'rejected'
                              ? 'Rejected'
                              : 'Pending';
                      const statusColorClass =
                        record.status === 'completed'
                          ? 'text-emerald-400'
                          : record.status === 'processing'
                            ? 'text-sky-400'
                            : record.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-amber-400';
                      const formattedDate = new Date(record.createdAtMs).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      });

                      return (
                        <div
                          key={record.id}
                          className="py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-9 h-9 rounded-xl bg-slate-400/10 border border-slate-300/20 flex items-center justify-center text-slate-200 shrink-0">
                              <ArrowUpRight className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1 text-left">
                              <p className="text-xs font-mono-tabular font-semibold text-white truncate">
                                {shortenTonAddress(record.tonAddress)}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                                {formattedDate}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-mono-tabular font-bold text-white">
                              -{record.amount.toFixed(4)} BUILD
                            </p>
                            <p className={`text-[11px] font-semibold mt-0.5 ${statusColorClass}`}>
                              {statusLabel}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] px-4 py-8 flex flex-col items-center justify-center text-center space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-slate-400/10 border border-slate-300/20 flex items-center justify-center text-slate-300">
                      <History className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-display text-sm font-semibold text-slate-200">
                        No Withdrawals Yet
                      </p>
                      <p className="text-xs text-slate-400 max-w-[230px] leading-relaxed">
                        Your BUILD withdrawal requests to your TON wallet will appear here.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setWithdrawHistorySheetOpen(false);
                        openWithdrawSheet();
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 bg-gradient-to-r from-[#0088CC] to-[#0098EA] hover:from-[#007bb8] hover:to-[#008bd6] text-white shadow-[0_6px_18px_-4px_rgba(0,152,234,0.45)] active:scale-[0.97] transition-all cursor-pointer"
                    >
                      <span>Withdraw BUILD</span>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TELEGRAM BOT NOTIFICATIONS PERMISSION BOTTOM SHEET (Official Bot API 6.9+ requestWriteAccess) */}
        {botNotifSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bot-notif-sheet-title"
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center"
            onClick={handleDismissBotNotifSheet}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md rounded-t-[28px] bg-[#0b1120] border-t border-white/[0.12] px-5 pt-3 pb-[calc(1.5rem+var(--app-safe-bottom,env(safe-area-inset-bottom,0px)))] shadow-[0_-24px_64px_rgba(0,0,0,0.78)]"
            >
              {/* Drag Handle */}
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4" />

              {/* Close Button */}
              <button
                type="button"
                onClick={handleDismissBotNotifSheet}
                aria-label="Close notifications prompt"
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white transition-all active:scale-90 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex flex-col items-center text-center space-y-4">
                {/* Telegram Blue Bell Emblem */}
                <div className="relative flex items-center justify-center">
                  <div
                    aria-hidden="true"
                    className={`absolute inset-0 rounded-full blur-2xl opacity-55 ${
                      botNotifGranted ? 'bg-emerald-500/50' : 'bg-sky-500/50'
                    }`}
                  />
                  <div
                    className={`relative w-16 h-16 rounded-2xl flex items-center justify-center text-white border border-white/25 ${
                      botNotifGranted
                        ? 'bg-gradient-to-br from-emerald-500 to-teal-400 shadow-[0_12px_30px_rgba(16,185,129,0.45),inset_0_1px_1px_rgba(255,255,255,0.45)]'
                        : 'bg-gradient-to-br from-[#0077B5] via-[#0088CC] to-[#22B3F4] shadow-[0_12px_30px_rgba(0,136,204,0.45),inset_0_1px_1px_rgba(255,255,255,0.45)]'
                    }`}
                  >
                    {botNotifGranted ? (
                      <CheckCircle2 className="w-8 h-8" />
                    ) : (
                      <Bell className="w-8 h-8" />
                    )}
                  </div>
                </div>

                {/* Title & Subtitle */}
                <div className="space-y-1.5 px-2">
                  <h2
                    id="bot-notif-sheet-title"
                    className="font-display text-lg font-bold text-white tracking-tight"
                  >
                    {botNotifGranted ? 'Bot Notifications Active' : 'Allow Bot Notifications'}
                  </h2>
                  <p className="text-xs text-slate-300/90 leading-relaxed max-w-[300px] mx-auto">
                    {botNotifGranted
                      ? 'Build Mining Bot can send you direct Telegram alerts for mining claims, referrals, and reward drops.'
                      : 'Allow Build Mining Bot to send you direct Telegram messages so you never miss a reward.'}
                  </p>
                </div>

                {/* Compact Value Highlights */}
                {!botNotifGranted && (
                  <div className="w-full rounded-2xl bg-white/[0.03] border border-white/[0.07] divide-y divide-white/[0.06] text-left">
                    <div className="px-3.5 py-2.5 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center text-amber-300 shrink-0">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white">Mining Ready Alerts</p>
                        <p className="text-[11px] text-slate-400">
                          Instant ping when your 24h BUILD claim is ready
                        </p>
                      </div>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/25 flex items-center justify-center text-sky-300 shrink-0">
                        <Gift className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white">Referral Bonuses</p>
                        <p className="text-[11px] text-slate-400">
                          Know immediately when friends join &amp; earn +10 BUILD
                        </p>
                      </div>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
                        <Trophy className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white">Contests &amp; Drops</p>
                        <p className="text-[11px] text-slate-400">
                          Early alerts for referral contests and bonus tasks
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Status Feedback Notice */}
                {botNotifFeedback === 'declined' && (
                  <p className="text-[11px] text-amber-300/95 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2 w-full">
                    Permission was not granted. You can tap Allow again anytime via the bell icon.
                  </p>
                )}
                {botNotifFeedback === 'outside_tg' && (
                  <p className="text-[11px] text-sky-300/95 bg-sky-500/10 border border-sky-400/25 rounded-xl px-3 py-2 w-full">
                    Open Build Mining inside Telegram to confirm bot notifications via Telegram&apos;s
                    native dialog.
                  </p>
                )}

                {/* Action Buttons */}
                <div className="w-full space-y-2 pt-1">
                  {botNotifGranted ? (
                    <button
                      type="button"
                      onClick={() => setBotNotifSheetOpen(false)}
                      className="w-full min-h-[50px] px-5 py-3 rounded-2xl font-display font-bold text-sm flex items-center justify-center gap-2 bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 hover:bg-emerald-500/20 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Done</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleRequestBotNotifications}
                        disabled={botNotifRequesting}
                        className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center gap-2 bg-gradient-to-r from-[#0077B5] via-[#0088CC] to-[#0098EA] hover:from-[#006da6] hover:to-[#0089d4] text-white shadow-[0_10px_28px_-4px_rgba(0,136,204,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-[0.98] transition-all disabled:opacity-65 cursor-pointer"
                      >
                        {botNotifRequesting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span>Waiting for Telegram...</span>
                          </>
                        ) : (
                          <>
                            <Bell className="w-4 h-4 shrink-0" />
                            <span>Allow Notifications</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleDismissBotNotifSheet}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition-all cursor-pointer"
                      >
                        Not Now
                      </button>
                    </>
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
