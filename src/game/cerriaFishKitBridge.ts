import { loadFish, createFish, type FishActor } from './fish-kit.js';
import type { FishRarityTier } from './cerriaFishingMarket';

export const FISH_KIT_RARITY_CLASSIFICATION: Record<string, FishRarityTier> = {
  // Common (ikan kecil/harian pesisir & air tawar)
  aji: 'Common',
  maiwashi: 'Common',
  urumeiwashi: 'Common',
  katakuchiiwashi: 'Common',
  kibinago: 'Common',
  masaba: 'Common',
  gomasaba: 'Common',
  konoshiro: 'Common',
  sayori: 'Common',
  kisu: 'Common',
  mahaze: 'Common',
  bora: 'Common',
  mejina: 'Common',
  umitanago: 'Common',
  suzumedai: 'Common',
  nenbutsu: 'Common',
  ayu: 'Common',
  oikawa: 'Common',
  ugui: 'Common',
  funa: 'Common',
  wakasagi: 'Common',
  dojou: 'Common',
  medaka: 'Common',
  // Uncommon (ikan karang, sungai & pelabuhan menengah)
  madai: 'Uncommon',
  kurodai: 'Uncommon',
  chika: 'Uncommon',
  suzuki: 'Uncommon',
  isaki: 'Uncommon',
  isaki_young: 'Uncommon',
  mebaru: 'Uncommon',
  kasago: 'Uncommon',
  ainame: 'Uncommon',
  kawahagi: 'Uncommon',
  umazurahagi: 'Uncommon',
  kusafugu: 'Uncommon',
  gonzui: 'Uncommon',
  kyusen: 'Uncommon',
  hokke: 'Uncommon',
  sanma: 'Uncommon',
  kamasi: 'Uncommon',
  nishin: 'Uncommon',
  koi: 'Uncommon',
  yamame: 'Uncommon',
  iwana: 'Uncommon',
  nijimasu: 'Uncommon',
  unagi: 'Uncommon',
  namazu: 'Uncommon',
  aori: 'Uncommon',
  kouika: 'Uncommon',
  // Rare (predator, laut dalam & ukuran besar)
  buri: 'Rare',
  hiramasa: 'Rare',
  kanpachi: 'Rare',
  sawara: 'Rare',
  katsuo: 'Rare',
  shiira: 'Rare',
  hirame: 'Rare',
  makogarei: 'Rare',
  ishidai: 'Rare',
  kobudai: 'Rare',
  kue: 'Rare',
  akanada: 'Rare',
  houbou: 'Rare',
  magochi: 'Rare',
  managatsuo: 'Rare',
  suketoudara: 'Rare',
  madara: 'Rare',
  shirozake: 'Rare',
  sakuramasu: 'Rare',
  maanago: 'Rare',
  aigo: 'Rare',
  onagagure: 'Rare',
  // Mythic (trofi raksasa & langka)
  kuromaguro: 'Mythic',
  tachiuo: 'Mythic',
  matoudai: 'Mythic',
  itou: 'Mythic',
  onikasago: 'Mythic',
};

export function classifyFishKitRarity(kitId: string): FishRarityTier {
  return FISH_KIT_RARITY_CLASSIFICATION[kitId] ?? 'Common';
}

export type FishWaterZone = 'harbor' | 'lake';

const FRESHWATER_LAKE_KIT_IDS = new Set<string>([
  'ayu',
  'oikawa',
  'oikawa_female',
  'ugui',
  'funa',
  'wakasagi',
  'dojou',
  'shimadojou',
  'medaka',
  'youkihi',
  'miyuki',
  'yaritanago',
  'koi',
  'nishikigoi',
  'koi_showa',
  'koi_ogon',
  'ranchu',
  'oranda',
  'comet',
  'shubunkin',
  'yamame',
  'iwana',
  'nijimasu',
  'unagi',
  'namazu',
  'itou',
  'blackbass',
  'gar',
  'garra',
  'sakuramasu',
]);

export function classifyFishKitWaterZone(kitId: string): FishWaterZone {
  return FRESHWATER_LAKE_KIT_IDS.has(kitId) ? 'lake' : 'harbor';
}

export const CERRIA_SPECIES_TO_FISH_KIT_ID: Record<string, string> = {
  coral_sardine: 'maiwashi',
  striped_mackerel: 'masaba',
  azure_reef_snapper: 'madai',
  golden_harbor_tuna: 'kuromaguro',
  nebula_coelacanth: 'ishidai',
  oasis_silver_carp: 'bora',
  emerald_oasis_perch: 'suzuki',
  sakura_nishikigoi: 'nishikigoi',
  volt_fin_arapaima: 'shiira',
  astral_dragon_arowana: 'tachiuo',
};

const FISH_KIT_BASE_URL = '/assets/fish-kit/fish/';
const loadedFishIds = new Set<string>();
const inflightLoads = new Map<string, Promise<void>>();

export function resolveFishKitId(speciesId: string): string {
  return CERRIA_SPECIES_TO_FISH_KIT_ID[speciesId] || 'aji';
}

export async function ensureFishKitLoaded(
  speciesOrKitId: string,
  options?: { lo?: boolean },
): Promise<string> {
  const kitId = CERRIA_SPECIES_TO_FISH_KIT_ID[speciesOrKitId] || speciesOrKitId || 'aji';
  const cacheKey = `${kitId}:${options?.lo ? 'lo' : 'hi'}`;
  if (loadedFishIds.has(cacheKey)) return kitId;

  let pending = inflightLoads.get(cacheKey);
  if (!pending) {
    pending = loadFish(FISH_KIT_BASE_URL, [kitId], options)
      .then(() => {
        loadedFishIds.add(cacheKey);
      })
      .finally(() => {
        inflightLoads.delete(cacheKey);
      });
    inflightLoads.set(cacheKey, pending);
  }
  await pending;
  return kitId;
}

export async function createCerriaFishKitActorAsync(
  speciesOrKitId: string,
  lengthCm?: number,
  options?: { lo?: boolean; motion?: string },
): Promise<FishActor> {
  const kitId = await ensureFishKitLoaded(speciesOrKitId, { lo: options?.lo });
  const actor = createFish(kitId, lengthCm, { lo: options?.lo });
  actor.setMotion(options?.motion ?? 'swim');
  return actor;
}
