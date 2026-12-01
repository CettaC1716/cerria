import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  Clock,
  Coins,
  Copy,
  Check,
  Delete,
  Eye,
  EyeOff,
  History,
  Lock,
  Send,
  Wallet,
  X,
} from 'lucide-react';
import { HanaSvgPortrait } from './HanaSvgPortrait';
import { soundEngine } from '../game/audio';
import {
  BALANCE_PEEK_DURATION_MS,
  buildOrderedWalletBalances,
  MASKED_BALANCE_TEXT,
  type WalletCurrencyId,
} from '../lib/phoneHomeCityNews';
import {
  canConfirmPendingTx,
  formatPendingTxCountdown,
  formatPendingTxSummary,
  getPendingTxRemainingSeconds,
  type PendingWalletTxItem,
} from '../lib/pendingWalletTxQueue';
import {
  clearWalletPinUnlockSession,
  DEFAULT_WALLET_PIN_SESSION_DURATION,
  hasWalletPinConfigured,
  isValidWalletPinFormat,
  isWalletPinSessionUnlocked,
  saveWalletPin,
  saveWalletPinUnlockSession,
  verifyWalletPin,
  WALLET_PIN_MAX_LENGTH,
  WALLET_PIN_MIN_LENGTH,
  WALLET_PIN_SESSION_DURATION_OPTIONS,
  type WalletPinSessionDurationId,
} from '../lib/walletPinLock';
import { InGameWalletConfirmModal } from './InGameWalletConfirmModal';

export interface WalletHistoryTxItem {
  id: string;
  action_type: string;
  item_id?: string | null;
  reasoning_summary?: string | null;
  created_at: string;
  near_tx_hash?: string | null;
  amountText: string;
  badgeCurrency: 'RESPITE' | 'NEAR' | 'CERBUCK' | 'CERCOIN';
  actionLabel: string;
}

export interface PersonalWalletPanelProps {
  embeddedInPhone: boolean;
  onClose?: () => void;
  isUnlocked: boolean;
  onUnlock: () => void;
  onLock: () => void;
  activeTab: 'wallet' | 'exchange' | 'history';
  onSelectTab: (tab: 'wallet' | 'exchange' | 'history') => void;
  connectedGoogleEmail: string;
  walletId: string;
  playerUid: string;
  walletConnected: boolean;
  isReadOnlyWallet: boolean;
  hideBalancesDefault?: boolean;
  respiteBalance: number;
  nearBalance: number;
  cerbuckBalance: number;
  cercoinBalance: number;
  onLogOut: () => void;
  onOpenWalletSelector: () => void;
  respiteTransferRecipient: string;
  onChangeRespiteTransferRecipient: (value: string) => void;
  respiteTransferAmount: string;
  onChangeRespiteTransferAmount: (value: string) => void;
  respiteTransferStatus: {
    type: 'success' | 'error';
    text: string;
    txHash?: string;
  } | null;
  onSendRespite: () => Promise<void>;
  historyFilter: 'ALL' | 'RESPITE' | 'NEAR' | 'CERBUCK' | 'CERCOIN';
  onChangeHistoryFilter: (filter: 'ALL' | 'RESPITE' | 'NEAR' | 'CERBUCK' | 'CERCOIN') => void;
  historyItems: readonly WalletHistoryTxItem[];
  isLoadingHistory: boolean;
  onRefreshHistory: () => void;
  pendingTxs: readonly PendingWalletTxItem[];
  nowMs: number;
  onConfirmPendingTx: (txId: string) => void;
  onRejectPendingTx: (txId: string) => void;
  /** Exchange & Swap integration moved 100% from Hana chat modal into Smartphone Wallet */
  cerbuckCostFor10Cercoin?: number;
  onExchangeCerbuckToCercoin?: (customCerbuckSpent?: number, customCercoinGranted?: number) => void;
  onSwapNearAndRespite?: (
    direction: 'near_to_respite' | 'respite_to_near',
    amountIn: number,
  ) => Promise<{
    ok: boolean;
    txHash?: string;
    error?: string;
    amountOut: number;
  }>;
  hanaWelcomeNearClaimed?: boolean;
  onClaimHanaWelcomeNear?: () => Promise<{
    ok: boolean;
    txHash?: string;
    error?: string;
  }>;
  showSwapGuide?: boolean;
  onDismissSwapGuide?: () => void;
}

const CURRENCY_ROLE_SUBTITLE: Record<WalletCurrencyId, string> = {
  RESPITE: 'Scooters & Villas',
  NEAR: 'Gas & Swap',
  CERBUCK: 'Exchange -> Coins',
  CERCOIN: 'Apt & Outfits',
};

const NEAR_TO_RESPITE_RATE = 100;

const CURRENCY_BADGE_STYLE: Record<
  WalletCurrencyId,
  { gradient: string; glyph: React.ReactNode }
> = {
  RESPITE: {
    gradient: 'from-violet-400 to-purple-600',
    glyph: <span className="font-bold text-[11px]">RS</span>,
  },
  NEAR: {
    gradient: 'from-emerald-400 to-teal-600',
    glyph: <span className="font-bold text-xs">N</span>,
  },
  CERBUCK: {
    gradient: 'from-amber-400 to-orange-500',
    glyph: <Coins className="w-4 h-4 stroke-[2.2]" aria-hidden="true" />,
  },
  CERCOIN: {
    gradient: 'from-sky-400 to-blue-600',
    glyph: <span className="font-bold text-[11px]">CY</span>,
  },
};

export const PersonalWalletPanel: React.FC<PersonalWalletPanelProps> = ({
  embeddedInPhone,
  onClose,
  isUnlocked,
  onUnlock,
  onLock,
  activeTab,
  onSelectTab,
  connectedGoogleEmail,
  walletId,
  playerUid,
  walletConnected,
  isReadOnlyWallet,
  hideBalancesDefault = true,
  respiteBalance,
  nearBalance,
  cerbuckBalance,
  cercoinBalance,
  onLogOut: _onLogOut,
  onOpenWalletSelector,
  respiteTransferRecipient,
  onChangeRespiteTransferRecipient,
  respiteTransferAmount,
  onChangeRespiteTransferAmount,
  respiteTransferStatus,
  onSendRespite,
  historyFilter,
  onChangeHistoryFilter,
  historyItems,
  isLoadingHistory,
  onRefreshHistory,
  pendingTxs,
  nowMs,
  onConfirmPendingTx,
  onRejectPendingTx,
  cerbuckCostFor10Cercoin = 100,
  onExchangeCerbuckToCercoin,
  onSwapNearAndRespite,
  hanaWelcomeNearClaimed: _hanaWelcomeNearClaimed = false,
  onClaimHanaWelcomeNear: _onClaimHanaWelcomeNear,
  showSwapGuide = false,
  onDismissSwapGuide,
}) => {
  const [hasPin, setHasPin] = useState<boolean>(() => hasWalletPinConfigured(walletId));
  const [pinStep, setPinStep] = useState<'enter' | 'create' | 'confirm'>(() =>
    hasWalletPinConfigured(walletId) ? 'enter' : 'create',
  );
  const [pinDraft, setPinDraft] = useState<string>('');
  const [firstPinDraft, setFirstPinDraft] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifyingPin, setIsVerifyingPin] = useState<boolean>(false);
  const [keepSessionUnlocked, setKeepSessionUnlocked] = useState<boolean>(true);
  const [sessionDurationId, setSessionDurationId] = useState<WalletPinSessionDurationId>(
    DEFAULT_WALLET_PIN_SESSION_DURATION,
  );

  const [isBalanceVisible, setIsBalanceVisible] = useState<boolean>(() => !hideBalancesDefault);
  const [copiedAddress, setCopiedAddress] = useState<boolean>(false);
  const [activeReviewTxId, setActiveReviewTxId] = useState<string | null>(null);
  const [isSendDrawerOpen, setIsSendDrawerOpen] = useState<boolean>(false);

  // Smartphone Wallet Exchange & Swap state
  const [exchangeMode, setExchangeMode] = useState<'near_respite' | 'cerbuck_cercoin'>(
    'near_respite',
  );
  const [swapDirection, setSwapDirection] = useState<'near_to_respite' | 'respite_to_near'>(
    'near_to_respite',
  );
  const [swapAmountStr, setSwapAmountStr] = useState<string>('0.30');
  const [isSwappingNear, setIsSwappingNear] = useState<boolean>(false);
  const [cercoinPackets, setCercoinPackets] = useState<number>(1);
  const [swapGuideDismissed, setSwapGuideDismissed] = useState<boolean>(false);
  const [exchangeFeedback, setExchangeFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    txHash?: string;
  } | null>(null);

  useEffect(() => {
    if (showSwapGuide) {
      setExchangeMode('near_respite');
      setSwapDirection('near_to_respite');
      setSwapGuideDismissed(false);
    }
  }, [showSwapGuide]);

  const shouldShowHanaSwapGuide =
    !swapGuideDismissed &&
    (showSwapGuide || (activeTab === 'exchange' && nearBalance >= 0.15 && respiteBalance === 0));

  const peekTimerRef = useRef<number | null>(null);
  const prevPendingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setIsBalanceVisible(!hideBalancesDefault);
    if (peekTimerRef.current !== null) {
      window.clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
  }, [hideBalancesDefault]);

  // The PIN belongs to a wallet, not to this device: whenever the active
  // wallet changes, re-derive PIN status so a new wallet never inherits the
  // previous wallet's PIN lock and always starts at the create step.
  useEffect(() => {
    const configured = hasWalletPinConfigured(walletId);
    setHasPin(configured);
    if (!isUnlocked) {
      if (configured && isWalletPinSessionUnlocked(walletId)) {
        onUnlock();
        return;
      }
      setPinStep(configured ? 'enter' : 'create');
      setPinDraft('');
      setFirstPinDraft('');
      setPinError(null);
    }
  }, [walletId]);

  // Re-sync PIN status whenever Wallet locks
  useEffect(() => {
    if (!isUnlocked) {
      const configured = hasWalletPinConfigured(walletId);
      setHasPin(configured);
      setPinStep(configured ? 'enter' : 'create');
      setPinDraft('');
      setFirstPinDraft('');
      setPinError(null);
      setIsBalanceVisible(!hideBalancesDefault);
      setActiveReviewTxId(null);
      if (peekTimerRef.current !== null) {
        window.clearTimeout(peekTimerRef.current);
        peekTimerRef.current = null;
      }
    }
  }, [isUnlocked, hideBalancesDefault, walletId]);

  // Cleanup peek timer on unmount
  useEffect(() => {
    return () => {
      if (peekTimerRef.current !== null) {
        window.clearTimeout(peekTimerRef.current);
      }
    };
  }, []);

  // Auto-open in-phone confirmation modal if a new pending tx arrives while Wallet is unlocked
  useEffect(() => {
    const currentIds = new Set(pendingTxs.map((tx) => tx.id));
    if (isUnlocked && pendingTxs.length > 0) {
      const newlyArrived = pendingTxs.find((tx) => !prevPendingIdsRef.current.has(tx.id));
      if (newlyArrived && !activeReviewTxId) {
        setActiveReviewTxId(newlyArrived.id);
      }
    }
    if (activeReviewTxId && !currentIds.has(activeReviewTxId)) {
      setActiveReviewTxId(null);
    }
    prevPendingIdsRef.current = currentIds;
  }, [isUnlocked, pendingTxs, activeReviewTxId]);

  const activePendingCount = useMemo(
    () => pendingTxs.filter((tx) => canConfirmPendingTx(tx, nowMs)).length,
    [pendingTxs, nowMs],
  );

  const reviewedTx = useMemo(
    () => pendingTxs.find((tx) => tx.id === activeReviewTxId) ?? null,
    [pendingTxs, activeReviewTxId],
  );

  const orderedBalances = useMemo(
    () =>
      buildOrderedWalletBalances({
        respiteBalance,
        nearBalance,
        cerbuckBalance,
        cercoinBalance,
        includeCercoin: true,
      }),
    [respiteBalance, nearBalance, cerbuckBalance, cercoinBalance],
  );

  const toggleBalancePeek = () => {
    soundEngine.playUiClick();
    if (peekTimerRef.current !== null) {
      window.clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
    if (isBalanceVisible) {
      setIsBalanceVisible(false);
      return;
    }
    setIsBalanceVisible(true);
    if (hideBalancesDefault) {
      peekTimerRef.current = window.setTimeout(() => {
        setIsBalanceVisible(false);
        peekTimerRef.current = null;
      }, BALANCE_PEEK_DURATION_MS);
    }
  };

  const appendPinDigit = (digit: string) => {
    if (isVerifyingPin) return;
    setPinError(null);
    setPinDraft((prev) => (prev.length < WALLET_PIN_MAX_LENGTH ? `${prev}${digit}` : prev));
  };

  const backspacePin = () => {
    if (isVerifyingPin) return;
    setPinError(null);
    setPinDraft((prev) => prev.slice(0, -1));
  };

  const submitPinStep = async () => {
    if (isVerifyingPin) return;
    if (!isValidWalletPinFormat(pinDraft)) {
      setPinError(`Enter ${WALLET_PIN_MIN_LENGTH} to ${WALLET_PIN_MAX_LENGTH} digits.`);
      return;
    }

    if (pinStep === 'create') {
      setFirstPinDraft(pinDraft);
      setPinDraft('');
      setPinError(null);
      setPinStep('confirm');
      return;
    }

    if (pinStep === 'confirm') {
      if (pinDraft !== firstPinDraft) {
        setPinError("PINs didn't match. Try again.");
        setPinDraft('');
        setFirstPinDraft('');
        setPinStep('create');
        return;
      }
      setIsVerifyingPin(true);
      try {
        await saveWalletPin(pinDraft, walletId);
        if (keepSessionUnlocked) {
          saveWalletPinUnlockSession(walletId, sessionDurationId);
        } else {
          clearWalletPinUnlockSession(walletId);
        }
        setHasPin(true);
        setPinDraft('');
        setFirstPinDraft('');
        setPinError(null);
        soundEngine.playUiConfirm();
        onUnlock();
      } catch {
        setPinError('Could not save PIN on this device.');
      } finally {
        setIsVerifyingPin(false);
      }
      return;
    }

    setIsVerifyingPin(true);
    try {
      const ok = await verifyWalletPin(pinDraft, walletId);
      if (ok) {
        if (keepSessionUnlocked) {
          saveWalletPinUnlockSession(walletId, sessionDurationId);
        } else {
          clearWalletPinUnlockSession(walletId);
        }
        setPinDraft('');
        setPinError(null);
        soundEngine.playUiConfirm();
        onUnlock();
      } else {
        setPinError('Wrong PIN. Try again.');
        setPinDraft('');
      }
    } finally {
      setIsVerifyingPin(false);
    }
  };

  // Support physical keyboard entry on the PIN screen
  useEffect(() => {
    if (isUnlocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        appendPinDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        backspacePin();
      } else if (e.key === 'Enter' && pinDraft.length >= WALLET_PIN_MIN_LENGTH) {
        e.preventDefault();
        e.stopPropagation();
        void submitPinStep();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const filteredHistory = useMemo(
    () =>
      historyItems.filter((tx) =>
        historyFilter === 'ALL' ? true : tx.badgeCurrency === historyFilter,
      ),
    [historyItems, historyFilter],
  );

  const shellClass = embeddedInPhone
    ? 'relative w-full h-full flex-1 flex flex-col bg-transparent text-white overflow-hidden min-h-0'
    : 'relative flex-1 flex flex-col rounded-[28px] bg-gradient-to-b from-[#171d2c]/88 via-[#111622]/86 to-[#0c101a]/90 border border-white/22 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_24px_64px_rgba(0,0,0,0.58)] text-white overflow-hidden min-h-0';

  if (!isUnlocked) {
    const title =
      pinStep === 'create'
        ? 'Create Wallet PIN'
        : pinStep === 'confirm'
          ? 'Confirm Your PIN'
          : 'Enter Wallet PIN';
    const subtitle =
      pinStep === 'create'
        ? 'Choose 4 to 6 digits to keep your balances private on this device.'
        : pinStep === 'confirm'
          ? 'Enter the same PIN one more time.'
          : 'Unlock to view balances and review requests.';

    return (
      <div data-personal-wallet-modal={embeddedInPhone ? 'true' : undefined} className={shellClass}>
        <div
          className={`flex items-center justify-between gap-2 border-b border-white/12 shrink-0 ${
            embeddedInPhone ? 'px-4 py-3' : 'px-5 py-3.5'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-white/90">
            <Lock className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            <span>Wallet</span>
          </div>
          {!embeddedInPhone && onClose && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiCancel();
                onClose();
              }}
              aria-label="Close Wallet"
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          data-wallet-pin-screen="true"
          data-wallet-pin-mode={pinStep}
          className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-5 flex flex-col items-center justify-center gap-4"
        >
          <div className="text-center space-y-1.5 max-w-[260px]">
            <div className="w-11 h-11 mx-auto rounded-2xl bg-white/10 border border-white/18 flex items-center justify-center shadow-inner">
              <Lock className="w-5 h-5 text-amber-300" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-white">{title}</h2>
            <p className="text-[11px] text-white/65 leading-relaxed">{subtitle}</p>
            {activePendingCount > 0 && hasPin && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/18 border border-amber-300/35 text-[10.5px] font-semibold text-amber-200 mt-1">
                <span>
                  {activePendingCount}{' '}
                  {activePendingCount === 1 ? 'request waiting' : 'requests waiting'}
                </span>
              </div>
            )}
          </div>

          {/* PIN dot indicators (4-6 digits) */}
          <div
            aria-label={`${pinDraft.length} digits entered`}
            className="flex items-center justify-center gap-2.5 h-7"
          >
            {Array.from({ length: WALLET_PIN_MAX_LENGTH }).map((_, idx) => {
              const filled = idx < pinDraft.length;
              const isOptionalSlot = idx >= WALLET_PIN_MIN_LENGTH;
              return (
                <span
                  key={idx}
                  className={`w-3 h-3 rounded-full transition-all border ${
                    filled
                      ? 'bg-amber-300 border-amber-200 scale-110 shadow-[0_0_10px_rgba(252,211,77,0.45)]'
                      : isOptionalSlot
                        ? 'bg-white/[0.04] border-white/15'
                        : 'bg-white/10 border-white/30'
                  }`}
                />
              );
            })}
          </div>

          {pinError && (
            <div
              role="alert"
              className="px-3 py-1.5 rounded-xl bg-rose-500/18 border border-rose-400/35 text-[11px] font-medium text-rose-200 text-center"
            >
              {pinError}
            </div>
          )}

          {/* Glass numeric keypad */}
          <div className="grid grid-cols-3 gap-2 w-full max-w-[236px]">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                data-wallet-pin-digit={digit}
                disabled={isVerifyingPin}
                onClick={() => {
                  soundEngine.playSoftTap();
                  appendPinDigit(digit);
                }}
                className="h-11 rounded-2xl bg-white/[0.08] hover:bg-white/[0.16] active:scale-95 border border-white/15 text-base font-semibold font-mono text-white transition-all cursor-pointer disabled:opacity-50"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              disabled={isVerifyingPin || pinDraft.length === 0}
              onClick={() => {
                soundEngine.playSoftTap();
                setPinDraft('');
                setPinError(null);
              }}
              className="h-11 rounded-2xl bg-white/[0.05] hover:bg-white/[0.12] active:scale-95 border border-white/12 text-[11px] font-semibold text-white/70 hover:text-white transition-all cursor-pointer disabled:opacity-35"
            >
              Clear
            </button>
            <button
              type="button"
              data-wallet-pin-digit="0"
              disabled={isVerifyingPin}
              onClick={() => {
                soundEngine.playSoftTap();
                appendPinDigit('0');
              }}
              className="h-11 rounded-2xl bg-white/[0.08] hover:bg-white/[0.16] active:scale-95 border border-white/15 text-base font-semibold font-mono text-white transition-all cursor-pointer disabled:opacity-50"
            >
              0
            </button>
            <button
              type="button"
              disabled={isVerifyingPin || pinDraft.length === 0}
              onClick={() => {
                soundEngine.playSoftTap();
                backspacePin();
              }}
              aria-label="Delete digit"
              className="h-11 rounded-2xl bg-white/[0.05] hover:bg-white/[0.12] active:scale-95 border border-white/12 text-white/75 hover:text-white flex items-center justify-center transition-all cursor-pointer disabled:opacity-35"
            >
              <Delete className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Meteor-style "Keep me logged in for [1 day ▾]" session selector */}
          {pinStep !== 'create' && (
            <div className="flex items-center justify-center gap-2 text-[11px] text-white/80 select-none">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepSessionUnlocked}
                  onChange={(e) => {
                    soundEngine.playSoftTap();
                    setKeepSessionUnlocked(e.target.checked);
                  }}
                  className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
                />
                <span>Keep me logged in for</span>
              </label>
              <select
                value={sessionDurationId}
                disabled={!keepSessionUnlocked}
                onChange={(e) => {
                  soundEngine.playSoftTap();
                  setSessionDurationId(e.target.value as WalletPinSessionDurationId);
                }}
                aria-label="PIN unlock session duration"
                className="px-2 py-1 rounded-lg bg-white/10 border border-white/18 text-[11px] font-semibold text-white outline-none cursor-pointer disabled:opacity-40"
              >
                {WALLET_PIN_SESSION_DURATION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-[#171d2c] text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            data-wallet-pin-submit="true"
            disabled={isVerifyingPin || pinDraft.length < WALLET_PIN_MIN_LENGTH}
            onClick={() => {
              soundEngine.playUiClick();
              void submitPinStep();
            }}
            className="w-full max-w-[236px] py-2.5 px-4 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:bg-white/10 disabled:text-white/35 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {isVerifyingPin
              ? 'Checking...'
              : pinStep === 'create'
                ? 'Continue'
                : pinStep === 'confirm'
                  ? 'Save PIN'
                  : 'Unlock Wallet'}
          </button>

          <p className="text-[10px] text-white/45 text-center max-w-[240px] leading-relaxed">
            {keepSessionUnlocked
              ? 'Stays unlocked for your selected duration across Wallet and Store checkouts.'
              : 'Privacy screen lock stored only on this device. Locks again when you close the phone.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div data-personal-wallet-modal={embeddedInPhone ? 'true' : undefined} className={shellClass}>
      {/* Top tab bar */}
      <div
        className={`flex items-center justify-between gap-2 bg-transparent border-b border-white/12 shrink-0 ${
          embeddedInPhone ? 'px-3.5 py-2.5' : 'px-5 py-3.5'
        }`}
      >
        <div
          role="tablist"
          aria-label="Wallet Sections"
          className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white/[0.07] border border-white/14"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'wallet'}
            data-wallet-tab="wallet"
            onClick={() => {
              soundEngine.playUiClick();
              onSelectTab('wallet');
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'wallet'
                ? 'bg-white/20 text-white shadow-xs'
                : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5 stroke-[2.2]" aria-hidden="true" />
            <span>Wallet</span>
            {activePendingCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {activePendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'exchange'}
            data-wallet-tab="exchange"
            onClick={() => {
              soundEngine.playUiClick();
              setExchangeFeedback(null);
              onSelectTab('exchange');
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'exchange'
                ? 'bg-emerald-500/30 text-emerald-100 border border-emerald-400/35 shadow-xs'
                : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5 stroke-[2.2]" aria-hidden="true" />
            <span>Exchange</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            data-wallet-tab="history"
            onClick={() => {
              soundEngine.playUiClick();
              onSelectTab('history');
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white/20 text-white shadow-xs'
                : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <History className="w-3.5 h-3.5 stroke-[2.2]" aria-hidden="true" />
            <span>History</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.playUiClick();
            clearWalletPinUnlockSession(walletId);
            onLock();
          }}
          aria-label="Lock Wallet"
          title="Lock Wallet"
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-white/75 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        {!embeddedInPhone && onClose && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiCancel();
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-white/80 hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Close Wallet"
          >
            <X className="w-4 h-4 stroke-[2.2]" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Main scrollable content */}
      <div
        className={`flex-1 overflow-y-auto no-scrollbar space-y-3 min-h-0 ${
          embeddedInPhone ? 'p-3.5' : 'p-4 sm:p-5'
        }`}
      >
        {activeTab === 'wallet' ? (
          <>
            {/* PENDING REQUESTS */}
            {pendingTxs.length > 0 && (
              <div data-wallet-pending-section="true" className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                    Waiting for Confirmation
                  </span>
                  <span className="text-[10.5px] font-semibold text-white/60">
                    {activePendingCount} active
                  </span>
                </div>

                {pendingTxs.map((tx) => {
                  const summary = formatPendingTxSummary(tx.request);
                  const expired = !canConfirmPendingTx(tx, nowMs);
                  const remainingSec = getPendingTxRemainingSeconds(tx, nowMs);
                  return (
                    <div
                      key={tx.id}
                      data-wallet-pending-tx-card={tx.id}
                      className={`rounded-2xl p-3 border space-y-2 ${
                        expired
                          ? 'bg-rose-500/10 border-rose-400/30'
                          : 'bg-amber-500/12 border-amber-300/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {summary.actionLabel}
                          </div>
                          <div className="text-[10.5px] text-white/65 truncate mt-0.5">
                            To: <span className="font-mono">{summary.recipientLabel}</span>
                          </div>
                        </div>
                        {summary.amountLabel && (
                          <span className="px-2 py-0.5 rounded-full bg-white/12 border border-white/15 text-[10.5px] font-mono font-semibold text-emerald-300 shrink-0">
                            {summary.amountLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                        <span
                          className={`inline-flex items-center gap-1 text-[10.5px] font-medium ${
                            expired ? 'text-rose-200' : 'text-amber-200'
                          }`}
                        >
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {expired
                            ? 'Expired'
                            : `Expires in ${formatPendingTxCountdown(remainingSec)}`}
                        </span>

                        {expired ? (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              onRejectPendingTx(tx.id);
                            }}
                            className="px-3 py-1 rounded-full bg-white/12 hover:bg-white/20 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            Dismiss
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-wallet-review-tx-btn={tx.id}
                            onClick={() => {
                              soundEngine.playUiClick();
                              setActiveReviewTxId(tx.id);
                            }}
                            className="px-3 py-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            Review
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* COMPACT WALLET HEADER CARD */}
            <div
              data-wallet-uid-and-username-card="true"
              className="rounded-2xl bg-gradient-to-br from-white/[0.10] to-white/[0.04] border border-white/14 px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    walletConnected && walletId
                      ? isReadOnlyWallet
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                      : 'bg-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <div
                    data-wallet-active-uid="true"
                    className="text-[11px] font-mono font-semibold text-white/95 truncate"
                  >
                    {walletConnected && walletId ? walletId : 'Not connected'}
                  </div>
                  <div className="text-[9.5px] text-white/55">
                    {walletConnected && walletId
                      ? isReadOnlyWallet
                        ? 'View Only Wallet'
                        : 'NEAR Testnet · Connected'
                      : 'Connect wallet to unlock on-chain swaps'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {walletConnected && walletId ? (
                  <>
                    <button
                      type="button"
                      data-copy-wallet-address-btn="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        const addr = walletId || playerUid;
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          void navigator.clipboard.writeText(addr);
                        }
                        setCopiedAddress(true);
                        window.setTimeout(() => setCopiedAddress(false), 1800);
                      }}
                      title="Copy wallet address"
                      className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white/90 border border-white/15 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      {copiedAddress ? (
                        <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      data-personal-wallet-switch-signer-btn="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onOpenWalletSelector();
                      }}
                      className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white/90 border border-white/15 font-semibold text-[10px] transition-colors cursor-pointer"
                    >
                      {isReadOnlyWallet ? 'Connect' : 'Manage'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-personal-wallet-open-selector-btn="true"
                    onClick={() => {
                      soundEngine.playUiClick();
                      onOpenWalletSelector();
                    }}
                    className="px-3 py-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[10.5px] transition-colors cursor-pointer"
                  >
                    Connect
                  </button>
                )}
              </div>
            </div>

            {/* 2x2 MODERN FINTECH BALANCE GRID */}
            <div data-wallet-balances-section="true" className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white/60">
                  Balances
                </span>
                <button
                  type="button"
                  data-wallet-balance-visibility-toggle="true"
                  onClick={toggleBalancePeek}
                  aria-label={isBalanceVisible ? 'Hide balances' : 'Show balances briefly'}
                  className="inline-flex items-center gap-1 h-6 px-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/12 text-[10.5px] font-medium text-white/80 hover:text-white transition-colors cursor-pointer"
                >
                  {isBalanceVisible ? (
                    <>
                      <EyeOff className="w-3 h-3" aria-hidden="true" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {orderedBalances.map((row) => {
                  const style = CURRENCY_BADGE_STYLE[row.id];
                  return (
                    <div
                      key={row.id}
                      data-wallet-balance-row={row.id}
                      className="rounded-2xl bg-white/[0.06] hover:bg-white/[0.09] border border-white/12 p-3 transition-colors flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div
                          className={`w-7 h-7 rounded-xl bg-gradient-to-br ${style.gradient} text-white shadow-sm flex items-center justify-center shrink-0`}
                        >
                          {row.id === 'RESPITE' ? (
                            <img
                              src="/assets/currency/respite_icon_sm.png"
                              alt="RESPITE"
                              className="w-4 h-4 object-contain"
                            />
                          ) : row.id === 'CERBUCK' ? (
                            <img
                              src="/assets/currency/cerbuck_icon_sm.png"
                              alt="CerBucks"
                              className="w-4 h-4 object-contain"
                            />
                          ) : row.id === 'CERCOIN' ? (
                            <img
                              src="/assets/currency/cercoin_icon_sm.png"
                              alt="CerCoins"
                              className="w-4 h-4 object-contain"
                            />
                          ) : (
                            style.glyph
                          )}
                        </div>
                        <span className="text-[10.5px] font-semibold text-white/75 truncate">
                          {row.label}
                        </span>
                      </div>
                      <div>
                        <div
                          data-wallet-balance-amount={row.id}
                          className="text-base font-bold font-mono tabular-nums text-white leading-tight truncate"
                        >
                          {isBalanceVisible ? row.formattedAmount : MASKED_BALANCE_TEXT}
                        </div>
                        <div className="text-[9.5px] text-white/50 truncate mt-0.5">
                          {CURRENCY_ROLE_SUBTITLE[row.id]}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3 FINTECH QUICK ACTION BUTTONS */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiTabSwitch(1);
                  onSelectTab('exchange');
                }}
                className="py-2.5 px-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex flex-col items-center justify-center gap-1 shadow-sm transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
                <span>Swap</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  setIsSendDrawerOpen((prev) => !prev);
                }}
                className={`py-2.5 px-2 rounded-2xl border font-semibold text-xs flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isSendDrawerOpen
                    ? 'bg-violet-500 text-white border-violet-300/60'
                    : 'bg-white/[0.08] hover:bg-white/[0.15] text-white border-white/14'
                }`}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Send</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiTabSwitch(1);
                  onSelectTab('history');
                }}
                className="py-2.5 px-2 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-white border border-white/14 font-semibold text-xs flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <History className="w-4 h-4" aria-hidden="true" />
                <span>History</span>
              </button>
            </div>

            {/* COLLAPSIBLE SEND RESPITE DRAWER */}
            {isSendDrawerOpen && (
              <div
                data-wallet-send-respite-card="true"
                className="rounded-2xl bg-white/[0.07] border border-violet-300/30 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Send className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
                    <span>Send RESPITE</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsSendDrawerOpen(false)}
                    className="text-white/55 hover:text-white cursor-pointer"
                    aria-label="Close Send"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <input
                  type="text"
                  value={respiteTransferRecipient}
                  onChange={(e) => onChangeRespiteTransferRecipient(e.target.value)}
                  placeholder="Recipient username or wallet"
                  className="w-full px-3 py-2 rounded-xl bg-white/[0.08] border border-white/15 text-white placeholder:text-white/40 font-mono text-xs focus:bg-white/[0.12] focus:outline-none focus:ring-2 focus:ring-violet-400/45"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    value={respiteTransferAmount}
                    onChange={(e) => onChangeRespiteTransferAmount(e.target.value)}
                    placeholder="Amount"
                    className="w-28 px-3 py-2 rounded-xl bg-white/[0.08] border border-white/15 text-white placeholder:text-white/40 font-mono tabular-nums font-semibold text-xs focus:bg-white/[0.12] focus:outline-none focus:ring-2 focus:ring-violet-400/45"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      void onSendRespite();
                    }}
                    className="flex-1 px-4 py-2 rounded-full bg-violet-500 hover:bg-violet-400 text-white font-semibold text-xs transition-colors cursor-pointer"
                  >
                    Send Now
                  </button>
                </div>
                {respiteTransferStatus && (
                  <div
                    className={`px-3 py-2 rounded-xl border text-xs font-medium ${
                      respiteTransferStatus.type === 'success'
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                    }`}
                  >
                    <div>{respiteTransferStatus.text}</div>
                    {respiteTransferStatus.txHash && (
                      <a
                        href={`https://testnet.nearblocks.io/txns/${respiteTransferStatus.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-sky-300 break-all"
                      >
                        View Receipt ↗
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        ) : activeTab === 'exchange' ? (
          <div data-wallet-exchange-panel="true" className="space-y-3">
            {/* HANA 2-STEP NEAR -> RESPITE SWAP GUIDE */}
            {shouldShowHanaSwapGuide && (
              <div
                data-wallet-hana-swap-guide="true"
                className="rounded-2xl bg-gradient-to-br from-emerald-500/20 via-sky-500/15 to-violet-500/15 border border-emerald-300/40 p-3 flex items-start gap-2.5"
              >
                <HanaSvgPortrait className="w-10 h-10 shrink-0 drop-shadow" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-emerald-200">
                      Hana&apos;s Quick Swap Guide
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setSwapGuideDismissed(true);
                        onDismissSwapGuide?.();
                      }}
                      className="text-[10px] font-semibold text-white/70 hover:text-white cursor-pointer"
                    >
                      Got it
                    </button>
                  </div>
                  <p className="text-[10.5px] text-white/90 leading-relaxed">
                    <strong>1.</strong> Pick how much <strong>NEAR</strong> to swap below (keep ~
                    <strong>0.05 NEAR</strong> for gas). <strong>2.</strong> Tap{' '}
                    <strong>Swap Now</strong> to get <strong>RESPITE</strong> for Electric Scooters
                    &amp; Spring Villas!
                  </p>
                </div>
              </div>
            )}

            {/* CLEAN 2-MODE SWAP SWITCHER (1 CARD AT A TIME) */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white/[0.08] border border-white/12">
              <button
                type="button"
                data-wallet-exchange-mode="near_respite"
                onClick={() => {
                  soundEngine.playUiTabSwitch(1);
                  setExchangeMode('near_respite');
                  setExchangeFeedback(null);
                }}
                className={`py-2 px-2 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  exchangeMode === 'near_respite'
                    ? 'bg-emerald-500 text-slate-950 shadow-xs'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                NEAR ↔ RESPITE
              </button>
              <button
                type="button"
                data-wallet-exchange-mode="cerbuck_cercoin"
                onClick={() => {
                  soundEngine.playUiTabSwitch(1);
                  setExchangeMode('cerbuck_cercoin');
                  setExchangeFeedback(null);
                }}
                className={`py-2 px-2 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  exchangeMode === 'cerbuck_cercoin'
                    ? 'bg-amber-400 text-slate-950 shadow-xs'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                CerBucks → CerCoins
              </button>
            </div>

            {exchangeFeedback && (
              <div
                className={`px-3 py-2.5 rounded-2xl border text-xs font-medium ${
                  exchangeFeedback.type === 'success'
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                }`}
              >
                <div>{exchangeFeedback.text}</div>
                {exchangeFeedback.txHash && (
                  <a
                    href={`https://testnet.nearblocks.io/txns/${exchangeFeedback.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-sky-300 text-[11px] break-all mt-1 inline-block"
                  >
                    View On-Chain Receipt ↗
                  </a>
                )}
              </div>
            )}

            {exchangeMode === 'near_respite' ? (
              /* MODERN UNISWAP-STYLE NEAR <-> RESPITE SWAP CARD */
              <div
                data-wallet-near-respite-swap-card="true"
                className="rounded-2xl bg-white/[0.06] border border-white/12 p-3.5 space-y-2.5"
              >
                {/* YOU PAY BOX */}
                <div className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-white/55 font-medium">You Pay</span>
                    <span className="text-white/65 font-mono">
                      Balance:{' '}
                      {swapDirection === 'near_to_respite'
                        ? `${nearBalance.toFixed(2)} NEAR`
                        : `${respiteBalance.toLocaleString()} RESPITE`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="number"
                      step={swapDirection === 'near_to_respite' ? '0.10' : '10'}
                      min={swapDirection === 'near_to_respite' ? 0.05 : 10}
                      value={swapAmountStr}
                      onChange={(e) => setSwapAmountStr(e.target.value)}
                      className="w-full bg-transparent text-white font-mono tabular-nums font-bold text-xl focus:outline-none"
                    />
                    <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/15 text-xs font-bold text-white shrink-0">
                      {swapDirection === 'near_to_respite' ? 'NEAR' : 'RESPITE'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {(swapDirection === 'near_to_respite'
                      ? ['0.30', '0.50', '1.00']
                      : ['30', '50', '100']
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          setSwapAmountStr(preset);
                        }}
                        className={`flex-1 py-1 rounded-lg text-[10px] font-mono font-semibold border cursor-pointer transition-colors ${
                          swapAmountStr === preset
                            ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                            : 'bg-white/[0.05] border-white/10 text-white/70 hover:text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    {swapDirection === 'near_to_respite' && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          const safeMax = Math.max(0.05, Math.floor((nearBalance - 0.05) * 100) / 100);
                          setSwapAmountStr(safeMax.toFixed(2));
                        }}
                        className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-white/[0.08] hover:bg-white/[0.16] border border-white/12 text-emerald-200 cursor-pointer transition-colors"
                      >
                        Safe Max
                      </button>
                    )}
                  </div>
                </div>

                {/* DIRECTION FLIP + LIVE RATE */}
                <div className="flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      if (swapDirection === 'near_to_respite') {
                        setSwapDirection('respite_to_near');
                        setSwapAmountStr('50');
                      } else {
                        setSwapDirection('near_to_respite');
                        setSwapAmountStr('0.30');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-[10px] font-semibold text-white/85 cursor-pointer transition-colors"
                  >
                    <ArrowDown className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                    <span>Flip</span>
                  </button>
                  <span className="text-[10.5px] font-mono text-white/65">
                    1 NEAR = {NEAR_TO_RESPITE_RATE} RESPITE
                  </span>
                </div>

                {/* YOU RECEIVE BOX */}
                <div className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-white/55 font-medium">You Receive</span>
                    <span className="text-white/65 font-mono">
                      Balance:{' '}
                      {swapDirection === 'near_to_respite'
                        ? `${respiteBalance.toLocaleString()} RESPITE`
                        : `${nearBalance.toFixed(2)} NEAR`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xl font-bold font-mono tabular-nums text-emerald-300 truncate">
                      {swapDirection === 'near_to_respite'
                        ? `+${Math.max(0, Math.round((Number(swapAmountStr) || 0) * NEAR_TO_RESPITE_RATE))}`
                        : `+${Math.max(0, (Number(swapAmountStr) || 0) / NEAR_TO_RESPITE_RATE).toFixed(2)}`}
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-violet-500/25 border border-violet-300/35 text-xs font-bold text-violet-100 shrink-0">
                      {swapDirection === 'near_to_respite' ? 'RESPITE' : 'NEAR'}
                    </span>
                  </div>
                </div>

                {swapDirection === 'near_to_respite' && (
                  <div className="text-[10px] text-white/55 px-1">
                    Keep at least <span className="text-emerald-300 font-mono">0.05 NEAR</span> for
                    network gas fees.
                  </div>
                )}

                <button
                  type="button"
                  data-wallet-swap-submit-btn="true"
                  disabled={isSwappingNear || !onSwapNearAndRespite}
                  onClick={async () => {
                    if (!onSwapNearAndRespite) return;
                    soundEngine.playUiClick();
                    const amt = Number(swapAmountStr);
                    if (!Number.isFinite(amt) || amt <= 0) {
                      setExchangeFeedback({
                        type: 'error',
                        text: 'Enter a valid swap amount.',
                      });
                      return;
                    }
                    setIsSwappingNear(true);
                    setExchangeFeedback(null);
                    try {
                      const res = await onSwapNearAndRespite(swapDirection, amt);
                      if (res.ok) {
                        setSwapGuideDismissed(true);
                        onDismissSwapGuide?.();
                        setExchangeFeedback({
                          type: 'success',
                          text:
                            swapDirection === 'near_to_respite'
                              ? `Swapped ${amt} NEAR for +${res.amountOut} RESPITE!`
                              : `Swapped ${amt} RESPITE for +${res.amountOut.toFixed(3)} NEAR.`,
                          txHash: res.txHash,
                        });
                      } else {
                        setExchangeFeedback({
                          type: 'error',
                          text: res.error || 'Swap could not be completed.',
                        });
                      }
                    } finally {
                      setIsSwappingNear(false);
                    }
                  }}
                  className="w-full py-2.5 px-4 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-bold text-xs shadow-sm transition-colors cursor-pointer"
                >
                  {isSwappingNear
                    ? 'Swapping on NEAR...'
                    : swapDirection === 'near_to_respite'
                      ? `Swap Now · Get +${Math.max(0, Math.round((Number(swapAmountStr) || 0) * NEAR_TO_RESPITE_RATE))} RESPITE`
                      : `Swap Now · Get +${Math.max(0, (Number(swapAmountStr) || 0) / NEAR_TO_RESPITE_RATE).toFixed(2)} NEAR`}
                </button>
              </div>
            ) : (
              /* MODERN CERBUCKS -> CERCOINS EXCHANGE CARD (AVAKIN LOOP) */
              <div
                data-wallet-cerbuck-cercoin-exchange-card="true"
                className="rounded-2xl bg-white/[0.06] border border-white/12 p-3.5 space-y-2.5"
              >
                <div className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-white/55 font-medium">You Exchange</span>
                    <span className="text-amber-200 font-mono">
                      Have: {cerbuckBalance.toLocaleString()} CerBucks
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xl font-bold font-mono tabular-nums text-white">
                      {(cercoinPackets * Math.max(1, cerbuckCostFor10Cercoin)).toLocaleString()}
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-300/35 text-xs font-bold text-amber-200">
                      CerBucks
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                    {[1, 2, 5, 10].map((pkt) => (
                      <button
                        key={pkt}
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          setCercoinPackets(pkt);
                        }}
                        className={`py-1 rounded-lg text-[10.5px] font-mono font-semibold border cursor-pointer transition-colors ${
                          cercoinPackets === pkt
                            ? 'bg-amber-400/25 border-amber-300/60 text-amber-100'
                            : 'bg-white/[0.05] border-white/10 text-white/70 hover:text-white'
                        }`}
                      >
                        +{pkt * 10}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between px-1 text-[10.5px] text-white/60">
                  <span className="inline-flex items-center gap-1">
                    <Coins className="w-3 h-3 text-amber-300" aria-hidden="true" />
                    Rate
                  </span>
                  <span className="font-mono text-amber-200">
                    {cerbuckCostFor10Cercoin} CerBucks = +10 CerCoins
                  </span>
                </div>

                <div className="rounded-xl bg-black/25 border border-white/10 p-3 flex items-center justify-between">
                  <div>
                    <div className="text-[10.5px] text-white/55">You Receive</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-sky-300">
                      +{(cercoinPackets * 10).toLocaleString()}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="px-2.5 py-1 rounded-full bg-sky-500/20 border border-sky-300/35 text-xs font-bold text-sky-200">
                      CerCoins
                    </span>
                    <div className="text-[10px] text-white/50 mt-1 font-mono">
                      Now: {cercoinBalance.toLocaleString()}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    !onExchangeCerbuckToCercoin ||
                    cerbuckBalance < cercoinPackets * Math.max(1, cerbuckCostFor10Cercoin)
                  }
                  onClick={() => {
                    if (!onExchangeCerbuckToCercoin) return;
                    soundEngine.playUiClick();
                    const cerbuckCost = cercoinPackets * Math.max(1, cerbuckCostFor10Cercoin);
                    const cercoinOut = cercoinPackets * 10;
                    onExchangeCerbuckToCercoin(cerbuckCost, cercoinOut);
                    setExchangeFeedback({
                      type: 'success',
                      text: `Exchanged ${cerbuckCost.toLocaleString()} CerBucks for +${cercoinOut} CerCoins!`,
                    });
                  }}
                  className="w-full py-2.5 px-4 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold text-xs shadow-sm transition-colors cursor-pointer"
                >
                  {cerbuckBalance < cercoinPackets * Math.max(1, cerbuckCostFor10Cercoin)
                    ? `Need ${(cercoinPackets * Math.max(1, cerbuckCostFor10Cercoin)).toLocaleString()} CerBucks`
                    : `Exchange Now · Get +${cercoinPackets * 10} CerCoins`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div data-wallet-history-panel="true" className="space-y-3">
            {/* HISTORY HEADER & FILTER PILLS (canonical order: RESPITE, NEAR, CERBUCK, CERCOIN) */}
            <div className="rounded-2xl bg-white/[0.06] border border-white/12 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-emerald-300">History</div>
                  <div className="text-xs font-medium text-white/80 truncate">
                    {walletId || playerUid || connectedGoogleEmail || 'Guest'}
                  </div>
                </div>
                <button
                  type="button"
                  data-wallet-refresh-history-btn="true"
                  onClick={() => {
                    soundEngine.playUiClick();
                    onRefreshHistory();
                  }}
                  className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/15 font-semibold text-[11px] transition-colors cursor-pointer shrink-0"
                >
                  {isLoadingHistory ? 'Loading...' : 'Refresh'}
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-white/10">
                {(['ALL', 'RESPITE', 'NEAR', 'CERBUCK', 'CERCOIN'] as const).map((filterKey) => (
                  <button
                    key={filterKey}
                    type="button"
                    data-wallet-history-filter={filterKey.toLowerCase()}
                    onClick={() => {
                      soundEngine.playUiClick();
                      onChangeHistoryFilter(filterKey);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                      historyFilter === filterKey
                        ? 'bg-white text-slate-950'
                        : 'bg-white/[0.08] hover:bg-white/[0.16] text-white/75 border border-white/12'
                    }`}
                  >
                    {filterKey === 'CERBUCK'
                      ? 'CerBucks'
                      : filterKey === 'CERCOIN'
                        ? 'CerCoins'
                        : filterKey}
                  </button>
                ))}
              </div>
            </div>

            {isLoadingHistory && filteredHistory.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white/[0.06] border border-white/12 text-center text-xs font-medium text-white/65">
                Loading history...
              </div>
            ) : filteredHistory.length === 0 ? (
              <div
                data-wallet-history-empty="true"
                className="p-6 rounded-2xl bg-white/[0.06] border border-white/12 text-center space-y-1"
              >
                <div className="text-xs font-semibold text-white">No activity yet</div>
                <div className="text-[11px] text-white/55">
                  Exchanges, shop purchases, and transfers will appear here.
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredHistory.map((tx) => {
                  const badgeTone =
                    tx.badgeCurrency === 'RESPITE'
                      ? 'bg-violet-500/20 text-violet-200 border-violet-300/30'
                      : tx.badgeCurrency === 'NEAR'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-300/30'
                        : tx.badgeCurrency === 'CERBUCK'
                          ? 'bg-amber-500/20 text-amber-200 border-amber-300/30'
                          : 'bg-sky-500/20 text-sky-200 border-sky-300/30';
                  const formattedDate = (() => {
                    try {
                      const d = new Date(tx.created_at);
                      return Number.isNaN(d.getTime())
                        ? tx.created_at
                        : d.toLocaleString([], {
                            month: 'short',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          });
                    } catch {
                      return tx.created_at;
                    }
                  })();
                  return (
                    <div
                      key={tx.id}
                      data-wallet-tx-item="true"
                      className="p-3 rounded-2xl bg-white/[0.06] border border-white/12 text-white space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/14 text-white/85 text-[10px] font-semibold">
                              {tx.actionLabel}
                            </span>
                            <span className="text-[10.5px] text-white/50">{formattedDate}</span>
                          </div>
                          <div className="text-xs font-medium text-white/90 break-words">
                            {tx.reasoning_summary || tx.item_id || tx.actionLabel}
                          </div>
                        </div>
                        <div
                          className={`px-2.5 py-1 rounded-full border ${badgeTone} font-mono tabular-nums font-semibold text-[11px] shrink-0`}
                        >
                          {tx.amountText}
                        </div>
                      </div>
                      {tx.near_tx_hash && (
                        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[10.5px] font-mono">
                          <span className="text-white/45 truncate">
                            Receipt: {tx.near_tx_hash}
                          </span>
                          <a
                            href={`https://testnet.nearblocks.io/txns/${tx.near_tx_hash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-sans font-semibold text-sky-300 hover:text-sky-200 hover:underline shrink-0"
                          >
                            View Receipt ↗
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* IN-PHONE CONFIRM / REJECT MODAL */}
      <InGameWalletConfirmModal
        pendingTx={reviewedTx}
        nowMs={nowMs}
        onConfirm={(txId) => {
          onConfirmPendingTx(txId);
          setActiveReviewTxId(null);
        }}
        onReject={(txId) => {
          onRejectPendingTx(txId);
          setActiveReviewTxId(null);
        }}
        onClose={() => setActiveReviewTxId(null)}
      />
    </div>
  );
};
