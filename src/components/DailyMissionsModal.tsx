import React, { useEffect, useState } from 'react';
import { Check, Gift, Navigation, X } from 'lucide-react';
import {
  CITY_MILESTONE_MISSIONS,
  DAILY_ALL_CLEAR_BONUS,
  REPEATABLE_DAILY_MISSIONS,
  formatDailyResetCountdown,
  summarizeDailyMissions,
  type DailyMissionCategory,
  type DailyMissionDefinition,
  type DailyMissionId,
  type DailyMissionsState,
} from '../game/cerriaDailyMissions';
import type { CityTransitStationId } from '../game/cerriaRules';
import { DailyMissionArtwork } from './DailyMissionArtwork';
import { soundEngine } from '../game/audio';

export interface DailyMissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  embeddedInPhone?: boolean;
  missionsState: DailyMissionsState;
  activeMissionId?: DailyMissionId | null;
  claimedPlotSummary: {
    hasClaimedPlot: boolean;
    team: 'blue' | 'red' | null;
    plotIndex: number | null;
  };
  onClaimMission: (missionId: DailyMissionId) => void;
  onClaimAllClearBonus: () => void;
  onClaimAllMissions?: (scope: DailyMissionCategory) => void;
  onShortcutTravel: (missionId: DailyMissionId, stationId: CityTransitStationId) => void;
}

export const DailyMissionsModal: React.FC<DailyMissionsModalProps> = ({
  isOpen,
  onClose,
  embeddedInPhone = false,
  missionsState,
  activeMissionId = null,
  claimedPlotSummary,
  onClaimMission,
  onClaimAllClearBonus,
  onClaimAllMissions,
  onShortcutTravel,
}) => {
  const summary = summarizeDailyMissions(missionsState);
  const [activeTab, setActiveTab] = useState<DailyMissionCategory>('daily');
  const [expandedHintId, setExpandedHintId] = useState<DailyMissionId | null>(null);
  const [resetCountdown, setResetCountdown] = useState<string>(() =>
    formatDailyResetCountdown(),
  );

  useEffect(() => {
    if (!isOpen) return;
    setResetCountdown(formatDailyResetCountdown());
    const dailyHasClaimable = summary.dailyClaimableCount > 0 || summary.bonusReady;
    const milestoneHasClaimable = summary.milestoneClaimableCount > 0;
    if (!dailyHasClaimable && milestoneHasClaimable) {
      setActiveTab('milestone');
    } else {
      setActiveTab('daily');
    }
    setExpandedHintId(null);

    const timer = window.setInterval(() => {
      setResetCountdown(formatDailyResetCountdown());
    }, 30000);
    return () => window.clearInterval(timer);
    // Only pick the initial tab when the modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const resolveStationForMission = (
    missionId: DailyMissionId,
    defaultStationId: CityTransitStationId,
  ): CityTransitStationId => {
    if (missionId === 'visit_claimed_house' && claimedPlotSummary.hasClaimedPlot) {
      return claimedPlotSummary.team === 'blue' ? 'south_residence' : 'north_residence';
    }
    return defaultStationId;
  };

  const activeMissions: readonly DailyMissionDefinition[] =
    activeTab === 'daily' ? REPEATABLE_DAILY_MISSIONS : CITY_MILESTONE_MISSIONS;

  const activeTabClaimableCount =
    activeTab === 'daily'
      ? summary.dailyClaimableCount + (summary.bonusReady ? 1 : 0)
      : summary.milestoneClaimableCount;

  const buyHouseDone = missionsState.missions.buy_house.progress >= 1;

  const handleClaimAll = () => {
    if (activeTabClaimableCount <= 0) return;
    if (onClaimAllMissions) {
      onClaimAllMissions(activeTab);
      return;
    }
    for (const def of activeMissions) {
      const entry = missionsState.missions[def.id];
      if (entry.progress >= def.targetCount && !entry.claimed) {
        onClaimMission(def.id);
      }
    }
    if (activeTab === 'daily' && summary.bonusReady) {
      onClaimAllClearBonus();
    }
  };

  const renderMissionRow = (def: DailyMissionDefinition) => {
    const entry = missionsState.missions[def.id];
    const isComplete = entry.progress >= def.targetCount;
    const isClaimed = entry.claimed;
    const isTracked = !isComplete && activeMissionId === def.id;
    const isExpanded = expandedHintId === def.id;
    const targetStationId = resolveStationForMission(def.id, def.shortcutStationId);
    const needsHouseDeedFirst =
      def.id === 'claim_plot_house' && !buyHouseDone && !isComplete && entry.progress === 0;

    return (
      <div
        key={def.id}
        data-daily-mission-card={def.id}
        className={`rounded-2xl border transition-colors ${
          isClaimed
            ? 'bg-white/[0.025] border-white/[0.07] opacity-75'
            : isComplete
              ? 'bg-emerald-500/[0.11] border-emerald-400/35'
              : isTracked
                ? 'bg-sky-500/[0.09] border-sky-400/40'
                : 'bg-white/[0.045] hover:bg-white/[0.07] border-white/10'
        }`}
      >
        <div className="flex items-center gap-2.5 p-2.5">
          {/* Mission Artwork Tile */}
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              setExpandedHintId((prev) => (prev === def.id ? null : def.id));
            }}
            aria-label={`Details for ${def.title}`}
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95 ${
              isComplete && !isClaimed
                ? 'bg-emerald-500/15 border-emerald-400/35'
                : 'bg-slate-900/75 border-white/10'
            }`}
          >
            <DailyMissionArtwork missionId={def.id} className="w-9 h-9" />
          </button>

          {/* Mission Info */}
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              setExpandedHintId((prev) => (prev === def.id ? null : def.id));
            }}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`text-[12.5px] font-semibold leading-snug truncate ${
                  isClaimed ? 'text-slate-300 line-through decoration-slate-500/70' : 'text-white'
                }`}
              >
                {def.title}
              </span>
            </div>

            <div className="text-[11px] text-slate-300/75 leading-snug line-clamp-1 mt-0.5">
              {def.description}
            </div>

            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 mt-1 text-[10.5px] font-mono tabular-nums">
              <span className="text-amber-300 font-medium">+{def.rewardLul} CerCoins</span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span className="text-emerald-300/90 font-medium">+{def.rewardXp} XP</span>
              {isTracked && (
                <>
                  <span className="text-slate-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-sky-300 font-sans font-medium">Tracking</span>
                </>
              )}
              {!isComplete && !isTracked && needsHouseDeedFirst && (
                <>
                  <span className="text-slate-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-400 font-sans">Needs House Deed</span>
                </>
              )}
              {def.id === 'visit_claimed_house' &&
                claimedPlotSummary.hasClaimedPlot &&
                claimedPlotSummary.plotIndex != null && (
                  <>
                    <span className="text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-300 font-sans">
                      Plot #{claimedPlotSummary.plotIndex}
                    </span>
                  </>
                )}
            </div>
          </button>

          {/* 1-Tap Action Button */}
          <div className="shrink-0">
            {isClaimed ? (
              <div
                data-daily-mission-claimed={def.id}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-semibold text-emerald-400 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                <span>Done</span>
              </div>
            ) : isComplete ? (
              <button
                type="button"
                data-daily-mission-claim-btn={def.id}
                onClick={() => onClaimMission(def.id)}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[11.5px] whitespace-nowrap shrink-0 transition-colors cursor-pointer active:scale-95"
              >
                Claim
              </button>
            ) : (
              <button
                type="button"
                data-daily-mission-go-btn={def.id}
                onClick={() => {
                  soundEngine.playUiClick();
                  onShortcutTravel(def.id, targetStationId);
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl font-semibold text-[11.5px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer active:scale-95 ${
                  isTracked
                    ? 'bg-sky-500/25 hover:bg-sky-500/35 text-sky-200 border border-sky-400/40'
                    : 'bg-white/10 hover:bg-white/18 text-white border border-white/12'
                }`}
              >
                <Navigation className="w-3 h-3 stroke-[2.2]" aria-hidden="true" />
                <span>{isTracked ? 'Active' : 'Go'}</span>
              </button>
            )}
          </div>
        </div>

        {isExpanded && (
          <div className="px-3 pb-2.5 pt-1.5 border-t border-white/[0.07] text-[11px] text-slate-300/85 leading-relaxed flex items-center justify-between gap-2">
            <span>{def.hintText}</span>
            <span className="font-mono tabular-nums text-slate-400 shrink-0">
              {entry.progress}/{def.targetCount}
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderInnerContent = (showStandaloneClose: boolean) => (
    <div className="flex flex-col h-full min-h-0 text-white select-none">
      {/* Clean Header — No Truncation, No Duplicate Close Button inside Phone */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10 shrink-0">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold tracking-tight text-white leading-tight">
            Daily Missions
          </h2>
          <p className="text-[11px] text-slate-300/75 mt-0.5 font-mono tabular-nums">
            {activeTab === 'daily' ? (
              <>
                <span className="font-sans">Resets in </span>
                <span>{resetCountdown}</span>
                <span className="mx-1.5 text-slate-500" aria-hidden="true">
                  ·
                </span>
                <span>
                  {summary.dailyCompletedCount}/{summary.dailyTotalCount}
                </span>
                <span className="font-sans"> done</span>
              </>
            ) : (
              <>
                <span className="font-sans">One-time goals</span>
                <span className="mx-1.5 text-slate-500" aria-hidden="true">
                  ·
                </span>
                <span>
                  {summary.milestoneCompletedCount}/{summary.milestoneTotalCount}
                </span>
                <span className="font-sans"> done</span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeTabClaimableCount > 1 && (
            <button
              type="button"
              onClick={handleClaimAll}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer active:scale-95"
            >
              Claim All ({activeTabClaimableCount})
            </button>
          )}
          {showStandaloneClose && (
            <button
              type="button"
              data-daily-missions-close-btn="true"
              onClick={() => {
                soundEngine.playUiCancel();
                onClose();
              }}
              aria-label="Close Daily Missions"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/18 border border-white/15 text-slate-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer active:scale-95"
            >
              <X className="w-4 h-4 stroke-[2.2]" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Control Tabs: Daily vs Milestones */}
      <div
        role="tablist"
        aria-label="Mission categories"
        className="grid grid-cols-2 gap-1 p-1 mt-2.5 rounded-xl bg-white/[0.06] border border-white/10 shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'daily'}
          onClick={() => {
            soundEngine.playUiClick();
            setActiveTab('daily');
            setExpandedHintId(null);
          }}
          className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            activeTab === 'daily'
              ? 'bg-white text-slate-950 shadow-sm'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <span>Daily</span>
          <span
            className={`font-mono tabular-nums text-[10.5px] ${
              activeTab === 'daily' ? 'text-slate-600' : 'text-slate-400'
            }`}
          >
            {summary.dailyCompletedCount}/{summary.dailyTotalCount}
          </span>
          {activeTab !== 'daily' &&
            summary.dailyClaimableCount + (summary.bonusReady ? 1 : 0) > 0 && (
              <span className="font-mono tabular-nums text-[10px] font-bold text-emerald-400">
                +{summary.dailyClaimableCount + (summary.bonusReady ? 1 : 0)}
              </span>
            )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'milestone'}
          onClick={() => {
            soundEngine.playUiClick();
            setActiveTab('milestone');
            setExpandedHintId(null);
          }}
          className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            activeTab === 'milestone'
              ? 'bg-white text-slate-950 shadow-sm'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <span>Milestones</span>
          <span
            className={`font-mono tabular-nums text-[10.5px] ${
              activeTab === 'milestone' ? 'text-slate-600' : 'text-slate-400'
            }`}
          >
            {summary.milestoneCompletedCount}/{summary.milestoneTotalCount}
          </span>
          {activeTab !== 'milestone' && summary.milestoneClaimableCount > 0 && (
            <span className="font-mono tabular-nums text-[10px] font-bold text-emerald-400">
              +{summary.milestoneClaimableCount}
            </span>
          )}
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pr-0.5 mt-2.5 space-y-2">
        {/* Top All-Clear Bonus Bar (Always Visible on Daily Tab) */}
        {activeTab === 'daily' && (
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              summary.bonusReady
                ? 'bg-emerald-500/[0.14] border-emerald-400/40'
                : 'bg-white/[0.05] border-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    summary.bonusReady
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'bg-amber-400/15 text-amber-300'
                  }`}
                >
                  <Gift className="w-4 h-4 stroke-[2.1]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-white leading-tight">
                    All-Clear Daily Bonus
                  </div>
                  <div className="text-[10.5px] font-mono tabular-nums text-slate-300/80 mt-0.5">
                    <span className="text-amber-300">+{DAILY_ALL_CLEAR_BONUS.rewardLul} CerCoins</span>
                    <span className="mx-1 text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-emerald-300">+{DAILY_ALL_CLEAR_BONUS.rewardXp} XP</span>
                  </div>
                </div>
              </div>

              {summary.bonusClaimed ? (
                <span
                  data-daily-bonus-claimed="true"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 shrink-0 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                  <span>Claimed</span>
                </span>
              ) : summary.bonusReady ? (
                <button
                  type="button"
                  data-daily-bonus-claim-btn="true"
                  onClick={onClaimAllClearBonus}
                  className="min-h-[34px] px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer active:scale-95"
                >
                  Claim
                </button>
              ) : (
                <span className="text-[11.5px] font-semibold font-mono tabular-nums text-slate-300 shrink-0">
                  {summary.dailyCompletedCount}/{summary.dailyTotalCount}
                </span>
              )}
            </div>

            {/* 4-Step Segmented Progress Track */}
            <div
              className="grid gap-1.5 mt-2.5"
              style={{
                gridTemplateColumns: `repeat(${summary.dailyTotalCount}, minmax(0, 1fr))`,
              }}
              aria-hidden="true"
            >
              {REPEATABLE_DAILY_MISSIONS.map((def, idx) => {
                const filled = idx < summary.dailyCompletedCount;
                return (
                  <div
                    key={def.id}
                    className={`h-1.5 rounded-full transition-colors ${
                      filled ? 'bg-emerald-400' : 'bg-white/12'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Mission List */}
        <div className="space-y-2 pb-1">
          {activeMissions.map((def) => renderMissionRow(def))}
        </div>
      </div>
    </div>
  );

  if (embeddedInPhone) {
    return (
      <div
        data-daily-missions-modal="true"
        className="relative w-full h-full bg-transparent px-3 pt-2.5 pb-2 flex flex-col overflow-hidden"
      >
        {renderInnerContent(false)}
      </div>
    );
  }

  return (
    <div
      data-daily-missions-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Missions"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[520px] max-h-[84vh] rounded-[28px] bg-[#111623]/94 border border-white/15 shadow-[0_24px_70px_rgba(0,0,0,0.58)] p-5 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {renderInnerContent(true)}
      </div>
    </div>
  );
};
