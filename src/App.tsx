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
  ArrowLeft,
  ArrowRight,
  LogOut,
  Loader2,
  Zap,
} from 'lucide-react';
import './types/telegram';
import type { TelegramWebAppUser } from './types/telegram';
import { APP_IMAGES, LOGO_GIF_CANDIDATES } from './config/images';

type MainTab = 'mining' | 'tasks' | 'referral' | 'nft' | 'extra_1' | 'extra_2';

const MINING_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
const MINING_REWARD_PER_24H = 120; // Base 120 BUILD per 24 hours
const STORAGE_KEY_MINING = 'build_mining_state_v1';
const STORAGE_KEY_NFT_BOOST_1 = 'build_mining_nft_boost_pack_1_v1';
const TON_PAYMENT_RECEIVER = 'UQCTZAMbXoN5T43K9gJXH8GYWBmIstXrUrdoV9kv3btN1Ad3';
const NFT_BOOST_PACK_1_AMOUNT_NANOTON = '1000000000'; // 1 TON in nanotons

interface MiningPersistedState {
  baseBalance: number;
  miningStartTime: number | null;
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
  const [logoError, setLogoError] = useState(false);
  const [logoCandidateIdx, setLogoCandidateIdx] = useState(0);
  const [nftImgError, setNftImgError] = useState(false);
  const [nftImgUseFallback, setNftImgUseFallback] = useState(false);
  const [boostPack1ImgError, setBoostPack1ImgError] = useState(false);
  const [boostPack1ImgUseFallback, setBoostPack1ImgUseFallback] = useState(false);
  const [isBoostPack1Active, setIsBoostPack1Active] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_NFT_BOOST_1) === 'true';
    } catch {
      return false;
    }
  });
  const [isBoostPack1Paying, setIsBoostPack1Paying] = useState(false);
  const [pendingBoostPack1Payment, setPendingBoostPack1Payment] = useState(false);
  const [boostPack1Error, setBoostPack1Error] = useState<string | null>(null);
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const sliderRef = useRef<HTMLDivElement | null>(null);

  // TON Connect hooks
  const [tonConnectUI] = useTonConnectUI();
  const userFriendlyAddress = useTonAddress();
  const wallet = useTonWallet();

  // Persisted 24h mining state
  const [miningState, setMiningState] = useState<MiningPersistedState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_MINING);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          baseBalance: typeof parsed.baseBalance === 'number' ? parsed.baseBalance : 250.0,
          miningStartTime: typeof parsed.miningStartTime === 'number' ? parsed.miningStartTime : null,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      baseBalance: 250.0,
      miningStartTime: null,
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

  // Save mining state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_MINING, JSON.stringify(miningState));
    } catch {
      // ignore storage errors
    }
  }, [miningState]);

  // Real-time ticker for 24-hour mining countdown and live balance accumulation
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => clearInterval(interval);
  }, []);

  const effectiveRewardPer24h = isBoostPack1Active
    ? MINING_REWARD_PER_24H * 2
    : MINING_REWARD_PER_24H;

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

    if (!miningState.miningStartTime) {
      // Start a new 24-hour mining cycle
      setMiningState((prev) => ({
        ...prev,
        miningStartTime: currentTime,
      }));
      setNow(currentTime);
    } else if (miningMetrics.isCompleted) {
      // Claim completed 24-hour reward and immediately start the next 24-hour cycle
      setMiningState((prev) => ({
        baseBalance: Number((prev.baseBalance + effectiveRewardPer24h).toFixed(4)),
        miningStartTime: currentTime,
      }));
      setNow(currentTime);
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

  // Automatic 1 TON payment to activate NFT Card 1 (Mining Boost Package) without exposing receiver address
  const executeBoostPack1Payment = useCallback(async () => {
    if (isBoostPack1Active || isBoostPack1Paying) return;
    setBoostPack1Error(null);
    setIsBoostPack1Paying(true);

    try {
      const transaction = {
        validUntil: Math.floor(Date.now() / 1000) + 600,
        messages: [
          {
            address: TON_PAYMENT_RECEIVER,
            amount: NFT_BOOST_PACK_1_AMOUNT_NANOTON,
          },
        ],
      };

      await tonConnectUI.sendTransaction(transaction);
      setIsBoostPack1Active(true);
      try {
        localStorage.setItem(STORAGE_KEY_NFT_BOOST_1, 'true');
      } catch {
        // ignore storage errors
      }
    } catch {
      setBoostPack1Error('Payment cancelled or not completed');
    } finally {
      setIsBoostPack1Paying(false);
    }
  }, [isBoostPack1Active, isBoostPack1Paying, tonConnectUI]);

  const handleBuyBoostPack1 = async () => {
    if (isBoostPack1Active || isBoostPack1Paying) return;
    triggerHaptic('medium');
    setBoostPack1Error(null);

    if (!wallet) {
      setPendingBoostPack1Payment(true);
      await tonConnectUI.openModal();
      return;
    }

    await executeBoostPack1Payment();
  };

  // Auto-trigger 1 TON payment immediately after wallet connects if user clicked Buy first
  useEffect(() => {
    if (wallet && pendingBoostPack1Payment && !isBoostPack1Active) {
      setPendingBoostPack1Payment(false);
      void executeBoostPack1Payment();
    }
  }, [wallet, pendingBoostPack1Payment, isBoostPack1Active, executeBoostPack1Payment]);

  // Clear pending purchase flag if user closes TON Connect modal without connecting
  useEffect(() => {
    const unsubscribe = tonConnectUI.onModalStateChange((state) => {
      if (
        state.status === 'closed' &&
        state.closeReason !== 'wallet-selected' &&
        !tonConnectUI.connected
      ) {
        setPendingBoostPack1Payment(false);
      }
    });
    return () => unsubscribe();
  }, [tonConnectUI]);

  const officialUsername = tgUser?.username
    ? `@${tgUser.username}`
    : tgUser
    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
    : '@telegram_user';

  const userTwoLetterInitials = getFirstTwoUsernameChars(tgUser);

  return (
    <div className="min-h-screen bg-[#05080f] text-slate-100 flex flex-col justify-between selection:bg-amber-500/30 selection:text-amber-200">
      {/* Main Responsive Shell: Mobile-native feel on phones, centered high-craft frame on larger screens */}
      <div className="w-full max-w-md mx-auto min-h-screen flex flex-col justify-between border-x border-white/[0.06] bg-[#070b14] relative pb-20 overflow-hidden shadow-[0_0_80px_rgba(0,0,0,0.85)]">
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

        {/* 1. TOP HEADER: App Name ("Build Mining") + TON Connect Wallet Button */}
        <header className="sticky top-0 z-30 h-14 px-4 bg-[#070b14]/85 backdrop-blur-xl border-b border-white/[0.06] flex items-center justify-between gap-4">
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
                <span className="text-[13px] font-semibold text-white font-mono-tabular truncate max-w-[170px] leading-tight">
                  {officialUsername}
                </span>
                <span className="text-[11px] text-slate-400 truncate max-w-[170px] leading-tight mt-0.5">
                  {tgUser && (tgUser.first_name || tgUser.last_name)
                    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
                    : 'Telegram Miner'}
                </span>
              </div>
            </div>

            {/* Side B: Two Frameless Icons for future pages */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab('extra_1');
                }}
                aria-label="Leaderboard (Coming Soon)"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-amber-400 transition-all duration-150 active:scale-90 cursor-pointer"
              >
                <Trophy className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab('extra_2');
                }}
                aria-label="Notifications (Coming Soon)"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-amber-400 transition-all duration-150 active:scale-90 cursor-pointer"
              >
                <Bell className="w-5 h-5" />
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

          {/* EMPTY PAGES AS REQUESTED (Tasks, Referral, NFT) */}
          {activeTab === 'tasks' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16">
              {/* Intentionally left empty per user request */}
            </div>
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
              className="flex-1 w-full flex flex-col gap-3.5 pb-4"
            >
              {/* Card 1: Blue Mining Boost Package — Twinkling White Stars + Auto 1 TON Payment + Transparent Side Image */}
              <div className="relative overflow-hidden w-full min-h-[136px] rounded-2xl bg-[linear-gradient(135deg,#0062A3_0%,#0088CC_48%,#1CA7EC_100%)] border border-sky-200/35 px-4 py-4 flex items-center justify-between gap-3 shadow-[0_12px_30px_-8px_rgba(0,152,234,0.45),inset_0_1px_1px_rgba(255,255,255,0.35)]">
                {/* Animated Twinkling White Stars Layer (appear & disappear smoothly) */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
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
                <div className="relative z-10 flex flex-col items-start justify-between gap-2.5 flex-1 min-w-0 text-left">
                  <div>
                    <h3 className="font-display text-base font-bold text-white leading-snug tracking-tight drop-shadow-sm">
                      Mining Boost Package
                    </h3>
                    <p className="text-xs text-sky-100/90 font-medium mt-0.5">
                      2x Mining Speed · +240 BUILD / 24h
                    </p>
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={handleBuyBoostPack1}
                      disabled={isBoostPack1Active || isBoostPack1Paying}
                      className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap ${
                        isBoostPack1Active
                          ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-200/45 cursor-default'
                          : isBoostPack1Paying
                          ? 'bg-white/85 text-[#0077B5] cursor-wait'
                          : 'bg-white hover:bg-sky-50 text-[#0077B5] shadow-[0_4px_14px_rgba(0,0,0,0.18)] active:scale-[0.97] cursor-pointer'
                      }`}
                    >
                      {isBoostPack1Active ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Package Activated</span>
                        </>
                      ) : isBoostPack1Paying ? (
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

                    {boostPack1Error && (
                      <span className="text-[11px] text-amber-200 font-medium">
                        {boostPack1Error}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right Side: Unframed Transparent Image */}
                <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center pointer-events-none">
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
                      className="w-full h-full object-contain drop-shadow-[0_12px_20px_rgba(0,0,0,0.38)] select-none"
                    />
                  ) : (
                    <Zap className="w-14 h-14 text-white/90 drop-shadow-[0_8px_18px_rgba(255,255,255,0.35)]" />
                  )}
                </div>
              </div>

              {/* Cards 2, 3, 4, 5: Empty cards ready for upcoming instructions */}
              {[2, 3, 4, 5].map((cardNum) => (
                <div
                  key={cardNum}
                  className="w-full min-h-[124px] rounded-2xl bg-gradient-to-b from-white/[0.045] to-white/[0.015] border border-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-4"
                />
              ))}
            </section>
          )}

          {/* Future pages for the two sub-header icons */}
          {(activeTab === 'extra_1' || activeTab === 'extra_2') && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab('mining')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Mining</span>
              </button>
            </div>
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
    <TonConnectUIProvider manifestUrl={manifestUrl}>
      <BuildMiningApp />
    </TonConnectUIProvider>
  );
}
