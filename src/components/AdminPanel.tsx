import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  ADMIN_TELEGRAM_USERNAME,
  fetchAdminTelegramUsers,
  fetchAdminWithdrawalRequests,
  isVerifiedAdminAuth,
  signInWithGoogle,
  signOutFirebase,
  subscribeToAdminTelegramUsers,
  subscribeToAdminWithdrawalRequests,
  updateAdminWithdrawalStatus,
  type CloudGlobalWithdrawalRecord,
  type CloudTelegramUserEntry,
} from '../lib/firebase';

type AdminSubTab = 'users' | 'withdrawals';
type WithdrawalFilter = 'all' | 'pending' | 'processing' | 'completed' | 'rejected';

interface AdminPanelProps {
  onBack: () => void;
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  onTriggerHaptic: (style?: 'light' | 'medium' | 'heavy') => void;
}

function shortenAddress(address: string): string {
  if (!address) return '';
  if (address.length <= 16) return address;
  return `${address.slice(0, 8)}...${address.slice(-6)}`;
}

function formatDateTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRelativeJoin(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatDateTime(ms);
}

function getInitials(name: string): string {
  const clean = name.replace(/^@/, '').trim();
  if (!clean) return 'BM';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  onBack,
  firebaseUser,
  authReady,
  onTriggerHaptic,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('users');
  const [withdrawalFilter, setWithdrawalFilter] = useState<WithdrawalFilter>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [users, setUsers] = useState<CloudTelegramUserEntry[]>([]);
  const [withdrawals, setWithdrawals] = useState<CloudGlobalWithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Active confirmation / rejection drawer state per withdrawal card
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null);
  const [activeReviewMode, setActiveReviewMode] = useState<'confirm' | 'reject' | null>(null);
  const [reviewTxHash, setReviewTxHash] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const isAdminVerified = isVerifiedAdminAuth(firebaseUser);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setActionToast({ type, message });
    window.setTimeout(() => {
      setActionToast((prev) => (prev?.message === message ? null : prev));
    }, 3200);
  }, []);

  const handleCopyText = useCallback(
    async (text: string, key: string) => {
      onTriggerHaptic('light');
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const temp = document.createElement('textarea');
          temp.value = text;
          document.body.appendChild(temp);
          temp.select();
          document.execCommand('copy');
          document.body.removeChild(temp);
        }
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev));
        }, 1800);
      } catch {
        // ignore clipboard errors
      }
    },
    [onTriggerHaptic]
  );

  // Live subscriptions when verified admin is signed in
  useEffect(() => {
    if (!authReady || !isAdminVerified) return;

    setLoading(true);
    setPermissionError(null);

    let usersLoaded = false;
    let withdrawalsLoaded = false;
    const markReady = () => {
      if (usersLoaded && withdrawalsLoaded) {
        setLoading(false);
      }
    };

    const unsubUsers = subscribeToAdminTelegramUsers(
      (list) => {
        setUsers(list);
        setPermissionError(null);
        usersLoaded = true;
        markReady();
      },
      (err) => {
        usersLoaded = true;
        markReady();
        if (err.message.includes('Missing or insufficient permissions')) {
          setPermissionError(
            'Firestore rules for telegram_users / withdrawal_requests need to be published in Firebase Console.'
          );
        }
      }
    );

    const unsubWithdrawals = subscribeToAdminWithdrawalRequests(
      (list) => {
        setWithdrawals(list);
        setPermissionError(null);
        withdrawalsLoaded = true;
        markReady();
      },
      (err) => {
        withdrawalsLoaded = true;
        markReady();
        if (err.message.includes('Missing or insufficient permissions')) {
          setPermissionError(
            'Firestore rules for telegram_users / withdrawal_requests need to be published in Firebase Console.'
          );
        }
      }
    );

    return () => {
      unsubUsers();
      unsubWithdrawals();
    };
  }, [authReady, isAdminVerified]);

  const handleRefresh = useCallback(async () => {
    if (!isAdminVerified) return;
    onTriggerHaptic('light');
    setLoading(true);
    setPermissionError(null);
    try {
      const [nextUsers, nextWithdrawals] = await Promise.all([
        fetchAdminTelegramUsers(),
        fetchAdminWithdrawalRequests(),
      ]);
      setUsers(nextUsers);
      setWithdrawals(nextWithdrawals);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        setPermissionError(
          'Firestore rules for telegram_users / withdrawal_requests need to be published in Firebase Console.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [isAdminVerified, onTriggerHaptic]);

  const handleAdminSignIn = async () => {
    onTriggerHaptic('medium');
    setAuthLoading(true);
    setAuthError(null);
    try {
      const signedInUser = await signInWithGoogle();
      if (signedInUser && !isVerifiedAdminAuth(signedInUser)) {
        setAuthError(
          `Signed in as ${signedInUser.email || 'unknown'}. Please use ${ADMIN_EMAIL}.`
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        setAuthError(
          'Google sign-in popup was blocked by this WebView. Try opening the app in Telegram Desktop or Chrome to verify.'
        );
      } else if (code !== 'auth/popup-closed-by-user') {
        setAuthError('Could not verify Google admin account. Please try again.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminSignOut = async () => {
    onTriggerHaptic('light');
    try {
      await signOutFirebase();
      setAuthError(null);
    } catch {
      // ignore sign-out errors
    }
  };

  const openReviewDrawer = (
    record: CloudGlobalWithdrawalRecord,
    mode: 'confirm' | 'reject'
  ) => {
    onTriggerHaptic('light');
    setActiveReviewId(record.requestId);
    setActiveReviewMode(mode);
    setReviewTxHash(record.txHash || '');
    setReviewNote(record.adminNote || '');
  };

  const closeReviewDrawer = () => {
    setActiveReviewId(null);
    setActiveReviewMode(null);
    setReviewTxHash('');
    setReviewNote('');
  };

  const handleUpdateStatus = async (
    record: CloudGlobalWithdrawalRecord,
    nextStatus: CloudGlobalWithdrawalRecord['status'],
    txHash = record.txHash,
    adminNote = record.adminNote
  ) => {
    if (submittingId) return;
    onTriggerHaptic('heavy');
    setSubmittingId(record.requestId);
    try {
      const ok = await updateAdminWithdrawalStatus(
        record.requestId,
        nextStatus,
        txHash.trim(),
        adminNote.trim()
      );
      if (ok) {
        setWithdrawals((prev) =>
          prev.map((item) =>
            item.requestId === record.requestId
              ? {
                  ...item,
                  status: nextStatus,
                  txHash: txHash.trim(),
                  adminNote: adminNote.trim(),
                  updatedAtMs: Date.now(),
                }
              : item
          )
        );
        closeReviewDrawer();
        const label =
          nextStatus === 'completed'
            ? 'Withdrawal confirmed as Paid'
            : nextStatus === 'processing'
              ? 'Marked as Processing'
              : nextStatus === 'rejected'
                ? 'Withdrawal marked Rejected'
                : 'Status updated';
        showToast('success', label);
      } else {
        showToast('error', 'Failed to update withdrawal status.');
      }
    } catch {
      showToast('error', 'Permission error while updating withdrawal.');
    } finally {
      setSubmittingId(null);
    }
  };

  const stats = useMemo(() => {
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const newToday = users.filter((u) => u.firstSeenAtMs >= dayAgo).length;
    const pendingList = withdrawals.filter((w) => w.status === 'pending');
    const processingList = withdrawals.filter((w) => w.status === 'processing');
    const completedList = withdrawals.filter((w) => w.status === 'completed');
    const pendingAmount = pendingList.reduce((sum, w) => sum + w.amount, 0);
    const completedAmount = completedList.reduce((sum, w) => sum + w.amount, 0);
    return {
      totalUsers: users.length,
      newToday,
      pendingCount: pendingList.length,
      processingCount: processingList.length,
      completedCount: completedList.length,
      pendingAmount,
      completedAmount,
    };
  }, [users, withdrawals]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.telegramId.includes(q)
    );
  }, [users, searchQuery]);

  const filteredWithdrawals = useMemo(() => {
    if (withdrawalFilter === 'all') return withdrawals;
    return withdrawals.filter((w) => w.status === withdrawalFilter);
  }, [withdrawals, withdrawalFilter]);

  return (
    <section aria-label="Admin Panel" className="flex-1 flex flex-col gap-4 pb-6">
      {/* Top Admin Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              onTriggerHaptic('light');
              onBack();
            }}
            aria-label="Back to Mining"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] flex items-center justify-center text-slate-200 transition-all active:scale-90 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <h1 className="font-display text-base font-bold text-white tracking-tight truncate">
                Admin Panel
              </h1>
            </div>
            <p className="text-[11px] font-mono-tabular text-amber-300/80 truncate">
              @{ADMIN_TELEGRAM_USERNAME}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isAdminVerified && (
            <>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={loading}
                aria-label="Refresh admin data"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-amber-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => void handleAdminSignOut()}
                aria-label="Sign out admin"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-400/30 flex items-center justify-center text-slate-300 hover:text-rose-300 transition-all active:scale-95 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {actionToast && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border ${
            actionToast.type === 'success'
              ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
              : 'bg-rose-500/12 border-rose-400/30 text-rose-300'
          }`}
        >
          {actionToast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{actionToast.message}</span>
        </div>
      )}

      {/* Admin Verification Gate */}
      {!isAdminVerified ? (
        <div className="rounded-3xl bg-[#0b1120] border border-amber-400/20 p-6 flex flex-col items-center text-center space-y-4 shadow-[0_18px_48px_rgba(0,0,0,0.45)]">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 shadow-[0_12px_30px_rgba(245,158,11,0.35)]">
            <ShieldCheck className="w-8 h-8" />
          </div>

          <div className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-white">
              Verify Admin Access
            </h2>
            <p className="text-xs text-slate-300/90 leading-relaxed max-w-[280px]">
              Sign in with your verified admin Google account (
              <span className="text-amber-300 font-medium">{ADMIN_EMAIL}</span>) to load new users
              and confirm withdrawal payouts securely.
            </p>
          </div>

          {authError && (
            <p className="w-full rounded-xl bg-amber-500/10 border border-amber-400/25 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
              {authError}
            </p>
          )}

          <div className="w-full space-y-2 pt-1">
            <button
              type="button"
              onClick={() => void handleAdminSignIn()}
              disabled={authLoading}
              className="w-full min-h-[50px] px-5 py-3 rounded-2xl font-display font-bold text-sm flex items-center justify-center gap-2 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_10px_28px_-4px_rgba(245,158,11,0.45)] active:scale-[0.98] transition-all disabled:opacity-65 cursor-pointer"
            >
              {authLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Sign in with Google</span>
                </>
              )}
            </button>

            {firebaseUser && !isAdminVerified && (
              <button
                type="button"
                onClick={() => void handleAdminSignOut()}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/[0.04] transition-all cursor-pointer"
              >
                Switch Account ({firebaseUser.email})
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Permission Rules Warning if rules not yet published on buildmining */}
          {permissionError && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-3 text-xs text-amber-200 leading-relaxed">
              {permissionError}
            </div>
          )}

          {/* Executive KPI Summary Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-[#0b1120] border border-white/[0.08] p-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Users</span>
                <Users className="w-3.5 h-3.5 text-sky-400" />
              </div>
              <div className="font-display font-mono-tabular text-lg font-bold text-white mt-1">
                {stats.totalUsers}
              </div>
              <div className="text-[10px] font-medium text-sky-300/90 mt-0.5">
                +{stats.newToday} last 24h
              </div>
            </div>

            <div className="rounded-2xl bg-[#0b1120] border border-amber-400/20 p-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Pending</span>
                <Clock className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="font-display font-mono-tabular text-lg font-bold text-amber-300 mt-1">
                {stats.pendingCount}
              </div>
              <div className="text-[10px] font-mono-tabular text-slate-400 mt-0.5 truncate">
                {stats.pendingAmount.toLocaleString('en-US', { maximumFractionDigits: 0 })} BUILD
              </div>
            </div>

            <div className="rounded-2xl bg-[#0b1120] border border-emerald-400/20 p-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Confirmed</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="font-display font-mono-tabular text-lg font-bold text-emerald-300 mt-1">
                {stats.completedCount}
              </div>
              <div className="text-[10px] font-mono-tabular text-slate-400 mt-0.5 truncate">
                {stats.completedAmount.toLocaleString('en-US', { maximumFractionDigits: 0 })} BUILD
              </div>
            </div>
          </div>

          {/* Segmented Admin Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0b1120] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                onTriggerHaptic('light');
                setSubTab('users');
              }}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                subTab === 'users'
                  ? 'bg-gradient-to-r from-[#0077B5] to-[#0098EA] text-white shadow-[0_6px_18px_-4px_rgba(0,152,234,0.45)]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>New Users</span>
              <span className="font-mono-tabular text-[11px] opacity-85">({users.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTriggerHaptic('light');
                setSubTab('withdrawals');
              }}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                subTab === 'withdrawals'
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-[0_6px_18px_-4px_rgba(245,158,11,0.45)]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span>Withdrawals</span>
              {stats.pendingCount > 0 && (
                <span
                  className={`font-mono-tabular text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${
                    subTab === 'withdrawals'
                      ? 'bg-slate-950/20 text-slate-950'
                      : 'bg-amber-400/20 text-amber-300'
                  }`}
                >
                  {stats.pendingCount}
                </span>
              )}
            </button>
          </div>

          {/* TAB 1: NEW USERS DIRECTORY */}
          {subTab === 'users' && (
            <div className="space-y-3">
              {/* Search Bar */}
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, @username, or Telegram ID..."
                  className="w-full min-h-[44px] rounded-xl bg-[#0b1120] border border-white/[0.08] focus:border-sky-400/60 focus:outline-none pl-10 pr-3.5 py-2 text-xs text-white placeholder:text-slate-500 transition-colors"
                />
              </div>

              {loading && users.length === 0 ? (
                <div className="rounded-2xl bg-[#0b1120] border border-white/[0.06] py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                  <span className="text-xs">Loading new users...</span>
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="rounded-2xl bg-[#0b1120] border border-white/[0.06] px-4 py-10 text-center space-y-2">
                  <Users className="w-7 h-7 text-slate-500 mx-auto" />
                  <p className="text-sm font-display font-semibold text-slate-200">
                    {searchQuery ? 'No Matching Users' : 'No Users Recorded Yet'}
                  </p>
                  <p className="text-xs text-slate-400 max-w-[250px] mx-auto">
                    {searchQuery
                      ? 'Try another name, username, or Telegram ID.'
                      : 'Every new Telegram user who opens Build Mining will automatically appear here.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredUsers.map((entry) => {
                    const isNew24h = Date.now() - entry.firstSeenAtMs < 24 * 60 * 60 * 1000;
                    const idCopyKey = `uid_${entry.telegramId}`;
                    return (
                      <div
                        key={entry.tgDocId}
                        className="rounded-2xl bg-[#0b1120] border border-white/[0.07] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center font-display text-xs font-bold shrink-0 border ${
                                entry.isPremium
                                  ? 'bg-amber-400/15 border-amber-400/35 text-amber-300'
                                  : 'bg-sky-500/12 border-sky-400/25 text-sky-300'
                              }`}
                            >
                              {getInitials(entry.displayName)}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p className="text-sm font-display font-bold text-white truncate">
                                  {entry.displayName}
                                </p>
                                {entry.isPremium && (
                                  <Sparkles
                                    className="w-3.5 h-3.5 text-amber-400 shrink-0"
                                    aria-label="Telegram Premium"
                                  />
                                )}
                                {isNew24h && (
                                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 shrink-0">
                                    NEW
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                                <span className="truncate">
                                  {entry.username ? entry.username : 'No @username'}
                                </span>
                                <span className="text-slate-600">•</span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText(entry.telegramId, idCopyKey)}
                                  className="inline-flex items-center gap-1 font-mono-tabular text-slate-300 hover:text-sky-300 transition-colors cursor-pointer shrink-0"
                                >
                                  <span>ID {entry.telegramId}</span>
                                  {copiedKey === idCopyKey ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3 opacity-60" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="text-xs font-mono-tabular font-bold text-amber-300">
                              {entry.baseBalance.toLocaleString('en-US', {
                                maximumFractionDigits: 2,
                              })}{' '}
                              BUILD
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {formatRelativeJoin(entry.firstSeenAtMs)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.05] text-[10px] text-slate-400">
                          <span>Joined: {formatDateTime(entry.firstSeenAtMs)}</span>
                          <div className="flex items-center gap-2">
                            {entry.referredBy && (
                              <span className="text-sky-300/90 font-mono-tabular">
                                Ref: {entry.referredBy}
                              </span>
                            )}
                            {entry.tonWallet && (
                              <span className="text-emerald-300/90 font-mono-tabular">
                                TON: {shortenAddress(entry.tonWallet)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: WITHDRAWAL CONFIRMATIONS */}
          {subTab === 'withdrawals' && (
            <div className="space-y-3">
              {/* Status Filter Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {(
                  [
                    { id: 'pending', label: `Pending (${stats.pendingCount})` },
                    { id: 'processing', label: `Processing (${stats.processingCount})` },
                    { id: 'completed', label: `Confirmed (${stats.completedCount})` },
                    { id: 'rejected', label: 'Rejected' },
                    { id: 'all', label: `All (${withdrawals.length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onTriggerHaptic('light');
                      setWithdrawalFilter(item.id);
                    }}
                    className={`min-h-[34px] px-3 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                      withdrawalFilter === item.id
                        ? 'bg-white/[0.12] border-white/25 text-white'
                        : 'bg-[#0b1120] border-white/[0.06] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {loading && withdrawals.length === 0 ? (
                <div className="rounded-2xl bg-[#0b1120] border border-white/[0.06] py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                  <span className="text-xs">Loading withdrawal requests...</span>
                </div>
              ) : filteredWithdrawals.length === 0 ? (
                <div className="rounded-2xl bg-[#0b1120] border border-white/[0.06] px-4 py-10 text-center space-y-2">
                  <Wallet className="w-7 h-7 text-slate-500 mx-auto" />
                  <p className="text-sm font-display font-semibold text-slate-200">
                    No {withdrawalFilter === 'all' ? '' : withdrawalFilter} withdrawals
                  </p>
                  <p className="text-xs text-slate-400 max-w-[250px] mx-auto">
                    Submitted BUILD withdrawal requests (min 10,000 BUILD) will appear here for
                    payout confirmation.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredWithdrawals.map((record) => {
                    const isReviewOpen = activeReviewId === record.requestId;
                    const isBusy = submittingId === record.requestId;
                    const addrCopyKey = `addr_${record.requestId}`;
                    const txCopyKey = `tx_${record.requestId}`;

                    const statusBadge =
                      record.status === 'completed'
                        ? {
                            label: 'Confirmed',
                            cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
                          }
                        : record.status === 'processing'
                          ? {
                              label: 'Processing',
                              cls: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
                            }
                          : record.status === 'rejected'
                            ? {
                                label: 'Rejected',
                                cls: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
                              }
                            : {
                                label: 'Pending',
                                cls: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
                              };

                    return (
                      <div
                        key={record.requestId}
                        className="rounded-2xl bg-[#0b1120] border border-white/[0.08] p-4 space-y-3"
                      >
                        {/* Top Row: User & Amount */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-display font-bold text-white truncate">
                                {record.displayName}
                              </p>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border shrink-0 ${statusBadge.cls}`}
                              >
                                {statusBadge.label}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                              {record.username ? `${record.username} • ` : ''}ID {record.telegramId}
                            </p>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="font-display font-mono-tabular text-base font-extrabold text-amber-300">
                              {record.amount.toLocaleString('en-US', {
                                maximumFractionDigits: 4,
                              })}{' '}
                              <span className="text-xs font-bold text-amber-400/80">BUILD</span>
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {formatDateTime(record.createdAtMs)}
                            </p>
                          </div>
                        </div>

                        {/* Destination TON Wallet Row */}
                        <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                              Destination TON Wallet
                            </p>
                            <p className="text-xs font-mono-tabular text-slate-200 truncate mt-0.5">
                              {record.tonAddress}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(record.tonAddress, addrCopyKey)}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95 cursor-pointer"
                          >
                            {copiedKey === addrCopyKey ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-emerald-300">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Saved TX Hash / Admin Note */}
                        {(record.txHash || record.adminNote) && (
                          <div className="rounded-xl bg-white/[0.02] border border-white/[0.05] px-3 py-2 space-y-1 text-[11px]">
                            {record.txHash && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-400 shrink-0">TX Hash:</span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText(record.txHash, txCopyKey)}
                                  className="font-mono-tabular text-emerald-300 hover:text-emerald-200 truncate inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span className="truncate">{shortenAddress(record.txHash)}</span>
                                  {copiedKey === txCopyKey ? (
                                    <Check className="w-3 h-3 shrink-0" />
                                  ) : (
                                    <Copy className="w-3 h-3 opacity-70 shrink-0" />
                                  )}
                                </button>
                              </div>
                            )}
                            {record.adminNote && (
                              <p className="text-slate-300">
                                <span className="text-slate-500">Note:</span> {record.adminNote}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Inline Confirmation / Rejection Drawer */}
                        {isReviewOpen && activeReviewMode ? (
                          <div className="rounded-xl bg-[#070b14] border border-white/[0.1] p-3 space-y-2.5">
                            <p className="text-xs font-bold text-white">
                              {activeReviewMode === 'confirm'
                                ? 'Confirm Payout Sent'
                                : 'Reject Withdrawal Request'}
                            </p>

                            {activeReviewMode === 'confirm' && (
                              <input
                                type="text"
                                value={reviewTxHash}
                                onChange={(e) => setReviewTxHash(e.target.value)}
                                placeholder="TON Transaction Hash (optional)"
                                maxLength={128}
                                className="w-full min-h-[40px] rounded-xl bg-[#0b1120] border border-white/[0.1] focus:border-emerald-400/60 focus:outline-none px-3 py-2 text-xs font-mono-tabular text-white placeholder:text-slate-500"
                              />
                            )}

                            <input
                              type="text"
                              value={reviewNote}
                              onChange={(e) => setReviewNote(e.target.value)}
                              placeholder={
                                activeReviewMode === 'confirm'
                                  ? 'Confirmation note (optional)'
                                  : 'Rejection reason (optional)'
                              }
                              maxLength={160}
                              className="w-full min-h-[40px] rounded-xl bg-[#0b1120] border border-white/[0.1] focus:border-sky-400/60 focus:outline-none px-3 py-2 text-xs text-white placeholder:text-slate-500"
                            />

                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={closeReviewDrawer}
                                disabled={isBusy}
                                className="min-h-[40px] rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-xs font-semibold text-slate-300 transition-all cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleUpdateStatus(
                                    record,
                                    activeReviewMode === 'confirm' ? 'completed' : 'rejected',
                                    activeReviewMode === 'confirm' ? reviewTxHash : '',
                                    reviewNote
                                  )
                                }
                                className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer ${
                                  activeReviewMode === 'confirm'
                                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                    : 'bg-rose-500 hover:bg-rose-400 text-white'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : activeReviewMode === 'confirm' ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Confirm Paid</span>
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>Confirm Reject</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          /* Action Buttons Row */
                          <div className="flex items-center gap-2 pt-0.5">
                            {record.status !== 'completed' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openReviewDrawer(record, 'confirm')}
                                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 shadow-[0_6px_18px_-4px_rgba(16,185,129,0.45)] active:scale-[0.98] transition-all cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Confirm</span>
                              </button>
                            )}

                            {record.status === 'pending' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(record, 'processing')}
                                className="min-h-[40px] px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-300 text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <>
                                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                    <span>Processing</span>
                                  </>
                                )}
                              </button>
                            )}

                            {record.status !== 'rejected' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openReviewDrawer(record, 'reject')}
                                className="min-h-[40px] px-3 py-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/25 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Reject</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
