import React, { useState } from 'react';
import { ArrowLeftRight, Check, ShoppingBag, Wallet } from 'lucide-react';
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
 * Boutique illustrated physical Gift Card (`Thank you for testing Cerria`)
 * rendered as a crisp split-panel botanical SVG card with a vibrant yellow
 * emblem band — matching physical designer gift card aesthetics.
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
    <div data-hana-tester-pass-card="true" className="w-full max-w-[332px] space-y-2">
      {/* Physical Boutique Gift Card Artwork (1.62:1 Credit/Gift Card Proportion) */}
      <div
        role={!claimed && walletConnected && onClaim ? 'button' : undefined}
        tabIndex={!claimed && walletConnected && onClaim ? 0 : undefined}
        onClick={() => {
          if (!claimed && walletConnected && onClaim && !busy) {
            void handleClaimClick();
          }
        }}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !claimed && walletConnected && onClaim && !busy) {
            e.preventDefault();
            void handleClaimClick();
          }
        }}
        className={`group relative w-full aspect-[1.62/1] rounded-[16px] overflow-hidden shadow-[0_14px_30px_rgba(15,23,42,0.38),0_2px_6px_rgba(15,23,42,0.22)] ring-1 ring-white/30 transition-transform duration-200 ${
          !claimed && walletConnected && onClaim && !busy
            ? 'cursor-pointer hover:-translate-y-0.5 active:scale-[0.99]'
            : ''
        }`}
      >
        <svg
          viewBox="0 0 360 222"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full block select-none"
          aria-label="Cerria Tester Welcome Gift Card — Thank you for testing Cerria"
        >
          <defs>
            <clipPath id="cerriaGiftCardClip">
              <rect width="360" height="222" rx="16" />
            </clipPath>
            <linearGradient id="cerriaCardSheen" x1="0" y1="0" x2="360" y2="222" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="38%" stopColor="#ffffff" stopOpacity="0.0" />
              <stop offset="100%" stopColor="#052e25" stopOpacity="0.14" />
            </linearGradient>
            <filter id="botanicalGrain" x="0%" y="0%" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" result="noise" />
              <feColorMatrix type="saturate" values="0" in="noise" result="grayNoise" />
              <feComponentTransfer in="grayNoise" result="softNoise">
                <feFuncA type="linear" slope="0.065" />
              </feComponentTransfer>
              <feBlend mode="multiply" in="SourceGraphic" in2="softNoise" />
            </filter>
          </defs>

          <g clipPath="url(#cerriaGiftCardClip)">
            {/* LEFT BOTANICAL CANVAS (~67% width: 0..242) */}
            <rect x="0" y="0" width="244" height="222" fill="#0bb5a3" />

            {/* Diagonal warm cream / sand paper swath */}
            <path d="M18 0 L76 0 L176 222 L54 222 Z" fill="#f3e7d2" />
            <path d="M196 0 L244 0 L244 134 L162 222 L124 222 Z" fill="#17c7b2" fillOpacity="0.55" />

            {/* Warm golden top-center & bottom-left editorial accents */}
            <path d="M110 0 Q138 30 162 0 Z" fill="#ffb800" />
            <path d="M0 164 L44 222 L0 222 Z" fill="#f59e0b" />

            {/* Subtle painted teal stripe texture lines on right botanical edge */}
            <g stroke="#e6fff9" strokeOpacity="0.42" strokeWidth="2.2" strokeLinecap="round">
              <line x1="176" y1="12" x2="236" y2="92" />
              <line x1="188" y1="8" x2="240" y2="76" />
              <line x1="202" y1="6" x2="242" y2="60" />
            </g>

            {/* Top-left deep emerald tropical fan palm fronds */}
            <g fill="#084c3d">
              <path d="M0 0 L42 0 C34 26 20 48 0 64 Z" />
              <path d="M62 0 C54 34 62 70 86 92 C78 60 82 28 96 0 Z" />
              <path d="M100 0 C96 36 108 66 124 88 C120 56 122 26 130 0 Z" />
              <path d="M150 0 C140 34 148 74 166 106 C166 72 174 34 194 0 Z" />
              <path d="M196 0 C190 28 202 58 232 82 C226 48 228 22 238 0 Z" />
            </g>

            {/* Bottom-right large diagonal emerald leaf */}
            <path
              d="M112 222 C118 168 152 114 212 72 C226 118 214 176 176 222 Z"
              fill="#074437"
            />
            {/* Leaf midrib & veins */}
            <path
              d="M138 218 C154 172 178 130 206 84"
              stroke="#0fb8a5"
              strokeOpacity="0.45"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <g stroke="#0fb8a5" strokeOpacity="0.38" strokeWidth="1.5" strokeLinecap="round">
              <line x1="158" y1="172" x2="188" y2="164" />
              <line x1="170" y1="146" x2="202" y2="138" />
              <line x1="184" y1="122" x2="210" y2="114" />
            </g>

            {/* Small dark leaves behind blossom */}
            <path d="M52 132 C34 114 28 90 36 74 C56 80 70 100 72 126 Z" fill="#094538" />
            <path d="M78 124 C74 100 88 80 106 72 C110 92 102 116 86 130 Z" fill="#0d5c4b" />
            <path d="M36 174 C52 162 78 164 102 184 C84 202 54 202 36 174 Z" fill="#084c3d" />

            {/* Crisp White 5-Petal Tropical Blossom (hero floral motif) */}
            <g transform="translate(66, 134)">
              <ellipse cx="0" cy="-21" rx="10.5" ry="18" fill="#fffdf9" transform="rotate(-8)" />
              <ellipse cx="20" cy="-6" rx="10.5" ry="18" fill="#fdfaf2" transform="rotate(64)" />
              <ellipse cx="13" cy="18" rx="10.5" ry="18" fill="#fffdf9" transform="rotate(138)" />
              <ellipse cx="-14" cy="17" rx="10.5" ry="18" fill="#faf5e8" transform="rotate(-142)" />
              <ellipse cx="-20" cy="-7" rx="10.5" ry="18" fill="#fffdf9" transform="rotate(-70)" />
              <circle cx="0" cy="0" r="6.5" fill="#fbbf24" />
              <circle cx="0" cy="0" r="3" fill="#d97706" />
            </g>

            {/* Crisp Editorial Ribbon Label inside left card: "Thank you for testing Cerria" */}
            <g transform="translate(14, 16)">
              <rect
                x="0"
                y="0"
                width="196"
                height="46"
                rx="10"
                fill="#fffdf8"
                fillOpacity="0.92"
              />
              <text
                x="11"
                y="17"
                fill="#074437"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="1.3"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                WELCOME GIFT FROM HANA
              </text>
              <text
                x="11"
                y="34.5"
                fill="#0f172a"
                fontSize="12.5"
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                Thank you for testing Cerria
              </text>
            </g>

            {/* RIGHT SUNSHINE-YELLOW STAMP BAND (242..360) */}
            <rect x="242" y="0" width="118" height="222" fill="#ffc914" />
            <line x1="242" y1="0" x2="242" y2="222" stroke="#084c3d" strokeOpacity="0.14" strokeWidth="1" />

            {/* Circular Boutique Stamp Emblem (top-right, matching reference style) */}
            <g transform="translate(301, 60)">
              <circle cx="0" cy="0" r="36" stroke="#18181b" strokeWidth="2" fill="none" />
              <circle cx="0" cy="0" r="31.5" stroke="#18181b" strokeWidth="1" strokeDasharray="2 2" fill="none" />
              {/* Top spark / crown emblem */}
              <path
                d="M0 -24 L2.6 -17.5 L9 -15 L2.6 -12.5 L0 -6 L-2.6 -12.5 L-9 -15 L-2.6 -17.5 Z"
                fill="#18181b"
              />
              <text
                x="0"
                y="4"
                textAnchor="middle"
                fill="#18181b"
                fontSize="11.5"
                fontWeight="900"
                letterSpacing="1"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                CERRIA
              </text>
              <text
                x="0"
                y="14"
                textAnchor="middle"
                fill="#18181b"
                fontSize="6.2"
                fontWeight="800"
                letterSpacing="1.4"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                TESTER PASS
              </text>
              {/* Small bottom blossom dot */}
              <circle cx="-8" cy="22" r="1.4" fill="#18181b" />
              <circle cx="0" cy="23.5" r="1.8" fill="#18181b" />
              <circle cx="8" cy="22" r="1.4" fill="#18181b" />
            </g>

            {/* Bottom-right Bold Ink Value Display (clean, iconic like "$25" on reference) */}
            <g transform="translate(254, 134)">
              <text
                x="0"
                y="12"
                fill="#18181b"
                fillOpacity="0.72"
                fontSize="8"
                fontWeight="800"
                letterSpacing="1.1"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                GIFT VALUE
              </text>
              <text
                x="0"
                y="38"
                fill="#111113"
                fontSize="24"
                fontWeight="900"
                letterSpacing="-0.8"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                1.5
                <tspan fontSize="11" fontWeight="800" dx="2">
                  NEAR
                </tspan>
              </text>
              <text
                x="0"
                y="56"
                fill="#18181b"
                fontSize="10"
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                +350 CerCoins
              </text>
              <text
                x="0"
                y="70"
                fill="#18181b"
                fillOpacity="0.82"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                +1,000 CerBucks
              </text>
            </g>

            {/* Subtle paper grain & glossy card highlight */}
            <rect width="360" height="222" fill="url(#cerriaCardSheen)" />
          </g>
        </svg>

        {/* Embossed Claimed Seal Overlay (only once claimed) */}
        {claimed && (
          <div className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#074437]/92 text-emerald-100 border border-emerald-200/50 text-[10px] font-extrabold tracking-wide shadow-md">
            <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
            <span>SENT TO WALLET</span>
          </div>
        )}
      </div>

      {/* Clean Action Bar Below the Physical Card (never clutters the artwork!) */}
      {!walletConnected ? (
        <button
          type="button"
          onClick={() => {
            soundEngine.playUiClick();
            onConnectWallet?.();
          }}
          className="w-full py-2 px-4 rounded-full bg-white hover:bg-amber-50 text-slate-950 font-bold text-xs shadow-sm transition-colors cursor-pointer"
        >
          Sign in to Claim Gift Card
        </button>
      ) : claimed ? (
        <div className="space-y-1.5">
          {receiptUrl && (
            <div className="flex items-center justify-between px-1 text-[10.5px] text-white/80">
              <span>Gasless transfer confirmed</span>
              <a
                href={receiptUrl}
                target="_blank"
                rel="noreferrer"
                className="underline text-amber-200 hover:text-amber-100 font-semibold"
              >
                View Receipt ↗
              </a>
            </div>
          )}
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
                  className="flex-1 min-w-[110px] py-1.5 px-3 rounded-full bg-[#ffc914] hover:bg-amber-300 text-slate-950 font-extrabold text-[11px] inline-flex items-center justify-center gap-1 shadow-xs transition-colors cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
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
                  className="flex-1 min-w-[125px] py-1.5 px-3 rounded-full bg-[#0bb5a3] hover:bg-teal-400 text-slate-950 font-extrabold text-[11px] inline-flex items-center justify-center gap-1 shadow-xs transition-colors cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                  className="py-1.5 px-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 font-semibold text-[10.5px] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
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
          className="w-full py-2 px-4 rounded-full bg-[#ffc914] hover:bg-amber-300 disabled:opacity-60 text-slate-950 font-extrabold text-xs shadow-md transition-colors cursor-pointer"
        >
          {busy ? 'Sending to Your Wallet...' : 'Claim Gift Card (Gasless)'}
        </button>
      )}

      {errorMsg && (
        <div className="text-[10.5px] font-medium text-rose-200 bg-rose-500/20 border border-rose-300/35 rounded-xl px-2.5 py-1.5">
          {errorMsg}
        </div>
      )}
    </div>
  );
};
