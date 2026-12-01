import React from 'react';
import { ChevronRight, Sparkles } from 'lucide-react';
import { HanaSvgPortrait } from './HanaSvgPortrait';
import { soundEngine } from '../game/audio';

export type HanaOnboardingTourPhase = 'none' | 'smartphone' | 'bottom_dock';

export type HanaTourSmartphoneTargetId = 'my_things' | 'wallet' | 'missions' | 'contacts';
export type HanaTourBottomDockTargetId =
  | 'chat_bar'
  | 'action_buttons'
  | 'avatar_dock'
  | 'clock_weather';

export interface HanaSmartphoneTourStep {
  targetId: HanaTourSmartphoneTargetId;
  title: string;
  body: string;
}

export interface HanaBottomDockTourStep {
  targetId: HanaTourBottomDockTargetId;
  title: string;
  body: string;
  anchorClassName: string;
}

export const HANA_SMARTPHONE_TOUR_STEPS: readonly HanaSmartphoneTourStep[] = [
  {
    targetId: 'my_things',
    title: 'My Things · Free Starter Gear',
    body: 'You already own a free Push Scooter & Fishing Rod right here! Open My Things anytime to equip them or view items you collect.',
  },
  {
    targetId: 'wallet',
    title: 'Wallet · Balances & Swap',
    body: 'Check your CerBucks, CerCoins, RESPITE & NEAR here. Exchange CerBucks → CerCoins, or swap NEAR → RESPITE for Scooters & Villas.',
  },
  {
    targetId: 'missions',
    title: 'Missions · 3D Waypoints',
    body: 'Follow your city missions here to earn CerBucks & XP. Tap any mission to light up 3D guide arrows on the ground.',
  },
  {
    targetId: 'contacts',
    title: 'Online · Friends & Requests',
    body: 'See real players online right now, manage your Friends list, accept Friend Requests, and whisper privately in Private.',
  },
];

export const HANA_BOTTOM_DOCK_TOUR_STEPS: readonly HanaBottomDockTourStep[] = [
  {
    targetId: 'chat_bar',
    title: 'Chat & Quick Emotes',
    body: 'Say hello to nearby players here, or type /wave and /dance for quick animations.',
    anchorClassName: 'left-4 sm:left-6 bottom-24 sm:bottom-24',
  },
  {
    targetId: 'action_buttons',
    title: 'Style, Camera & Cerria OS',
    body: 'Strike solo or duo poses, snap photos in Photo Mode, or reopen your Smartphone anytime from these buttons.',
    anchorClassName: 'left-4 sm:left-32 bottom-24 sm:bottom-24',
  },
  {
    targetId: 'avatar_dock',
    title: 'Avatar & Nearby Interactions',
    body: 'Tap nearby players or NPCs to inspect profiles, Add Friend, send gifts, or ride together on an Electric Scooter Bike!',
    anchorClassName: 'left-1/2 -translate-x-1/2 bottom-28 sm:bottom-28',
  },
  {
    targetId: 'clock_weather',
    title: 'Live Time & Weather',
    body: 'City daylight and weather change live here. All set — follow the 3D arrows to meet me on West Plaza for your Welcome Pass!',
    anchorClassName: 'right-4 sm:right-6 bottom-24 sm:bottom-24',
  },
];

export const HANA_ONBOARDING_TOUR_STORAGE_PREFIX = 'cerria_hana_onboarding_tour_done_v1:';

export function hasCompletedHanaOnboardingTour(accountKey: string): boolean {
  if (typeof window === 'undefined' || !accountKey) return false;
  try {
    return window.localStorage.getItem(`${HANA_ONBOARDING_TOUR_STORAGE_PREFIX}${accountKey}`) === '1';
  } catch {
    return false;
  }
}

export function markHanaOnboardingTourCompleted(accountKey: string): void {
  if (typeof window === 'undefined' || !accountKey) return;
  try {
    window.localStorage.setItem(`${HANA_ONBOARDING_TOUR_STORAGE_PREFIX}${accountKey}`, '1');
  } catch {
    // ignore storage errors
  }
}

export interface HanaOnboardingTourOverlayProps {
  phase: HanaOnboardingTourPhase;
  stepIndex: number;
  onNext: () => void;
  onSkip: () => void;
}

export const HanaOnboardingTourOverlay: React.FC<HanaOnboardingTourOverlayProps> = ({
  phase,
  stepIndex,
  onNext,
  onSkip,
}) => {
  if (phase === 'none') return null;

  const isSmartphonePhase = phase === 'smartphone';
  const steps = isSmartphonePhase ? HANA_SMARTPHONE_TOUR_STEPS : HANA_BOTTOM_DOCK_TOUR_STEPS;
  const clampedIdx = Math.max(0, Math.min(steps.length - 1, stepIndex));
  const currentStep = steps[clampedIdx];
  const isLastInPhase = clampedIdx === steps.length - 1;

  const positionClassName = isSmartphonePhase
    ? 'left-1/2 -translate-x-1/2 bottom-4 sm:translate-x-0 sm:left-[372px] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2'
    : (currentStep as HanaBottomDockTourStep).anchorClassName;

  const ctaLabel = isSmartphonePhase
    ? isLastInPhase
      ? 'Next: City Controls'
      : 'Next'
    : isLastInPhase
      ? 'Meet Hana on West Plaza'
      : 'Next';

  return (
    <div
      data-hana-onboarding-tour={phase}
      data-hana-onboarding-step={currentStep.targetId}
      className={`fixed z-[75] pointer-events-auto w-[92vw] max-w-[330px] ${positionClassName}`}
    >
      {/* Hana SVG Bust perched cleanly on top of the speech bubble */}
      <div className="relative pt-7">
        <div className="absolute -top-1 left-4 flex items-center gap-2 z-10">
          <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-br from-amber-300 via-rose-300 to-sky-300 shadow-[0_8px_22px_rgba(15,23,42,0.45)]">
            <HanaSvgPortrait className="w-full h-full" />
          </div>
          <span className="mt-4 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#111622]/92 border border-amber-300/45 text-[10px] font-bold text-amber-200 shadow-md">
            <Sparkles className="w-3 h-3 text-amber-300" aria-hidden="true" />
            Hana · {isSmartphonePhase ? 'Cerria OS Guide' : 'HUD Guide'}
          </span>
        </div>

        {/* Speech Bubble Card */}
        <div className="rounded-[24px] bg-[#111622]/94 backdrop-blur-xl text-white border border-white/20 shadow-[0_20px_54px_rgba(0,0,0,0.6)] px-4 pt-9 pb-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-extrabold text-white leading-tight">
              {currentStep.title}
            </h3>
            <span className="text-[10px] font-mono font-semibold text-white/55 shrink-0">
              {clampedIdx + 1}/{steps.length}
            </span>
          </div>

          <p className="text-[11.5px] text-white/85 leading-relaxed">{currentStep.body}</p>

          {/* Progress Dots + Skip / Next */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
            <div className="flex items-center gap-1">
              {steps.map((s, idx) => (
                <span
                  key={s.targetId}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === clampedIdx ? 'w-4 bg-amber-300' : 'w-1.5 bg-white/25'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-hana-tour-skip="true"
                onClick={() => {
                  soundEngine.playUiClick();
                  onSkip();
                }}
                className="px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/18 text-white/75 hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
              >
                Skip
              </button>
              <button
                type="button"
                data-hana-tour-next="true"
                onClick={() => {
                  soundEngine.playUiConfirm();
                  onNext();
                }}
                className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-300 to-emerald-300 hover:brightness-105 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 shadow-sm transition-all cursor-pointer"
              >
                <span>{ctaLabel}</span>
                <ChevronRight className="w-3.5 h-3.5 stroke-[2.6]" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
