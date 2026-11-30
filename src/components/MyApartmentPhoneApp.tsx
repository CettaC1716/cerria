import React from 'react';
import { Building2, DoorOpen } from 'lucide-react';
import { soundEngine } from '../game/audio';

export interface MyApartmentPhoneAppProps {
  hasOwnedHouse: boolean;
  ownerDisplayName: string;
  architectureTitle: string;
  architectureImageSrc: string;
  deedBadgeLabel?: string | null;
  onEnterMyApartment: () => void;
}

const APARTMENT_RING_SLOTS = Array.from({ length: 10 }, (_, idx) => idx);

const ApartmentSpiralRings: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute top-0 inset-x-5 z-20 flex items-start justify-between"
  >
    {APARTMENT_RING_SLOTS.map((slot) => (
      <svg
        key={slot}
        viewBox="0 0 18 24"
        className="w-[15px] h-[22px] drop-shadow-[0_2px_2px_rgba(0,0,0,0.35)]"
      >
        <defs>
          <linearGradient id={`aptSpiralWire-${slot}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="45%" stopColor="#cbd5e1" />
            <stop offset="100%" stopColor="#64748b" />
          </linearGradient>
        </defs>
        <circle cx="9" cy="18.2" r="3.1" fill="#0f172a" fillOpacity="0.88" />
        <circle cx="9" cy="18.2" r="2.1" fill="#020617" fillOpacity="0.82" />
        <path
          d="M5.6 18.2 C5.0 7.2, 5.4 2.2, 7.6 2.2 C9.3 2.2, 9.6 7.5, 8.9 18.2"
          fill="none"
          stroke={`url(#aptSpiralWire-${slot})`}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M9.6 18.2 C9.0 7.2, 9.4 2.2, 11.6 2.2 C13.3 2.2, 13.6 7.5, 12.9 18.2"
          fill="none"
          stroke={`url(#aptSpiralWire-${slot})`}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    ))}
  </div>
);

export const MyApartmentPhoneApp: React.FC<MyApartmentPhoneAppProps> = ({
  hasOwnedHouse,
  ownerDisplayName,
  architectureTitle,
  architectureImageSrc,
  deedBadgeLabel,
  onEnterMyApartment,
}) => {
  return (
    <div
      data-my-apartment-phone-app="true"
      className="flex-1 min-h-0 flex flex-col text-white overflow-hidden"
    >
      {/* App Header */}
      <div className="px-4 pt-2 pb-3 border-b border-white/10 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-400 to-orange-500 flex items-center justify-center shadow-sm shrink-0">
            <Building2 className="w-4 h-4 text-white" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold tracking-tight text-white truncate">My Apartment</h2>
            <p className="text-[10.5px] text-white/60 truncate">
              {hasOwnedHouse ? `${ownerDisplayName}'s Residence` : 'Private City Residence'}
            </p>
          </div>
        </div>
        {hasOwnedHouse && (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border bg-emerald-500/20 text-emerald-200 border-emerald-400/35 shrink-0">
            OWNED
          </span>
        )}
      </div>

      {/* Body */}
      {!hasOwnedHouse ? (
        <div
          data-my-apartment-empty-state="true"
          className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-6 py-8 select-none"
        >
          <div className="w-12 h-12 rounded-2xl bg-white/[0.05] border border-white/10 flex items-center justify-center mb-3 text-white/40">
            <Building2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="text-base font-bold tracking-tight text-white/85">No Deed</div>
          <p className="text-[11px] text-white/50 mt-1 max-w-[220px] leading-relaxed">
            Purchase an Apartment Deed from Hana at West Plaza Commercial Hub.
          </p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5">
          {/* Spiral-Bound Apartment Card — Clean Photo + Text Only in Footer */}
          <div className="relative pt-2.5">
            <ApartmentSpiralRings />
            <div className="rounded-2xl overflow-hidden border border-white/15 bg-slate-900 shadow-lg">
              {/* Unobstructed Apartment Image */}
              <div className="h-44 w-full overflow-hidden bg-slate-950">
                <img
                  src={architectureImageSrc || '/assets/kiosk/glass_modern_exterior.jpg'}
                  alt={architectureTitle}
                  className="w-full h-full object-cover"
                />
              </div>

              {/* Card Footer (All Text & CTA Below Image) */}
              <div className="p-3.5 bg-[#151b2b] border-t border-white/10 space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-extrabold tracking-tight text-white leading-tight truncate">
                      {architectureTitle}
                    </div>
                    {deedBadgeLabel && (
                      <span className="text-[10px] font-mono font-semibold text-emerald-300 shrink-0">
                        {deedBadgeLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-white/65 leading-snug">
                    Enter your apartment to customize decor and manage visitor access inside.
                  </p>
                </div>

                <button
                  type="button"
                  data-smartphone-enter-my-apartment-btn="true"
                  onClick={() => {
                    soundEngine.playUiConfirm();
                    onEnterMyApartment();
                  }}
                  className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-emerald-400 to-teal-400 hover:from-emerald-300 hover:to-teal-300 text-slate-950 font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all cursor-pointer"
                >
                  <DoorOpen className="w-4 h-4" aria-hidden="true" />
                  <span>Enter My Apartment</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

