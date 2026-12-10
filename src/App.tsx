/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useMemo, useRef } from 'react';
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
  Wallet,
  Bell,
  Trophy,
  Clock,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  LogOut,
} from 'lucide-react';
import './types/telegram';
import type { TelegramWebAppUser } from './types/telegram';
import { APP_IMAGES } from './config/images';

type MainTab = 'mining' | 'tasks' | 'referral' | 'nft' | 'extra_1' | 'extra_2';

const MINING_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
const MINING_REWARD_PER_24H = 120; // 120 BUILD per 24 hours (5 BUILD / hour)
const STORAGE_KEY_MINING = 'build_mining_state_v1';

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
  const [logoUseFallback, setLogoUseFallback] = useState(false);
  const [nftImgError, setNftImgError] = useState(false);
  const [nftImgUseFallback, setNftImgUseFallback] = useState(false);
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
    const earnedThisSession = (clampedElapsed / MINING_DURATION_MS) * MINING_REWARD_PER_24H;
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
  }, [miningState, now]);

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
        baseBalance: Number((prev.baseBalance + MINING_REWARD_PER_24H).toFixed(4)),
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

  const officialUsername = tgUser?.username
    ? `@${tgUser.username}`
    : tgUser
    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
    : '@telegram_user';

  const userTwoLetterInitials = getFirstTwoUsernameChars(tgUser);

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col justify-between">
      {/* Main Responsive Shell: Mobile-native feel on phones, centered clean frame on larger screens */}
      <div className="w-full max-w-md mx-auto min-h-screen flex flex-col justify-between border-x border-slate-800/60 bg-[#0b101b] relative pb-20">
        {/* 1. TOP HEADER: App Name ("Build Mining") + TON Connect Wallet Button */}
        <header className="sticky top-0 z-30 h-14 px-4 bg-[#0b101b]/90 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between gap-4">
          {/* App Name */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span
              dir="ltr"
              className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              Build Mining
            </span>
          </div>

          {/* TON Connect Button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleWalletButtonClick}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
                wallet && userFriendlyAddress
                  ? 'bg-slate-800/90 hover:bg-slate-800 text-amber-300 border border-amber-500/30'
                  : 'bg-[#0098EA] hover:bg-[#0088d1] text-white shadow-sm shadow-[#0098EA]/25'
              }`}
              title={wallet ? 'Disconnect TON Wallet' : 'Connect TON Wallet'}
            >
              <Wallet className="w-4 h-4 shrink-0" />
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

        {/* 2. SUB-HEADER BAR: Telegram User Photo (or first 2 letters of username) & Username + Two Icons on the other side */}
        <section
          aria-label="User and actions bar"
          className="px-4 py-3 border-b border-slate-800/50 bg-slate-900/40 flex items-center justify-between gap-3"
        >
          {/* Side A: Official Telegram User Avatar (with 2-letter username fallback) + Telegram Username */}
          <div className="flex items-center gap-3 min-h-[44px] text-left">
            <div className="relative w-10 h-10 rounded-full overflow-hidden border border-amber-500/40 bg-slate-800 flex items-center justify-center shrink-0">
              {!avatarError && tgUser?.photo_url ? (
                <img
                  src={tgUser.photo_url}
                  alt={officialUsername}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-xs font-bold tracking-wider text-amber-400 uppercase select-none">
                  {userTwoLetterInitials}
                </span>
              )}
            </div>
            <div className="flex flex-col items-start overflow-hidden">
              <span className="text-sm font-semibold text-slate-100 font-mono-tabular truncate max-w-[170px]">
                {officialUsername}
              </span>
              {tgUser && (tgUser.first_name || tgUser.last_name) && (
                <span className="text-xs text-slate-400 truncate max-w-[170px]">
                  {[tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')}
                </span>
              )}
            </div>
          </div>

          {/* Side B: Two Icons for future pages */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveTab('extra_1');
              }}
              aria-label="Leaderboard (Coming Soon)"
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors active:scale-95 cursor-pointer ${
                activeTab === 'extra_1'
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                  : 'bg-slate-800/70 border-slate-700/70 text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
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
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors active:scale-95 cursor-pointer ${
                activeTab === 'extra_2'
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                  : 'bg-slate-800/70 border-slate-700/70 text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Bell className="w-5 h-5" />
            </button>
          </div>
        </section>

        {/* 3. MAIN CONTENT AREA */}
        <main className="flex-1 flex flex-col px-4 py-5">
          {activeTab === 'mining' && (
            <div className="flex-1 flex flex-col items-center justify-between gap-5">
              {/* Top status line (unboxed clean metadata) */}
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Mining Cycle: 24h</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-amber-400/90">
                  +{MINING_REWARD_PER_24H} BUILD / 24h
                </span>
              </div>

              {/* CENTER LOGO / EMBLEM */}
              <div className="relative flex items-center justify-center my-1">
                {/* Progress SVG ring around the central logo */}
                <svg className="w-52 h-52 -rotate-90" viewBox="0 0 240 240">
                  <circle
                    cx="120"
                    cy="120"
                    r="108"
                    fill="none"
                    stroke="rgba(30, 41, 59, 0.8)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="120"
                    cy="120"
                    r="108"
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 108}
                    strokeDashoffset={
                      2 * Math.PI * 108 * (1 - miningMetrics.progressPct / 100)
                    }
                    className="transition-all duration-300"
                  />
                </svg>

                {/* Central Emblem Container */}
                <div
                  className={`absolute w-40 h-40 rounded-full overflow-hidden border-2 ${
                    miningMetrics.isMining
                      ? 'border-amber-500/60 shadow-lg shadow-amber-500/10'
                      : 'border-slate-700/80'
                  } bg-slate-900 flex items-center justify-center`}
                >
                  {!logoError ? (
                    <img
                      src={
                        logoUseFallback
                          ? APP_IMAGES.mainLogo.fallback
                          : APP_IMAGES.mainLogo.primary
                      }
                      alt="Build Mining Emblem"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!logoUseFallback) {
                          setLogoUseFallback(true);
                        } else {
                          setLogoError(true);
                        }
                      }}
                      className={`w-full h-full object-cover transition-transform duration-700 ${
                        miningMetrics.isMining ? 'scale-105' : 'scale-100'
                      }`}
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex flex-col items-center justify-center text-amber-400">
                      <Pickaxe className="w-12 h-12 mb-1" />
                      <span className="font-display font-bold text-sm">BUILD</span>
                    </div>
                  )}
                </div>
              </div>

              {/* BALANCE BELOW LOGO */}
              <div className="text-center space-y-1">
                <p className="text-xs font-medium text-slate-400">Total Balance</p>
                <div className="flex items-baseline justify-center gap-2 font-mono-tabular">
                  <span className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                    {miningMetrics.displayBalance.toLocaleString('en-US', {
                      minimumFractionDigits: 4,
                      maximumFractionDigits: 4,
                    })}
                  </span>
                  <span className="text-sm font-semibold text-amber-400">BUILD</span>
                </div>
                <p className="text-xs text-slate-400 font-mono-tabular">
                  {miningMetrics.isMining
                    ? `Mining in progress · Session earned: +${miningMetrics.earnedThisSession.toFixed(4)} BUILD`
                    : miningMetrics.isCompleted
                    ? `24h cycle completed · Ready to claim +${MINING_REWARD_PER_24H} BUILD`
                    : 'Tap Start Mining to activate a 24-hour cycle'}
                </p>
              </div>

              {/* START 24-HOUR MINING BUTTON BELOW BALANCE */}
              <div className="w-full space-y-2.5">
                <button
                  type="button"
                  onClick={handleMiningAction}
                  disabled={miningMetrics.isMining}
                  className={`w-full min-h-[52px] px-6 py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-3 transition-all whitespace-nowrap shrink-0 ${
                    miningMetrics.isMining
                      ? 'bg-slate-800/90 text-slate-200 border border-amber-500/30 cursor-default'
                      : miningMetrics.isCompleted
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 active:scale-[0.98] cursor-pointer'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20 active:scale-[0.98] cursor-pointer'
                  }`}
                >
                  {miningMetrics.isMining ? (
                    <>
                      <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                      <span>Mining Active</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular text-amber-300">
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

                {/* Subtle progress bar under button */}
                <div className="w-full bg-slate-800/80 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-amber-500 h-full transition-all duration-300"
                    style={{ width: `${miningMetrics.progressPct}%` }}
                  />
                </div>
              </div>

              {/* 4 EMPTY DISPLAY CARDS AS A SWIPEABLE SLIDER */}
              <section
                aria-label="Display Cards Slider"
                className="w-full pt-1 space-y-2.5"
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
                  className="w-full flex items-stretch gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar touch-pan-x py-0.5"
                >
                  {/* Card 1: Telegram Blue — Buy NFT Card to Boost Mining + Buy Now with Arrow + Side Image */}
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
                    className="w-full shrink-0 snap-center min-h-[116px] rounded-2xl bg-gradient-to-r from-[#0088CC] via-[#0098EA] to-[#24A1DE] border border-sky-300/30 p-4 flex items-center justify-between gap-4 shadow-md shadow-[#0098EA]/20 cursor-pointer active:scale-[0.99] transition-transform"
                  >
                    {/* Left Content: Heading + "Buy Now" with Arrow */}
                    <div className="flex flex-col justify-between items-start space-y-2.5 text-left flex-1 min-w-0">
                      <h3 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                        Buy NFT Card to Boost Mining
                      </h3>
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-white/20 hover:bg-white/25 px-3 py-1.5 rounded-xl transition-colors whitespace-nowrap">
                        <span>Buy Now</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </span>
                    </div>

                    {/* Side Image Slot: NFT Booster Card */}
                    <div className="w-20 h-20 rounded-xl overflow-hidden border border-white/25 bg-sky-950/50 shrink-0 flex items-center justify-center shadow-sm">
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
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Gem className="w-9 h-9 text-amber-300" />
                      )}
                    </div>
                  </div>

                  {/* Cards 2, 3, 4: Empty Display Cards ready for upcoming content */}
                  {[1, 2, 3].map((cardIdx) => (
                    <div
                      key={cardIdx}
                      className="w-full shrink-0 snap-center min-h-[116px] rounded-2xl bg-slate-900/70 border border-slate-800/90 p-4 flex flex-col justify-between transition-colors"
                    />
                  ))}
                </div>

                {/* Interactive Slider Pagination Indicators */}
                <div className="flex items-center justify-center gap-2">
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
                      className="min-w-[28px] min-h-[28px] flex items-center justify-center cursor-pointer focus:outline-none"
                    >
                      <span
                        className={`h-1.5 rounded-full transition-all duration-200 ${
                          activeCardIndex === cardIdx
                            ? 'w-6 bg-amber-400'
                            : 'w-2 bg-slate-700 hover:bg-slate-500'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </section>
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

          {activeTab === 'nft' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16">
              {/* Intentionally left empty per user request */}
            </div>
          )}

          {/* Future pages for the two sub-header icons */}
          {(activeTab === 'extra_1' || activeTab === 'extra_2') && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab('mining')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer"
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
          className="fixed bottom-0 left-0 right-0 z-40 max-w-md mx-auto h-16 bg-[#0b101b]/95 backdrop-blur-md border-t border-slate-800/80 grid grid-cols-4 items-center px-2"
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('mining');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
              activeTab === 'mining'
                ? 'text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Pickaxe className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1 whitespace-nowrap">
              Mining
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('tasks');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
              activeTab === 'tasks'
                ? 'text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ClipboardList className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1 whitespace-nowrap">
              Tasks
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('referral');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
              activeTab === 'referral'
                ? 'text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1 whitespace-nowrap">
              Referral
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('nft');
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
              activeTab === 'nft'
                ? 'text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Gem className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1 whitespace-nowrap">
              NFT
            </span>
          </button>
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
