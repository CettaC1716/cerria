import React, { useState } from 'react';
import { ArrowLeftRight, Check, Gift, ShoppingBag, Sparkles, Wallet } from 'lucide-react';
import { soundEngine } from '../game/audio';

export interface HanaTesterPassCardProps {
  walletConnected: boolean;
  claimed: boolean;
  onConnectWallet?: () => void;
  onClaim?: () => Promise<{
    ok: boolean;
    txHash: string;
    explorerUrl: string;
    amountNear: number;
    error?: string;
  }>;
  onAfterClaimSuccess?: (result: { txHash: string; explorerUrl: string; amountNear: number }) => void;
  onOpenCatalog?: () => void;
  onOpenSwapGuide?: () => void;
  onOpenWallet?: () => void;
}

/**
 * Bespoke SVG-styled Welcome Pass Gift Card displayed right below Hana's greeting
 * bubble for new players (`Thank you for testing Cerria`). Claims 100% gasless via
 * the server relayer with zero wallet confirmation popups.
 */
export const HanaTesterPassCard: React.FC<HanaTesterPassCardProps> = ({
  walletConnected,
  claimed,
  onConnectWallet,
  onClaim,
  onAfterClaimSuccess,
  onOpenCatalog,
  onOpenSwapGuide,
  onOpenWallet,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string>('');

  const handleClaimClick = async () => {
    if (!onClaim || busy || claimed) return;
    soundEngine.playUiClick();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await onClaim();
      if (res.ok) {
        soundEngine.playUiConfirm();
        if (res.explorerUrl) setReceiptUrl(res.explorerUrl);
        onAfterClaimSuccess?.({
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          amountNear: res.amountNear,
        });
      } else {
        setErrorMsg(res.error || 'Could not claim your Welcome Pass right now.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-hana-tester-pass-card="true" className="w-full max-w-[360px] space-y-2">
      {/* SVG Boarding/Gift Pass Visual Shell */}
      <div className="relative rounded-[20px] overflow-hidden shadow-[0_14px_34px_rgba(15,23,42,0.38)] border border-amber-200/45 bg-gradient-to-br from-[#1b2238] via-[#28204a] to-[#3a1f47] text-white">
        {/* Decorative SVG Ticket Backdrop & Side Notches */}
        <svg
          viewBox="0 0 360 156"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="absolute inset-0 w-full h-full pointer-events-none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="passShimmer" x1="0" y1="0" x2="360" y2="156" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fde68a" stopOpacity="0.24" />
              <stop offset="48%" stopColor="#f472b6" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.22" />
            </linearGradient>
          </defs>
          <rect width="360" height="156" fill="url(#passShimmer)" />
          {/* Decorative ticket perforation dashed line */}
          <line
            x1="14"
            y1="96"
            x2="346"
            y2="96"
            stroke="#ffffff"
            strokeOpacity="0.22"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          {/* Left & Right Ticket Notches */}
          <circle cx="0" cy="96" r="9" fill="#0f1523" fillOpacity="0.72" />
          <circle cx="360" cy="96" r="9" fill="#0f1523" fillOpacity="0.72" />
          {/* Subtle holographic emblem circles */}
          <circle cx="318" cy="34" r="40" stroke="#fde68a" strokeOpacity="0.18" strokeWidth="1.2" />
          <circle cx="318" cy="34" r="24" stroke="#f9a8d4" strokeOpacity="0.2" strokeWidth="1" />
        </svg>

        {/* Pass Top Header & Title */}
        <div className="relative px-4 pt-3.5 pb-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-300/20 border border-amber-200/40 text-[9.5px] font-bold uppercase tracking-[0.14em] text-amber-200">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              Cerria Tester Pass
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-white/75">
              <Gift className="w-3 h-3 text-rose-300" aria-hidden="true" />
              From Hana
            </span>
          </div>

          <div className="pt-0.5">
            <div className="text-[15px] font-extrabold tracking-tight text-white leading-snug">
              Thank you for testing Cerria
            </div>
            <div className="text-[10.5px] text-white/75">
              Gasless welcome gift · Sent straight to your Wallet
            </div>
          </div>
        </div>

        {/* Pass Bottom Stub: Reward Pills + CTA */}
        <div className="relative px-4 pt-2.5 pb-3.5 space-y-2.5">
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-xl bg-black/25 border border-emerald-300/30 px-2 py-1.5 text-center">
              <div className="text-[12px] font-extrabold font-mono text-emerald-300">+1.50</div>
              <div className="text-[9px] font-semibold text-white/75 uppercase tracking-wide">
                NEAR
              </div>
            </div>
            <div className="rounded-xl bg-black/25 border border-sky-300/30 px-2 py-1.5 text-center">
              <div className="text-[12px] font-extrabold font-mono text-sky-300">+350</div>
              <div className="text-[9px] font-semibold text-white/75 uppercase tracking-wide">
                CerCoins
              </div>
            </div>
            <div className="rounded-xl bg-black/25 border border-amber-300/30 px-2 py-1.5 text-center">
              <div className="text-[12px] font-extrabold font-mono text-amber-300">+1,000</div>
              <div className="text-[9px] font-semibold text-white/75 uppercase tracking-wide">
                CerBucks
              </div>
            </div>
          </div>

          {!walletConnected ? (
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                onConnectWallet?.();
              }}
              className="w-full py-2 px-3 rounded-full bg-white hover:bg-amber-50 text-slate-950 font-bold text-xs shadow-sm transition-colors cursor-pointer"
            >
              Sign in to Claim Welcome Pass
            </button>
          ) : claimed ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-emerald-400/20 border border-emerald-300/45 text-emerald-200 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 stroke-[2.6]" aria-hidden="true" />
                  Sent to Your Wallet
                </span>
                {receiptUrl && (
                  <a
                    href={receiptUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-sky-200 text-[10px] font-semibold"
                  >
                    Receipt ↗
                  </a>
                )}
              </div>

              {(onOpenCatalog || onOpenSwapGuide || onOpenWallet) && (
                <div className="flex flex-wrap gap-1.5">
                  {onOpenCatalog && (
                    <button
                      type="button"
                      data-hana-pass-open-catalog="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onOpenCatalog();
                      }}
                      className="flex-1 min-w-[115px] py-1.5 px-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[10.5px] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <ShoppingBag className="w-3 h-3" aria-hidden="true" />
                      <span>Open Catalog</span>
                    </button>
                  )}
                  {onOpenSwapGuide && (
                    <button
                      type="button"
                      data-hana-pass-open-swap-guide="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onOpenSwapGuide();
                      }}
                      className="flex-1 min-w-[130px] py-1.5 px-2.5 rounded-full bg-emerald-500/90 hover:bg-emerald-400 text-slate-950 font-bold text-[10.5px] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                      <span>Swap → RESPITE</span>
                    </button>
                  )}
                  {onOpenWallet && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onOpenWallet();
                      }}
                      className="py-1.5 px-2.5 rounded-full bg-white/14 hover:bg-white/24 text-white border border-white/20 font-semibold text-[10.5px] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <Wallet className="w-3 h-3" aria-hidden="true" />
                      <span>Wallet</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              data-hana-claim-tester-pass-btn="true"
              disabled={busy}
              onClick={() => {
                void handleClaimClick();
              }}
              className="w-full py-2 px-4 rounded-full bg-gradient-to-r from-amber-300 via-yellow-300 to-emerald-300 hover:brightness-105 disabled:opacity-60 text-slate-950 font-extrabold text-xs shadow-md transition-all cursor-pointer"
            >
              {busy ? 'Sending to Your Wallet...' : 'Claim Welcome Pass (Gasless)'}
            </button>
          )}

          {errorMsg && (
            <div className="text-[10.5px] font-medium text-rose-200 bg-rose-500/20 border border-rose-300/35 rounded-xl px-2.5 py-1.5">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
