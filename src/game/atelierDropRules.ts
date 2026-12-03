import type {
  CentralPlazaDepartmentConfig,
  CentralPlazaDepartmentId,
  StoreCatalogItem,
  WestPlazaDepartmentId,
  WestPlazaDepartmentSpec,
} from './shopStorefrontCatalogEngine';

export type AtelierDropStatus = 'upcoming' | 'live' | 'ended';

export type AtelierDropRarity =
  | 'Genesis'
  | 'Couture'
  | 'Signature'
  | 'Heritage'
  | 'Mobility'
  | 'Pavilion'
  | 'Glow'
  | 'Culinary'
  | 'Motion';

export interface AtelierDropCountdown {
  status: AtelierDropStatus;
  remainingMs: number;
  days: number;
  hours: number;
  /** Total remaining hours (`days * 24 + hours`) for compact HRS : MIN : SEC display. */
  totalHours: number;
  minutes: number;
  seconds: number;
  formatted: string;
  /** Compact `02H : 45M : 04S` string used in badges and footer. */
  compactHms: string;
}

export interface AtelierDropWindow {
  cycleIndex: number;
  startsAtMs: number;
  endsAtMs: number;
}

export type AtelierDropSourceDepartment =
  | 'outfits'
  | 'vehicles'
  | 'furniture'
  | 'glow'
  | 'bites_sips'
  | 'red_studio';

export interface AtelierDropEditorialSlot {
  slotId: string;
  sourceDepartment: AtelierDropSourceDepartment;
  title: string;
  editionHeaderLabel: string;
  rarity: AtelierDropRarity;
  priceRespite: number;
  editionCap: number;
  remainingMint: number;
  description: string;
  dropEventLabel: string;
  tokenStandardLabel: string;
  avatarDeliveryLabel: string;
  preferredKeywords: readonly string[];
}

export interface AtelierDropShowcaseItem {
  slotId: string;
  editionHeaderLabel: string;
  rarity: AtelierDropRarity;
  editionCap: number;
  remainingMint: number;
  mintedCount: number;
  mintedPercent: number;
  dropEventLabel: string;
  tokenStandardLabel: string;
  avatarDeliveryLabel: string;
  catalogItem: StoreCatalogItem;
}

export interface AtelierDropEventSpec {
  id: string;
  backLinkLabel: string;
  footerTitle: string;
  eventPillLabel: string;
  title: string;
  curatorLine: string;
  collectionHeading: string;
  collectionBadge: string;
  tokenStandardBadge: string;
  slots: readonly AtelierDropEditorialSlot[];
}

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;

/** 30-day rolling launch window for each seasonal Atelier Drop cycle. */
export const ATELIER_DROP_CYCLE_DURATION_MS = 30 * 24 * MS_PER_HOUR;
const ATELIER_DROP_EPOCH_MS = Date.UTC(2026, 11, 3, 0, 0, 0);

export const HANA_WEST_PLAZA_ATELIER_DROP: AtelierDropEventSpec = {
  id: 'hana-west-plaza-atelier-drop-01',
  backLinkLabel: '← BACK TO WEST PLAZA HOME',
  footerTitle: 'Atelier Drop · Hana NFT Collection',
  eventPillLabel: 'LIMITED-TIME NFT EVENT',
  title: 'Atelier Drop',
  curatorLine: 'CURATED BY HANA · WEST PLAZA COMMERCIAL HUB',
  collectionHeading: 'HANA ATELIER NFT COLLECTION (6 LIMITED EDITIONS)',
  collectionBadge: 'ATELIER GENESIS',
  tokenStandardBadge: 'NEP-245 NFT',
  slots: [
    {
      slotId: 'atelier_drop_01',
      sourceDepartment: 'outfits',
      title: 'Atelier Blaze Crop Top',
      editionHeaderLabel: 'ATELIER DROP · BLAZE EDITION 01/15',
      rarity: 'Genesis',
      priceRespite: 65,
      editionCap: 15,
      remainingMint: 5,
      description:
        'Fiery Blaze Red cropped sweatshirt featuring the signature cutout CERRIA sakura emblem (Women). Numbered Hana West Plaza Atelier NFT edition.',
      dropEventLabel: 'Hana Atelier Blaze Red',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Wardrobe & Personal Bag',
      preferredKeywords: ['blaze crop top', 'crop top', 'blaze'],
    },
    {
      slotId: 'atelier_drop_02',
      sourceDepartment: 'outfits',
      title: 'Atelier Blaze Street Tee',
      editionHeaderLabel: 'ATELIER DROP · BLAZE EDITION 02/15',
      rarity: 'Couture',
      priceRespite: 65,
      editionCap: 15,
      remainingMint: 4,
      description:
        'Fiery Blaze Red relaxed street tee stamped with the crisp white CERRIA sakura crest (Men). Minted as a numbered Atelier collector edition.',
      dropEventLabel: 'Hana Atelier Blaze Red',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Wardrobe & Personal Bag',
      preferredKeywords: ['blaze street tee', 'street tee', 'blaze'],
    },
    {
      slotId: 'atelier_drop_03',
      sourceDepartment: 'outfits',
      title: 'Atelier Blaze White Cap',
      editionHeaderLabel: 'ATELIER DROP · SIGNATURE EDITION 03/15',
      rarity: 'Signature',
      priceRespite: 45,
      editionCap: 15,
      remainingMint: 6,
      description:
        'Crisp white unisex baseball cap embroidered with the fiery red CERRIA sakura emblem. Auto-fits both Women & Men rigs with seamless crown hair tuck.',
      dropEventLabel: 'Hana Atelier Blaze Red',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Wardrobe & Personal Bag',
      preferredKeywords: ['blaze white cap', 'cap', 'headwear'],
    },
    {
      slotId: 'atelier_drop_04',
      sourceDepartment: 'outfits',
      title: 'Atelier White Cotton Shorts',
      editionHeaderLabel: 'ATELIER DROP · HERITAGE EDITION 04/15',
      rarity: 'Heritage',
      priceRespite: 55,
      editionCap: 15,
      remainingMint: 5,
      description:
        'Smooth tailored white cotton-twill shorts with clean pocket stitching, belt loops, and brushed silver button (Women).',
      dropEventLabel: 'Hana Atelier Blaze Red',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Wardrobe & Personal Bag',
      preferredKeywords: ['white cotton shorts', 'smooth cotton', 'shorts'],
    },
    {
      slotId: 'atelier_drop_05',
      sourceDepartment: 'outfits',
      title: 'Atelier White Belted Shorts',
      editionHeaderLabel: 'ATELIER DROP · COUTURE EDITION 05/15',
      rarity: 'Couture',
      priceRespite: 55,
      editionCap: 15,
      remainingMint: 4,
      description:
        'Crisp white tailored cuffed shorts finished with a jet-black leather belt, white belt loops, and warm gold buckle (Men).',
      dropEventLabel: 'Hana Atelier Blaze Red',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Wardrobe & Personal Bag',
      preferredKeywords: ['white belted shorts', 'black belt', 'belted'],
    },
    {
      slotId: 'atelier_drop_06',
      sourceDepartment: 'outfits',
      title: 'Atelier Blaze Court Sneakers',
      editionHeaderLabel: 'ATELIER DROP · RUNWAY EDITION 06/15',
      rarity: 'Signature',
      priceRespite: 60,
      editionCap: 15,
      remainingMint: 3,
      description:
        'Fiery Blaze Red unisex court sneakers finished with crisp white shoelaces and signature red heart lace charm.',
      dropEventLabel: 'Hana Atelier Blaze Red',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Wardrobe & Personal Bag',
      preferredKeywords: ['blaze court sneakers', 'white laces', 'sneakers'],
    },
  ],
};

export const NADIA_CENTRAL_PLAZA_ATELIER_DROP: AtelierDropEventSpec = {
  id: 'nadia-central-plaza-atelier-drop-01',
  backLinkLabel: '← BACK TO CENTRAL PLAZA HOME',
  footerTitle: 'Atelier Drop · Nadia NFT Collection',
  eventPillLabel: 'LIMITED-TIME NFT EVENT',
  title: 'Atelier Drop',
  curatorLine: 'CURATED BY NADIA · CENTRAL PLAZA LIFESTYLE HUB',
  collectionHeading: 'NADIA ATELIER NFT COLLECTION (6 LIMITED EDITIONS)',
  collectionBadge: 'PLAZA GENESIS',
  tokenStandardBadge: 'NEP-245 NFT',
  slots: [
    {
      slotId: 'nadia_drop_01',
      sourceDepartment: 'glow',
      title: 'Atelier Lumière Glow Edit',
      editionHeaderLabel: 'ATELIER DROP · GLOW EDITION 01/15',
      rarity: 'Glow',
      priceRespite: 45,
      editionCap: 15,
      remainingMint: 5,
      description:
        'Limited-time Nadia Central Plaza Beauty Atelier NFT release. Luminous editorial look crafted for Central Plaza twilight promenades with on-chain provenance certificate.',
      dropEventLabel: 'Nadia Plaza Genesis',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Beauty Studio & Personal Bag',
      preferredKeywords: ['atelier', 'glow', 'rose', 'pearl', 'lip'],
    },
    {
      slotId: 'nadia_drop_02',
      sourceDepartment: 'glow',
      title: 'Atelier Velvet Rose Palette',
      editionHeaderLabel: 'ATELIER DROP · GLOW EDITION 02/15',
      rarity: 'Glow',
      priceRespite: 50,
      editionCap: 15,
      remainingMint: 4,
      description:
        'Warm rose-terracotta studio makeup capsule curated by Nadia at Central Plaza Lifestyle Hub. Numbered 15-unit collector edition.',
      dropEventLabel: 'Nadia Plaza Genesis',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Beauty Studio & Personal Bag',
      preferredKeywords: ['blush', 'eye', 'velvet', 'beauty', 'brow'],
    },
    {
      slotId: 'nadia_drop_03',
      sourceDepartment: 'bites_sips',
      title: 'Atelier Gold Matcha Reserve',
      editionHeaderLabel: 'ATELIER DROP · CULINARY EDITION 03/15',
      rarity: 'Culinary',
      priceRespite: 35,
      editionCap: 15,
      remainingMint: 6,
      description:
        'Ceremonial first-harvest Uji matcha & gilded ceramic cup edition from Cerria Bites & Sips, giftable across Central Plaza.',
      dropEventLabel: 'Nadia Plaza Genesis',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Bites & Sips · Personal Bag',
      preferredKeywords: ['matcha', 'latte', 'coffee', 'tea', 'sip'],
    },
    {
      slotId: 'nadia_drop_04',
      sourceDepartment: 'bites_sips',
      title: 'Atelier Glasshouse Tart Box',
      editionHeaderLabel: 'ATELIER DROP · CULINARY EDITION 04/15',
      rarity: 'Culinary',
      priceRespite: 40,
      editionCap: 15,
      remainingMint: 5,
      description:
        'Signature Glasshouse patisserie gift box wrapped in Nadia’s numbered Atelier ribbon for limited-window collectors.',
      dropEventLabel: 'Nadia Plaza Genesis',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'Bites & Sips · Personal Bag',
      preferredKeywords: ['cake', 'tart', 'pastry', 'croissant', 'box', 'gift'],
    },
    {
      slotId: 'nadia_drop_05',
      sourceDepartment: 'red_studio',
      title: 'Atelier Runway Pose Suite',
      editionHeaderLabel: 'ATELIER DROP · MOTION EDITION 05/15',
      rarity: 'Motion',
      priceRespite: 60,
      editionCap: 15,
      remainingMint: 3,
      description:
        'Exclusive RED Studio choreography pose pack curated by Nadia for Central Plaza fountain photo shoots.',
      dropEventLabel: 'Nadia Plaza Genesis',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'RED Studio & Personal Bag',
      preferredKeywords: ['pose', 'motion', 'runway', 'atelier'],
    },
    {
      slotId: 'nadia_drop_06',
      sourceDepartment: 'red_studio',
      title: 'Atelier Starlight Dance Reel',
      editionHeaderLabel: 'ATELIER DROP · DANCE EDITION 06/15',
      rarity: 'Motion',
      priceRespite: 75,
      editionCap: 15,
      remainingMint: 3,
      description:
        'Limited-edition RED Studio headline dance sequence minted strictly during Nadia’s Central Plaza timed drop.',
      dropEventLabel: 'Nadia Plaza Genesis',
      tokenStandardLabel: 'NEP-245 NFT',
      avatarDeliveryLabel: 'RED Studio & Personal Bag',
      preferredKeywords: ['dance', 'groove', 'star', 'studio'],
    },
  ],
};

/**
 * Computes the active rolling Atelier Drop window containing `nowMs`.
 */
export function computeCurrentAtelierDropWindow(nowMs: number): AtelierDropWindow {
  const safeNow = Number.isFinite(nowMs) ? nowMs : ATELIER_DROP_EPOCH_MS;
  const elapsed = safeNow - ATELIER_DROP_EPOCH_MS;
  const cycleIndex = Math.max(0, Math.floor(elapsed / ATELIER_DROP_CYCLE_DURATION_MS));
  const startsAtMs = ATELIER_DROP_EPOCH_MS + cycleIndex * ATELIER_DROP_CYCLE_DURATION_MS;
  const endsAtMs = startsAtMs + ATELIER_DROP_CYCLE_DURATION_MS;
  return {
    cycleIndex: cycleIndex + 1,
    startsAtMs,
    endsAtMs,
  };
}

/**
 * Evaluates event status (`upcoming` | `live` | `ended`) and formats live countdowns.
 */
export function evaluateAtelierDropCountdown(
  nowMs: number,
  startsAtMs: number,
  endsAtMs: number,
): AtelierDropCountdown {
  let status: AtelierDropStatus = 'live';
  let remainingMs = 0;

  if (nowMs < startsAtMs) {
    status = 'upcoming';
    remainingMs = Math.max(0, startsAtMs - nowMs);
  } else if (nowMs >= endsAtMs) {
    status = 'ended';
    remainingMs = 0;
  } else {
    status = 'live';
    remainingMs = Math.max(0, endsAtMs - nowMs);
  }

  const totalSeconds = Math.floor(remainingMs / MS_PER_SECOND);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const totalHours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const compactHms =
    status === 'ended'
      ? 'DROP ENDED'
      : days > 0
        ? `${days}D : ${pad(hours)}H : ${pad(minutes)}M : ${pad(seconds)}S`
        : `${pad(totalHours)}H : ${pad(minutes)}M : ${pad(seconds)}S`;
  const formatted =
    status === 'ended'
      ? 'DROP ENDED'
      : `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;

  return {
    status,
    remainingMs,
    days,
    hours,
    totalHours,
    minutes,
    seconds,
    formatted,
    compactHms,
  };
}

function resolveShowcaseItemsFromDepartmentMap(
  deptMap: Partial<Record<AtelierDropSourceDepartment, { items: readonly StoreCatalogItem[] }>>,
  idPrefix: string,
  eventSpec: AtelierDropEventSpec,
): AtelierDropShowcaseItem[] {
  const usedSourceIds = new Set<string>();
  const resolved: AtelierDropShowcaseItem[] = [];

  for (let idx = 0; idx < eventSpec.slots.length; idx++) {
    const slot = eventSpec.slots[idx];
    const pool = deptMap[slot.sourceDepartment]?.items ?? [];
    if (pool.length === 0) continue;

    const scoreItem = (item: StoreCatalogItem): number => {
      if (usedSourceIds.has(item.id)) return -1;
      const hay = `${item.title} ${item.categoryLabel} ${item.description} ${item.subGroupLabel ?? ''}`.toLowerCase();
      let score = 0;
      if (hay.includes('atelier')) score += 5;
      if (item.subGroupLabel?.toLowerCase() === 'set') score += 3;
      if (
        item.previewGlbPath ||
        item.previewScooterKind ||
        item.previewFurnitureId ||
        item.previewCafeFoodId ||
        item.previewGiftKind ||
        item.previewImageUrl
      ) {
        score += 2;
      }
      for (const kw of slot.preferredKeywords) {
        if (hay.includes(kw)) score += 2;
      }
      return score;
    };

    let bestItem: StoreCatalogItem | null = null;
    let bestScore = -1;
    for (const candidate of pool) {
      const s = scoreItem(candidate);
      if (s > bestScore) {
        bestScore = s;
        bestItem = candidate;
      }
    }
    if (!bestItem) continue;
    usedSourceIds.add(bestItem.id);

    const remainingMint = Math.max(0, Math.min(slot.editionCap, slot.remainingMint));
    const mintedCount = Math.max(0, slot.editionCap - remainingMint);
    const mintedPercent =
      slot.editionCap > 0 ? Math.min(100, Math.round((mintedCount / slot.editionCap) * 100)) : 100;

    const dropCatalogItem: StoreCatalogItem = {
      ...bestItem,
      id: `${idPrefix}_${slot.slotId}`,
      slotIndex: idx,
      title: slot.title,
      categoryLabel: slot.editionHeaderLabel,
      description: slot.description,
      basePriceRespite: slot.priceRespite,
      priceCurrency: 'RESPITE',
      basePriceCercoin: 0,
      escrowStockCount: remainingMint,
      optionTiers: [{ id: 'edition', label: `${slot.editionCap} Editions`, priceDeltaRespite: 0 }],
    };

    resolved.push({
      slotId: slot.slotId,
      editionHeaderLabel: slot.editionHeaderLabel,
      rarity: slot.rarity,
      editionCap: slot.editionCap,
      remainingMint,
      mintedCount,
      mintedPercent,
      dropEventLabel: slot.dropEventLabel,
      tokenStandardLabel: slot.tokenStandardLabel,
      avatarDeliveryLabel: slot.avatarDeliveryLabel,
      catalogItem: dropCatalogItem,
    });
  }

  return resolved;
}

/**
 * Resolves Hana's 6 curated West Plaza Atelier Drop editions against West Plaza departments.
 */
export function resolveAtelierDropShowcaseItems(
  westPlazaDepts: Record<WestPlazaDepartmentId, WestPlazaDepartmentSpec>,
  eventSpec: AtelierDropEventSpec = HANA_WEST_PLAZA_ATELIER_DROP,
): AtelierDropShowcaseItem[] {
  return resolveShowcaseItemsFromDepartmentMap(westPlazaDepts, 'wp', eventSpec);
}

/**
 * Resolves Nadia's 6 curated Central Plaza Atelier Drop editions against Central Plaza departments.
 */
export function resolveCentralPlazaAtelierDropShowcaseItems(
  centralPlazaDepts: Record<CentralPlazaDepartmentId, CentralPlazaDepartmentConfig>,
  eventSpec: AtelierDropEventSpec = NADIA_CENTRAL_PLAZA_ATELIER_DROP,
): AtelierDropShowcaseItem[] {
  return resolveShowcaseItemsFromDepartmentMap(centralPlazaDepts, 'cp', eventSpec);
}
