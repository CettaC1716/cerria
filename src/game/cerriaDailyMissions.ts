import type { CityTransitStationId } from './cerriaRules';

export type DailyMissionId =
  | 'meet_kai'
  | 'work_cafe'
  | 'go_fishing'
  | 'buy_house'
  | 'claim_plot_house'
  | 'buy_scooter'
  | 'visit_claimed_house';

export type DailyMissionCategory = 'daily' | 'milestone';

export interface DailyMissionDefinition {
  id: DailyMissionId;
  category: DailyMissionCategory;
  title: string;
  description: string;
  hintText: string;
  targetCount: number;
  rewardCerbuck: number;
  rewardXp: number;
  shortcutStationId: CityTransitStationId;
  shortcutLabel: string;
}

export interface DailyMissionProgressEntry {
  progress: number;
  claimed: boolean;
  completedAtIso: string | null;
  claimedAtIso: string | null;
}

export interface DailyMissionsState {
  dateKey: string;
  missions: Record<DailyMissionId, DailyMissionProgressEntry>;
  bonusClaimed: boolean;
  bonusClaimedAtIso: string | null;
}

export interface DailyMissionsSummary {
  completedCount: number;
  totalCount: number;
  dailyCompletedCount: number;
  dailyTotalCount: number;
  dailyClaimableCount: number;
  milestoneCompletedCount: number;
  milestoneTotalCount: number;
  milestoneClaimableCount: number;
  claimableMissionCount: number;
  bonusReady: boolean;
  bonusClaimed: boolean;
  allClaimed: boolean;
  actionableCount: number;
}

export const DAILY_ALL_CLEAR_BONUS = {
  rewardCerbuck: 60,
  rewardXp: 80,
} as const;

export const DAILY_MISSIONS_CATALOG: readonly DailyMissionDefinition[] = [
  {
    id: 'meet_kai',
    category: 'daily',
    title: 'Meet Kai at Beachfront Harbor',
    description: 'Say hello to coastal merchant Kai at Kai Fish Market or on the pier.',
    hintText: 'Head to Kai Fish Market at the east boardwalk and open a chat with Kai.',
    targetCount: 1,
    rewardCerbuck: 25,
    rewardXp: 30,
    shortcutStationId: 'kai_fish_market',
    shortcutLabel: 'Go to Kai',
  },
  {
    id: 'work_cafe',
    category: 'daily',
    title: 'Work a Shift at Glasshouse Cafe',
    description: 'Clock in as a barista at Glasshouse Cafe and serve a customer order.',
    hintText: 'Enter Glasshouse Cafe in Central Plaza, start a shift, and serve 1 order.',
    targetCount: 1,
    rewardCerbuck: 35,
    rewardXp: 40,
    shortcutStationId: 'central_plaza',
    shortcutLabel: 'Go to Cafe',
  },
  {
    id: 'go_fishing',
    category: 'daily',
    title: 'Catch a Fish',
    description: 'Cast your fishing rod and reel in a catch at Beachfront Harbor or NW Lake.',
    hintText: 'Equip your fishing rod near water and land 1 catch.',
    targetCount: 1,
    rewardCerbuck: 35,
    rewardXp: 40,
    shortcutStationId: 'beachfront_harbor',
    shortcutLabel: 'Go to Pier',
  },
  {
    id: 'buy_house',
    category: 'milestone',
    title: 'Buy Your House Deed',
    description: 'Purchase the House Deed at the Real Estate Kiosk.',
    hintText: 'The deed costs 100 RESPITE — your starter pack already holds 400.',
    targetCount: 1,
    rewardCerbuck: 35,
    rewardXp: 40,
    shortcutStationId: 'central_plaza',
    shortcutLabel: 'Go to Kiosk',
  },
  {
    id: 'claim_plot_house',
    category: 'milestone',
    title: 'Activate Your Apartment',
    description: 'Use your House Deed in My Things or the Real Estate Kiosk to unlock your apartment.',
    hintText: 'Buy a House Deed first, then open My Things or the Real Estate Kiosk to enter your apartment.',
    targetCount: 1,
    rewardCerbuck: 40,
    rewardXp: 45,
    shortcutStationId: 'central_plaza',
    shortcutLabel: 'Open Home',
  },
  {
    id: 'buy_scooter',
    category: 'milestone',
    title: 'Buy a Scooter',
    description: 'Purchase any electric scooter at the Urban Scooter Showroom.',
    hintText: 'Kick Scooter 15 RESPITE, Scooter Bike 30 RESPITE — both are NFTs you truly own.',
    targetCount: 1,
    rewardCerbuck: 30,
    rewardXp: 35,
    shortcutStationId: 'central_plaza',
    shortcutLabel: 'Showroom',
  },
  {
    id: 'visit_claimed_house',
    category: 'daily',
    title: 'Visit Your Private Apartment',
    description: 'Step inside your private apartment from My Things or the Real Estate Kiosk.',
    hintText: 'Open My Things (Properties) or the Real Estate Kiosk and tap Enter Apartment.',
    targetCount: 1,
    rewardCerbuck: 45,
    rewardXp: 50,
    shortcutStationId: 'central_plaza',
    shortcutLabel: 'Enter Home',
  },
] as const;

export const REPEATABLE_DAILY_MISSIONS = DAILY_MISSIONS_CATALOG.filter(
  (def) => def.category === 'daily',
);

export const CITY_MILESTONE_MISSIONS = DAILY_MISSIONS_CATALOG.filter(
  (def) => def.category === 'milestone',
);

const MISSION_MAP: Record<DailyMissionId, DailyMissionDefinition> = {
  meet_kai: DAILY_MISSIONS_CATALOG[0],
  work_cafe: DAILY_MISSIONS_CATALOG[1],
  go_fishing: DAILY_MISSIONS_CATALOG[2],
  buy_house: DAILY_MISSIONS_CATALOG[3],
  claim_plot_house: DAILY_MISSIONS_CATALOG[4],
  buy_scooter: DAILY_MISSIONS_CATALOG[5],
  visit_claimed_house: DAILY_MISSIONS_CATALOG[6],
};

function createEmptyEntry(): DailyMissionProgressEntry {
  return {
    progress: 0,
    claimed: false,
    completedAtIso: null,
    claimedAtIso: null,
  };
}

export function getLocalDailyDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDailyResetCountdown(now: Date = new Date()): string {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0,
  );
  const diffMs = Math.max(0, nextMidnight.getTime() - now.getTime());
  const totalMinutes = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `${minutes}m`;
  }
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

export function getDailyMissionsStorageKey(accountKey?: string | null): string {
  const clean = (accountKey || '').trim().toLowerCase();
  return `bb_daily_missions_v1:${clean || 'guest'}`;
}

export function createInitialDailyMissionsState(
  dateKey: string = getLocalDailyDateKey(),
): DailyMissionsState {
  return {
    dateKey,
    missions: {
      meet_kai: createEmptyEntry(),
      work_cafe: createEmptyEntry(),
      go_fishing: createEmptyEntry(),
      buy_house: createEmptyEntry(),
      claim_plot_house: createEmptyEntry(),
      buy_scooter: createEmptyEntry(),
      visit_claimed_house: createEmptyEntry(),
    },
    bonusClaimed: false,
    bonusClaimedAtIso: null,
  };
}

/**
 * Resets only repeatable `daily` missions and the Daily All-Clear Bonus on a new calendar day.
 * One-time `milestone` goals (`buy_house`, `claim_plot_house`, `buy_scooter`) persist permanently.
 */
export function ensureDailyMissionsCurrentDay(
  state: DailyMissionsState,
  currentDateKey: string = getLocalDailyDateKey(),
): DailyMissionsState {
  if (state.dateKey === currentDateKey) {
    return state;
  }
  const next = createInitialDailyMissionsState(currentDateKey);
  for (const def of CITY_MILESTONE_MISSIONS) {
    const prevEntry = state.missions[def.id];
    if (prevEntry) {
      next.missions[def.id] = { ...prevEntry };
    }
  }
  return next;
}

function sanitizeEntryForDef(
  entryRaw: unknown,
  def: DailyMissionDefinition,
): DailyMissionProgressEntry {
  if (!entryRaw || typeof entryRaw !== 'object') {
    return createEmptyEntry();
  }
  const entryObj = entryRaw as Record<string, unknown>;
  const rawProgress =
    typeof entryObj.progress === 'number' && Number.isFinite(entryObj.progress)
      ? Math.floor(entryObj.progress)
      : 0;
  const progress = Math.max(0, Math.min(def.targetCount, rawProgress));
  const claimed = Boolean(entryObj.claimed) && progress >= def.targetCount;
  return {
    progress,
    claimed,
    completedAtIso:
      progress >= def.targetCount && typeof entryObj.completedAtIso === 'string'
        ? entryObj.completedAtIso
        : null,
    claimedAtIso:
      claimed && typeof entryObj.claimedAtIso === 'string'
        ? entryObj.claimedAtIso
        : null,
  };
}

export function sanitizeDailyMissionsState(
  raw: unknown,
  currentDateKey: string = getLocalDailyDateKey(),
): DailyMissionsState {
  if (!raw || typeof raw !== 'object') {
    return createInitialDailyMissionsState(currentDateKey);
  }
  const obj = raw as Record<string, unknown>;
  const rawMissions =
    obj.missions && typeof obj.missions === 'object'
      ? (obj.missions as Record<string, unknown>)
      : {};
  const isSameDay = typeof obj.dateKey === 'string' && obj.dateKey === currentDateKey;
  const next = createInitialDailyMissionsState(currentDateKey);

  for (const def of DAILY_MISSIONS_CATALOG) {
    // Always preserve permanent one-time milestones even across day rollovers.
    if (def.category === 'milestone' || isSameDay) {
      next.missions[def.id] = sanitizeEntryForDef(rawMissions[def.id], def);
    }
  }

  if (isSameDay) {
    const allDailyComplete = REPEATABLE_DAILY_MISSIONS.every(
      (def) => next.missions[def.id].progress >= def.targetCount,
    );
    next.bonusClaimed = Boolean(obj.bonusClaimed) && allDailyComplete;
    next.bonusClaimedAtIso =
      next.bonusClaimed && typeof obj.bonusClaimedAtIso === 'string'
        ? obj.bonusClaimedAtIso
        : null;
  }
  return next;
}

export interface RecordMissionProgressResult {
  nextState: DailyMissionsState;
  changed: boolean;
  newlyCompleted: boolean;
  definition: DailyMissionDefinition;
}

export function recordDailyMissionProgress(
  prevState: DailyMissionsState,
  missionId: DailyMissionId,
  delta = 1,
  currentDateKey: string = getLocalDailyDateKey(),
  nowIso: string = new Date().toISOString(),
): RecordMissionProgressResult {
  const dayState = ensureDailyMissionsCurrentDay(prevState, currentDateKey);
  const definition = MISSION_MAP[missionId];
  const current = dayState.missions[missionId];
  const safeDelta = Number.isFinite(delta) ? Math.max(0, Math.floor(delta)) : 0;
  if (safeDelta <= 0 || current.progress >= definition.targetCount) {
    return {
      nextState: dayState,
      changed: dayState !== prevState,
      newlyCompleted: false,
      definition,
    };
  }
  const nextProgress = Math.min(definition.targetCount, current.progress + safeDelta);
  const completedNow =
    current.progress < definition.targetCount && nextProgress >= definition.targetCount;
  return {
    nextState: {
      ...dayState,
      missions: {
        ...dayState.missions,
        [missionId]: {
          ...current,
          progress: nextProgress,
          completedAtIso: completedNow ? nowIso : current.completedAtIso,
        },
      },
    },
    changed: true,
    newlyCompleted: completedNow,
    definition,
  };
}

export interface ClaimMissionRewardResult {
  claimed: boolean;
  rewardCerbuck: number;
  rewardXp: number;
  definition: DailyMissionDefinition;
  nextState: DailyMissionsState;
}

export function claimDailyMissionReward(
  prevState: DailyMissionsState,
  missionId: DailyMissionId,
  currentDateKey: string = getLocalDailyDateKey(),
  nowIso: string = new Date().toISOString(),
): ClaimMissionRewardResult {
  const dayState = ensureDailyMissionsCurrentDay(prevState, currentDateKey);
  const definition = MISSION_MAP[missionId];
  const current = dayState.missions[missionId];
  if (current.progress < definition.targetCount || current.claimed) {
    return {
      claimed: false,
      rewardCerbuck: 0,
      rewardXp: 0,
      definition,
      nextState: dayState,
    };
  }
  return {
    claimed: true,
    rewardCerbuck: definition.rewardCerbuck,
    rewardXp: definition.rewardXp,
    definition,
    nextState: {
      ...dayState,
      missions: {
        ...dayState.missions,
        [missionId]: {
          ...current,
          claimed: true,
          claimedAtIso: nowIso,
        },
      },
    },
  };
}

export interface ClaimDailyBonusResult {
  claimed: boolean;
  rewardCerbuck: number;
  rewardXp: number;
  nextState: DailyMissionsState;
}

export function claimDailyAllClearBonus(
  prevState: DailyMissionsState,
  currentDateKey: string = getLocalDailyDateKey(),
  nowIso: string = new Date().toISOString(),
): ClaimDailyBonusResult {
  const dayState = ensureDailyMissionsCurrentDay(prevState, currentDateKey);
  const summary = summarizeDailyMissions(dayState);
  if (!summary.bonusReady || dayState.bonusClaimed) {
    return {
      claimed: false,
      rewardCerbuck: 0,
      rewardXp: 0,
      nextState: dayState,
    };
  }
  return {
    claimed: true,
    rewardCerbuck: DAILY_ALL_CLEAR_BONUS.rewardCerbuck,
    rewardXp: DAILY_ALL_CLEAR_BONUS.rewardXp,
    nextState: {
      ...dayState,
      bonusClaimed: true,
      bonusClaimedAtIso: nowIso,
    },
  };
}

export interface ClaimAllReadyMissionsResult {
  claimedCount: number;
  totalRewardCerbuck: number;
  totalRewardXp: number;
  bonusClaimedNow: boolean;
  nextState: DailyMissionsState;
}

export function claimAllReadyMissions(
  prevState: DailyMissionsState,
  scope: 'all' | DailyMissionCategory = 'all',
  currentDateKey: string = getLocalDailyDateKey(),
  nowIso: string = new Date().toISOString(),
): ClaimAllReadyMissionsResult {
  let state = ensureDailyMissionsCurrentDay(prevState, currentDateKey);
  let claimedCount = 0;
  let totalRewardCerbuck = 0;
  let totalRewardXp = 0;
  let bonusClaimedNow = false;

  const targets =
    scope === 'all'
      ? DAILY_MISSIONS_CATALOG
      : DAILY_MISSIONS_CATALOG.filter((def) => def.category === scope);

  for (const def of targets) {
    const res = claimDailyMissionReward(state, def.id, currentDateKey, nowIso);
    if (res.claimed) {
      state = res.nextState;
      claimedCount += 1;
      totalRewardCerbuck += res.rewardCerbuck;
      totalRewardXp += res.rewardXp;
    }
  }

  if (scope === 'all' || scope === 'daily') {
    const bonusRes = claimDailyAllClearBonus(state, currentDateKey, nowIso);
    if (bonusRes.claimed) {
      state = bonusRes.nextState;
      claimedCount += 1;
      totalRewardCerbuck += bonusRes.rewardCerbuck;
      totalRewardXp += bonusRes.rewardXp;
      bonusClaimedNow = true;
    }
  }

  return {
    claimedCount,
    totalRewardCerbuck,
    totalRewardXp,
    bonusClaimedNow,
    nextState: state,
  };
}

export function summarizeDailyMissions(state: DailyMissionsState): DailyMissionsSummary {
  let dailyCompletedCount = 0;
  let dailyClaimableCount = 0;
  for (const def of REPEATABLE_DAILY_MISSIONS) {
    const entry = state.missions[def.id];
    if (entry.progress >= def.targetCount) {
      dailyCompletedCount += 1;
      if (!entry.claimed) {
        dailyClaimableCount += 1;
      }
    }
  }

  let milestoneCompletedCount = 0;
  let milestoneClaimableCount = 0;
  for (const def of CITY_MILESTONE_MISSIONS) {
    const entry = state.missions[def.id];
    if (entry.progress >= def.targetCount) {
      milestoneCompletedCount += 1;
      if (!entry.claimed) {
        milestoneClaimableCount += 1;
      }
    }
  }

  const dailyTotalCount = REPEATABLE_DAILY_MISSIONS.length;
  const milestoneTotalCount = CITY_MILESTONE_MISSIONS.length;
  const claimableMissionCount = dailyClaimableCount + milestoneClaimableCount;
  const bonusReady = dailyCompletedCount >= dailyTotalCount && !state.bonusClaimed;
  const allClaimed =
    dailyCompletedCount >= dailyTotalCount &&
    dailyClaimableCount === 0 &&
    state.bonusClaimed;

  return {
    completedCount: dailyCompletedCount,
    totalCount: dailyTotalCount,
    dailyCompletedCount,
    dailyTotalCount,
    dailyClaimableCount,
    milestoneCompletedCount,
    milestoneTotalCount,
    milestoneClaimableCount,
    claimableMissionCount,
    bonusReady,
    bonusClaimed: state.bonusClaimed,
    allClaimed,
    actionableCount: claimableMissionCount + (bonusReady ? 1 : 0),
  };
}
