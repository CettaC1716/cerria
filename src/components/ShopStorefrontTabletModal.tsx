import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Armchair,
  ArrowLeft,
  ArrowUpRight,
  Bike,
  Building2,
  CalendarDays,
  Check,
  Coffee,
  Disc3,
  Eye,
  EyeOff,
  Home,
  Lock,
  Package,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import {
  clearWalletPinUnlockSession,
  DEFAULT_WALLET_PIN_SESSION_DURATION,
  formatWalletPinSessionRemaining,
  hasWalletPinConfigured,
  readActiveWalletPinUnlockSession,
  saveWalletPinUnlockSession,
  verifyWalletPin,
  WALLET_PIN_MAX_LENGTH,
  WALLET_PIN_MIN_LENGTH,
  WALLET_PIN_SESSION_DURATION_OPTIONS,
  type WalletPinSessionDurationId,
} from '../lib/walletPinLock';
import {
  CITY_RENTAL_LOTS,
  SHOP_BUILDING_FORMS,
  type ShopBuildingFormId,
  type ShopBuildingFormSpec,
} from '../game/cerriaCityRentalLotsRules';
import {
  buildCentralPlazaDepartments,
  buildOwnerWalletStockCandidates,
  buildWestPlazaDepartments,
  computeAtomicSaleSettlement,
  createDefaultLotStorefrontConfig,
  SHOP_BUILDING_THEMES,
  type CentralPlazaDepartmentId,
  type LotStorefrontConfig,
  type StoreCatalogItem,
  type StoreProduct3DArchetype,
  type StoreProductOptionTier,
  type WestPlazaDepartmentId,
} from '../game/shopStorefrontCatalogEngine';
import {
  DEFAULT_WARDROBE_ANIM_SET_ID,
  EMPTY_WARDROBE_DRAFT,
  applyItemSelectionToDraft,
  getWardrobeCatalogItemById,
  isWardrobeItemOwned,
  loadExternalWardrobeCatalogs,
  sanitizeDraftToOwnedOnly,
  type WardrobeCatalogItem,
  type WardrobeOutfitDraft,
} from '../game/cerriaWardrobeStudioRules';
import {
  ShopBuilding3DDiorama,
  ShopProduct3DTurntable,
  StorefrontAvatarTryOnStage,
  type ShopBuildingDioramaViewPreset,
  type StorefrontTriedOnPieceSummary,
} from './ShopProduct3DTurntable';
import { getOrRenderScooterPortraitUrl } from './UrbanScooterShowroomModal';
import { getOrRenderFurniturePortraitUrl } from './Furniture3dThumbnail';
import {
  getCachedWardrobeItemThumbnail,
  renderWardrobeItemThumbnail,
} from './wardrobe3dThumbnailRasterizer';
import {
  getCachedMotionSilhouetteThumbnail,
  renderMotionSilhouetteThumbnail,
} from '../game/shopMotionSilhouetteRenderer';
import { soundEngine } from '../game/audio';
import {
  HANA_WEST_PLAZA_ATELIER_DROP,
  NADIA_CENTRAL_PLAZA_ATELIER_DROP,
  computeCurrentAtelierDropWindow,
  evaluateAtelierDropCountdown,
  resolveAtelierDropShowcaseItems,
  resolveCentralPlazaAtelierDropShowcaseItems,
} from '../game/atelierDropRules';

export interface ShopStorefrontTabletModalProps {
  lotId: string;
  buildingFormId: ShopBuildingFormId;
  config: LotStorefrontConfig;
  isOwner: boolean;
  ownerAccountId: string;
  visitorAccountId: string;
  respiteBalance: number;
  /** Player CYON balance — CYON-denominated listings (West Plaza wardrobe outfits) settle against it. */
  cyonBalance?: number;
  ownedMerchantItemIds: readonly string[];
  /** Owned Wardrobe apparel IDs (used to mark owned outfits with a green checkmark). */
  ownedApparelIds?: readonly string[];
  /** Player's currently active avatar gender so unisex try-on defaults to match the player. */
  playerAvatarGender?: 'male' | 'female';
  /** Player's currently equipped wardrobe drafts by gender so 3D try-on plays the player's equipped idle animation. */
  playerEquippedDraftByGender?: Record<'male' | 'female', WardrobeOutfitDraft>;
  billboardLogoUrl: string | null;
  leaseExpiresText: string;
  isGracePeriod: boolean;
  termDays: number;
  onClose: () => void;
  onUpdateConfig: (nextConfig: LotStorefrontConfig) => void;
  onUpdateBillboardLogo: (logoUrl: string | null) => void;
  onAtomicPurchase: (params: {
    items: Array<{
      item: StoreCatalogItem;
      colorLabel: string;
      tierLabel: string;
      unitPriceRespite: number;
      quantity: number;
    }>;
    grossRespite: number;
    ownerSettledRespite: number;
    cityFeeRespite: number;
  }) => void;
  /**
   * Settles a purchase of CYON-denominated listings (priceCurrency 'CYON',
   * e.g. West Plaza wardrobe outfits) against the player's CYON balance.
   * RESPITE listings keep using onAtomicPurchase.
   */
  onCyonPurchase?: (params: {
    items: Array<{
      item: StoreCatalogItem;
      colorLabel: string;
      tierLabel: string;
      unitPriceCyon: number;
      quantity: number;
    }>;
    grossCyon: number;
  }) => void;
  onExtendLease: () => void;
  onEndLease: () => void;
  onRemoveBuilding: () => void;
  /** Optional quick-launch buttons for District Flagship catalogs. */
  districtStudioActions?: Array<{
    id: string;
    label: string;
    badge: string;
    onSelect: () => void;
  }>;
  /** Optional initial store to open directly in West Plaza (omit or null to open mixed Home). */
  initialWestPlazaDepartment?: WestPlazaDepartmentId | null;
}

type StoreItemCurrency = 'RESPITE' | 'CYON';

/** Settlement currency of a catalog listing; absent priceCurrency means RESPITE. */
const storeItemCurrency = (item: StoreCatalogItem): StoreItemCurrency =>
  item.priceCurrency ?? 'RESPITE';

/**
 * Shelf unit price in the item's own settlement currency. Option tiers only
 * carry RESPITE deltas, so CYON listings price straight from basePriceCyon.
 */
const storeItemUnitPrice = (
  item: StoreCatalogItem,
  tier?: StoreProductOptionTier | null,
): number =>
  storeItemCurrency(item) === 'CYON'
    ? Math.max(0, item.basePriceCyon ?? 0)
    : Math.max(0, item.basePriceRespite + (tier?.priceDeltaRespite ?? 0));

/** "1,250 RESPITE" / "300 CerCoins" style shelf label in the item's own currency. */
const storeItemPriceLabel = (item: StoreCatalogItem): string =>
  `${storeItemUnitPrice(item).toLocaleString()} ${storeItemCurrency(item) === 'CYON' ? 'CerCoins' : 'RESPITE'}`;

type TabletTabId = 'home' | 'atelier_drop' | 'catalog' | 'shop' | 'bag' | 'manage';

interface BagLineItem {
  key: string;
  itemId: string;
  colorId: string;
  tierId: string;
  quantity: number;
}

const ARCHETYPE_OPTIONS: Array<{ id: StoreProduct3DArchetype; label: string }> = [
  { id: 'tailored_coat', label: 'Tailored Coat (Mannequin)' },
  { id: 'classic_blazer', label: 'Classic Blazer (Mannequin)' },
  { id: 'leather_satchel', label: 'Leather Bag' },
  { id: 'pleated_dress', label: 'Pleated Dress (Mannequin)' },
  { id: 'fedora_hat', label: 'Fedora Hat' },
  { id: 'knit_cardigan', label: 'Knit Cardigan (Mannequin)' },
  { id: 'pro_gamepad', label: 'Pro Wireless Gamepad' },
  { id: 'anc_headset', label: 'Studio ANC Headset' },
  { id: 'ultrabook_laptop', label: 'Ultrabook 15" Laptop' },
  { id: 'flagship_phone', label: '5G Flagship Phone' },
  { id: 'pulse_earbuds', label: 'Wireless Earbuds Case' },
  { id: 'hifi_speaker', label: 'Hi-Fi Studio Speaker' },
  { id: 'pourover_carafe', label: 'Pour-Over Glass Carafe' },
  { id: 'espresso_tin', label: 'Artisan Roast Tin' },
  { id: 'ceramic_mug_set', label: 'Stoneware Ceramic Vessel' },
  { id: 'botanical_diffuser', label: 'Apothecary Reed Diffuser' },
  { id: 'matcha_whisk_kit', label: 'Ceremonial Matcha Bowl' },
  { id: 'linen_apron', label: 'Workshop Linen Apron' },
];

/**
 * Crisp editorial product illustration badge used in Bestsellers, Featured Goods,
 * and the bottom 6-item collection strip.
 */
const ProductArchetypeArtwork: React.FC<{
  archetype: StoreProduct3DArchetype;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  sizeClass?: string;
}> = ({ archetype, primaryHex, secondaryHex, accentHex, sizeClass = 'w-12 h-12' }) => {
  return (
    <div
      className={`${sizeClass} rounded-full bg-[#EFE7DA] flex items-center justify-center shrink-0 relative overflow-hidden`}
    >
      <svg viewBox="0 0 64 64" className="w-4/5 h-4/5" aria-hidden="true">
        {(archetype === 'tailored_coat' ||
          archetype === 'classic_blazer' ||
          archetype === 'knit_cardigan' ||
          archetype === 'linen_apron') && (
          <g>
            <path
              d="M21 15 L27 11 L37 11 L43 15 L51 24 L45 30 L41 24 L41 51 L23 51 L23 24 L19 30 L13 24 Z"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d="M27 11 L32 25 L37 11"
              fill="none"
              stroke={secondaryHex}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <rect x="23" y="31" width="18" height="3.5" rx="1.5" fill={accentHex} />
          </g>
        )}

        {archetype === 'pleated_dress' && (
          <g>
            <path
              d="M25 13 L39 13 L37 27 L47 51 L17 51 L27 27 Z"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <rect x="26" y="25.5" width="12" height="3.2" rx="1.5" fill={accentHex} />
            <line x1="28" y1="29" x2="24" y2="50" stroke={secondaryHex} strokeWidth="1.6" />
            <line x1="36" y1="29" x2="40" y2="50" stroke={secondaryHex} strokeWidth="1.6" />
          </g>
        )}

        {archetype === 'leather_satchel' && (
          <g>
            <path
              d="M25 21 C25 15, 39 15, 39 21"
              fill="none"
              stroke={secondaryHex}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <rect
              x="14"
              y="21"
              width="36"
              height="27"
              rx="6"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <path
              d="M14 25 L50 25 L47 36 L17 36 Z"
              fill={secondaryHex}
              stroke="#231812"
              strokeWidth="1.8"
            />
            <rect x="29" y="33" width="6" height="6" rx="1.5" fill={accentHex} />
          </g>
        )}

        {archetype === 'fedora_hat' && (
          <g>
            <ellipse
              cx="32"
              cy="41"
              rx="22"
              ry="6.5"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <path
              d="M19 39 L22 22 C26 19, 38 19, 42 22 L45 39 Z"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <rect x="20" y="34" width="24" height="4.5" rx="1.5" fill={secondaryHex} />
          </g>
        )}

        {archetype === 'pro_gamepad' && (
          <g>
            <path
              d="M18 23 L46 23 C51 23, 53 38, 48 45 C44 49, 40 42, 37 38 L27 38 C24 42, 20 49, 16 45 C11 38, 13 23, 18 23 Z"
              fill={primaryHex}
              stroke="#18202C"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="31" r="3.8" fill={secondaryHex} stroke={accentHex} strokeWidth="1.8" />
            <circle cx="39" cy="33" r="3.8" fill={secondaryHex} stroke={accentHex} strokeWidth="1.8" />
            <circle cx="43" cy="27" r="1.8" fill={accentHex} />
          </g>
        )}

        {archetype === 'anc_headset' && (
          <g>
            <path
              d="M17 36 L17 29 C17 18, 47 18, 47 29 L47 36"
              fill="none"
              stroke={primaryHex}
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <rect
              x="13"
              y="32"
              width="8"
              height="15"
              rx="4"
              fill={primaryHex}
              stroke={accentHex}
              strokeWidth="1.8"
            />
            <rect
              x="43"
              y="32"
              width="8"
              height="15"
              rx="4"
              fill={primaryHex}
              stroke={accentHex}
              strokeWidth="1.8"
            />
          </g>
        )}

        {archetype === 'ultrabook_laptop' && (
          <g>
            <rect
              x="15"
              y="17"
              width="34"
              height="23"
              rx="3"
              fill={secondaryHex}
              stroke={primaryHex}
              strokeWidth="2.4"
            />
            <path d="M18 36 L46 21 L46 37 Z" fill={accentHex} opacity="0.75" />
            <path
              d="M10 41 L54 41 L50 46 L14 46 Z"
              fill={primaryHex}
              stroke="#18202C"
              strokeWidth="2"
            />
          </g>
        )}

        {(archetype === 'flagship_phone' ||
          archetype === 'pulse_earbuds' ||
          archetype === 'hifi_speaker') && (
          <g>
            <rect
              x="21"
              y="13"
              width="22"
              height="38"
              rx="4.5"
              fill={primaryHex}
              stroke="#18202C"
              strokeWidth="2.2"
            />
            <circle cx="32" cy="25" r="4.5" fill={secondaryHex} stroke={accentHex} strokeWidth="1.8" />
            <circle cx="32" cy="39" r="6" fill={secondaryHex} stroke={accentHex} strokeWidth="1.8" />
          </g>
        )}

        {(archetype === 'pourover_carafe' ||
          archetype === 'espresso_tin' ||
          archetype === 'ceramic_mug_set' ||
          archetype === 'botanical_diffuser' ||
          archetype === 'matcha_whisk_kit') && (
          <g>
            <path
              d="M23 16 L41 16 L37 28 L44 47 L20 47 L27 28 Z"
              fill={primaryHex}
              stroke="#1E2A23"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <rect x="25" y="25" width="14" height="6" rx="2" fill={secondaryHex} />
            <circle cx="32" cy="38" r="4" fill={accentHex} />
          </g>
        )}

        {archetype === 'urban_scooter' && (
          <g>
            <circle cx="19" cy="44" r="6" fill={secondaryHex} stroke="#231812" strokeWidth="2.2" />
            <circle cx="45" cy="44" r="6" fill={secondaryHex} stroke="#231812" strokeWidth="2.2" />
            <path
              d="M17 36 L34 36 L41 21 L47 21"
              fill="none"
              stroke="#231812"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect
              x="14"
              y="28"
              width="18"
              height="9"
              rx="4"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2"
            />
            <rect x="17" y="25" width="12" height="4" rx="2" fill={secondaryHex} />
            <circle cx="43" cy="25" r="2.8" fill={accentHex} />
          </g>
        )}

        {(archetype === 'apartment_deed' || archetype === 'shop_building') && (
          <g>
            <rect
              x="14"
              y="18"
              width="36"
              height="32"
              rx="3"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <rect x="11" y="14" width="42" height="6" rx="2" fill={secondaryHex} stroke="#231812" strokeWidth="1.8" />
            <rect x="20" y="24" width="9" height="8" rx="1.5" fill={accentHex} stroke="#231812" strokeWidth="1.5" />
            <rect x="35" y="24" width="9" height="8" rx="1.5" fill={accentHex} stroke="#231812" strokeWidth="1.5" />
            <rect x="27" y="38" width="10" height="12" rx="1.5" fill={secondaryHex} />
          </g>
        )}

        {archetype === 'lounge_furniture' && (
          <g>
            <rect
              x="14"
              y="22"
              width="36"
              height="14"
              rx="5"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <rect
              x="11"
              y="31"
              width="42"
              height="12"
              rx="4"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <rect x="20" y="25" width="10" height="7" rx="2" fill={accentHex} />
            <line x1="16" y1="43" x2="16" y2="50" stroke={secondaryHex} strokeWidth="2.8" strokeLinecap="round" />
            <line x1="48" y1="43" x2="48" y2="50" stroke={secondaryHex} strokeWidth="2.8" strokeLinecap="round" />
          </g>
        )}

        {archetype === 'beauty_palette' && (
          <g>
            <rect
              x="14"
              y="18"
              width="36"
              height="28"
              rx="5"
              fill={secondaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <circle cx="25" cy="27" r="4.5" fill={primaryHex} />
            <circle cx="39" cy="27" r="4.5" fill={accentHex} />
            <circle cx="25" cy="38" r="4.5" fill={accentHex} />
            <circle cx="39" cy="38" r="4.5" fill={primaryHex} />
          </g>
        )}

        {archetype === 'flower_bouquet' && (
          <g>
            <path
              d="M22 31 L42 31 L36 52 L28 52 Z"
              fill={accentHex}
              stroke="#231812"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="24" r="7" fill={primaryHex} stroke="#231812" strokeWidth="1.8" />
            <circle cx="40" cy="24" r="7" fill={primaryHex} stroke="#231812" strokeWidth="1.8" />
            <circle cx="32" cy="18" r="8" fill={primaryHex} stroke="#231812" strokeWidth="1.8" />
            <circle cx="32" cy="18" r="3" fill={secondaryHex} />
          </g>
        )}

        {archetype === 'gift_box' && (
          <g>
            <rect
              x="16"
              y="24"
              width="32"
              height="24"
              rx="4"
              fill={primaryHex}
              stroke="#231812"
              strokeWidth="2.2"
            />
            <rect
              x="14"
              y="19"
              width="36"
              height="7"
              rx="2.5"
              fill={secondaryHex}
              stroke="#231812"
              strokeWidth="2"
            />
            <rect x="29" y="19" width="6" height="29" fill={accentHex} />
            <circle cx="27" cy="15" r="4" fill="none" stroke={accentHex} strokeWidth="2.5" />
            <circle cx="37" cy="15" r="4" fill="none" stroke={accentHex} strokeWidth="2.5" />
          </g>
        )}

        {archetype === 'motion_pose' && (
          <g fill="#111318">
            <ellipse cx="32" cy="56" rx="10" ry="2.2" fill="#111318" opacity="0.14" />
            <circle cx="33" cy="14" r="4.8" />
            <path d="M27.5 21.5 C29.5 19.8 36.5 19.8 38.2 22.5 L37.2 35.2 L28.4 35.2 Z" />
            <path
              d="M28.4 22.6 L23.2 17.4 L28.2 13.8"
              fill="none"
              stroke="#111318"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M37.4 23.2 L39.2 33.4 L37.6 37.8"
              fill="none"
              stroke="#111318"
              strokeWidth="3.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M30.2 34.8 L28.6 52.8 M35.6 34.8 L39.2 53.5"
              fill="none"
              stroke="#111318"
              strokeWidth="3.8"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
};

/**
 * Architectural Building Diorama with custom rooftop billboard & streetlamp silhouette
 * that anchors the center of the `Home` view and glides to the bottom-left with
 * the cursive `"you are here"` badge in the `Shop` view.
 */
const ArchitecturalBuildingDiorama: React.FC<{
  formSpec: ShopBuildingFormSpec;
  customGlbPath?: string;
  customDioramaMode?: 'lot_glb' | 'west_plaza_arcade' | 'central_plaza_trio';
  brandName: string;
  brandCategory: string;
  accentHex: string;
  billboardLogoUrl: string | null;
  compact?: boolean;
  fullBleed?: boolean;
  viewPreset?: ShopBuildingDioramaViewPreset;
  cornerAnchorRef?: React.RefObject<HTMLDivElement | null>;
}> = ({
  formSpec,
  customGlbPath,
  customDioramaMode = 'lot_glb',
  brandName,
  brandCategory,
  accentHex,
  billboardLogoUrl,
  compact = false,
  fullBleed = false,
  viewPreset = 'home',
  cornerAnchorRef,
}) => {
  return (
    <ShopBuilding3DDiorama
      formSpec={formSpec}
      customGlbPath={customGlbPath}
      customDioramaMode={customDioramaMode}
      brandName={brandName}
      brandCategory={brandCategory}
      accentHex={accentHex}
      billboardLogoUrl={billboardLogoUrl}
      compact={compact}
      fullBleed={fullBleed}
      viewPreset={viewPreset}
      cornerAnchorRef={cornerAnchorRef}
    />
  );
};

const CatalogItemThumbnail: React.FC<{
  item: StoreCatalogItem;
  fallbackPrimaryHex: string;
  fallbackSecondaryHex: string;
  fallbackAccentHex: string;
  sizeClass?: string;
}> = ({
  item,
  fallbackPrimaryHex,
  fallbackSecondaryHex,
  fallbackAccentHex,
  sizeClass = 'w-12 h-12',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const outfitGlbPath =
    item.previewGlbPath &&
    (item.previewGlbPath.includes('/assets/outfit/') ||
      item.previewGlbPath.includes('/assets/houses/'))
      ? item.previewGlbPath
      : null;
  const motionItemId =
    item.archetype3d === 'motion_pose' && item.linkedInventoryItemId
      ? item.linkedInventoryItemId
      : null;

  const [glbThumbUrl, setGlbThumbUrl] = useState<string | null>(() => {
    if (outfitGlbPath) return getCachedWardrobeItemThumbnail(outfitGlbPath);
    if (motionItemId) return getCachedMotionSilhouetteThumbnail(motionItemId);
    return null;
  });

  useEffect(() => {
    if (!outfitGlbPath && !motionItemId) {
      setGlbThumbUrl(null);
      return;
    }
    const cached = outfitGlbPath
      ? getCachedWardrobeItemThumbnail(outfitGlbPath)
      : getCachedMotionSilhouetteThumbnail(motionItemId);
    if (cached) {
      setGlbThumbUrl(cached);
      return;
    }
    setGlbThumbUrl(null);
    const el = containerRef.current;
    let cancelled = false;

    const triggerRender = () => {
      const renderPromise = outfitGlbPath
        ? renderWardrobeItemThumbnail(outfitGlbPath)
        : renderMotionSilhouetteThumbnail(motionItemId);
      void renderPromise.then((url) => {
        if (!cancelled && url) {
          setGlbThumbUrl(url);
        }
      });
    };

    if (el && typeof IntersectionObserver !== 'undefined') {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            obs.disconnect();
            triggerRender();
          }
        },
        { rootMargin: '160px' },
      );
      obs.observe(el);
      return () => {
        cancelled = true;
        obs.disconnect();
      };
    }

    triggerRender();
    return () => {
      cancelled = true;
    };
  }, [outfitGlbPath, motionItemId]);

  const portraitSrc = useMemo(() => {
    if (item.previewImageUrl) return item.previewImageUrl;
    if (glbThumbUrl) return glbThumbUrl;
    if (item.previewScooterKind) return getOrRenderScooterPortraitUrl(item.previewScooterKind);
    if (item.previewFurnitureId) return getOrRenderFurniturePortraitUrl(item.previewFurnitureId);
    return '';
  }, [item.previewImageUrl, glbThumbUrl, item.previewScooterKind, item.previewFurnitureId]);

  if (portraitSrc) {
    const isBeautyThumb =
      Boolean(item.previewThumbFlipY) || portraitSrc.includes('/assets/beauty/');
    const isMotionThumb = Boolean(motionItemId && glbThumbUrl && portraitSrc === glbThumbUrl);
    const isOutfitThumb = Boolean(outfitGlbPath && glbThumbUrl && portraitSrc === glbThumbUrl);
    return (
      <div
        ref={containerRef}
        className={`${sizeClass} rounded-xl overflow-hidden ${
          isBeautyThumb || isMotionThumb ? 'bg-[#FAF6F0]' : 'bg-[#F3ECE1]'
        } border border-black/10 flex items-center justify-center shrink-0`}
      >
        <img
          src={portraitSrc}
          alt={item.title}
          className={`w-full h-full ${
            item.previewImageUrl && !isBeautyThumb && !isOutfitThumb && !isMotionThumb
              ? 'object-cover'
              : isMotionThumb
                ? 'object-contain p-0.5'
                : 'object-contain p-1'
          } ${item.previewThumbFlipY ? 'scale-y-[-1]' : ''}`}
        />
      </div>
    );
  }

  const col = item.colorVariants[0];
  return (
    <div ref={containerRef} className="shrink-0 flex items-center justify-center">
      <ProductArchetypeArtwork
        archetype={item.archetype3d}
        primaryHex={col?.primaryHex ?? fallbackPrimaryHex}
        secondaryHex={col?.secondaryHex ?? fallbackSecondaryHex}
        accentHex={col?.accentHex ?? fallbackAccentHex}
        sizeClass={sizeClass}
      />
    </div>
  );
};

export const ShopStorefrontTabletModal: React.FC<ShopStorefrontTabletModalProps> = ({
  lotId,
  buildingFormId,
  config,
  isOwner,
  ownerAccountId,
  visitorAccountId,
  respiteBalance,
  cyonBalance = 0,
  ownedMerchantItemIds,
  ownedApparelIds = [],
  playerAvatarGender = 'female',
  playerEquippedDraftByGender,
  billboardLogoUrl,
  leaseExpiresText,
  isGracePeriod,
  termDays,
  onClose,
  onUpdateConfig,
  onUpdateBillboardLogo,
  onAtomicPurchase,
  onCyonPurchase,
  onExtendLease,
  onEndLease,
  onRemoveBuilding,
  districtStudioActions,
  initialWestPlazaDepartment,
}) => {
  const isWestPlazaHub = lotId === 'WEST-PLAZA';
  const isCentralPlazaHub = lotId === 'CENTRAL-PLAZA';
  const isDistrictHub = isWestPlazaHub || isCentralPlazaHub;
  const shopDioramaAnchorRef = useRef<HTMLDivElement | null>(null);
  const [wardrobeCatalogRevision, setWardrobeCatalogRevision] = useState(0);
  useEffect(() => {
    if (!isDistrictHub) return;
    let active = true;
    void loadExternalWardrobeCatalogs().then((count) => {
      if (active && count > 0) {
        setWardrobeCatalogRevision((r) => r + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [isDistrictHub]);

  const westPlazaDepts = useMemo(() => {
    void wardrobeCatalogRevision;
    return buildWestPlazaDepartments();
  }, [wardrobeCatalogRevision]);
  const centralPlazaDepts = useMemo(() => {
    void wardrobeCatalogRevision;
    return buildCentralPlazaDepartments();
  }, [wardrobeCatalogRevision]);

  const [activeWestPlazaDept, setActiveWestPlazaDept] = useState<WestPlazaDepartmentId>(
    initialWestPlazaDepartment ?? 'outfits',
  );
  const [activeCentralPlazaDept, setActiveCentralPlazaDept] =
    useState<CentralPlazaDepartmentId>('glow');
  const [activeSubGroupFilter, setActiveSubGroupFilter] = useState<string>('All');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [filterOpen, setFilterOpen] = useState<boolean>(false);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);
  const [genderFilter, setGenderFilter] = useState<'all' | 'male' | 'female'>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'owned' | 'unowned'>('all');
  const [priceRangeFilter, setPriceRangeFilter] = useState<
    'all' | 'free' | '1_15' | '16_25' | '26_35' | '36_plus'
  >('all');
  const [minPriceInput, setMinPriceInput] = useState<string>('');
  const [maxPriceInput, setMaxPriceInput] = useState<string>('');
  const [visibleStripCount, setVisibleStripCount] = useState<number>(48);

  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDownOutside = (e: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDownOutside);
    return () => window.removeEventListener('mousedown', onPointerDownOutside);
  }, [filterOpen]);

  const [activeTab, setActiveTab] = useState<TabletTabId>(() =>
    isWestPlazaHub && initialWestPlazaDepartment ? 'shop' : 'home',
  );
  const [atelierDropNowMs, setAtelierDropNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!isDistrictHub) return;
    setAtelierDropNowMs(Date.now());
    const id = window.setInterval(() => {
      setAtelierDropNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isDistrictHub]);

  const activeAtelierDropSpec = isCentralPlazaHub
    ? NADIA_CENTRAL_PLAZA_ATELIER_DROP
    : HANA_WEST_PLAZA_ATELIER_DROP;

  const atelierDropWindow = useMemo(
    () => computeCurrentAtelierDropWindow(atelierDropNowMs),
    [atelierDropNowMs],
  );
  const atelierDropCountdown = useMemo(
    () =>
      evaluateAtelierDropCountdown(
        atelierDropNowMs,
        atelierDropWindow.startsAtMs,
        atelierDropWindow.endsAtMs,
      ),
    [atelierDropNowMs, atelierDropWindow.startsAtMs, atelierDropWindow.endsAtMs],
  );
  const atelierDropShowcaseItems = useMemo(
    () =>
      isWestPlazaHub
        ? resolveAtelierDropShowcaseItems(westPlazaDepts, HANA_WEST_PLAZA_ATELIER_DROP)
        : isCentralPlazaHub
          ? resolveCentralPlazaAtelierDropShowcaseItems(
              centralPlazaDepts,
              NADIA_CENTRAL_PLAZA_ATELIER_DROP,
            )
          : [],
    [isWestPlazaHub, isCentralPlazaHub, westPlazaDepts, centralPlazaDepts],
  );
  const [selectedAtelierDropSlotId, setSelectedAtelierDropSlotId] = useState<string>(
    activeAtelierDropSpec.slots[0]?.slotId ?? 'atelier_drop_01',
  );
  const activeAtelierDropEntry = useMemo(
    () =>
      atelierDropShowcaseItems.find((entry) => entry.slotId === selectedAtelierDropSlotId) ??
      atelierDropShowcaseItems[0] ??
      null,
    [atelierDropShowcaseItems, selectedAtelierDropSlotId],
  );

  // 3D Avatar Try-On state (Mix & Match across outfit slots + Auto-Rig Gender + Auto-Return to Building on non-outfit tabs)
  const [isAvatarTryOnOpen, setIsAvatarTryOnOpen] = useState<boolean>(false);
  const [activeTryOnGender, setActiveTryOnGender] = useState<'male' | 'female'>(
    () => playerAvatarGender,
  );
  const [tryOnDraftByGender, setTryOnDraftByGender] = useState<
    Record<'male' | 'female', WardrobeOutfitDraft>
  >(() => ({
    male: { ...EMPTY_WARDROBE_DRAFT },
    female: { ...EMPTY_WARDROBE_DRAFT },
  }));

  // Keep default try-on gender synced with player's avatar when idle and unfiltered
  useEffect(() => {
    if (!isAvatarTryOnOpen && genderFilter === 'all') {
      setActiveTryOnGender(playerAvatarGender);
    }
  }, [playerAvatarGender, isAvatarTryOnOpen, genderFilter]);

  // Merge the player's currently equipped animation style into the 3D try-on draft (without polluting tried-on item chips)
  const tryOnStageDraft = useMemo<WardrobeOutfitDraft>(() => {
    void wardrobeCatalogRevision;
    const baseDraft = tryOnDraftByGender[activeTryOnGender];
    const equippedSource =
      playerEquippedDraftByGender?.[playerAvatarGender] ??
      playerEquippedDraftByGender?.[activeTryOnGender] ??
      null;
    if (!equippedSource) return baseDraft;
    const ownedEquipped = sanitizeDraftToOwnedOnly(
      equippedSource,
      ownedApparelIds,
      playerAvatarGender,
    );
    return {
      ...baseDraft,
      animSetId: ownedEquipped.animSetId ?? DEFAULT_WARDROBE_ANIM_SET_ID,
      dancePoseId: ownedEquipped.dancePoseId ?? null,
      stylePoseId: ownedEquipped.stylePoseId ?? null,
      styleActionId: ownedEquipped.styleActionId ?? null,
    };
  }, [
    wardrobeCatalogRevision,
    tryOnDraftByGender,
    activeTryOnGender,
    playerEquippedDraftByGender,
    playerAvatarGender,
    ownedApparelIds,
  ]);
  const [tryOnStoreItemByWardrobeId, setTryOnStoreItemByWardrobeId] = useState<
    Record<string, { storeItemId: string; title: string; slotLabel: string }>
  >({});

  const isTryOnSupportedDepartment =
    activeTab === 'shop' &&
    (isWestPlazaHub
      ? activeWestPlazaDept === 'outfits'
      : isCentralPlazaHub
        ? activeCentralPlazaDept === 'glow'
        : true);

  useEffect(() => {
    if (!isTryOnSupportedDepartment && isAvatarTryOnOpen) {
      setIsAvatarTryOnOpen(false);
    }
  }, [isTryOnSupportedDepartment, isAvatarTryOnOpen]);

  const showAvatarTryOnStage = isAvatarTryOnOpen && isTryOnSupportedDepartment;

  const dioramaViewPreset: ShopBuildingDioramaViewPreset =
    activeTab === 'home'
      ? 'home'
      : (activeTab === 'shop' && !showAvatarTryOnStage) || activeTab === 'atelier_drop'
        ? 'shop_corner'
        : 'hidden';
  const isDioramaInteractiveTab =
    activeTab === 'home' ||
    (activeTab === 'shop' && !showAvatarTryOnStage) ||
    activeTab === 'atelier_drop';
  useEffect(() => {
    if (isWestPlazaHub && initialWestPlazaDepartment) {
      setActiveWestPlazaDept(initialWestPlazaDepartment);
      const firstItem = westPlazaDepts[initialWestPlazaDepartment]?.items[0];
      if (firstItem) setSelectedItemId(firstItem.id);
      setActiveSubGroupFilter('All');
      setActiveTab('shop');
    }
  }, [isWestPlazaHub, initialWestPlazaDepartment, westPlazaDepts]);

  const activeWestDept = westPlazaDepts[activeWestPlazaDept];
  const activeCentralDept = centralPlazaDepts[activeCentralPlazaDept];
  const activeDistrictDept = isWestPlazaHub ? activeWestDept : activeCentralDept;

  const ownedMerchantSet = useMemo(() => new Set(ownedMerchantItemIds), [ownedMerchantItemIds]);
  const ownedApparelSet = useMemo(() => new Set(ownedApparelIds), [ownedApparelIds]);

  const isStoreItemOwned = useCallback(
    (item: StoreCatalogItem): boolean => {
      const invId = item.linkedInventoryItemId;
      if (!invId) return false;
      if (ownedApparelSet.has(invId) || ownedMerchantSet.has(invId)) return true;
      const wardrobeItem = getWardrobeCatalogItemById(invId);
      if (wardrobeItem) {
        return isWardrobeItemOwned(wardrobeItem, ownedApparelIds);
      }
      return false;
    },
    [ownedApparelIds, ownedApparelSet, ownedMerchantSet],
  );

  const resolveItemGender = useCallback((item: StoreCatalogItem): 'male' | 'female' | 'unisex' => {
    if (item.itemGender) return item.itemGender;
    const cat = item.categoryLabel.toUpperCase();
    if (cat.includes('WOMEN') || cat.includes('FEMALE')) return 'female';
    if (cat.includes('MEN') || cat.includes('MALE')) return 'male';
    const fitSpec = item.previewSpecs?.find((s) => s.label.toLowerCase() === 'fit')?.value ?? '';
    if (/female|women/i.test(fitSpec)) return 'female';
    if (/male|men/i.test(fitSpec)) return 'male';
    return 'unisex';
  }, []);

  const westPlazaDeptByItemId = useMemo(() => {
    const map: Record<string, WestPlazaDepartmentId> = {};
    (Object.keys(westPlazaDepts) as WestPlazaDepartmentId[]).forEach((deptId) => {
      westPlazaDepts[deptId].items.forEach((it) => {
        map[it.id] = deptId;
      });
    });
    return map;
  }, [westPlazaDepts]);

  const centralPlazaDeptByItemId = useMemo(() => {
    const map: Record<string, CentralPlazaDepartmentId> = {};
    (Object.keys(centralPlazaDepts) as CentralPlazaDepartmentId[]).forEach((deptId) => {
      centralPlazaDepts[deptId].items.forEach((it) => {
        map[it.id] = deptId;
      });
    });
    return map;
  }, [centralPlazaDepts]);

  const rawDeptItems = useMemo(() => {
    const base = isWestPlazaHub
      ? activeWestDept.items
      : isCentralPlazaHub
        ? activeCentralDept.items
        : config.items;
    // Free wear belongs in the player's wardrobe, not in merchant catalogs.
    return base.filter((it) => storeItemUnitPrice(it) > 0);
  }, [isWestPlazaHub, isCentralPlazaHub, activeWestDept.items, activeCentralDept.items, config.items]);

  const availableSubGroups = useMemo(() => {
    if (!isDistrictHub) return [];
    const seen = new Set<string>();
    for (const it of rawDeptItems) {
      if (genderFilter !== 'all') {
        const g = resolveItemGender(it);
        if (g !== 'unisex' && g !== genderFilter) continue;
      }
      if (it.subGroupLabel) seen.add(it.subGroupLabel);
    }
    const list = Array.from(seen);
    return list.length > 1 ? ['All', ...list] : [];
  }, [isDistrictHub, rawDeptItems, genderFilter, resolveItemGender]);

  useEffect(() => {
    if (
      activeSubGroupFilter !== 'All' &&
      availableSubGroups.length > 0 &&
      !availableSubGroups.includes(activeSubGroupFilter)
    ) {
      setActiveSubGroupFilter('All');
    }
  }, [activeSubGroupFilter, availableSubGroups]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (genderFilter !== 'all') count += 1;
    if (ownershipFilter !== 'all') count += 1;
    if (priceRangeFilter !== 'all' || minPriceInput.trim() !== '' || maxPriceInput.trim() !== '') {
      count += 1;
    }
    return count;
  }, [genderFilter, ownershipFilter, priceRangeFilter, minPriceInput, maxPriceInput]);

  const resetStoreFilters = useCallback(() => {
    setGenderFilter('all');
    setOwnershipFilter('all');
    setPriceRangeFilter('all');
    setMinPriceInput('');
    setMaxPriceInput('');
    setSearchQuery('');
  }, []);

  const displayItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const parsedMin = minPriceInput.trim() !== '' ? Number(minPriceInput) : null;
    const parsedMax = maxPriceInput.trim() !== '' ? Number(maxPriceInput) : null;

    return rawDeptItems.filter((it) => {
      if (isDistrictHub && activeSubGroupFilter !== 'All' && it.subGroupLabel !== activeSubGroupFilter) {
        return false;
      }
      if (genderFilter !== 'all') {
        const g = resolveItemGender(it);
        if (g !== 'unisex' && g !== genderFilter) return false;
      }
      if (ownershipFilter !== 'all') {
        const owned = isStoreItemOwned(it);
        if (ownershipFilter === 'owned' && !owned) return false;
        if (ownershipFilter === 'unowned' && owned) return false;
      }
      const p = storeItemUnitPrice(it);
      if (priceRangeFilter === 'free' && p !== 0) return false;
      if (priceRangeFilter === '1_15' && !(p >= 1 && p <= 15)) return false;
      if (priceRangeFilter === '16_25' && !(p >= 16 && p <= 25)) return false;
      if (priceRangeFilter === '26_35' && !(p >= 26 && p <= 35)) return false;
      if (priceRangeFilter === '36_plus' && !(p >= 36)) return false;
      if (parsedMin !== null && !Number.isNaN(parsedMin) && p < parsedMin) return false;
      if (parsedMax !== null && !Number.isNaN(parsedMax) && p > parsedMax) return false;

      if (q) {
        const hay = `${it.title} ${it.categoryLabel} ${it.description} ${it.subGroupLabel ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    rawDeptItems,
    isDistrictHub,
    activeSubGroupFilter,
    genderFilter,
    ownershipFilter,
    priceRangeFilter,
    minPriceInput,
    maxPriceInput,
    searchQuery,
    resolveItemGender,
    isStoreItemOwned,
  ]);

  useEffect(() => {
    setVisibleStripCount(48);
  }, [
    activeWestPlazaDept,
    activeCentralPlazaDept,
    activeSubGroupFilter,
    genderFilter,
    ownershipFilter,
    priceRangeFilter,
    searchQuery,
  ]);

  const allCatalogItemsForBag = useMemo(
    () =>
      isWestPlazaHub
        ? [
            ...Object.values(westPlazaDepts).flatMap((dept) => dept.items),
            ...atelierDropShowcaseItems.map((entry) => entry.catalogItem),
          ]
        : isCentralPlazaHub
          ? [
              ...Object.values(centralPlazaDepts).flatMap((dept) => dept.items),
              ...atelierDropShowcaseItems.map((entry) => entry.catalogItem),
            ]
          : config.items,
    [isWestPlazaHub, isCentralPlazaHub, westPlazaDepts, atelierDropShowcaseItems, centralPlazaDepts, config.items],
  );

  const theme = SHOP_BUILDING_THEMES[buildingFormId] ?? SHOP_BUILDING_THEMES.brick_rooftop_deck;
  const formSpec = SHOP_BUILDING_FORMS[buildingFormId];
  const lotSpec = useMemo(
    () => CITY_RENTAL_LOTS.find((l) => l.slotId === lotId) ?? null,
    [lotId],
  );

  // Allow owner (or QA testers) to toggle between Visitor View & Owner Studio smoothly
  const [previewAsVisitor, setPreviewAsVisitor] = useState<boolean>(false);
  const canAccessManage = isOwner && !previewAsVisitor;

  const [selectedItemId, setSelectedItemId] = useState<string>(
    () => displayItems[0]?.id ?? config.items[0]?.id ?? '',
  );
  const [selectedColorByItemId, setSelectedColorByItemId] = useState<Record<string, string>>({});
  const [selectedTierByItemId, setSelectedTierByItemId] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState<number>(1);
  const [bagItems, setBagItems] = useState<BagLineItem[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pendingConfirmPurchase, setPendingConfirmPurchase] = useState<{
    title: string;
    subtitle: string;
    totalLabel: string;
    requiredRespite: number;
    requiredCyon: number;
    ownerSettledRespite?: number;
    cityFeeRespite?: number;
    onConfirm: () => void;
  } | null>(null);
  const [confirmPinInput, setConfirmPinInput] = useState<string>('');
  const [confirmPinVisible, setConfirmPinVisible] = useState<boolean>(false);
  const [confirmPinError, setConfirmPinError] = useState<string | null>(null);
  const [isVerifyingConfirmPin, setIsVerifyingConfirmPin] = useState<boolean>(false);
  const [keepPinUnlocked, setKeepPinUnlocked] = useState<boolean>(true);
  const [pinSessionDurationId, setPinSessionDurationId] = useState<WalletPinSessionDurationId>(
    DEFAULT_WALLET_PIN_SESSION_DURATION,
  );
  const [pinSessionNonce, setPinSessionNonce] = useState<number>(0);

  useEffect(() => {
    if (pendingConfirmPurchase) {
      setConfirmPinInput('');
      setConfirmPinVisible(false);
      setConfirmPinError(null);
      setIsVerifyingConfirmPin(false);
    }
  }, [pendingConfirmPurchase]);

  // Owner Manage Store Editing State
  const [editingSlotIndex, setEditingSlotIndex] = useState<number>(0);
  const [logoInputUrl, setLogoInputUrl] = useState<string>(billboardLogoUrl ?? '');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3400);
  };

  const activeItem = useMemo(
    () =>
      displayItems.find((it) => it.id === selectedItemId) ??
      displayItems[0],
    [displayItems, selectedItemId],
  );

  const wearableAvatarSlots = useMemo(
    () =>
      new Set([
        'top',
        'bottoms',
        'shoes',
        'hair',
        'set',
        'underwear',
        'face_eyes',
        'face_brows',
        'face_lips',
        'face_eyeshadow',
        'face_blush',
        'face_facepaint',
        'face_beard',
      ]),
    [],
  );

  const activeWardrobeItem: WardrobeCatalogItem | null = useMemo(() => {
    void wardrobeCatalogRevision;
    if (!activeItem?.linkedInventoryItemId) return null;
    const w = getWardrobeCatalogItemById(activeItem.linkedInventoryItemId);
    if (!w || !wearableAvatarSlots.has(w.slot)) return null;
    return w;
  }, [activeItem, wardrobeCatalogRevision, wearableAvatarSlots]);

  const isFaceWardrobeSlot = useCallback((slot?: string | null): boolean => {
    return (
      slot === 'face_eyes' ||
      slot === 'face_brows' ||
      slot === 'face_lips' ||
      slot === 'face_eyeshadow' ||
      slot === 'face_blush' ||
      slot === 'face_facepaint' ||
      slot === 'face_beard' ||
      slot === 'face_nose'
    );
  }, []);

  const isFaceTryOnFocus =
    (isCentralPlazaHub && activeCentralPlazaDept === 'glow') ||
    Boolean(activeWardrobeItem && isFaceWardrobeSlot(activeWardrobeItem.slot));

  const activeBeautyWardrobeItem: WardrobeCatalogItem | null =
    activeWardrobeItem && isFaceWardrobeSlot(activeWardrobeItem.slot) ? activeWardrobeItem : null;

  const isWardrobeItemEquippedInDraft = useCallback(
    (draft: WardrobeOutfitDraft, item: WardrobeCatalogItem): boolean => {
      const id = item.id;
      switch (item.slot) {
        case 'set':
          return draft.setId === id;
        case 'top':
          return draft.topId === id;
        case 'bottoms':
          return draft.bottomsId === id;
        case 'shoes':
          return draft.shoesId === id;
        case 'hair':
          return draft.hairId === id;
        case 'underwear':
          return draft.underwearId === id || draft.corewearId === id;
        case 'face_eyes':
          return draft.eyeStyleId === id;
        case 'face_brows':
          return draft.browStyleId === id;
        case 'face_lips':
          return draft.lipStyleId === id;
        case 'face_eyeshadow':
          return draft.eyeshadowId === id;
        case 'face_blush':
          return draft.blushId === id;
        case 'face_facepaint':
          return draft.facepaintId === id;
        case 'face_beard':
          return draft.beardId === id;
        default:
          return false;
      }
    },
    [],
  );

  const resolveTargetTryOnGenderForItem = useCallback(
    (item: StoreCatalogItem, wItem: WardrobeCatalogItem): 'male' | 'female' => {
      if (wItem.gender === 'male' || wItem.gender === 'female') return wItem.gender;
      const resolved = resolveItemGender(item);
      if (resolved === 'male' || resolved === 'female') return resolved;
      if (genderFilter === 'male' || genderFilter === 'female') return genderFilter;
      return activeTryOnGender;
    },
    [resolveItemGender, genderFilter, activeTryOnGender],
  );

  const switchTryOnGenderWithUnisexCarryover = useCallback(
    (nextGender: 'male' | 'female') => {
      if (nextGender === activeTryOnGender) return;
      soundEngine.playUiClick();
      setTryOnDraftByGender((prev) => {
        const src = prev[activeTryOnGender];
        const dst = { ...prev[nextGender] };
        const unisexKeys: Array<keyof WardrobeOutfitDraft> = [
          'eyeStyleId',
          'browStyleId',
          'lipStyleId',
          'eyeshadowId',
          'blushId',
          'facepaintId',
        ];
        for (const key of unisexKeys) {
          const id = src[key];
          if (typeof id === 'string' && id) {
            const w = getWardrobeCatalogItemById(id);
            if (!w || w.gender === 'unisex' || w.gender === nextGender) {
              (dst as Record<string, unknown>)[key] = id;
            }
          }
        }
        if (nextGender === 'female') {
          dst.beardId = null;
        }
        return {
          ...prev,
          [nextGender]: dst,
        };
      });
      setActiveTryOnGender(nextGender);
    },
    [activeTryOnGender],
  );

  // Sync try-on preview face/avatar gender whenever the player selects Men or Women in the Filter popover
  useEffect(() => {
    if (genderFilter === 'male' || genderFilter === 'female') {
      if (activeTryOnGender !== genderFilter) {
        switchTryOnGenderWithUnisexCarryover(genderFilter);
      }
    }
  }, [genderFilter, activeTryOnGender, switchTryOnGenderWithUnisexCarryover]);

  const canToggleTryOnGender = useMemo(() => {
    if (!showAvatarTryOnStage) return false;
    if (activeWardrobeItem) {
      if (activeWardrobeItem.gender === 'unisex') return true;
      if (activeWardrobeItem.slot === 'face_beard') return false;
    }
    return isFaceTryOnFocus;
  }, [showAvatarTryOnStage, activeWardrobeItem, isFaceTryOnFocus]);

  const effectivePreviewImageUrl = useMemo(() => {
    if (!activeItem) return undefined;
    if (activeBeautyWardrobeItem?.beautyOverlay) {
      const preferMale =
        activeBeautyWardrobeItem.gender === 'male' ||
        (activeBeautyWardrobeItem.gender === 'unisex' &&
          (genderFilter === 'male' || (genderFilter === 'all' && activeTryOnGender === 'male')));
      const genderUrl = preferMale
        ? (activeBeautyWardrobeItem.beautyOverlay.m?.url ?? activeBeautyWardrobeItem.beautyOverlay.f?.url)
        : (activeBeautyWardrobeItem.beautyOverlay.f?.url ?? activeBeautyWardrobeItem.beautyOverlay.m?.url);
      if (genderUrl) return genderUrl;
    }
    return activeItem.previewImageUrl;
  }, [activeItem, activeBeautyWardrobeItem, genderFilter, activeTryOnGender]);

  const isActiveItemTryingOn = useMemo(() => {
    if (!showAvatarTryOnStage || !activeItem || !activeWardrobeItem) return false;
    const targetGender = resolveTargetTryOnGenderForItem(activeItem, activeWardrobeItem);
    return (
      activeTryOnGender === targetGender &&
      isWardrobeItemEquippedInDraft(tryOnDraftByGender[targetGender], activeWardrobeItem)
    );
  }, [
    showAvatarTryOnStage,
    activeItem,
    activeWardrobeItem,
    activeTryOnGender,
    tryOnDraftByGender,
    resolveTargetTryOnGenderForItem,
    isWardrobeItemEquippedInDraft,
  ]);

  const hasAnyItemInDraft = useCallback((d: WardrobeOutfitDraft): boolean => {
    return Boolean(
      d.setId ||
        d.topId ||
        d.bottomsId ||
        d.shoesId ||
        d.hairId ||
        d.underwearId ||
        d.corewearId ||
        d.eyeStyleId ||
        d.browStyleId ||
        d.lipStyleId ||
        d.eyeshadowId ||
        d.blushId ||
        d.facepaintId ||
        d.beardId,
    );
  }, []);

  const handleToggleTryOnActiveItem = useCallback(() => {
    if (!activeItem || !activeWardrobeItem) return;
    soundEngine.playUiClick();
    const targetGender = resolveTargetTryOnGenderForItem(activeItem, activeWardrobeItem);
    const currentDraft = tryOnDraftByGender[targetGender];
    const alreadyEquippedAndVisible =
      showAvatarTryOnStage &&
      activeTryOnGender === targetGender &&
      isWardrobeItemEquippedInDraft(currentDraft, activeWardrobeItem);

    const nextDraft = alreadyEquippedAndVisible
      ? applyItemSelectionToDraft(currentDraft, activeWardrobeItem)
      : isWardrobeItemEquippedInDraft(currentDraft, activeWardrobeItem)
        ? currentDraft
        : applyItemSelectionToDraft(currentDraft, activeWardrobeItem);

    const slotLabel =
      activeItem.subGroupLabel ||
      (activeWardrobeItem.slot === 'set'
        ? 'Set'
        : activeWardrobeItem.slot === 'top'
          ? 'Top'
          : activeWardrobeItem.slot === 'bottoms'
            ? 'Bottoms'
            : activeWardrobeItem.slot === 'shoes'
              ? 'Shoes'
              : activeWardrobeItem.slot === 'hair'
                ? 'Hair'
                : 'Item');

    setTryOnStoreItemByWardrobeId((prev) => ({
      ...prev,
      [activeWardrobeItem.id]: {
        storeItemId: activeItem.id,
        title: activeItem.title,
        slotLabel,
      },
    }));

    setTryOnDraftByGender((prev) => ({
      ...prev,
      [targetGender]: nextDraft,
    }));
    setActiveTryOnGender(targetGender);
    setIsAvatarTryOnOpen(hasAnyItemInDraft(nextDraft));
  }, [
    activeItem,
    activeWardrobeItem,
    resolveTargetTryOnGenderForItem,
    tryOnDraftByGender,
    showAvatarTryOnStage,
    activeTryOnGender,
    isWardrobeItemEquippedInDraft,
    hasAnyItemInDraft,
  ]);

  const handleRemoveTriedOnPiece = useCallback(
    (wardrobeItemId: string) => {
      soundEngine.playUiClick();
      const w = getWardrobeCatalogItemById(wardrobeItemId);
      if (!w) return;
      const currentDraft = tryOnDraftByGender[activeTryOnGender];
      if (!isWardrobeItemEquippedInDraft(currentDraft, w)) return;
      const nextDraft = applyItemSelectionToDraft(currentDraft, w);
      setTryOnDraftByGender((prev) => ({
        ...prev,
        [activeTryOnGender]: nextDraft,
      }));
      if (!hasAnyItemInDraft(nextDraft)) {
        setIsAvatarTryOnOpen(false);
      }
    },
    [tryOnDraftByGender, activeTryOnGender, isWardrobeItemEquippedInDraft, hasAnyItemInDraft],
  );

  const handleReturnToBuildingDiorama = useCallback(() => {
    soundEngine.playUiClick();
    setIsAvatarTryOnOpen(false);
    setTryOnDraftByGender({
      male: { ...EMPTY_WARDROBE_DRAFT },
      female: { ...EMPTY_WARDROBE_DRAFT },
    });
  }, []);

  const activeTriedOnPieces: StorefrontTriedOnPieceSummary[] = useMemo(() => {
    const draft = tryOnDraftByGender[activeTryOnGender];
    const slotOrder: Array<{ id: string | null | undefined; fallbackLabel: string }> = [
      { id: draft.setId, fallbackLabel: 'Set' },
      { id: draft.topId, fallbackLabel: 'Top' },
      { id: draft.bottomsId, fallbackLabel: 'Bottoms' },
      { id: draft.shoesId, fallbackLabel: 'Shoes' },
      { id: draft.hairId, fallbackLabel: 'Hair' },
      { id: draft.underwearId, fallbackLabel: 'Underwear' },
      { id: draft.corewearId, fallbackLabel: 'Corewear' },
      { id: draft.eyeStyleId, fallbackLabel: 'Eyes' },
      { id: draft.lipStyleId, fallbackLabel: 'Lips' },
      { id: draft.browStyleId, fallbackLabel: 'Brows' },
      { id: draft.eyeshadowId, fallbackLabel: 'Eyeshadow' },
      { id: draft.blushId, fallbackLabel: 'Blush' },
      { id: draft.facepaintId, fallbackLabel: 'Face Art' },
      { id: draft.beardId, fallbackLabel: 'Beard' },
    ];
    const out: StorefrontTriedOnPieceSummary[] = [];
    for (const entry of slotOrder) {
      if (!entry.id) continue;
      const meta = tryOnStoreItemByWardrobeId[entry.id];
      const w = getWardrobeCatalogItemById(entry.id);
      out.push({
        storeItemId: meta?.storeItemId ?? `wp_outfit_${entry.id}`,
        wardrobeItemId: entry.id,
        title: meta?.title ?? w?.name ?? entry.id,
        slotLabel: meta?.slotLabel ?? entry.fallbackLabel,
      });
    }
    return out;
  }, [tryOnDraftByGender, activeTryOnGender, tryOnStoreItemByWardrobeId]);

  const activeColor = useMemo(() => {
    if (!activeItem) return null;
    const savedId = selectedColorByItemId[activeItem.id];
    return (
      activeItem.colorVariants.find((c) => c.id === savedId) ??
      activeItem.colorVariants[0] ??
      null
    );
  }, [activeItem, selectedColorByItemId]);

  const activeTier = useMemo(() => {
    if (!activeItem) return null;
    const savedId = selectedTierByItemId[activeItem.id];
    return (
      activeItem.optionTiers.find((t) => t.id === savedId) ??
      activeItem.optionTiers[1] ??
      activeItem.optionTiers[0] ??
      null
    );
  }, [activeItem, selectedTierByItemId]);

  const activeItemBagKey = useMemo(() => {
    if (!activeItem) return '';
    return `${activeItem.id}:${activeColor?.id ?? 'default'}:${activeTier?.id ?? 'default'}`;
  }, [activeItem, activeColor, activeTier]);

  const isActiveItemInBag = useMemo(
    () => Boolean(activeItemBagKey && bagItems.some((line) => line.key === activeItemBagKey)),
    [activeItemBagKey, bagItems],
  );

  const unitPriceRespite = useMemo(() => {
    if (!activeItem) return 0;
    return Math.max(0, activeItem.basePriceRespite + (activeTier?.priceDeltaRespite ?? 0));
  }, [activeItem, activeTier]);

  const totalLinePriceRespite = unitPriceRespite * quantity;

  const activeItemCurrency: StoreItemCurrency = activeItem
    ? storeItemCurrency(activeItem)
    : 'RESPITE';

  const unitPriceCyon = useMemo(() => {
    if (!activeItem) return 0;
    return activeItemCurrency === 'CYON' ? Math.max(0, activeItem.basePriceCyon ?? 0) : 0;
  }, [activeItem, activeItemCurrency]);

  const totalLinePriceCyon = unitPriceCyon * quantity;

  /** Unit / line price of the active item in its own settlement currency. */
  const activeUnitPrice = activeItemCurrency === 'CYON' ? unitPriceCyon : unitPriceRespite;
  const activeTotalLinePrice =
    activeItemCurrency === 'CYON' ? totalLinePriceCyon : totalLinePriceRespite;

  const totalBagCount = useMemo(
    () => bagItems.reduce((acc, line) => acc + line.quantity, 0),
    [bagItems],
  );

  const detailedBagLines = useMemo(() => {
    return bagItems
      .map((line) => {
        const item = allCatalogItemsForBag.find((i) => i.id === line.itemId);
        if (!item) return null;
        const color =
          item.colorVariants.find((c) => c.id === line.colorId) ?? item.colorVariants[0];
        const tier =
          item.optionTiers.find((t) => t.id === line.tierId) ?? item.optionTiers[0];
        const currency = storeItemCurrency(item);
        const unitPrice = storeItemUnitPrice(item, tier);
        return {
          ...line,
          item,
          colorLabel: color?.label ?? 'Standard',
          tierLabel: tier?.label ?? 'Standard',
          currency,
          unitPriceRespite: currency === 'RESPITE' ? unitPrice : 0,
          unitPriceCyon: currency === 'CYON' ? unitPrice : 0,
          lineTotalRespite: currency === 'RESPITE' ? unitPrice * line.quantity : 0,
          lineTotalCyon: currency === 'CYON' ? unitPrice * line.quantity : 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [bagItems, allCatalogItemsForBag]);

  const bagSubtotalRespite = useMemo(
    () => detailedBagLines.reduce((acc, l) => acc + l.lineTotalRespite, 0),
    [detailedBagLines],
  );

  const bagSubtotalCyon = useMemo(
    () => detailedBagLines.reduce((acc, l) => acc + l.lineTotalCyon, 0),
    [detailedBagLines],
  );

  const walletStockCandidates = useMemo(
    () => buildOwnerWalletStockCandidates(ownedMerchantItemIds),
    [ownedMerchantItemIds],
  );

  const handleOpenProductInShop = (itemId: string) => {
    soundEngine.playUiClick();
    if (isWestPlazaHub) {
      const targetDept = westPlazaDeptByItemId[itemId];
      if (targetDept) {
        setActiveWestPlazaDept(targetDept);
      }
    } else if (isCentralPlazaHub) {
      const targetDept = centralPlazaDeptByItemId[itemId];
      if (targetDept) {
        setActiveCentralPlazaDept(targetDept);
      }
    }
    setActiveSubGroupFilter('All');
    setSelectedItemId(itemId);
    setQuantity(1);
    setActiveTab('shop');
  };

  const handleAddToBag = () => {
    if (!activeItem) return;
    if (activeItem.escrowStockCount <= 0) {
      showToast(`${activeItem.title} is currently out of stock in the Store Vault.`);
      return;
    }
    soundEngine.playUiClick();
    const colorId = activeColor?.id ?? 'default';
    const tierId = activeTier?.id ?? 'default';
    const key = `${activeItem.id}:${colorId}:${tierId}`;
    setBagItems((prev) => {
      const idx = prev.findIndex((p) => p.key === key);
      if (idx >= 0) {
        const next = [...prev];
        const cappedQty = Math.min(
          activeItem.escrowStockCount,
          next[idx].quantity + quantity,
        );
        next[idx] = { ...next[idx], quantity: cappedQty };
        return next;
      }
      return [
        ...prev,
        {
          key,
          itemId: activeItem.id,
          colorId,
          tierId,
          quantity: Math.min(activeItem.escrowStockCount, quantity),
        },
      ];
    });
    showToast(`Added ${quantity}× ${activeItem.title} (${activeColor?.label ?? ''}) to My Bag.`);
  };

  const handleAddDropItemToBag = (item: StoreCatalogItem) => {
    if (atelierDropCountdown.status === 'ended') {
      showToast('This Atelier Drop window has ended.');
      return;
    }
    if (item.escrowStockCount <= 0) {
      showToast(`${item.title} is currently sold out.`);
      return;
    }
    soundEngine.playUiClick();
    const color = item.colorVariants[0];
    const tier = item.optionTiers[0];
    const colorId = color?.id ?? 'default';
    const tierId = tier?.id ?? 'default';
    const key = `${item.id}:${colorId}:${tierId}`;
    setBagItems((prev) => {
      const idx = prev.findIndex((p) => p.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.min(item.escrowStockCount, next[idx].quantity + 1),
        };
        return next;
      }
      return [...prev, { key, itemId: item.id, colorId, tierId, quantity: 1 }];
    });
    showToast(`Added Atelier Drop piece "${item.title}" to My Bag.`);
  };

  const handleInstantBuyDropItem = (item: StoreCatalogItem) => {
    if (atelierDropCountdown.status === 'ended') {
      showToast('This Atelier Drop window has ended.');
      return;
    }
    const color = item.colorVariants[0];
    const tier = item.optionTiers[0];
    const currency = storeItemCurrency(item);
    const unitPrice = storeItemUnitPrice(item, tier);
    if (isStoreItemOwned(item) && unitPrice === 0) {
      soundEngine.playUiClick();
      showToast(`${item.title} is already owned in your Wardrobe — ready to wear!`);
      return;
    }
    if (currency === 'CYON') {
      if (!onCyonPurchase) {
        showToast('CerCoins checkout is unavailable at this store.');
        return;
      }
      if (cyonBalance < unitPrice) {
        showToast(
          `Insufficient CerCoins balance (${cyonBalance} CerCoins available, ${unitPrice} required).`,
        );
        return;
      }
      soundEngine.playUiSuccess();
      onCyonPurchase({
        items: [
          {
            item,
            colorLabel: color?.label ?? 'Standard',
            tierLabel: tier?.label ?? 'Standard',
            unitPriceCyon: unitPrice,
            quantity: 1,
          },
        ],
        grossCyon: unitPrice,
      });
      showToast(
        unitPrice > 0
          ? `Minted Atelier Drop "${item.title}" for ${unitPrice} CerCoins — added to your Wardrobe & Bag.`
          : `Claimed Atelier Drop "${item.title}" — added to your Wardrobe & Bag.`,
      );
      return;
    }
    const settlement = computeAtomicSaleSettlement(unitPrice);
    if (respiteBalance < settlement.grossRespite) {
      showToast(
        `Insufficient RESPITE balance (${respiteBalance} RESPITE available, ${settlement.grossRespite} required).`,
      );
      return;
    }
    soundEngine.playUiSuccess();
    onAtomicPurchase({
      items: [
        {
          item,
          colorLabel: color?.label ?? 'Standard',
          tierLabel: tier?.label ?? 'Standard',
          unitPriceRespite: unitPrice,
          quantity: 1,
        },
      ],
      ...settlement,
    });
    showToast(`Minted Atelier Drop "${item.title}" for ${unitPrice} RESPITE.`);
  };

  const handleInstantAtomicBuySingle = () => {
    if (!activeItem) return;
    if (isStoreItemOwned(activeItem) && unitPriceRespite === 0) {
      soundEngine.playUiClick();
      showToast(`${activeItem.title} is already owned in your Wardrobe — ready to wear!`);
      return;
    }
    if (activeItem.escrowStockCount < quantity) {
      showToast(`Only ${activeItem.escrowStockCount} unit(s) available in Store Vault.`);
      return;
    }
    if (activeItemCurrency === 'CYON') {
      // CYON-denominated listing (West Plaza wardrobe outfit): settles
      // against the CYON balance, never RESPITE. Free wear stays free.
      if (!onCyonPurchase) {
        showToast('CerCoins checkout is unavailable at this store.');
        return;
      }
      if (cyonBalance < totalLinePriceCyon) {
        showToast(
          `Insufficient CerCoins balance (${cyonBalance} CerCoins available, ${totalLinePriceCyon} required).`,
        );
        return;
      }
      soundEngine.playUiClick();
      onCyonPurchase({
        items: [
          {
            item: activeItem,
            colorLabel: activeColor?.label ?? 'Standard',
            tierLabel: activeTier?.label ?? 'Standard',
            unitPriceCyon,
            quantity,
          },
        ],
        grossCyon: totalLinePriceCyon,
      });
      showToast(
        totalLinePriceCyon > 0
          ? `Paid ${totalLinePriceCyon} CerCoins — ${activeItem.title} added to your Wardrobe & Bag.`
          : `${activeItem.title} added to your Wardrobe & Bag.`,
      );
      return;
    }
    const settlement = computeAtomicSaleSettlement(totalLinePriceRespite);
    if (respiteBalance < settlement.grossRespite) {
      showToast(
        `Insufficient RESPITE balance (${respiteBalance} RESPITE available, ${settlement.grossRespite} required).`,
      );
      return;
    }
    soundEngine.playUiSuccess();
    onAtomicPurchase({
      items: [
        {
          item: activeItem,
          colorLabel: activeColor?.label ?? 'Standard',
          tierLabel: activeTier?.label ?? 'Standard',
          unitPriceRespite,
          quantity,
        },
      ],
      ...settlement,
    });
    showToast(
      `Purchase complete! Paid ${settlement.grossRespite} RESPITE.`,
    );
  };

  const handleCheckoutBagAtomic = () => {
    if (detailedBagLines.length === 0) return;
    const respiteLines = detailedBagLines.filter((l) => l.currency === 'RESPITE');
    const cyonLines = detailedBagLines.filter((l) => l.currency === 'CYON');
    // Validate every currency leg before settling any of them.
    if (cyonLines.length > 0 && !onCyonPurchase) {
      showToast('CerCoins checkout is unavailable at this store.');
      return;
    }
    if (bagSubtotalCyon > 0 && cyonBalance < bagSubtotalCyon) {
      showToast(
        `Insufficient CerCoins balance (${cyonBalance} CerCoins available, ${bagSubtotalCyon} required).`,
      );
      return;
    }
    const settlement =
      respiteLines.length > 0 ? computeAtomicSaleSettlement(bagSubtotalRespite) : null;
    if (settlement && respiteBalance < settlement.grossRespite) {
      showToast(
        `Insufficient RESPITE balance (${respiteBalance} RESPITE available, ${settlement.grossRespite} required).`,
      );
      return;
    }
    soundEngine.playUiSuccess();
    if (settlement) {
      onAtomicPurchase({
        items: respiteLines.map((l) => ({
          item: l.item,
          colorLabel: l.colorLabel,
          tierLabel: l.tierLabel,
          unitPriceRespite: l.unitPriceRespite,
          quantity: l.quantity,
        })),
        ...settlement,
      });
    }
    if (cyonLines.length > 0 && onCyonPurchase) {
      onCyonPurchase({
        items: cyonLines.map((l) => ({
          item: l.item,
          colorLabel: l.colorLabel,
          tierLabel: l.tierLabel,
          unitPriceCyon: l.unitPriceCyon,
          quantity: l.quantity,
        })),
        grossCyon: bagSubtotalCyon,
      });
    }
    setBagItems([]);
    const settledParts: string[] = [];
    if (settlement) {
      settledParts.push(
        `${settlement.ownerSettledRespite} RESPITE sent to store owner wallet`,
      );
    }
    if (cyonLines.length > 0) {
      settledParts.push(
        bagSubtotalCyon > 0
          ? `${bagSubtotalCyon} CerCoins paid for outfits & style`
          : 'free outfits claimed',
      );
    }
    showToast(`Order complete! ${settledParts.join(' · ')} — added to your inventory.`);
  };

  const editingItem = config.items[editingSlotIndex] ?? config.items[0];

  const updateEditingItem = (patch: Partial<StoreCatalogItem>) => {
    if (!editingItem) return;
    const nextItems = config.items.map((it, idx) =>
      idx === editingSlotIndex ? { ...it, ...patch } : it,
    );
    onUpdateConfig({
      ...config,
      items: nextItems,
    });
  };

  const handleStockFromWalletCandidate = (candidateId: string) => {
    const cand = walletStockCandidates.find((c) => c.catalogItemId === candidateId);
    if (!cand || !editingItem) return;
    soundEngine.playUiClick();
    updateEditingItem({
      title: cand.title,
      categoryLabel: cand.categoryLabel,
      description: cand.description,
      basePriceRespite: cand.suggestedPriceRespite,
      archetype3d: cand.archetype3d,
      linkedInventoryItemId: cand.catalogItemId,
      escrowStockCount: Math.max(1, editingItem.escrowStockCount || 1),
    });
    showToast(`Locked "${cand.title}" from your Wallet into Store Vault Slot #${editingSlotIndex + 1}.`);
  };

  const bestsellerItems = useMemo(() => {
    if (isWestPlazaHub) {
      return [
        westPlazaDepts.outfits.items[0],
        westPlazaDepts.vehicles.items[0],
        westPlazaDepts.apartments.items[0],
        westPlazaDepts.furniture.items[0],
      ].filter((it): it is StoreCatalogItem => Boolean(it));
    }
    if (isCentralPlazaHub) {
      return [
        centralPlazaDepts.glow.items[0],
        centralPlazaDepts.bites_sips.items[0],
        centralPlazaDepts.red_studio.items[0],
        centralPlazaDepts.bites_sips.items[6] ?? centralPlazaDepts.bites_sips.items[1],
      ].filter((it): it is StoreCatalogItem => Boolean(it));
    }
    return displayItems.slice(0, 4);
  }, [isWestPlazaHub, isCentralPlazaHub, westPlazaDepts, centralPlazaDepts, displayItems]);

  const featuredItems = useMemo(() => {
    if (isWestPlazaHub) {
      return [
        westPlazaDepts.shop_buildings.items[0],
        westPlazaDepts.outfits.items[1],
        westPlazaDepts.vehicles.items[1],
        westPlazaDepts.furniture.items[3] ?? westPlazaDepts.furniture.items[1],
      ].filter((it): it is StoreCatalogItem => Boolean(it));
    }
    if (isCentralPlazaHub) {
      return [
        centralPlazaDepts.glow.items[1] ?? centralPlazaDepts.glow.items[0],
        centralPlazaDepts.bites_sips.items[3] ?? centralPlazaDepts.bites_sips.items[1],
        centralPlazaDepts.red_studio.items[1] ?? centralPlazaDepts.red_studio.items[0],
        centralPlazaDepts.bites_sips.items[10] ?? centralPlazaDepts.bites_sips.items[4],
      ].filter((it): it is StoreCatalogItem => Boolean(it));
    }
    return displayItems.length > 4 ? displayItems.slice(2, 6) : displayItems.slice(0, 4);
  }, [isWestPlazaHub, isCentralPlazaHub, westPlazaDepts, centralPlazaDepts, displayItems]);

  const activeShopBuildingFormSpec = formSpec;

  const activeDioramaMode: 'lot_glb' | 'west_plaza_arcade' | 'central_plaza_trio' = isWestPlazaHub
    ? 'west_plaza_arcade'
    : isCentralPlazaHub
      ? 'central_plaza_trio'
      : 'lot_glb';
  const activeDioramaGlbPath = config.customDioramaGlbPath;

  const activeExternalUrl =
    (activeItem?.externalUrl || config.defaultExternalUrl || '').trim();
  const activeExternalLabel =
    (activeItem?.externalCtaLabel || config.defaultExternalLabel || 'Visit Official Store').trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${config.brandName} storefront tablet`}
      data-lot-rental-modal="true"
      data-shop-storefront-tablet="true"
      onClick={() => {
        soundEngine.playUiCancel();
        onClose();
      }}
      className="fixed inset-0 z-[215] flex items-center justify-center p-2.5 sm:p-5 bg-black/45 pointer-events-auto select-none"
      style={{ fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      {/* Large Landscape Editorial Tablet Frame (matches Teleport Kiosk scale) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[1340px] h-[min(860px,92vh)] rounded-[32px] border-[3px] border-[#2B1D16]/20 shadow-[0_32px_90px_rgba(18,12,8,0.52)] flex flex-col justify-between overflow-hidden transition-colors duration-300"
        style={{
          backgroundColor: theme.canvasBgHex,
          color: theme.primaryTextHex,
        }}
      >
        {/* Persistent full-bleed 3D Diorama Stage — smoothly glides between Home Center and Bottom-Left "you are here" */}
        <div
          className={`absolute inset-0 z-0 transition-opacity duration-300 ${
            dioramaViewPreset === 'hidden'
              ? 'opacity-0 pointer-events-none'
              : 'opacity-100 pointer-events-auto'
          }`}
        >
          <ArchitecturalBuildingDiorama
            formSpec={activeShopBuildingFormSpec}
            customGlbPath={activeDioramaGlbPath}
            customDioramaMode={activeDioramaMode}
            brandName={
              isWestPlazaHub
                ? 'West Plaza Commercial Hub'
                : isCentralPlazaHub
                  ? 'Central Plaza Lifestyle Hub'
                  : config.brandName
            }
            brandCategory={
              isWestPlazaHub
                ? 'OUTFITS · VEHICLES · APARTMENTS · FURNITURE'
                : isCentralPlazaHub
                  ? 'GLOW · CERRIA BITES & SIPS · RED STUDIO'
                  : config.brandCategory
            }
            accentHex={theme.accentHex}
            billboardLogoUrl={billboardLogoUrl}
            fullBleed
            viewPreset={dioramaViewPreset}
            cornerAnchorRef={shopDioramaAnchorRef}
          />
        </div>

        {/* ================================================================= */}
        {/* TOP EDITORIAL FLOATING BAR                                        */}
        {/* ================================================================= */}
        <header
          className={`relative z-20 flex items-center justify-between gap-4 px-6 sm:px-8 pt-5 pb-3 shrink-0 ${
            isDioramaInteractiveTab ? 'pointer-events-none' : ''
          }`}
        >
          {/* Left: Back Button */}
          <div className="flex items-center gap-2.5 shrink-0 pointer-events-auto">
            <button
              type="button"
              data-lot-rental-close="true"
              onClick={() => {
                soundEngine.playUiClick();
                if (
                  activeTab === 'shop' ||
                  (isDistrictHub && (activeTab === 'bag' || activeTab === 'atelier_drop'))
                ) {
                  setActiveTab('home');
                } else {
                  onClose();
                }
              }}
              className="px-4 py-2.5 rounded-full text-xs font-bold tracking-tight text-[#FAF6F0] flex items-center gap-2 shadow-sm hover:opacity-90 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: theme.darkButtonHex }}
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {activeTab === 'shop' ||
                (isDistrictHub && (activeTab === 'bag' || activeTab === 'atelier_drop'))
                  ? 'Back'
                  : 'Back to City'}
              </span>
            </button>

            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  setPreviewAsVisitor((v) => {
                    const next = !v;
                    if (next && activeTab === 'manage') setActiveTab('home');
                    return next;
                  });
                }}
                className="hidden md:flex items-center gap-1.5 px-3 py-2 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: theme.cardBgHex,
                  borderColor: theme.borderHex,
                  color: theme.mutedTextHex,
                }}
                title="Switch between Owner Studio and Visitor Storefront view"
              >
                <span>{previewAsVisitor ? 'Viewing as Visitor' : 'Owner Mode'}</span>
              </button>
            )}
          </div>

          {/* Center: Floating Cream Pill Navigation (hidden on dedicated Atelier Drop minting page) */}
          {activeTab !== 'atelier_drop' && (
          <nav
            aria-label="Storefront navigation"
            className="flex items-center gap-1 p-1.5 rounded-full border shadow-[0_6px_20px_rgba(35,24,18,0.06)] overflow-x-auto pointer-events-auto"
            style={{
              backgroundColor: theme.cardBgHex,
              borderColor: theme.borderHex,
            }}
          >
            {isWestPlazaHub
              ? (
                  [
                    { id: 'outfits' as const, label: 'Outfits', icon: Shirt },
                    { id: 'vehicles' as const, label: 'Vehicles', icon: Bike },
                    { id: 'apartments' as const, label: 'Apartments', icon: Building2 },
                    { id: 'furniture' as const, label: 'Furniture', icon: Armchair },
                    { id: 'shop_buildings' as const, label: 'Shop Buildings', icon: Store },
                  ] as const
                ).map((dept) => {
                  const isActive = activeTab === 'shop' && activeWestPlazaDept === dept.id;
                  const Icon = dept.icon;
                  return (
                    <button
                      key={dept.id}
                      type="button"
                      data-west-plaza-dept={dept.id}
                      onClick={() => {
                        soundEngine.playUiTabSwitch(1);
                        setActiveWestPlazaDept(dept.id);
                        const firstItem = westPlazaDepts[dept.id].items[0];
                        if (firstItem) setSelectedItemId(firstItem.id);
                        setQuantity(1);
                        setActiveTab('shop');
                      }}
                      className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition-[transform,opacity,background-color,color] duration-150 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive ? 'text-white shadow-sm' : 'hover:opacity-80'
                      }`}
                      style={{
                        backgroundColor: isActive ? theme.activeNavPillHex : 'transparent',
                        color: isActive ? '#FFFFFF' : theme.primaryTextHex,
                      }}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{dept.label}</span>
                    </button>
                  );
                })
              : isCentralPlazaHub
                ? (
                    [
                      { id: 'glow' as const, label: 'Glow', icon: Sparkles },
                      { id: 'bites_sips' as const, label: 'Cerria Bites & Sips', icon: Coffee },
                      { id: 'red_studio' as const, label: 'Red Studio', icon: Disc3 },
                    ] as const
                  ).map((dept) => {
                    const isActive = activeTab === 'shop' && activeCentralPlazaDept === dept.id;
                    const Icon = dept.icon;
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        data-central-plaza-dept={dept.id}
                        onClick={() => {
                          soundEngine.playUiTabSwitch(1);
                          setActiveCentralPlazaDept(dept.id);
                          setActiveSubGroupFilter('All');
                          const firstItem = centralPlazaDepts[dept.id].items[0];
                          if (firstItem) setSelectedItemId(firstItem.id);
                          setQuantity(1);
                          setActiveTab('shop');
                        }}
                        className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition-[transform,opacity,background-color,color] duration-150 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0 ${
                          isActive ? 'text-white shadow-sm' : 'hover:opacity-80'
                        }`}
                        style={{
                          backgroundColor: isActive ? theme.activeNavPillHex : 'transparent',
                          color: isActive ? '#FFFFFF' : theme.primaryTextHex,
                        }}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{dept.label}</span>
                      </button>
                    );
                  })
                : (
                    [
                      { id: 'home' as const, label: 'Home', icon: Home },
                      { id: 'catalog' as const, label: 'Catalog', icon: Package },
                      { id: 'shop' as const, label: 'Shop', icon: ShoppingBag },
                      {
                        id: 'bag' as const,
                        label: `My Bag (${totalBagCount})`,
                        icon: ShoppingBag,
                      },
                      ...(canAccessManage
                        ? [{ id: 'manage' as const, label: 'Manage Store', icon: Settings }]
                        : []),
                    ] as const
                  ).map((tab) => {
                    const isActive = activeTab === tab.id;
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        data-storefront-tab={tab.id}
                        onClick={() => {
                          soundEngine.playUiTabSwitch(1);
                          setActiveTab(tab.id);
                        }}
                        className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition-[transform,opacity,background-color,color] duration-150 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0 ${
                          isActive ? 'text-white shadow-sm' : 'hover:opacity-80'
                        }`}
                        style={{
                          backgroundColor: isActive ? theme.activeNavPillHex : 'transparent',
                          color: isActive ? '#FFFFFF' : theme.primaryTextHex,
                        }}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
          </nav>
          )}

          {/* Right: Wallet Balance & Search */}
          <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
            <div
              className="px-3.5 py-2 rounded-full border text-xs font-bold flex items-center gap-2 tabular-nums whitespace-nowrap"
              style={{
                backgroundColor: theme.cardBgHex,
                borderColor: theme.borderHex,
              }}
              title="Connected wallet RESPITE balance"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: theme.accentHex }}
              />
              <span>{respiteBalance.toLocaleString()} RESPITE</span>
            </div>
            <div
              className="px-3.5 py-2 rounded-full border text-xs font-bold flex items-center gap-2 tabular-nums whitespace-nowrap"
              style={{
                backgroundColor: theme.cardBgHex,
                borderColor: theme.borderHex,
              }}
              title="Player CerCoins balance (outfits & style settle in CerCoins)"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: theme.accentHex }}
              />
              <span>{cyonBalance.toLocaleString()} CerCoins</span>
            </div>

            {searchOpen || searchQuery ? (
              <div
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs transition-all"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderColor: theme.activeNavPillHex,
                }}
              >
                <Search className="w-3.5 h-3.5 shrink-0" style={{ color: theme.accentHex }} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (activeTab === 'home' && val.trim().length > 0) {
                      setActiveTab('shop');
                    }
                  }}
                  placeholder="Search items..."
                  className="w-28 sm:w-40 bg-transparent outline-none text-xs font-medium placeholder:text-[#9A8A7B]"
                  style={{ color: theme.primaryTextHex }}
                />
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  className="p-0.5 rounded-full hover:bg-black/5 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" style={{ color: theme.mutedTextHex }} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  setSearchOpen(true);
                  window.setTimeout(() => searchInputRef.current?.focus(), 20);
                }}
                className="p-2.5 rounded-full border text-xs font-bold flex items-center justify-center cursor-pointer transition-transform active:scale-95 hover:opacity-90"
                style={{
                  backgroundColor: theme.cardBgHex,
                  borderColor: theme.borderHex,
                  color: theme.primaryTextHex,
                }}
                title="Search catalog items"
                aria-label="Search catalog items"
              >
                <Search className="w-3.5 h-3.5" style={{ color: theme.accentHex }} />
              </button>
            )}
          </div>
        </header>

        {/* Floating Toast Notification */}
        {toastMessage && (
          <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-full bg-[#231812] text-[#FAF6F0] text-xs font-semibold flex items-center gap-3 shadow-xl border border-white/10">
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-[11px] opacity-75 hover:opacity-100 underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Confirm Purchase Modal (Option B: Wallet Receipt + Live Balance Check + Timed PIN Session Guard) */}
        {pendingConfirmPurchase &&
          (() => {
            // Read current PIN configuration and active timed session lease for this wallet
            void pinSessionNonce;
            const cleanVisitorWallet = (visitorAccountId || '').trim();
            const walletForPin =
              cleanVisitorWallet && cleanVisitorWallet !== 'guest' ? cleanVisitorWallet : '';
            const walletHasPin = hasWalletPinConfigured(walletForPin);
            const activePinSession = walletHasPin
              ? readActiveWalletPinUnlockSession(walletForPin)
              : null;
            const isPinSessionUnlocked = !walletHasPin || activePinSession !== null;

            const reqRespite = pendingConfirmPurchase.requiredRespite;
            const reqCyon = pendingConfirmPurchase.requiredCyon;
            const hasEnoughRespite = respiteBalance >= reqRespite;
            const hasEnoughCyon = cyonBalance >= reqCyon;
            const hasSufficientBalance = hasEnoughRespite && hasEnoughCyon;

            const remainingRespite = respiteBalance - reqRespite;
            const remainingCyon = cyonBalance - reqCyon;

            const handleExecuteConfirmedPurchase = async () => {
              if (!hasSufficientBalance || isVerifyingConfirmPin) return;
              if (walletHasPin && !isPinSessionUnlocked) {
                if (confirmPinInput.length < WALLET_PIN_MIN_LENGTH) {
                  setConfirmPinError(
                    `Enter your ${WALLET_PIN_MIN_LENGTH}–${WALLET_PIN_MAX_LENGTH} digit Wallet PIN.`,
                  );
                  return;
                }
                setIsVerifyingConfirmPin(true);
                setConfirmPinError(null);
                try {
                  const ok = await verifyWalletPin(confirmPinInput, walletForPin);
                  if (!ok) {
                    soundEngine.playUiCancel();
                    setConfirmPinError('Incorrect Wallet PIN. Please try again.');
                    setConfirmPinInput('');
                    return;
                  }
                  if (keepPinUnlocked) {
                    saveWalletPinUnlockSession(walletForPin, pinSessionDurationId);
                  } else {
                    clearWalletPinUnlockSession(walletForPin);
                  }
                  setPinSessionNonce((n) => n + 1);
                } finally {
                  setIsVerifyingConfirmPin(false);
                }
              }
              const action = pendingConfirmPurchase.onConfirm;
              setPendingConfirmPurchase(null);
              action();
            };

            return (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Confirm wallet purchase"
                data-storefront-wallet-confirm="true"
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
              >
                <div
                  className="w-full max-w-[410px] rounded-[28px] p-5 sm:p-6 shadow-2xl border space-y-4"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-widest uppercase border"
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderColor: theme.borderHex,
                          color: theme.accentHex,
                        }}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Confirm Purchase</span>
                      </div>
                      <h3
                        className="mt-2 text-lg font-extrabold leading-tight truncate"
                        style={{ color: '#231812' }}
                      >
                        {pendingConfirmPurchase.title}
                      </h3>
                      <p
                        className="mt-0.5 text-xs truncate"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {pendingConfirmPurchase.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setPendingConfirmPurchase(null);
                      }}
                      aria-label="Close confirmation"
                      className="w-8 h-8 rounded-full border flex items-center justify-center hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                      style={{ borderColor: theme.borderHex, color: '#231812' }}
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Order & Wallet Settlement Details */}
                  <div
                    className="rounded-2xl border divide-y text-xs overflow-hidden"
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderColor: theme.borderHex,
                    }}
                  >
                    <div
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                      style={{ borderColor: theme.borderHex }}
                    >
                      <span className="font-medium" style={{ color: theme.mutedTextHex }}>
                        Paying Wallet
                      </span>
                      <span
                        className="font-mono font-bold text-[11px] truncate max-w-[210px]"
                        style={{ color: '#231812' }}
                      >
                        {walletForPin || 'Local Player Wallet'}
                      </span>
                    </div>

                    <div
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                      style={{ borderColor: theme.borderHex }}
                    >
                      <span className="font-medium" style={{ color: theme.mutedTextHex }}>
                        Recipient
                      </span>
                      <span
                        className="font-mono font-semibold text-[11px] truncate max-w-[210px]"
                        style={{ color: '#231812' }}
                      >
                        {ownerAccountId || 'Store Treasury'}
                      </span>
                    </div>

                    {reqRespite > 0 && pendingConfirmPurchase.ownerSettledRespite !== undefined && (
                      <>
                        <div
                          className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                          style={{ borderColor: theme.borderHex }}
                        >
                          <span style={{ color: theme.mutedTextHex }}>
                            Merchant Payout (97.5%)
                          </span>
                          <span className="font-semibold tabular-nums" style={{ color: '#231812' }}>
                            {pendingConfirmPurchase.ownerSettledRespite.toLocaleString()} RESPITE
                          </span>
                        </div>
                        <div
                          className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                          style={{ borderColor: theme.borderHex }}
                        >
                          <span style={{ color: theme.mutedTextHex }}>
                            City Commercial Fee (2.5%)
                          </span>
                          <span className="font-semibold tabular-nums" style={{ color: '#231812' }}>
                            {(pendingConfirmPurchase.cityFeeRespite ?? 0).toLocaleString()} RESPITE
                          </span>
                        </div>
                      </>
                    )}

                    <div
                      className="px-3.5 py-3 flex items-center justify-between gap-2"
                      style={{
                        borderColor: theme.borderHex,
                        backgroundColor: theme.cardBgHex,
                      }}
                    >
                      <span className="text-xs font-bold" style={{ color: '#231812' }}>
                        Total Due
                      </span>
                      <span
                        className="text-base font-extrabold tabular-nums"
                        style={{ color: theme.accentHex }}
                      >
                        {pendingConfirmPurchase.totalLabel}
                      </span>
                    </div>
                  </div>

                  {/* Live Wallet Balance Check (Before -> After) */}
                  <div
                    className={`rounded-2xl p-3.5 border text-xs space-y-2 ${
                      hasSufficientBalance
                        ? 'bg-emerald-950/[0.04] border-emerald-700/25'
                        : 'bg-rose-950/[0.06] border-rose-600/35'
                    }`}
                  >
                    {reqRespite > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-medium" style={{ color: theme.mutedTextHex }}>
                            Current RESPITE Balance
                          </span>
                          <span className="font-bold tabular-nums" style={{ color: '#231812' }}>
                            {respiteBalance.toLocaleString()} RESPITE
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold" style={{ color: theme.mutedTextHex }}>
                            {hasEnoughRespite ? 'Balance After Purchase' : 'Missing Balance'}
                          </span>
                          <span
                            className={`font-extrabold tabular-nums ${
                              hasEnoughRespite ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {hasEnoughRespite
                              ? `${remainingRespite.toLocaleString()} RESPITE`
                              : `Need ${Math.abs(remainingRespite).toLocaleString()} more RESPITE`}
                          </span>
                        </div>
                      </div>
                    )}

                    {reqCyon > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-medium" style={{ color: theme.mutedTextHex }}>
                            Current CerCoins Balance
                          </span>
                          <span className="font-bold tabular-nums" style={{ color: '#231812' }}>
                            {cyonBalance.toLocaleString()} CerCoins
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold" style={{ color: theme.mutedTextHex }}>
                            {hasEnoughCyon ? 'Balance After Purchase' : 'Missing Balance'}
                          </span>
                          <span
                            className={`font-extrabold tabular-nums ${
                              hasEnoughCyon ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {hasEnoughCyon
                              ? `${remainingCyon.toLocaleString()} CerCoins`
                              : `Need ${Math.abs(remainingCyon).toLocaleString()} more CerCoins`}
                          </span>
                        </div>
                      </div>
                    )}

                    {!hasSufficientBalance && (
                      <div className="pt-1 flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Top up or swap in your Smartphone Wallet before completing this order.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Option B: Smart Wallet PIN Guard (Meteor-style Timed Session Unlock) */}
                  {walletHasPin && hasSufficientBalance && (
                    isPinSessionUnlocked && activePinSession ? (
                      <div className="rounded-2xl px-3.5 py-2.5 bg-emerald-600/12 border border-emerald-600/30 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0 text-emerald-800 font-bold">
                          <Unlock className="w-3.5 h-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                          <span className="truncate">
                            PIN Unlocked ({formatWalletPinSessionRemaining(activePinSession.expiresAtMs)} left)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            clearWalletPinUnlockSession(walletForPin);
                            setPinSessionNonce((n) => n + 1);
                          }}
                          className="text-[11px] font-bold text-emerald-900/80 hover:text-emerald-950 underline cursor-pointer shrink-0"
                        >
                          Lock now
                        </button>
                      </div>
                    ) : (
                      <div
                        data-storefront-pin-guard="true"
                        className="rounded-2xl p-4 bg-[#141622] text-white border border-white/15 shadow-inner space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                            <span>Wallet PIN Security</span>
                          </div>
                          <span className="text-[10.5px] text-white/55 font-mono">
                            {WALLET_PIN_MIN_LENGTH}–{WALLET_PIN_MAX_LENGTH} digits
                          </span>
                        </div>

                        {/* Meteor-inspired dark password/PIN input with Eye toggle */}
                        <div className="relative flex items-center">
                          <input
                            type={confirmPinVisible ? 'text' : 'password'}
                            inputMode="numeric"
                            autoFocus
                            maxLength={WALLET_PIN_MAX_LENGTH}
                            value={confirmPinInput}
                            onChange={(e) => {
                              const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, WALLET_PIN_MAX_LENGTH);
                              setConfirmPinInput(digitsOnly);
                              setConfirmPinError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && confirmPinInput.length >= WALLET_PIN_MIN_LENGTH) {
                                e.preventDefault();
                                void handleExecuteConfirmedPurchase();
                              }
                            }}
                            placeholder="Enter Wallet PIN"
                            className="w-full rounded-xl bg-white/[0.08] border border-white/18 px-3.5 py-2.5 pr-10 text-xs font-mono tracking-widest text-white placeholder:text-white/40 placeholder:tracking-normal placeholder:font-sans outline-none focus:border-amber-300/70"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playSoftTap();
                              setConfirmPinVisible((v) => !v);
                            }}
                            aria-label={confirmPinVisible ? 'Hide PIN' : 'Show PIN'}
                            className="absolute right-2.5 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                          >
                            {confirmPinVisible ? (
                              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {/* Meteor-style "Keep me logged in for [1 day ▾]" row */}
                        <div className="flex items-center justify-between gap-2 text-[11px] text-white/85 pt-0.5">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={keepPinUnlocked}
                              onChange={(e) => {
                                soundEngine.playSoftTap();
                                setKeepPinUnlocked(e.target.checked);
                              }}
                              className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
                            />
                            <span>Keep me logged in for</span>
                          </label>
                          <select
                            value={pinSessionDurationId}
                            disabled={!keepPinUnlocked}
                            onChange={(e) => {
                              soundEngine.playSoftTap();
                              setPinSessionDurationId(e.target.value as WalletPinSessionDurationId);
                            }}
                            aria-label="Keep wallet PIN unlocked duration"
                            className="px-2.5 py-1 rounded-lg bg-white/12 border border-white/20 text-[11px] font-bold text-white outline-none cursor-pointer disabled:opacity-40"
                          >
                            {WALLET_PIN_SESSION_DURATION_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id} className="bg-[#141622] text-white">
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {confirmPinError && (
                          <p role="alert" className="text-[11px] font-semibold text-rose-300">
                            {confirmPinError}
                          </p>
                        )}
                      </div>
                    )
                  )}

                  {/* Footer Actions */}
                  <div className="pt-1 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setPendingConfirmPurchase(null);
                      }}
                      className="flex-1 py-2.5 px-4 rounded-full text-xs font-bold border cursor-pointer hover:bg-black/5 transition-colors"
                      style={{ borderColor: theme.borderHex, color: '#231812' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        !hasSufficientBalance ||
                        isVerifyingConfirmPin ||
                        (walletHasPin &&
                          !isPinSessionUnlocked &&
                          confirmPinInput.length < WALLET_PIN_MIN_LENGTH)
                      }
                      onClick={() => {
                        void handleExecuteConfirmedPurchase();
                      }}
                      className="flex-1 py-2.5 px-4 rounded-full text-xs font-extrabold uppercase tracking-wider text-white shadow-sm cursor-pointer hover:opacity-95 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ backgroundColor: theme.darkButtonHex }}
                    >
                      {!hasSufficientBalance
                        ? 'Insufficient Balance'
                        : isVerifyingConfirmPin
                          ? 'Verifying...'
                          : walletHasPin && !isPinSessionUnlocked
                            ? 'Unlock & Pay'
                            : 'Confirm & Pay'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

        {/* ================================================================= */}
        {/* MAIN TABLET VIEWPORT BODY                                         */}
        {/* ================================================================= */}
        <div
          className={`relative z-10 flex-1 min-h-0 px-6 sm:px-8 py-2 overflow-y-auto ${
            isDioramaInteractiveTab ? 'pointer-events-none' : ''
          }`}
        >
          {/* --------------------------------------------------------------- */}
          {/* VIEW 1: HOME (3-COLUMN EDITORIAL LANDING OVER FULL-BLEED 3D)    */}
          {/* --------------------------------------------------------------- */}
          {activeTab === 'home' && (
            <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-5 items-center pointer-events-none">
              {/* Left Column: Big Editorial Serif Title + Menu Stack + Pinned Sticky Note */}
              <div className="lg:col-span-3 flex flex-col justify-between h-full py-1 space-y-3 pointer-events-none">
                <div>
                  <h1
                    className="text-3xl xl:text-[42px] leading-[1.06] tracking-tight font-normal"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    {isWestPlazaHub ? (
                      <>
                        <span className="block">West Plaza</span>
                        <span className="block">Commercial</span>
                        <span className="block">
                          Hub <span style={{ color: theme.activeNavPillHex }}>♥</span>
                        </span>
                      </>
                    ) : isCentralPlazaHub ? (
                      <>
                        <span className="block">Central Plaza</span>
                        <span className="block">Lifestyle</span>
                        <span className="block">
                          Hub <span style={{ color: theme.activeNavPillHex }}>♥</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="block">{config.heroHeadlineLines[0]}</span>
                        <span className="block">{config.heroHeadlineLines[1]}</span>
                        <span className="block">{config.heroHeadlineLines[2]}</span>
                      </>
                    )}
                  </h1>

                  <p
                    className="mt-3 text-[10.5px] font-bold tracking-[0.18em] uppercase"
                    style={{ color: theme.mutedTextHex }}
                  >
                    {isWestPlazaHub
                      ? 'OUTFITS · VEHICLES · APARTMENTS · FURNITURE'
                      : isCentralPlazaHub
                        ? 'GLOW · CERRIA BITES & SIPS · RED STUDIO'
                        : config.heroTagsLine}
                  </p>

                  {/* Vertical Menu Stack */}
                  <div className="mt-4 space-y-2 max-w-[230px] pointer-events-auto">
                    {(isDistrictHub
                      ? ([
                          { id: 'home' as const, label: 'HOME', badge: null },
                          {
                            id: 'atelier_drop' as const,
                            label: 'ATELIER DROP',
                            badge: atelierDropCountdown.status === 'live' ? 'LIVE' : null,
                          },
                          { id: 'bag' as const, label: `MY BAG (${totalBagCount})`, badge: null },
                        ] as const)
                      : ([
                          { id: 'home' as const, label: 'HOME', badge: null },
                          { id: 'catalog' as const, label: 'CATALOG', badge: null },
                          { id: 'shop' as const, label: 'SHOP', badge: null },
                          { id: 'bag' as const, label: `MY BAG (${totalBagCount})`, badge: null },
                          ...(canAccessManage
                            ? [{ id: 'manage' as const, label: 'MANAGE STORE', badge: null }]
                            : []),
                        ] as const)
                    ).map((navItem) => {
                      const active = activeTab === navItem.id;
                      return (
                        <button
                          key={navItem.id}
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            setActiveTab(navItem.id);
                          }}
                          className="w-full px-4 py-2.5 rounded-xl border text-left text-xs font-bold tracking-wider flex items-center justify-between transition-all cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? theme.activeNavPillHex
                              : theme.cardBgHex,
                            borderColor: active ? theme.activeNavPillHex : theme.borderHex,
                            color: active ? '#FFFFFF' : theme.primaryTextHex,
                          }}
                        >
                          <span className="flex items-center gap-2">
                            <span>{navItem.label}</span>
                            {navItem.badge && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold tracking-widest uppercase"
                                style={{
                                  backgroundColor: active
                                    ? 'rgba(255,255,255,0.22)'
                                    : theme.accentSoftBgHex,
                                  color: active ? '#FFFFFF' : theme.activeNavPillHex,
                                }}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full animate-pulse"
                                  style={{
                                    backgroundColor: active ? '#FFFFFF' : theme.activeNavPillHex,
                                  }}
                                />
                                {navItem.badge}
                              </span>
                            )}
                          </span>
                          <span aria-hidden="true">›</span>
                        </button>
                      );
                    })}
                  </div>

                  {!isDistrictHub && districtStudioActions && districtStudioActions.length > 0 && (
                    <div className="mt-3 pt-3 border-t space-y-1.5 max-w-[230px] pointer-events-auto" style={{ borderColor: theme.borderHex }}>
                      <p
                        className="text-[10px] font-extrabold tracking-[0.16em] uppercase"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {config.managerNpcName
                          ? `${config.managerNpcName.toUpperCase()} STUDIOS`
                          : 'DISTRICT STUDIOS'}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {districtStudioActions.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              act.onSelect();
                            }}
                            className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
                            style={{
                              backgroundColor: theme.accentSoftBgHex,
                              borderColor: theme.borderHex,
                              color: theme.primaryTextHex,
                            }}
                          >
                            <span>{act.label}</span>
                            <span
                              className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: theme.cardBgHex,
                                color: theme.accentHex,
                              }}
                            >
                              {act.badge}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Tilted Pinned Sticky Note */}
                <div
                  className="relative max-w-[215px] rounded-2xl border p-3.5 shadow-[0_10px_24px_rgba(35,24,18,0.06)] -rotate-2 pointer-events-auto"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <span
                    className="w-3 h-3 rounded-full absolute -top-1.5 left-1/2 -translate-x-1/2 shadow-sm"
                    style={{ backgroundColor: theme.accentHex }}
                  />
                  <div
                    className="text-[15px] leading-snug italic"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    <p>{config.stickyNoteLines[0]}</p>
                    <p>{config.stickyNoteLines[1]}</p>
                    <p>{config.stickyNoteLines[2]}</p>
                  </div>
                </div>
              </div>

              {/* Center Spacer: Open interactive window directly over the unbounded 3D diorama */}
              <div className="hidden lg:block lg:col-span-4 pointer-events-none" aria-hidden="true" />

              {/* Right Column: Season Special + Our Bestsellers + Featured Goods */}
              <div className="lg:col-span-5 flex flex-col justify-between space-y-3 pointer-events-auto">
                {/* 1. Storefront Hero Card */}
                <div
                  className="rounded-[22px] border p-4 flex items-center justify-between gap-4 shadow-[0_8px_24px_rgba(35,24,18,0.04)]"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <div className="space-y-1">
                    <span
                      className="inline-block text-[10px] font-extrabold tracking-[0.18em] uppercase px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: theme.accentSoftBgHex,
                        color: theme.accentHex,
                      }}
                    >
                      {isWestPlazaHub
                        ? 'WEST PLAZA HUB'
                        : isCentralPlazaHub
                          ? 'CENTRAL PLAZA HUB'
                          : config.seasonTag}
                    </span>
                    <h2
                      className="text-2xl sm:text-[26px] font-bold leading-tight"
                      style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                    >
                      {isWestPlazaHub
                        ? "Hana's Commercial Edit"
                        : isCentralPlazaHub
                          ? "Nadia's Plaza Edit"
                          : config.seasonHeadline}{' '}
                      <span style={{ color: theme.activeNavPillHex }}>♥</span>
                    </h2>
                    <p
                      className="text-[10.5px] font-bold tracking-[0.16em] uppercase"
                      style={{ color: theme.mutedTextHex }}
                    >
                      {isWestPlazaHub
                        ? 'FEATURED COLLECTION · CURATED FOR YOU'
                        : isCentralPlazaHub
                          ? 'GLOW & LIFESTYLE · SPECIAL DROP'
                          : config.seasonSubtitle}
                    </p>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const target = bestsellerItems[0] ?? displayItems[0];
                          if (target) {
                            handleOpenProductInShop(target.id);
                          }
                        }}
                        className="px-4 py-2 rounded-full text-xs font-bold text-white inline-flex items-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity cursor-pointer"
                        style={{ backgroundColor: theme.accentHex }}
                      >
                        <span>Explore &amp; Order</span>
                        <span aria-hidden="true">→</span>
                      </button>
                    </div>
                  </div>

                  {(bestsellerItems[0] ?? displayItems[0]) && (
                    <CatalogItemThumbnail
                      item={bestsellerItems[0] ?? displayItems[0]}
                      fallbackPrimaryHex={theme.accentHex}
                      fallbackSecondaryHex={theme.darkButtonHex}
                      fallbackAccentHex={theme.accentHex}
                      sizeClass="w-18 h-18"
                    />
                  )}
                </div>

                {/* 2. Our Bestsellers (4-column Grid) */}
                <div
                  className="rounded-[24px] border p-4 space-y-3 shadow-[0_8px_24px_rgba(35,24,18,0.04)]"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[11px] font-extrabold tracking-[0.16em] uppercase"
                      style={{ color: theme.mutedTextHex }}
                    >
                      OUR BESTSELLERS
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (isDistrictHub) {
                          if (bestsellerItems[0]) handleOpenProductInShop(bestsellerItems[0].id);
                        } else {
                          soundEngine.playUiClick();
                          setActiveTab('catalog');
                        }
                      }}
                      className="text-[11px] font-bold tracking-wider uppercase hover:underline cursor-pointer"
                      style={{ color: theme.accentHex }}
                    >
                      VIEW ALL →
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {bestsellerItems.map((item) => {
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleOpenProductInShop(item.id)}
                          className="rounded-2xl border p-3 flex flex-col items-center text-center hover:-translate-y-0.5 transition-all cursor-pointer"
                          style={{
                            backgroundColor: '#FFFFFF',
                            borderColor: theme.borderHex,
                          }}
                        >
                          <CatalogItemThumbnail
                            item={item}
                            fallbackPrimaryHex={theme.accentHex}
                            fallbackSecondaryHex={theme.darkButtonHex}
                            fallbackAccentHex={theme.accentHex}
                            sizeClass="w-12 h-12"
                          />
                          <p className="mt-2 text-xs font-bold truncate w-full">{item.title}</p>
                          <p
                            className="mt-0.5 text-[11px] font-semibold tabular-nums"
                            style={{ color: theme.mutedTextHex }}
                          >
                            {storeItemPriceLabel(item)}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Featured Goods (4-column Grid) */}
                <div
                  className="rounded-[24px] border p-4 space-y-3 shadow-[0_8px_24px_rgba(35,24,18,0.04)]"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[11px] font-extrabold tracking-[0.16em] uppercase"
                      style={{ color: theme.mutedTextHex }}
                    >
                      FEATURED GOODS
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (isDistrictHub && featuredItems[0]) {
                          handleOpenProductInShop(featuredItems[0].id);
                        } else {
                          soundEngine.playUiClick();
                          setActiveTab('shop');
                        }
                      }}
                      className="text-[11px] font-bold tracking-wider uppercase hover:underline cursor-pointer"
                      style={{ color: theme.accentHex }}
                    >
                      SHOP NOW →
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {featuredItems.map((item) => {
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleOpenProductInShop(item.id)}
                          className="rounded-2xl border p-3 flex flex-col items-center text-center hover:-translate-y-0.5 transition-all cursor-pointer"
                          style={{
                            backgroundColor: '#FFFFFF',
                            borderColor: theme.borderHex,
                          }}
                        >
                          <CatalogItemThumbnail
                            item={item}
                            fallbackPrimaryHex={theme.accentHex}
                            fallbackSecondaryHex={theme.darkButtonHex}
                            fallbackAccentHex={theme.accentHex}
                            sizeClass="w-12 h-12"
                          />
                          <p className="mt-2 text-xs font-bold truncate w-full">{item.title}</p>
                          <p
                            className="mt-0.5 text-[11px] font-semibold tabular-nums"
                            style={{ color: theme.mutedTextHex }}
                          >
                            {storeItemPriceLabel(item)}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 2: SHOP / ORDER PRODUCT (2-COLUMN FOCUS + "YOU ARE HERE")  */}
          {/* --------------------------------------------------------------- */}
          {activeTab === 'shop' && (
            <div className="h-full min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch pointer-events-none">
              {/* Left Anchor Column: Order Product Heading + "you are here" anchor for persistent 3D diorama */}
              <div className="lg:col-span-4 h-full min-h-0 overflow-hidden flex flex-col justify-between py-2 pointer-events-none">
                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setActiveTab('home');
                    }}
                    className="text-[11px] font-bold tracking-[0.16em] uppercase hover:underline cursor-pointer flex items-center gap-1.5 pointer-events-auto"
                    style={{ color: theme.mutedTextHex }}
                  >
                    <span>← BACK TO STORE HOME</span>
                  </button>

                  <h1
                    className="mt-2 text-4xl sm:text-[44px] leading-tight italic font-normal"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    Order Product
                  </h1>

                  <p
                    className="mt-2 text-[11px] font-bold tracking-[0.18em] uppercase"
                    style={{ color: theme.mutedTextHex }}
                  >
                    {isDistrictHub
                      ? isWestPlazaHub
                        ? activeWestDept.storeSubtitle
                        : activeCentralDept.storeSubtitle
                      : 'CURATED DIGITAL ASSETS & MERCHANDISE'}
                  </p>
                </div>

                {/* Bottom-Left: 3D Avatar Try-On Fitting Stage OR "you are here" 3D Building Diorama Anchor */}
                {showAvatarTryOnStage ? (
                  <div className="pt-3 flex-1 min-h-0 flex flex-col pointer-events-auto">
                    <StorefrontAvatarTryOnStage
                      gender={activeTryOnGender}
                      draft={tryOnStageDraft}
                      cameraFocus={isFaceTryOnFocus ? 'face' : 'full'}
                      canToggleGender={canToggleTryOnGender}
                      onToggleGender={switchTryOnGenderWithUnisexCarryover}
                      stageBgHex={theme.stageBgHex}
                      cardBgHex={theme.cardBgHex}
                      borderHex={theme.borderHex}
                      accentHex={theme.accentHex}
                      primaryTextHex={theme.primaryTextHex}
                      mutedTextHex={theme.mutedTextHex}
                      triedOnItems={activeTriedOnPieces}
                      onRemoveTriedOnItem={handleRemoveTriedOnPiece}
                      onReturnToBuilding={handleReturnToBuildingDiorama}
                      onSelectStoreItem={(storeItemId) => {
                        soundEngine.playUiClick();
                        setSelectedItemId(storeItemId);
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center pt-4 pointer-events-none">
                    <div
                      className="px-4 py-1.5 rounded-full border shadow-sm text-lg italic"
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderColor: theme.borderHex,
                        color: theme.accentHex,
                        fontFamily: "'Playfair Display', Georgia, serif",
                      }}
                    >
                      you are here
                    </div>
                    {/* Hand-drawn curved arrow SVG */}
                    <svg
                      viewBox="0 0 36 32"
                      className="w-7 h-6 my-1"
                      style={{ color: theme.accentHex }}
                      aria-hidden="true"
                    >
                      <path
                        d="M14 2 C19 10, 21 18, 20 27 M14 22 L20 28 L26 21"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>

                    {/* Transparent landing zone for the persistent full-bleed 3D building diorama */}
                    <div
                      ref={shopDioramaAnchorRef}
                      className="w-full h-[215px] pointer-events-none"
                      aria-hidden="true"
                    />
                  </div>
                )}
              </div>

              {/* Right 8-Col Main Showcase Card */}
              <div
                className="lg:col-span-8 h-full min-h-0 overflow-hidden rounded-[28px] border p-4 sm:p-5 flex flex-col justify-between shadow-[0_12px_36px_rgba(35,24,18,0.05)] pointer-events-auto"
                style={{
                  backgroundColor: theme.cardBgHex,
                  borderColor: theme.borderHex,
                }}
              >
                {/* Breadcrumb & Vault Stock Count */}
                <div className="flex items-center justify-between gap-2 pb-2 min-h-[36px] shrink-0">
                  {isDistrictHub ? (
                    <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar">
                      <span
                        className="text-[11px] font-bold tracking-[0.16em] uppercase whitespace-nowrap shrink-0"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {activeDistrictDept.storeTitle.toUpperCase()} ({displayItems.length})
                      </span>
                      {availableSubGroups.length > 0 && (
                        <div className="flex items-center gap-1 shrink-0">
                          {availableSubGroups.map((group) => {
                            const selected = activeSubGroupFilter === group;
                            return (
                              <button
                                key={group}
                                type="button"
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  setActiveSubGroupFilter(group);
                                  const nextList =
                                    group === 'All'
                                      ? rawDeptItems
                                      : rawDeptItems.filter((it) => it.subGroupLabel === group);
                                  if (nextList[0]) {
                                    setSelectedItemId(nextList[0].id);
                                    setQuantity(1);
                                  }
                                }}
                                className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                style={{
                                  backgroundColor: selected ? theme.activeNavPillHex : '#FFFFFF',
                                  borderColor: selected ? theme.activeNavPillHex : theme.borderHex,
                                  color: selected ? '#FFFFFF' : theme.primaryTextHex,
                                }}
                              >
                                {group}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setActiveTab('catalog');
                      }}
                      className="text-[11px] font-bold tracking-[0.16em] uppercase hover:underline cursor-pointer"
                      style={{ color: theme.mutedTextHex }}
                    >
                      ← ALL COLLECTION ({displayItems.length})
                    </button>
                  )}

                  {/* Filter Icon & Popover (Men/Women, Owned with green check, Price Range) */}
                  <div ref={filterPopoverRef} className="relative flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setFilterOpen((v) => !v);
                      }}
                      className="px-3 py-1.5 rounded-full border text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer hover:opacity-90"
                      style={{
                        backgroundColor:
                          filterOpen || activeFilterCount > 0 ? theme.activeNavPillHex : '#FFFFFF',
                        borderColor:
                          filterOpen || activeFilterCount > 0
                            ? theme.activeNavPillHex
                            : theme.borderHex,
                        color:
                          filterOpen || activeFilterCount > 0 ? '#FFFFFF' : theme.primaryTextHex,
                      }}
                      title="Filter items by Men/Women, Owned, and Price Range"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Filter</span>
                      {activeFilterCount > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white/25 text-[10px] font-extrabold tabular-nums">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>

                    {filterOpen && (
                      <div
                        className="absolute right-0 top-full mt-2 w-[285px] sm:w-[310px] rounded-2xl border p-3.5 shadow-[0_18px_42px_rgba(35,24,18,0.16)] z-30 space-y-3"
                        style={{
                          backgroundColor: '#FFFDF9',
                          borderColor: theme.borderHex,
                          color: theme.primaryTextHex,
                        }}
                      >
                        <div className="flex items-center justify-between pb-1.5 border-b" style={{ borderColor: theme.borderHex }}>
                          <span className="text-[11px] font-extrabold tracking-[0.14em] uppercase">
                            Filter Products
                          </span>
                          <div className="flex items-center gap-2">
                            {activeFilterCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  resetStoreFilters();
                                }}
                                className="text-[10px] font-bold underline cursor-pointer"
                                style={{ color: theme.accentHex }}
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setFilterOpen(false)}
                              className="p-0.5 rounded-full hover:bg-black/5 cursor-pointer"
                              aria-label="Close filter menu"
                            >
                              <X className="w-3.5 h-3.5" style={{ color: theme.mutedTextHex }} />
                            </button>
                          </div>
                        </div>

                        {/* Gender Filter: Men / Women */}
                        <div className="space-y-1.5">
                          <p
                            className="text-[10px] font-extrabold tracking-[0.14em] uppercase"
                            style={{ color: theme.mutedTextHex }}
                          >
                            Men / Women
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'male', label: 'Men' },
                                { id: 'female', label: 'Women' },
                              ] as const
                            ).map((opt) => {
                              const selected = genderFilter === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    soundEngine.playUiClick();
                                    setGenderFilter(opt.id);
                                  }}
                                  className="py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer"
                                  style={{
                                    backgroundColor: selected ? theme.darkButtonHex : '#FFFFFF',
                                    borderColor: selected ? theme.darkButtonHex : theme.borderHex,
                                    color: selected ? '#FFFFFF' : theme.primaryTextHex,
                                  }}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Ownership Filter */}
                        <div className="space-y-1.5">
                          <p
                            className="text-[10px] font-extrabold tracking-[0.14em] uppercase"
                            style={{ color: theme.mutedTextHex }}
                          >
                            Ownership Status
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'owned', label: 'Owned' },
                                { id: 'unowned', label: 'Shop Only' },
                              ] as const
                            ).map((opt) => {
                              const selected = ownershipFilter === opt.id;
                              const isOwnedBtn = opt.id === 'owned';
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    soundEngine.playUiClick();
                                    setOwnershipFilter(opt.id);
                                  }}
                                  className="py-1.5 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer"
                                  style={{
                                    backgroundColor: selected
                                      ? isOwnedBtn
                                        ? '#16A34A'
                                        : theme.darkButtonHex
                                      : '#FFFFFF',
                                    borderColor: selected
                                      ? isOwnedBtn
                                        ? '#16A34A'
                                        : theme.darkButtonHex
                                      : theme.borderHex,
                                    color: selected ? '#FFFFFF' : theme.primaryTextHex,
                                  }}
                                >
                                  {isOwnedBtn && (
                                    <Check
                                      className="w-3 h-3 stroke-[3]"
                                      style={{ color: selected ? '#FFFFFF' : '#16A34A' }}
                                    />
                                  )}
                                  <span>{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Price Range Filter */}
                        <div className="space-y-1.5">
                          <p
                            className="text-[10px] font-extrabold tracking-[0.14em] uppercase"
                            style={{ color: theme.mutedTextHex }}
                          >
                            Price Range
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'free', label: 'Free' },
                                { id: '1_15', label: '1 – 15' },
                                { id: '16_25', label: '16 – 25' },
                                { id: '26_35', label: '26 – 35' },
                                { id: '36_plus', label: '36+' },
                              ] as const
                            ).map((opt) => {
                              const selected = priceRangeFilter === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    soundEngine.playUiClick();
                                    setPriceRangeFilter(opt.id);
                                    if (opt.id !== 'all') {
                                      setMinPriceInput('');
                                      setMaxPriceInput('');
                                    }
                                  }}
                                  className="py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer tabular-nums"
                                  style={{
                                    backgroundColor: selected ? theme.activeNavPillHex : '#FFFFFF',
                                    borderColor: selected
                                      ? theme.activeNavPillHex
                                      : theme.borderHex,
                                    color: selected ? '#FFFFFF' : theme.primaryTextHex,
                                  }}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="number"
                              min={0}
                              placeholder="Min"
                              value={minPriceInput}
                              onChange={(e) => {
                                setPriceRangeFilter('all');
                                setMinPriceInput(e.target.value);
                              }}
                              className="w-full px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold bg-white outline-none tabular-nums"
                              style={{ borderColor: theme.borderHex }}
                            />
                            <span className="text-[11px] font-bold" style={{ color: theme.mutedTextHex }}>
                              –
                            </span>
                            <input
                              type="number"
                              min={0}
                              placeholder="Max"
                              value={maxPriceInput}
                              onChange={(e) => {
                                setPriceRangeFilter('all');
                                setMaxPriceInput(e.target.value);
                              }}
                              className="w-full px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold bg-white outline-none tabular-nums"
                              style={{ borderColor: theme.borderHex }}
                            />
                          </div>
                        </div>

                        <div className="pt-1 border-t flex items-center justify-between text-[10px] font-semibold" style={{ borderColor: theme.borderHex, color: theme.mutedTextHex }}>
                          <span>{displayItems.length} matching items</span>
                          <button
                            type="button"
                            onClick={() => setFilterOpen(false)}
                            className="px-3 py-1 rounded-full text-[10px] font-extrabold text-white cursor-pointer"
                            style={{ backgroundColor: theme.darkButtonHex }}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {!activeItem ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-3">
                    <p
                      className="text-xl font-bold"
                      style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                    >
                      No matching products found
                    </p>
                    <p className="text-xs max-w-xs" style={{ color: theme.mutedTextHex }}>
                      Try adjusting your search query or clearing the Men/Women, Ownership, or Price Range filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        resetStoreFilters();
                        setActiveSubGroupFilter('All');
                      }}
                      className="px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider text-white cursor-pointer"
                      style={{ backgroundColor: theme.darkButtonHex }}
                    >
                      Reset Filters
                    </button>
                  </div>
                ) : (
                  <>
                {/* Center Product Split: Left 3D Turntable Stage | Right Purchase Configurator */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch my-auto md:h-[315px] shrink-0">
                  {/* Left: Interactive 3D Product Turntable Stage */}
                  <div className="md:col-span-5 flex flex-col relative">
                    <ShopProduct3DTurntable
                      archetype={activeItem.archetype3d}
                      primaryHex={activeColor?.primaryHex ?? theme.accentHex}
                      secondaryHex={activeColor?.secondaryHex ?? theme.darkButtonHex}
                      accentHex={activeColor?.accentHex ?? theme.accentHex}
                      stageBgHex={theme.stageBgHex}
                      previewGlbPath={activeItem.previewGlbPath}
                      previewFurnitureId={activeItem.previewFurnitureId}
                      previewScooterKind={activeItem.previewScooterKind}
                      previewCafeFoodId={activeItem.previewCafeFoodId}
                      previewGiftKind={activeItem.previewGiftKind}
                      previewMotionItemId={
                        activeItem.archetype3d === 'motion_pose'
                          ? (activeItem.linkedInventoryItemId ?? undefined)
                          : undefined
                      }
                      previewImageUrl={effectivePreviewImageUrl}
                      previewThumbFlipY={activeItem.previewThumbFlipY}
                      previewImageAlt={activeItem.title}
                      previewBeautyWardrobeItem={activeBeautyWardrobeItem}
                      canTryOnAvatar={Boolean(activeWardrobeItem && isTryOnSupportedDepartment)}
                      isTryingOnAvatar={isActiveItemTryingOn}
                      onToggleTryOnAvatar={handleToggleTryOnActiveItem}
                    />
                    {isStoreItemOwned(activeItem) && (
                      <div
                        className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#16A34A] text-white text-[10px] font-extrabold tracking-wide uppercase flex items-center gap-1 shadow-sm pointer-events-none"
                        title="Item already owned in your Wardrobe / Bag"
                      >
                        <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                        <span>Owned</span>
                      </div>
                    )}
                  </div>

                  {/* Right: Product Details, Specs / Variants & Checkout */}
                  <div className="md:col-span-7 md:h-[315px] flex flex-col justify-between space-y-2 min-w-0 overflow-hidden">
                    <div className="min-w-0">
                      <p
                        className="text-[11px] font-extrabold tracking-[0.18em] uppercase truncate"
                        style={{ color: theme.accentHex }}
                      >
                        {isDistrictHub
                          ? activeItem.categoryLabel
                          : `${activeItem.categoryLabel} · ${(activeColor?.label ?? 'STANDARD').toUpperCase()}`}
                      </p>

                      <div className="mt-1 flex items-center gap-2 min-w-0">
                        <h2
                          className="text-2xl sm:text-[32px] font-bold leading-tight truncate"
                          style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                        >
                          {activeItem.title}
                        </h2>
                        {/* Duplicate checkmark removed for clean UI */}
                      </div>

                      <p
                        className="mt-1 text-xl sm:text-2xl font-extrabold tabular-nums"
                        style={{
                          color: activeUnitPrice === 0 ? '#16A34A' : theme.accentHex,
                        }}
                      >
                        {activeUnitPrice === 0
                          ? 'FREE WEAR'
                          : `${activeTotalLinePrice.toLocaleString()} ${activeItemCurrency === 'CYON' ? 'CerCoins' : 'RESPITE'}`}
                      </p>

                      <p
                        className="mt-1.5 text-xs sm:text-[13px] leading-relaxed line-clamp-2 h-[38px] overflow-hidden"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {activeItem.description}
                      </p>
                    </div>

                    {/* District Plaza Hubs: Clean real product specs (no irrelevant color/size selectors) */}
                    {isDistrictHub &&
                      activeItem.previewSpecs &&
                      activeItem.previewSpecs.length > 0 && (
                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                          {activeItem.previewSpecs.slice(0, 4).map((spec) => (
                            <div
                              key={spec.label}
                              className="rounded-xl border px-3 py-1.5"
                              style={{
                                backgroundColor: '#FFFFFF',
                                borderColor: theme.borderHex,
                              }}
                            >
                              <p
                                className="text-[10px] font-bold tracking-[0.12em] uppercase"
                                style={{ color: theme.mutedTextHex }}
                              >
                                {spec.label}
                              </p>
                              <p className="mt-0.5 text-xs font-bold truncate">{spec.value}</p>
                            </div>
                          ))}
                        </div>
                      )}

                    {/* Real-Time Color Variants (player-owned custom storefronts only) */}
                    {!isDistrictHub && activeItem.colorVariants.length > 1 && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-bold tracking-wider uppercase">
                          <span style={{ color: theme.mutedTextHex }}>COLOR VARIANT: </span>
                          <span>{activeColor?.label}</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {activeItem.colorVariants.map((variant) => {
                            const isSelected = activeColor?.id === variant.id;
                            return (
                              <button
                                key={variant.id}
                                type="button"
                                onClick={() => {
                                  soundEngine.playUiClick();
                                  setSelectedColorByItemId((prev) => ({
                                    ...prev,
                                    [activeItem.id]: variant.id,
                                  }));
                                }}
                                className="px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-2 border transition-all cursor-pointer"
                                style={{
                                  backgroundColor: '#FFFFFF',
                                  borderColor: isSelected
                                    ? theme.primaryTextHex
                                    : theme.borderHex,
                                  boxShadow: isSelected
                                    ? `0 0 0 1.5px ${theme.primaryTextHex}`
                                    : 'none',
                                }}
                              >
                                <span
                                  className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                                  style={{ backgroundColor: variant.primaryHex }}
                                />
                                <span>{variant.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Size / Package Spec Tiers (player-owned custom storefronts only) */}
                    {!isDistrictHub && activeItem.optionTiers.length > 1 && (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
                        {activeItem.optionTiers.map((tier) => {
                          const isSelected = activeTier?.id === tier.id;
                          return (
                            <button
                              key={tier.id}
                              type="button"
                              onClick={() => {
                                soundEngine.playUiClick();
                                setSelectedTierByItemId((prev) => ({
                                  ...prev,
                                  [activeItem.id]: tier.id,
                                }));
                              }}
                              className="px-2.5 py-2 rounded-xl border text-xs font-bold text-center transition-all cursor-pointer truncate"
                              style={{
                                backgroundColor: isSelected
                                  ? theme.darkButtonHex
                                  : '#FFFFFF',
                                borderColor: isSelected
                                  ? theme.darkButtonHex
                                  : theme.borderHex,
                                color: isSelected ? '#FFFFFF' : theme.primaryTextHex,
                              }}
                              title={tier.label}
                            >
                              {tier.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Add to Bag + Buy Now (hidden when already owned in regular catalog; preserves row height) */}
                    {isStoreItemOwned(activeItem) ? (
                      <div className="h-[44px] shrink-0" aria-hidden="true" />
                    ) : (
                      <div className="flex flex-wrap items-center gap-2.5 pt-1 h-[44px] shrink-0">
                        <button
                          type="button"
                          disabled={activeItem.escrowStockCount <= 0}
                          onClick={handleAddToBag}
                          className="flex-1 min-w-[150px] py-3 px-4 rounded-full text-xs font-extrabold tracking-wider uppercase text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5"
                          style={{
                            backgroundColor: isActiveItemInBag ? '#16A34A' : theme.accentHex,
                          }}
                        >
                          {isActiveItemInBag ? (
                            <>
                              <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                              <span>ADDED</span>
                            </>
                          ) : (
                            <span>+ ADD TO BAG</span>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={activeItem.escrowStockCount <= 0}
                          onClick={() => {
                            soundEngine.playUiClick();
                            const settlement =
                              activeItemCurrency === 'RESPITE'
                                ? computeAtomicSaleSettlement(totalLinePriceRespite)
                                : null;
                            setPendingConfirmPurchase({
                              title: activeItem.title,
                              subtitle: `${activeColor?.label ?? 'Standard'} · ${activeTier?.label ?? 'Standard'}${quantity > 1 ? ` · Qty ${quantity}` : ''}`,
                              totalLabel: `${activeTotalLinePrice.toLocaleString()} ${activeItemCurrency === 'CYON' ? 'CerCoins' : 'RESPITE'}`,
                              requiredRespite:
                                activeItemCurrency === 'RESPITE'
                                  ? (settlement?.grossRespite ?? totalLinePriceRespite)
                                  : 0,
                              requiredCyon:
                                activeItemCurrency === 'CYON' ? totalLinePriceCyon : 0,
                              ownerSettledRespite: settlement?.ownerSettledRespite,
                              cityFeeRespite: settlement?.cityFeeRespite,
                              onConfirm: handleInstantAtomicBuySingle,
                            });
                          }}
                          className="py-3 px-4 rounded-full text-xs font-extrabold tracking-wider uppercase text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-40"
                          style={{ backgroundColor: theme.darkButtonHex }}
                          title="Buy now"
                        >
                          BUY NOW
                        </button>
                      </div>
                    )}

                    {/* Optional External Promotional / Marketplace Link */}
                    {!isDistrictHub && activeExternalUrl && (
                      <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                        <a
                          href={activeExternalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => soundEngine.playUiClick()}
                          className="px-3.5 py-1.5 rounded-full text-[11px] font-extrabold tracking-wider uppercase text-white inline-flex items-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity"
                          style={{ backgroundColor: theme.externalBadgeHex }}
                        >
                          <span>{activeExternalLabel}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                        <span
                          className="text-[11px] font-medium tabular-nums"
                          style={{ color: theme.mutedTextHex }}
                        >
                          ({activeTotalLinePrice} {activeItemCurrency} · {activeTier?.label})
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom Horizontal Collection Selector Strip */}
                <div
                  className="pt-3 mt-3 border-t flex items-center gap-2 overflow-x-auto no-scrollbar h-[104px] shrink-0"
                  style={{ borderColor: theme.borderHex }}
                >
                  {displayItems.slice(0, visibleStripCount).map((item) => {
                    const isSelected = item.id === activeItem.id;
                    const itemOwned = isStoreItemOwned(item);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          setSelectedItemId(item.id);
                          setQuantity(1);
                        }}
                        className="relative shrink-0 w-[112px] h-[88px] rounded-2xl border p-2 flex flex-col items-center justify-center text-center transition-all cursor-pointer"
                        style={{
                          backgroundColor: isSelected ? '#FFFFFF' : theme.cardBgHex,
                          borderColor: isSelected
                            ? theme.activeNavPillHex
                            : theme.borderHex,
                          boxShadow: isSelected
                            ? `0 0 0 1.5px ${theme.activeNavPillHex}`
                            : 'none',
                        }}
                      >
                        {itemOwned && (
                          <span
                            className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#16A34A] text-white flex items-center justify-center shadow-sm z-10"
                            title="Owned"
                          >
                            <Check className="w-2.5 h-2.5 stroke-[3.2]" aria-hidden="true" />
                          </span>
                        )}
                        <CatalogItemThumbnail
                          item={item}
                          fallbackPrimaryHex={theme.accentHex}
                          fallbackSecondaryHex={theme.darkButtonHex}
                          fallbackAccentHex={theme.accentHex}
                          sizeClass="w-10 h-10"
                        />
                        <span className="mt-1.5 text-[11px] font-bold truncate w-full">
                          {item.title}
                        </span>
                      </button>
                    );
                  })}
                  {displayItems.length > visibleStripCount && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setVisibleStripCount((c) => c + 48);
                      }}
                      className="shrink-0 w-[112px] h-[88px] rounded-2xl border border-dashed p-2 flex flex-col items-center justify-center text-center text-[11px] font-bold transition-colors hover:bg-white cursor-pointer"
                      style={{
                        borderColor: theme.borderHex,
                        color: theme.accentHex,
                      }}
                    >
                      <span>+{displayItems.length - visibleStripCount} more</span>
                      <span className="text-[10px] font-semibold mt-0.5" style={{ color: theme.mutedTextHex }}>
                        Load next 48
                      </span>
                    </button>
                  )}
                </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 2B: ATELIER DROP (2-COLUMN FOCUS + 3D TURNTABLE + DIORAMA) */}
          {/* --------------------------------------------------------------- */}
          {activeTab === 'atelier_drop' && isDistrictHub && activeAtelierDropEntry && (() => {
            const dropItem = activeAtelierDropEntry.catalogItem;
            const dropColor = dropItem.colorVariants[0];
            const dropTier = dropItem.optionTiers[0];
            const dropBagKey = `${dropItem.id}:${dropColor?.id ?? 'default'}:${dropTier?.id ?? 'default'}`;
            const isDropInBag = bagItems.some((line) => line.key === dropBagKey);
            const dropOwned = isStoreItemOwned(dropItem);
            const isDropEnded = atelierDropCountdown.status === 'ended';

            return (
              <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch pointer-events-none">
                {/* Left 4-Col Anchor Column: Atelier Drop Heading + Compact Countdown + "you are here" 3D Diorama */}
                <div className="lg:col-span-4 flex flex-col justify-between py-2 pointer-events-none">
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setActiveTab('home');
                      }}
                      className="text-[11px] font-bold tracking-[0.16em] uppercase hover:underline cursor-pointer flex items-center gap-1.5 pointer-events-auto"
                      style={{ color: theme.mutedTextHex }}
                    >
                      <span>{activeAtelierDropSpec.backLinkLabel}</span>
                    </button>

                    <div>
                      <span
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-extrabold tracking-[0.16em] uppercase"
                        style={{
                          backgroundColor: theme.accentSoftBgHex,
                          color: theme.activeNavPillHex,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full animate-pulse"
                          style={{ backgroundColor: theme.activeNavPillHex }}
                        />
                        {activeAtelierDropSpec.eventPillLabel}
                      </span>

                      <h1
                        className="mt-2 text-4xl sm:text-[44px] leading-none font-normal tracking-tight"
                        style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                      >
                        {activeAtelierDropSpec.title}{' '}
                        <span style={{ color: theme.activeNavPillHex }}>♥</span>
                      </h1>

                      <p
                        className="mt-2 text-[10.5px] font-bold tracking-[0.16em] uppercase"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {activeAtelierDropSpec.curatorLine}
                      </p>
                    </div>

                    {/* Compact Countdown Card */}
                    <div
                      className="max-w-[300px] rounded-[20px] border p-3.5 shadow-[0_8px_20px_rgba(35,24,18,0.05)] space-y-2.5 pointer-events-auto"
                      style={{
                        backgroundColor: theme.cardBgHex,
                        borderColor: theme.borderHex,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[9.5px] font-extrabold tracking-[0.14em] uppercase"
                          style={{ color: theme.mutedTextHex }}
                        >
                          DROP WINDOW CLOSES IN
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-full text-[9px] font-extrabold tracking-wider uppercase"
                          style={{
                            backgroundColor: theme.accentSoftBgHex,
                            color: theme.activeNavPillHex,
                          }}
                        >
                          {activeAtelierDropSpec.tokenStandardBadge}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            {
                              label: 'HRS',
                              value: String(atelierDropCountdown.totalHours).padStart(2, '0'),
                            },
                            {
                              label: 'MIN',
                              value: String(atelierDropCountdown.minutes).padStart(2, '0'),
                            },
                            {
                              label: 'SEC',
                              value: String(atelierDropCountdown.seconds).padStart(2, '0'),
                            },
                          ] as const
                        ).map((unit) => (
                          <div
                            key={unit.label}
                            className="rounded-xl border py-2 px-2 text-center"
                            style={{
                              backgroundColor: '#FFFFFF',
                              borderColor: theme.borderHex,
                            }}
                          >
                            <div
                              className="text-xl font-extrabold tabular-nums leading-none"
                              style={{ color: theme.primaryTextHex }}
                            >
                              {unit.value}
                            </div>
                            <div
                              className="mt-1 text-[9px] font-bold tracking-[0.14em] uppercase"
                              style={{ color: theme.mutedTextHex }}
                            >
                              {unit.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Bottom-Left "you are here" pill & arrow above persistent 3D building diorama */}
                  <div className="flex flex-col items-center pt-2 pointer-events-none">
                    <div
                      className="px-4 py-1.5 rounded-full border shadow-sm text-lg italic"
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderColor: theme.borderHex,
                        color: theme.accentHex,
                        fontFamily: "'Playfair Display', Georgia, serif",
                      }}
                    >
                      you are here
                    </div>
                    <svg
                      viewBox="0 0 36 32"
                      className="w-7 h-6 my-1"
                      style={{ color: theme.accentHex }}
                      aria-hidden="true"
                    >
                      <path
                        d="M14 2 C19 10, 21 18, 20 27 M14 22 L20 28 L26 21"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <div
                      ref={shopDioramaAnchorRef}
                      className="w-full h-[210px] pointer-events-none"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                {/* Right 8-Col Main Atelier Drop Showcase Card */}
                <div
                  className="lg:col-span-8 rounded-[28px] border p-5 sm:p-6 flex flex-col justify-between shadow-[0_12px_36px_rgba(35,24,18,0.05)] pointer-events-auto"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  {/* Top Collection Header & Remaining Mint */}
                  <div className="space-y-1 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-[11px] font-extrabold tracking-[0.16em] uppercase"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {activeAtelierDropSpec.collectionHeading}
                      </span>
                      <span
                        className="px-2.5 py-0.5 rounded-full text-[9.5px] font-extrabold tracking-[0.14em] uppercase"
                        style={{
                          backgroundColor: theme.accentSoftBgHex,
                          color: theme.activeNavPillHex,
                        }}
                      >
                        {activeAtelierDropSpec.collectionBadge}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      <span
                        className="font-extrabold tracking-[0.14em] uppercase"
                        style={{ color: theme.accentHex }}
                      >
                        LIMITED MINT · {activeAtelierDropEntry.editionCap} EDITIONS
                      </span>
                      <span className="font-bold" style={{ color: theme.primaryTextHex }}>
                        Remaining Mint: {activeAtelierDropEntry.remainingMint} /{' '}
                        {activeAtelierDropEntry.editionCap}
                      </span>
                    </div>
                  </div>

                  {/* Center Product Split: Left 3D Turntable | Right Edition Details & Mint Actions */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch my-auto">
                    {/* Left: Interactive 3D Product Turntable Stage */}
                    <div className="md:col-span-5 flex flex-col relative">
                      <ShopProduct3DTurntable
                        archetype={dropItem.archetype3d}
                        primaryHex={dropColor?.primaryHex ?? theme.accentHex}
                        secondaryHex={dropColor?.secondaryHex ?? theme.darkButtonHex}
                        accentHex={dropColor?.accentHex ?? theme.accentHex}
                        stageBgHex={theme.stageBgHex}
                        previewGlbPath={dropItem.previewGlbPath}
                        previewFurnitureId={dropItem.previewFurnitureId}
                        previewScooterKind={dropItem.previewScooterKind}
                        previewCafeFoodId={dropItem.previewCafeFoodId}
                        previewGiftKind={dropItem.previewGiftKind}
                        previewMotionItemId={
                          dropItem.archetype3d === 'motion_pose'
                            ? (dropItem.linkedInventoryItemId ?? undefined)
                            : undefined
                        }
                        previewImageUrl={dropItem.previewImageUrl}
                        previewThumbFlipY={dropItem.previewThumbFlipY}
                        previewImageAlt={dropItem.title}
                      />
                      {dropOwned && (
                        <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#16A34A] text-white text-[10px] font-extrabold tracking-wide uppercase flex items-center gap-1 shadow-sm pointer-events-none">
                          <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                          <span>Owned</span>
                        </div>
                      )}
                    </div>

                    {/* Right: Edition Metadata, 2x2 Specs & Mint CTA */}
                    <div className="md:col-span-7 flex flex-col justify-between space-y-3">
                      <div className="space-y-1.5">
                        <p
                          className="text-[10.5px] font-extrabold tracking-[0.18em] uppercase"
                          style={{ color: theme.accentHex }}
                        >
                          {activeAtelierDropEntry.editionHeaderLabel}
                        </p>

                        <h2
                          className="text-2xl sm:text-[32px] font-bold leading-tight"
                          style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                        >
                          {dropItem.title}
                        </h2>

                        <div className="flex flex-wrap items-baseline gap-2.5">
                          <span
                            className="text-xl sm:text-2xl font-extrabold tabular-nums"
                            style={{ color: theme.accentHex }}
                          >
                            {storeItemPriceLabel(dropItem)}
                          </span>
                          <span
                            className="text-[11px] font-bold tracking-[0.12em] uppercase tabular-nums"
                            style={{ color: theme.mutedTextHex }}
                          >
                            · CLOSES IN {atelierDropCountdown.compactHms}
                          </span>
                        </div>

                        <p
                          className="text-xs leading-relaxed pt-0.5"
                          style={{ color: theme.mutedTextHex }}
                        >
                          {dropItem.description}
                        </p>
                      </div>

                      {/* 2x2 Editorial Spec Grid */}
                      <div className="grid grid-cols-2 gap-2.5">
                        {(
                          [
                            { label: 'DROP EVENT', value: activeAtelierDropEntry.dropEventLabel },
                            {
                              label: 'TOKEN STANDARD',
                              value: activeAtelierDropEntry.tokenStandardLabel,
                            },
                            {
                              label: 'EDITION CAP',
                              value: `${activeAtelierDropEntry.editionCap} Minted Units`,
                            },
                            {
                              label: 'AVATAR DELIVERY',
                              value: activeAtelierDropEntry.avatarDeliveryLabel,
                            },
                          ] as const
                        ).map((spec) => (
                          <div
                            key={spec.label}
                            className="rounded-2xl border px-3.5 py-2.5"
                            style={{
                              backgroundColor: '#FFFFFF',
                              borderColor: theme.borderHex,
                            }}
                          >
                            <p
                              className="text-[9.5px] font-extrabold tracking-[0.16em] uppercase"
                              style={{ color: theme.mutedTextHex }}
                            >
                              {spec.label}
                            </p>
                            <p className="mt-0.5 text-xs font-extrabold truncate">{spec.value}</p>
                          </div>
                        ))}
                      </div>

                      {/* Dual Pill CTA Row */}
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={isDropEnded || activeAtelierDropEntry.remainingMint <= 0}
                          onClick={() => handleAddDropItemToBag(dropItem)}
                          className="flex-1 min-w-[175px] py-3 px-4 rounded-full text-xs font-extrabold tracking-wider uppercase text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5"
                          style={{
                            backgroundColor: isDropInBag ? '#16A34A' : theme.activeNavPillHex,
                          }}
                        >
                          {isDropInBag ? (
                            <>
                              <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                              <span>ADDED TO BAG</span>
                            </>
                          ) : (
                            <span>+ ADD DROP TO BAG</span>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isDropEnded || activeAtelierDropEntry.remainingMint <= 0}
                          onClick={() => handleInstantBuyDropItem(dropItem)}
                          className="py-3 px-5 rounded-full text-xs font-extrabold tracking-wider uppercase text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-40"
                          style={{ backgroundColor: theme.darkButtonHex }}
                        >
                          MINT NFT NOW
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Horizontal 6-Item Limited Edition Selector Strip */}
                  <div
                    className="pt-3 mt-3 border-t flex items-stretch gap-2.5 overflow-x-auto pb-1"
                    style={{ borderColor: theme.borderHex }}
                  >
                    {atelierDropShowcaseItems.map((entry) => {
                      const isSelected = entry.slotId === activeAtelierDropEntry.slotId;
                      return (
                        <button
                          key={entry.slotId}
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            setSelectedAtelierDropSlotId(entry.slotId);
                          }}
                          className="shrink-0 w-[124px] rounded-2xl border p-2.5 flex flex-col items-center text-center transition-all cursor-pointer"
                          style={{
                            backgroundColor: isSelected ? '#FFFFFF' : theme.cardBgHex,
                            borderColor: isSelected ? theme.activeNavPillHex : theme.borderHex,
                            boxShadow: isSelected
                              ? `0 0 0 1px ${theme.activeNavPillHex}`
                              : undefined,
                          }}
                        >
                          <CatalogItemThumbnail
                            item={entry.catalogItem}
                            fallbackPrimaryHex={theme.accentHex}
                            fallbackSecondaryHex={theme.darkButtonHex}
                            fallbackAccentHex={theme.accentHex}
                            sizeClass="w-10 h-10"
                          />
                          <span className="mt-1.5 text-[11px] font-bold truncate w-full">
                            {entry.catalogItem.title}
                          </span>
                          <span
                            className="mt-0.5 text-[10px] font-bold tabular-nums"
                            style={{ color: theme.accentHex }}
                          >
                            {entry.catalogItem.basePriceRespite} R · {entry.remainingMint} left
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 3: CATALOG (FULL COLLECTION GRID)                          */}
          {/* --------------------------------------------------------------- */}
          {activeTab === 'catalog' && (
            <div className="space-y-4 py-2">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p
                    className="text-[11px] font-extrabold tracking-[0.18em] uppercase"
                    style={{ color: theme.accentHex }}
                  >
                    {isDistrictHub ? activeDistrictDept.storeTitle : config.brandName} · COMPLETE COLLECTION
                  </p>
                  <h1
                    className="text-3xl sm:text-4xl font-bold"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    {isDistrictHub ? `${activeDistrictDept.storeTitle} Catalog` : 'Curated Storefront Catalog'}
                  </h1>
                </div>
                <p className="text-xs" style={{ color: theme.mutedTextHex }}>
                  Select any item to inspect in 3D or buy instantly.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {displayItems.slice(0, visibleStripCount).map((item) => {
                  const itemOwned = isStoreItemOwned(item);
                  return (
                    <div
                      key={item.id}
                      className="relative rounded-[24px] border p-5 flex flex-col justify-between space-y-4 shadow-[0_8px_24px_rgba(35,24,18,0.04)]"
                      style={{
                        backgroundColor: theme.cardBgHex,
                        borderColor: theme.borderHex,
                      }}
                    >
                      {itemOwned && (
                        <span
                          className="absolute top-3.5 right-3.5 w-6 h-6 rounded-full bg-[#16A34A] text-white flex items-center justify-center shadow-sm"
                          title="Owned"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                        </span>
                      )}
                      <div className="flex items-start justify-between gap-3 pr-6">
                        <div className="space-y-1">
                          <span
                            className="text-[10px] font-extrabold tracking-[0.16em] uppercase"
                            style={{ color: theme.accentHex }}
                          >
                            {item.categoryLabel}
                          </span>
                          <h3
                            className="text-xl font-bold"
                            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                          >
                            {item.title}
                          </h3>
                          <p
                            className="text-base font-extrabold tabular-nums"
                            style={{ color: storeItemUnitPrice(item) === 0 ? '#16A34A' : theme.accentHex }}
                          >
                            {storeItemUnitPrice(item) === 0
                              ? 'FREE WEAR'
                              : storeItemPriceLabel(item)}
                          </p>
                        </div>
                        <CatalogItemThumbnail
                          item={item}
                          fallbackPrimaryHex={theme.accentHex}
                          fallbackSecondaryHex={theme.darkButtonHex}
                          fallbackAccentHex={theme.accentHex}
                          sizeClass="w-16 h-16"
                        />
                      </div>

                      <p
                        className="text-xs leading-relaxed line-clamp-2"
                        style={{ color: theme.mutedTextHex }}
                      >
                        {item.description}
                      </p>

                      <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: theme.borderHex }}>
                        <span className="text-[11px] font-semibold" style={{ color: itemOwned ? '#16A34A' : theme.mutedTextHex }}>
                          {itemOwned ? '✓ Owned in Wardrobe' : `Stock: ${item.escrowStockCount}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenProductInShop(item.id)}
                          className="px-4 py-2 rounded-full text-xs font-bold text-white cursor-pointer"
                          style={{ backgroundColor: theme.darkButtonHex }}
                        >
                          Inspect &amp; Order →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {displayItems.length > visibleStripCount && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setVisibleStripCount((c) => c + 48);
                    }}
                    className="px-5 py-2.5 rounded-full border text-xs font-bold cursor-pointer hover:bg-white transition-colors"
                    style={{ borderColor: theme.borderHex, color: theme.primaryTextHex }}
                  >
                    Load more ({displayItems.length - visibleStripCount} remaining)
                  </button>
                </div>
              )}
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 4: MY BAG & ATOMIC SETTLEMENT CHECKOUT                     */}
          {/* --------------------------------------------------------------- */}
          {activeTab === 'bag' && (
            <div className="max-w-4xl mx-auto py-3 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <p
                    className="text-[11px] font-extrabold tracking-[0.18em] uppercase"
                    style={{ color: theme.accentHex }}
                  >
                    DIRECT WALLET ESCROW CHECKOUT
                  </p>
                  <h1
                    className="text-3xl font-bold"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    My Shopping Bag ({totalBagCount})
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('shop')}
                  className="text-xs font-bold underline cursor-pointer"
                  style={{ color: theme.accentHex }}
                >
                  ← Continue Shopping
                </button>
              </div>

              {detailedBagLines.length === 0 ? (
                <div
                  className="rounded-[26px] border p-10 text-center space-y-3"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <ShoppingBag className="w-10 h-10 mx-auto opacity-45" />
                  <h3 className="text-lg font-bold">Your bag is currently empty</h3>
                  <p className="text-xs max-w-md mx-auto" style={{ color: theme.mutedTextHex }}>
                    Explore the storefront collection, customize colors and options in 3D, and add items to your bag for instant checkout.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('shop')}
                    className="px-5 py-2.5 rounded-full text-xs font-bold text-white cursor-pointer"
                    style={{ backgroundColor: theme.accentHex }}
                  >
                    Browse Products
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-3">
                    {detailedBagLines.map((line) => {
                      const col = line.item.colorVariants[0];
                      return (
                        <div
                          key={line.key}
                          className="rounded-2xl border p-4 flex items-center justify-between gap-4"
                          style={{
                            backgroundColor: theme.cardBgHex,
                            borderColor: theme.borderHex,
                          }}
                        >
                          <div className="flex items-center gap-3.5">
                            <CatalogItemThumbnail
                              item={line.item}
                              fallbackPrimaryHex={col?.primaryHex ?? theme.accentHex}
                              fallbackSecondaryHex={col?.secondaryHex ?? theme.darkButtonHex}
                              fallbackAccentHex={col?.accentHex ?? theme.accentHex}
                              sizeClass="w-14 h-14"
                            />
                            <div>
                              <h4 className="text-sm font-bold">{line.item.title}</h4>
                              <p className="text-xs" style={{ color: theme.mutedTextHex }}>
                                {line.colorLabel} · {line.tierLabel}
                              </p>
                              <p
                                className="mt-1 text-xs font-extrabold tabular-nums"
                                style={{ color: theme.accentHex }}
                              >
                                {line.currency === 'CYON'
                                  ? `${line.unitPriceCyon} CerCoins × ${line.quantity} = ${line.lineTotalCyon} CerCoins`
                                  : `${line.unitPriceRespite} RESPITE × ${line.quantity} = ${line.lineTotalRespite} RESPITE`}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              setBagItems((prev) => prev.filter((p) => p.key !== line.key));
                            }}
                            className="p-2 rounded-full hover:bg-black/5 text-rose-700 cursor-pointer"
                            title="Remove item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Atomic Settlement Breakdown Card */}
                  <div
                    className="lg:col-span-5 rounded-[24px] border p-5 space-y-4"
                    style={{
                      backgroundColor: theme.cardBgHex,
                      borderColor: theme.borderHex,
                    }}
                  >
                    <h3
                      className="text-xl font-bold"
                      style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                    >
                      Order Summary
                    </h3>
                    {(() => {
                      const split = computeAtomicSaleSettlement(bagSubtotalRespite);
                      return (
                        <div className="space-y-2 text-xs">
                          <div className="flex justify-between">
                            <span style={{ color: theme.mutedTextHex }}>Order Subtotal</span>
                            <span className="font-bold tabular-nums">
                              {split.grossRespite} RESPITE
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span style={{ color: theme.mutedTextHex }}>
                              Direct to Store Owner Wallet (97.5%)
                            </span>
                            <span className="font-bold tabular-nums text-emerald-700">
                              {split.ownerSettledRespite} RESPITE
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span style={{ color: theme.mutedTextHex }}>
                              City Commercial Fee (2.5%)
                            </span>
                            <span className="font-semibold tabular-nums">
                              {split.cityFeeRespite} RESPITE
                            </span>
                          </div>
                          <div
                            className="pt-2 border-t flex justify-between text-sm font-extrabold"
                            style={{ borderColor: theme.borderHex }}
                          >
                            <span>Total Settlement</span>
                            <span style={{ color: theme.accentHex }}>
                              {split.grossRespite} RESPITE
                            </span>
                          </div>
                          {bagSubtotalCyon > 0 && (
                            <div className="pt-2 border-t space-y-2" style={{ borderColor: theme.borderHex }}>
                              <div className="flex justify-between">
                                <span style={{ color: theme.mutedTextHex }}>
                                  Outfits &amp; Style (paid from CerCoins balance)
                                </span>
                                <span className="font-bold tabular-nums">
                                  {bagSubtotalCyon} CerCoins
                                </span>
                              </div>
                              <div className="flex justify-between text-sm font-extrabold">
                                <span>CerCoins Total</span>
                                <span style={{ color: theme.accentHex }}>
                                  {bagSubtotalCyon} CerCoins
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <p className="text-[11px] leading-relaxed" style={{ color: theme.mutedTextHex }}>
                      Payment goes directly to {ownerAccountId || 'the store owner'}, and your new items are added to your inventory right away.
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        const settlement =
                          bagSubtotalRespite > 0
                            ? computeAtomicSaleSettlement(bagSubtotalRespite)
                            : null;
                        const totalParts: string[] = [];
                        if (settlement && settlement.grossRespite > 0) {
                          totalParts.push(`${settlement.grossRespite.toLocaleString()} RESPITE`);
                        }
                        if (bagSubtotalCyon > 0) {
                          totalParts.push(`${bagSubtotalCyon.toLocaleString()} CerCoins`);
                        }
                        setPendingConfirmPurchase({
                          title:
                            detailedBagLines.length === 1
                              ? detailedBagLines[0].item.title
                              : `My Shopping Bag (${totalBagCount} items)`,
                          subtitle:
                            detailedBagLines.length === 1
                              ? `${detailedBagLines[0].colorLabel} · ${detailedBagLines[0].tierLabel} · Qty ${detailedBagLines[0].quantity}`
                              : `${detailedBagLines.length} lines · Direct Wallet Escrow Checkout`,
                          totalLabel: totalParts.join(' + ') || '0 RESPITE',
                          requiredRespite: settlement?.grossRespite ?? 0,
                          requiredCyon: bagSubtotalCyon,
                          ownerSettledRespite: settlement?.ownerSettledRespite,
                          cityFeeRespite: settlement?.cityFeeRespite,
                          onConfirm: handleCheckoutBagAtomic,
                        });
                      }}
                      className="w-full py-3.5 rounded-full text-xs font-extrabold tracking-wider uppercase text-white shadow-md hover:opacity-95 cursor-pointer"
                      style={{ backgroundColor: theme.accentHex }}
                    >
                      Settle &amp; Purchase Now
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 5: MANAGE STORE (OWNER STUDIO, WALLET VAULT & LEASE)       */}
          {/* --------------------------------------------------------------- */}
          {activeTab === 'manage' && canAccessManage && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 py-1">
              {/* Left 4-Col: Store Identity, Billboard, Lease & Atomic Revenue Ledger */}
              <div className="lg:col-span-4 space-y-4">
                {/* Atomic Settlement Revenue Ledger */}
                <div
                  className="rounded-[24px] border p-4 space-y-3"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[10.5px] font-extrabold tracking-[0.16em] uppercase"
                      style={{ color: theme.accentHex }}
                    >
                      SALES & REVENUE
                    </span>
                    <Wallet className="w-4 h-4" style={{ color: theme.accentHex }} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white p-2.5 border" style={{ borderColor: theme.borderHex }}>
                      <p className="text-[10px] uppercase" style={{ color: theme.mutedTextHex }}>
                        Owner Settled
                      </p>
                      <p className="text-sm font-extrabold tabular-nums text-emerald-700">
                        {config.totalSettledOwnerRespite} R
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 border" style={{ borderColor: theme.borderHex }}>
                      <p className="text-[10px] uppercase" style={{ color: theme.mutedTextHex }}>
                        Units Sold
                      </p>
                      <p className="text-sm font-extrabold tabular-nums">
                        {config.totalUnitsSold}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 border" style={{ borderColor: theme.borderHex }}>
                      <p className="text-[10px] uppercase" style={{ color: theme.mutedTextHex }}>
                        Vault Stock
                      </p>
                      <p className="text-sm font-extrabold tabular-nums">
                        {config.items.reduce((s, i) => s + i.escrowStockCount, 0)}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] leading-relaxed" style={{ color: theme.mutedTextHex }}>
                    97.5% of every visitor purchase settles directly to your connected wallet ({ownerAccountId || 'Owner'}) without requiring a separate claim transaction.
                  </p>
                </div>

                {/* Store Branding & Rooftop Billboard */}
                <div
                  className="rounded-[24px] border p-4 space-y-3"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <h3 className="text-xs font-extrabold tracking-wider uppercase">
                    Store Brand &amp; Rooftop Billboard
                  </h3>

                  <div className="space-y-2 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                        Store Brand Name
                      </label>
                      <input
                        type="text"
                        value={config.brandName}
                        onChange={(e) =>
                          onUpdateConfig({ ...config, brandName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border bg-white text-xs font-semibold"
                        style={{ borderColor: theme.borderHex }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                          Category Tag
                        </label>
                        <input
                          type="text"
                          value={config.brandCategory}
                          onChange={(e) =>
                            onUpdateConfig({ ...config, brandCategory: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl border bg-white text-xs font-semibold"
                          style={{ borderColor: theme.borderHex }}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                          Footer Tagline
                        </label>
                        <input
                          type="text"
                          value={config.footerTagline}
                          onChange={(e) =>
                            onUpdateConfig({ ...config, footerTagline: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl border bg-white text-xs font-semibold"
                          style={{ borderColor: theme.borderHex }}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                        Rooftop 3D Billboard Logo URL (https:// or /assets/)
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={logoInputUrl}
                          onChange={(e) => setLogoInputUrl(e.target.value)}
                          placeholder="https://... or /assets/..."
                          className="flex-1 px-3 py-2 rounded-xl border bg-white text-xs"
                          style={{ borderColor: theme.borderHex }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.playUiClick();
                            const trimmed = logoInputUrl.trim();
                            onUpdateBillboardLogo(trimmed || null);
                            showToast(
                              trimmed
                                ? 'Updated 3D rooftop billboard logo.'
                                : 'Cleared rooftop billboard logo.',
                            );
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                          style={{ backgroundColor: theme.darkButtonHex }}
                        >
                          Apply
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Lease & Building Lifecycle */}
                <div
                  className="rounded-[24px] border p-4 space-y-2.5"
                  style={{
                    backgroundColor: theme.cardBgHex,
                    borderColor: theme.borderHex,
                  }}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold flex items-center gap-1.5">
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>{isGracePeriod ? 'Grace Period Ends' : 'Lease Expires'}</span>
                    </span>
                    <span className="font-semibold">{leaseExpiresText}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      type="button"
                      data-lot-rental-extend="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onExtendLease();
                        showToast(`Extended Lot ${lotSpec?.shortCode ?? lotId} lease by +${termDays}d.`);
                      }}
                      className="py-2 px-2 rounded-xl border bg-white text-[11px] font-bold cursor-pointer hover:bg-black/5"
                      style={{ borderColor: theme.borderHex }}
                    >
                      Extend +{termDays}d
                    </button>
                    <button
                      type="button"
                      data-lot-rental-remove-building="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onRemoveBuilding();
                      }}
                      className="py-2 px-2 rounded-xl border bg-amber-50 text-amber-900 border-amber-300 text-[11px] font-bold cursor-pointer hover:bg-amber-100"
                    >
                      Unbuild to Bag
                    </button>
                    <button
                      type="button"
                      data-lot-rental-end="true"
                      onClick={() => {
                        soundEngine.playUiClick();
                        onEndLease();
                      }}
                      className="py-2 px-2 rounded-xl border bg-rose-50 text-rose-800 border-rose-300 text-[11px] font-bold cursor-pointer hover:bg-rose-100"
                    >
                      End Lease
                    </button>
                  </div>
                </div>
              </div>

              {/* Right 8-Col: 6-Slot Store Vault & Hybrid Product / Ad Link Editor */}
              <div
                className="lg:col-span-8 rounded-[26px] border p-5 space-y-4"
                style={{
                  backgroundColor: theme.cardBgHex,
                  borderColor: theme.borderHex,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p
                      className="text-[10.5px] font-extrabold tracking-[0.16em] uppercase"
                      style={{ color: theme.accentHex }}
                    >
                      STORE ESCROW VAULT &amp; CATALOG SLOTS (6)
                    </p>
                    <h2
                      className="text-2xl font-bold"
                      style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                    >
                      Stock Digital Assets from Wallet or Add Promotional Links
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      onUpdateConfig(
                        createDefaultLotStorefrontConfig(lotId, buildingFormId),
                      );
                      showToast('Reset storefront catalog to building theme defaults.');
                    }}
                    className="px-3 py-1.5 rounded-full border text-[11px] font-bold flex items-center gap-1.5 bg-white cursor-pointer"
                    style={{ borderColor: theme.borderHex }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Theme Defaults</span>
                  </button>
                </div>

                {/* 6-Slot Selector Tabs */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {config.items.map((item, idx) => {
                    const isSelected = idx === editingSlotIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playUiClick();
                          setEditingSlotIndex(idx);
                        }}
                        className="p-2.5 rounded-2xl border text-left transition-all cursor-pointer"
                        style={{
                          backgroundColor: isSelected ? '#FFFFFF' : theme.stageBgHex,
                          borderColor: isSelected
                            ? theme.activeNavPillHex
                            : theme.borderHex,
                          boxShadow: isSelected
                            ? `0 0 0 1.5px ${theme.activeNavPillHex}`
                            : 'none',
                        }}
                      >
                        <p className="text-[10px] font-extrabold uppercase" style={{ color: theme.mutedTextHex }}>
                          Slot #{idx + 1}
                        </p>
                        <p className="text-xs font-bold truncate mt-0.5">{item.title}</p>
                        <p className="text-[10.5px] font-semibold tabular-nums mt-0.5" style={{ color: theme.accentHex }}>
                          {item.basePriceRespite} R · {item.escrowStockCount} stk
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Active Slot Editor + Wallet Inventory Quick-Stock */}
                {editingItem && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
                    {/* Left 7-col: Product / Ad Link Fields */}
                    <div className="md:col-span-7 space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            Product / Showcase Title
                          </label>
                          <input
                            type="text"
                            value={editingItem.title}
                            onChange={(e) => updateEditingItem({ title: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border bg-white font-semibold"
                            style={{ borderColor: theme.borderHex }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            Category Header
                          </label>
                          <input
                            type="text"
                            value={editingItem.categoryLabel}
                            onChange={(e) =>
                              updateEditingItem({ categoryLabel: e.target.value.toUpperCase() })
                            }
                            className="w-full px-3 py-2 rounded-xl border bg-white font-semibold"
                            style={{ borderColor: theme.borderHex }}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            Price (RESPITE)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={editingItem.basePriceRespite}
                            onChange={(e) =>
                              updateEditingItem({
                                basePriceRespite: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl border bg-white font-bold tabular-nums"
                            style={{ borderColor: theme.borderHex }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            Vault Escrow Stock
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={editingItem.escrowStockCount}
                            onChange={(e) =>
                              updateEditingItem({
                                escrowStockCount: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl border bg-white font-bold tabular-nums"
                            style={{ borderColor: theme.borderHex }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            Display Model
                          </label>
                          <select
                            value={editingItem.archetype3d}
                            onChange={(e) =>
                              updateEditingItem({
                                archetype3d: e.target.value as StoreProduct3DArchetype,
                              })
                            }
                            className="w-full px-2.5 py-2 rounded-xl border bg-white font-semibold"
                            style={{ borderColor: theme.borderHex }}
                          >
                            {ARCHETYPE_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                          Editorial Description
                        </label>
                        <textarea
                          rows={2}
                          value={editingItem.description}
                          onChange={(e) => updateEditingItem({ description: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border bg-white text-xs"
                          style={{ borderColor: theme.borderHex }}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            External Ad / Marketplace URL (Optional)
                          </label>
                          <input
                            type="url"
                            value={editingItem.externalUrl}
                            onChange={(e) =>
                              updateEditingItem({ externalUrl: e.target.value })
                            }
                            placeholder="https://tokopedia.com/... or website"
                            className="w-full px-3 py-2 rounded-xl border bg-white text-xs"
                            style={{ borderColor: theme.borderHex }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.mutedTextHex }}>
                            External Button Label
                          </label>
                          <input
                            type="text"
                            value={editingItem.externalCtaLabel}
                            onChange={(e) =>
                              updateEditingItem({ externalCtaLabel: e.target.value })
                            }
                            placeholder="Buy via Official Link"
                            className="w-full px-3 py-2 rounded-xl border bg-white text-xs font-semibold"
                            style={{ borderColor: theme.borderHex }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Right 5-col: Stock Digital Assets Directly from Connected Wallet (My Things) */}
                    <div
                      className="md:col-span-5 rounded-2xl border p-3.5 flex flex-col justify-between space-y-3"
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderColor: theme.borderHex,
                      }}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: theme.accentHex }}>
                            Stock from Your Wallet (My Things)
                          </span>
                          <Sparkles className="w-3.5 h-3.5" style={{ color: theme.accentHex }} />
                        </div>
                        <p className="text-[11px] leading-relaxed" style={{ color: theme.mutedTextHex }}>
                          Select an owned digital asset from your wallet to lock into Slot #{editingSlotIndex + 1} for instant visitor purchase:
                        </p>

                        <div className="max-h-[165px] overflow-y-auto space-y-1.5 pt-1">
                          {walletStockCandidates.length > 0 ? (
                            walletStockCandidates.map((cand) => {
                              const isLinked =
                                editingItem.linkedInventoryItemId === cand.catalogItemId;
                              return (
                                <button
                                  key={cand.catalogItemId}
                                  type="button"
                                  onClick={() =>
                                    handleStockFromWalletCandidate(cand.catalogItemId)
                                  }
                                  className="w-full p-2 rounded-xl border text-left flex items-center justify-between gap-2 hover:bg-black/[0.03] transition-colors cursor-pointer"
                                  style={{
                                    borderColor: isLinked
                                      ? theme.accentHex
                                      : theme.borderHex,
                                  }}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold truncate">{cand.title}</p>
                                    <p className="text-[10px]" style={{ color: theme.mutedTextHex }}>
                                      {cand.categoryLabel} · Suggested {cand.suggestedPriceRespite} R
                                    </p>
                                  </div>
                                  <span
                                    className="px-2.5 py-1 rounded-full text-[10px] font-bold text-white shrink-0"
                                    style={{
                                      backgroundColor: isLinked
                                        ? '#15803D'
                                        : theme.darkButtonHex,
                                    }}
                                  >
                                    {isLinked ? 'Stocked' : 'Stock →'}
                                  </span>
                                </button>
                              );
                            })
                          ) : (
                            <p className="text-[11px] py-4 text-center" style={{ color: theme.mutedTextHex }}>
                              No extra unplaced wallet items detected. You can customize any slot above or add external brand links.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t gap-2" style={{ borderColor: theme.borderHex }}>
                        {editingItem.linkedInventoryItemId ? (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playUiClick();
                              updateEditingItem({
                                linkedInventoryItemId: null,
                                escrowStockCount: 0,
                              });
                              showToast(
                                `Returned "${editingItem.title}" from Store Vault back to your personal Wallet.`,
                              );
                            }}
                            className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
                          >
                            Return Asset to Wallet
                          </button>
                        ) : (
                          <span className="text-[11px]" style={{ color: theme.mutedTextHex }}>
                            Slot #{editingSlotIndex + 1} Ready
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleOpenProductInShop(editingItem.id)}
                          className="px-3.5 py-1.5 rounded-full text-[11px] font-bold text-white cursor-pointer"
                          style={{ backgroundColor: theme.accentHex }}
                        >
                          Preview in Shop →
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* BOTTOM EDITORIAL FOOTER BAR                                       */}
        {/* ================================================================= */}
        <footer
          className="relative z-20 flex flex-wrap items-center justify-between gap-4 px-6 sm:px-8 py-3 border-t shrink-0"
          style={{
            borderColor: theme.borderHex,
            backgroundColor: isDioramaInteractiveTab ? `${theme.canvasBgHex}EB` : undefined,
          }}
        >
          {/* Left: Store Brand Lockup */}
          <div className="flex items-center gap-2.5">
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: theme.accentHex }}
            />
            <p className="text-xs font-extrabold leading-tight">
              {isWestPlazaHub
                ? activeTab === 'atelier_drop'
                  ? activeAtelierDropSpec.footerTitle
                  : activeTab === 'shop'
                    ? activeWestDept.storeTitle
                    : 'West Plaza Commercial Hub'
                : isCentralPlazaHub
                  ? activeTab === 'atelier_drop'
                    ? activeAtelierDropSpec.footerTitle
                    : activeTab === 'shop'
                      ? activeCentralDept.storeTitle
                      : 'Central Plaza Lifestyle Hub'
                  : config.brandName}
            </p>
          </div>

          {/* Center: Italic Serif Tagline */}
          <p
            className="hidden md:block text-base italic"
            style={{
              fontFamily: "'Playfair Display', Georgia, serif",
              color: theme.mutedTextHex,
            }}
          >
            {config.footerTagline}{' '}
            <span style={{ color: theme.accentHex }}>♥</span>
          </p>

          {/* Right Spacer to keep tagline optically balanced */}
          <div className="hidden md:block w-[160px]" aria-hidden="true" />
        </footer>
      </div>
    </div>
  );
};
