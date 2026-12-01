use near_sdk::borsh::{BorshDeserialize, BorshSerialize};
use near_sdk::collections::{LookupMap, UnorderedMap, UnorderedSet};
use near_sdk::json_types::U128;
use near_sdk::serde::{Deserialize, Serialize};
use near_sdk::{
    env, near_bindgen, require, AccountId, Gas, NearToken, PanicOnDefault, Promise, PromiseOrValue,
};

const ONE_RESPITE: u128 = 100_000_000;
const GAS_FOR_FT_TRANSFER: Gas = Gas::from_tgas(10);

#[derive(BorshDeserialize, BorshSerialize, Serialize, Deserialize, Clone)]
#[serde(crate = "near_sdk::serde")]
pub struct NftContractMetadata {
    pub spec: String,
    pub name: String,
    pub symbol: String,
    pub icon: Option<String>,
    pub base_uri: Option<String>,
    pub reference: Option<String>,
    pub reference_hash: Option<String>,
}

#[derive(BorshDeserialize, BorshSerialize, Serialize, Deserialize, Clone)]
#[serde(crate = "near_sdk::serde")]
pub struct TokenMetadata {
    pub title: Option<String>,
    pub description: Option<String>,
    pub media: Option<String>,
    pub media_hash: Option<String>,
    pub copies: Option<u64>,
    pub issued_at: Option<String>,
    pub expires_at: Option<String>,
    pub starts_at: Option<String>,
    pub updated_at: Option<String>,
    pub extra: Option<String>,
    pub reference: Option<String>,
    pub reference_hash: Option<String>,
}

#[derive(BorshDeserialize, BorshSerialize, Serialize, Deserialize, Clone)]
#[serde(crate = "near_sdk::serde")]
pub struct NftToken {
    pub token_id: String,
    pub sku_id: String,
    pub owner_id: AccountId,
    pub metadata: TokenMetadata,
}

#[derive(BorshDeserialize, BorshSerialize, Serialize, Deserialize, Clone)]
#[serde(crate = "near_sdk::serde")]
pub struct CatalogSku {
    pub sku_id: String,
    pub title: String,
    pub kind: String, // "deed" | "atelier_drop" | "store_item"
    pub price_respite: U128,
    pub drop_start_ms: u64,
    pub drop_end_ms: u64, // 0 = no time limit
    pub max_supply: u64,  // 0 = open edition
    pub minted_count: u64,
    pub active: bool,
    pub soulbound: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(crate = "near_sdk::serde")]
pub struct CatalogSkuInput {
    pub sku_id: String,
    pub title: String,
    pub kind: String, // "deed" | "atelier_drop" | "store_item"
    pub price_respite: U128,
    pub drop_start_ms: u64,
    pub drop_end_ms: u64, // 0 = no time limit
    pub max_supply: u64,  // 0 = open edition
    pub minted_count: u64,
    pub active: bool,
    pub soulbound: Option<bool>,
}

#[derive(Deserialize)]
#[serde(crate = "near_sdk::serde")]
pub struct FtPurchaseMsg {
    pub sku_id: String,
    pub quantity: Option<u64>,
    pub title: Option<String>,
    pub extra: Option<String>,
}

#[near_sdk::near(contract_state)]
#[derive(PanicOnDefault)]
pub struct CerriaAssetsContract {
    pub owner: AccountId,
    pub treasury: AccountId,
    pub respite_contract: AccountId,
    pub skus: UnorderedMap<String, CatalogSku>,
    // NEP-171 Deeds (Spring Courtyard Villa, Shop Buildings, etc.)
    pub nft_tokens_by_id: LookupMap<String, NftToken>,
    pub nft_tokens_per_owner: LookupMap<AccountId, UnorderedSet<String>>,
    pub nft_next_serial: u64,
    // NEP-245 Multi-Tokens (Atelier Drop 7-Day Open Editions, Premium Furniture/Outfits)
    pub mt_balances: LookupMap<(AccountId, String), u128>,
    pub paused: bool,
}

#[near_bindgen]
impl CerriaAssetsContract {
    #[init]
    pub fn init(owner: AccountId, treasury: AccountId, respite_contract: AccountId) -> Self {
        let mut contract = Self {
            owner,
            treasury,
            respite_contract,
            skus: UnorderedMap::new(b"k"),
            nft_tokens_by_id: LookupMap::new(b"n"),
            nft_tokens_per_owner: LookupMap::new(b"o"),
            nft_next_serial: 1,
            mt_balances: LookupMap::new(b"m"),
            paused: false,
        };
        // Seed Spring Courtyard Villa (250 RESPITE, Crown 1:1 scale)
        contract.skus.insert(
            &"spring_courtyard_villa".to_string(),
            &CatalogSku {
                sku_id: "spring_courtyard_villa".to_string(),
                title: "Spring Courtyard Villa".to_string(),
                kind: "deed".to_string(),
                price_respite: U128(250 * ONE_RESPITE),
                drop_start_ms: 0,
                drop_end_ms: 0,
                max_supply: 0,
                minted_count: 0,
                active: true,
                soulbound: false,
            },
        );
        contract
    }

    // -------------------------------------------------------------------------
    // Admin SKU & Atelier Drop Management
    // -------------------------------------------------------------------------

    pub fn upsert_sku(&mut self, sku: CatalogSkuInput) {
        self.assert_owner();
        let soulbound = sku.soulbound.unwrap_or_else(|| sku.kind == "store_item");
        let resolved = CatalogSku {
            sku_id: sku.sku_id,
            title: sku.title,
            kind: sku.kind,
            price_respite: sku.price_respite,
            drop_start_ms: sku.drop_start_ms,
            drop_end_ms: sku.drop_end_ms,
            max_supply: sku.max_supply,
            minted_count: sku.minted_count,
            active: sku.active,
            soulbound,
        };
        self.skus.insert(&resolved.sku_id, &resolved);
    }

    pub fn get_sku(&self, sku_id: String) -> Option<CatalogSku> {
        self.skus.get(&sku_id)
    }

    pub fn list_skus(&self) -> Vec<CatalogSku> {
        self.skus.values().collect()
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.assert_owner();
        self.paused = paused;
    }

    // -------------------------------------------------------------------------
    // NEP-141 Receiver (`ft_on_transfer`) — Direct Treasury Settlement
    // -------------------------------------------------------------------------

    /// Called automatically by `respite.cerria.testnet::ft_transfer_call`.
    /// Validates SKU, 7-day Atelier Drop window, and exact RESPITE payment,
    /// mints NEP-171 Deed or NEP-245 Multi-Token, and forwards RESPITE to Treasury.
    pub fn ft_on_transfer(
        &mut self,
        sender_id: AccountId,
        amount: U128,
        msg: String,
    ) -> PromiseOrValue<U128> {
        require!(!self.paused, "Store is paused");
        require!(
            env::predecessor_account_id() == self.respite_contract,
            "Only RESPITE token accepted"
        );

        let parsed: FtPurchaseMsg =
            near_sdk::serde_json::from_str(&msg).expect("Invalid purchase msg JSON");
        let mut sku = self.skus.get(&parsed.sku_id).expect("Unknown SKU");
        require!(sku.active, "SKU is not active");

        let now_ms = env::block_timestamp_ms();
        if sku.drop_start_ms > 0 {
            require!(now_ms >= sku.drop_start_ms, "Atelier Drop has not started yet");
        }
        if sku.drop_end_ms > 0 {
            require!(now_ms < sku.drop_end_ms, "Atelier Drop window has ended");
        }

        let qty = parsed.quantity.unwrap_or(1);
        require!(qty >= 1 && qty <= 20, "Quantity must be 1..20");
        if sku.kind == "deed" {
            require!(qty == 1, "Deeds must be minted 1 at a time");
        }
        if sku.max_supply > 0 {
            require!(
                sku.minted_count.saturating_add(qty) <= sku.max_supply,
                "Sold out"
            );
        }

        let total_cost = sku.price_respite.0.saturating_mul(qty as u128);
        require!(amount.0 == total_cost, "Exact RESPITE payment required");

        sku.minted_count = sku.minted_count.saturating_add(qty);
        self.skus.insert(&sku.sku_id, &sku);

        if sku.kind == "deed" {
            let token_id = format!("{}-{}", sku.sku_id, self.nft_next_serial);
            self.nft_next_serial += 1;
            let token = NftToken {
                token_id: token_id.clone(),
                sku_id: sku.sku_id.clone(),
                owner_id: sender_id.clone(),
                metadata: TokenMetadata {
                    title: Some(parsed.title.unwrap_or_else(|| sku.title.clone())),
                    description: Some("Cerria Private Residence Deed".to_string()),
                    media: None,
                    media_hash: None,
                    copies: Some(1),
                    issued_at: Some(now_ms.to_string()),
                    expires_at: None,
                    starts_at: None,
                    updated_at: None,
                    extra: parsed.extra,
                    reference: None,
                    reference_hash: None,
                },
            };
            self.internal_mint_nft(token);
        } else {
            let key = (sender_id, sku.sku_id.clone());
            let prev = self.mt_balances.get(&key).unwrap_or(0);
            self.mt_balances.insert(&key, &(prev + qty as u128));
            env::log_str(&format!(
                "EVENT_JSON:{}",
                near_sdk::serde_json::json!({
                    "standard": "nep245",
                    "version": "1.0.0",
                    "event": "mt_mint",
                    "data": [{
                        "owner_id": &key.0,
                        "token_ids": [&key.1],
                        "amounts": [qty.to_string()],
                    }]
                })
            ));
        }

        // Forward 100% of RESPITE payment immediately to Treasury (zero parked funds).
        Promise::new(self.respite_contract.clone()).function_call(
            "ft_transfer".to_string(),
            near_sdk::serde_json::json!({
                "receiver_id": self.treasury,
                "amount": amount,
                "memo": format!("Cerria Store: {}", sku.sku_id),
            })
            .to_string()
            .into_bytes(),
            NearToken::from_yoctonear(1),
            GAS_FOR_FT_TRANSFER,
        );

        PromiseOrValue::Value(U128(0))
    }

    // -------------------------------------------------------------------------
    // NEP-171 / NEP-177 / NEP-181 Standard Views & Transfer
    // -------------------------------------------------------------------------

    pub fn nft_metadata(&self) -> NftContractMetadata {
        NftContractMetadata {
            spec: "nft-1.0.0".to_string(),
            name: "Cerria Deeds & Atelier".to_string(),
            symbol: "CERRIA".to_string(),
            icon: None,
            base_uri: None,
            reference: None,
            reference_hash: None,
        }
    }

    pub fn nft_token(&self, token_id: String) -> Option<NftToken> {
        self.nft_tokens_by_id.get(&token_id)
    }

    pub fn nft_tokens_for_owner(
        &self,
        account_id: AccountId,
        from_index: Option<U128>,
        limit: Option<u64>,
    ) -> Vec<NftToken> {
        let Some(set) = self.nft_tokens_per_owner.get(&account_id) else {
            return vec![];
        };
        let start = from_index.map(|i| i.0 as usize).unwrap_or(0);
        let lim = limit.unwrap_or(50) as usize;
        set.iter()
            .skip(start)
            .take(lim)
            .filter_map(|tid| self.nft_tokens_by_id.get(&tid))
            .collect()
    }

    #[payable]
    pub fn nft_transfer(&mut self, receiver_id: AccountId, token_id: String) {
        require!(env::attached_deposit().as_yoctonear() >= 1, "Requires 1 yoctoNEAR");
        let sender = env::predecessor_account_id();
        let mut token = self.nft_tokens_by_id.get(&token_id).expect("Token not found");
        require!(token.owner_id == sender, "Not token owner");
        require!(sender != receiver_id, "Cannot transfer to self");
        if let Some(sku) = self.skus.get(&token.sku_id) {
            require!(!sku.soulbound, "Soulbound: this item cannot be transferred");
        }

        if let Some(mut owner_set) = self.nft_tokens_per_owner.get(&sender) {
            owner_set.remove(&token_id);
            self.nft_tokens_per_owner.insert(&sender, &owner_set);
        }
        token.owner_id = receiver_id.clone();
        self.nft_tokens_by_id.insert(&token_id, &token);
        self.internal_add_token_to_owner(&receiver_id, &token_id);
        env::log_str(&format!(
            "EVENT_JSON:{}",
            near_sdk::serde_json::json!({
                "standard": "nep171",
                "version": "1.0.0",
                "event": "nft_transfer",
                "data": [{
                    "old_owner_id": sender,
                    "new_owner_id": receiver_id,
                    "token_ids": [token_id],
                }]
            })
        ));
    }

    // -------------------------------------------------------------------------
    // NEP-245 Multi-Token Views & Transfer
    // -------------------------------------------------------------------------

    pub fn mt_balance_of(&self, account_id: AccountId, token_id: String) -> U128 {
        U128(self.mt_balances.get(&(account_id, token_id)).unwrap_or(0))
    }

    pub fn mt_batch_balance_of(
        &self,
        account_id: AccountId,
        token_ids: Vec<String>,
    ) -> Vec<U128> {
        token_ids
            .into_iter()
            .map(|tid| U128(self.mt_balances.get(&(account_id.clone(), tid)).unwrap_or(0)))
            .collect()
    }

    #[payable]
    pub fn mt_transfer(&mut self, receiver_id: AccountId, token_id: String, amount: U128) {
        require!(env::attached_deposit().as_yoctonear() >= 1, "Requires 1 yoctoNEAR");
        let sender = env::predecessor_account_id();
        require!(sender != receiver_id, "Cannot transfer to self");
        require!(amount.0 > 0, "Amount must be positive");
        if let Some(sku) = self.skus.get(&token_id) {
            require!(!sku.soulbound, "Soulbound: this item cannot be transferred");
        }

        let s_key = (sender, token_id.clone());
        let s_bal = self.mt_balances.get(&s_key).unwrap_or(0);
        require!(s_bal >= amount.0, "Insufficient token balance");
        self.mt_balances.insert(&s_key, &(s_bal - amount.0));

        let r_key = (receiver_id, token_id);
        let r_bal = self.mt_balances.get(&r_key).unwrap_or(0);
        self.mt_balances.insert(&r_key, &(r_bal + amount.0));
        env::log_str(&format!(
            "EVENT_JSON:{}",
            near_sdk::serde_json::json!({
                "standard": "nep245",
                "version": "1.0.0",
                "event": "mt_transfer",
                "data": [{
                    "old_owner_id": &s_key.0,
                    "new_owner_id": &r_key.0,
                    "token_ids": [&r_key.1],
                    "amounts": [amount.0.to_string()],
                }]
            })
        ));
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    fn assert_owner(&self) {
        require!(env::predecessor_account_id() == self.owner, "Owner only");
    }

    fn internal_mint_nft(&mut self, token: NftToken) {
        let tid = token.token_id.clone();
        let owner = token.owner_id.clone();
        self.nft_tokens_by_id.insert(&tid, &token);
        self.internal_add_token_to_owner(&owner, &tid);
        env::log_str(&format!(
            "EVENT_JSON:{}",
            near_sdk::serde_json::json!({
                "standard": "nep171",
                "version": "1.0.0",
                "event": "nft_mint",
                "data": [{
                    "owner_id": owner,
                    "token_ids": [tid],
                }]
            })
        ));
    }

    fn internal_add_token_to_owner(&mut self, owner: &AccountId, token_id: &str) {
        let mut set = self.nft_tokens_per_owner.get(owner).unwrap_or_else(|| {
            UnorderedSet::new(env::sha256(owner.as_bytes()))
        });
        set.insert(&token_id.to_string());
        self.nft_tokens_per_owner.insert(owner, &set);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use near_sdk::test_utils::VMContextBuilder;
    use near_sdk::testing_env;

    fn ctx(predecessor: &str, block_ms: u64) -> VMContextBuilder {
        let mut b = VMContextBuilder::new();
        b.predecessor_account_id(predecessor.parse().unwrap());
        b.block_timestamp(block_ms * 1_000_000);
        b
    }

    #[test]
    fn mints_villa_deed_and_enforces_atelier_drop_window() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        let respite: AccountId = "respite.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        let mut contract = CerriaAssetsContract::init(owner, treasury, respite);

        // Mint Spring Courtyard Villa (250 RESPITE)
        testing_env!(ctx("respite.cerria.testnet", 1_000).build());
        let res = contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(250 * ONE_RESPITE),
            r#"{"sku_id":"spring_courtyard_villa","quantity":1}"#.to_string(),
        );
        assert!(matches!(res, PromiseOrValue::Value(U128(0))));
        let owned = contract.nft_tokens_for_owner("alice.cerria.testnet".parse().unwrap(), None, None);
        assert_eq!(owned.len(), 1);

        // Register 7-day Atelier Drop SKU
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        contract.upsert_sku(CatalogSkuInput {
            sku_id: "atelier_noir_set".to_string(),
            title: "Atelier Noir Couturier Set".to_string(),
            kind: "atelier_drop".to_string(),
            price_respite: U128(65 * ONE_RESPITE),
            drop_start_ms: 1_000,
            drop_end_ms: 10_000,
            max_supply: 0,
            minted_count: 0,
            active: true,
            soulbound: None,
        });

        testing_env!(ctx("respite.cerria.testnet", 5_000).build());
        contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(65 * ONE_RESPITE),
            r#"{"sku_id":"atelier_noir_set","quantity":1}"#.to_string(),
        );
        assert_eq!(
            contract
                .mt_balance_of(
                    "alice.cerria.testnet".parse().unwrap(),
                    "atelier_noir_set".to_string()
                )
                .0,
            1
        );
    }

    #[test]
    #[should_panic(expected = "Atelier Drop window has ended")]
    fn rejects_atelier_drop_after_window_closes() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        let respite: AccountId = "respite.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        let mut contract = CerriaAssetsContract::init(owner, treasury, respite);

        contract.upsert_sku(CatalogSkuInput {
            sku_id: "atelier_noir_set".to_string(),
            title: "Atelier Noir Couturier Set".to_string(),
            kind: "atelier_drop".to_string(),
            price_respite: U128(65 * ONE_RESPITE),
            drop_start_ms: 1_000,
            drop_end_ms: 10_000,
            max_supply: 0,
            minted_count: 0,
            active: true,
            soulbound: None,
        });

        testing_env!(ctx("respite.cerria.testnet", 10_001).build());
        contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(65 * ONE_RESPITE),
            r#"{"sku_id":"atelier_noir_set","quantity":1}"#.to_string(),
        );
    }

    #[test]
    #[should_panic(expected = "Soulbound: this item cannot be transferred")]
    fn rejects_mt_transfer_for_soulbound_store_item() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        let respite: AccountId = "respite.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        let mut contract = CerriaAssetsContract::init(owner, treasury, respite);

        // Register store_item without explicit soulbound flag -> defaults to true
        contract.upsert_sku(CatalogSkuInput {
            sku_id: "store_jacket_01".to_string(),
            title: "Store Jacket 01".to_string(),
            kind: "store_item".to_string(),
            price_respite: U128(20 * ONE_RESPITE),
            drop_start_ms: 0,
            drop_end_ms: 0,
            max_supply: 0,
            minted_count: 0,
            active: true,
            soulbound: None,
        });
        assert!(contract.get_sku("store_jacket_01".to_string()).unwrap().soulbound);

        testing_env!(ctx("respite.cerria.testnet", 2_000).build());
        contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(20 * ONE_RESPITE),
            r#"{"sku_id":"store_jacket_01","quantity":1}"#.to_string(),
        );

        let mut b = ctx("alice.cerria.testnet", 3_000);
        b.attached_deposit(NearToken::from_yoctonear(1));
        testing_env!(b.build());
        contract.mt_transfer(
            "bob.cerria.testnet".parse().unwrap(),
            "store_jacket_01".to_string(),
            U128(1),
        );
    }

    #[test]
    fn allows_mt_transfer_for_atelier_drop() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        let respite: AccountId = "respite.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        let mut contract = CerriaAssetsContract::init(owner, treasury, respite);

        contract.upsert_sku(CatalogSkuInput {
            sku_id: "atelier_noir_set".to_string(),
            title: "Atelier Noir Couturier Set".to_string(),
            kind: "atelier_drop".to_string(),
            price_respite: U128(65 * ONE_RESPITE),
            drop_start_ms: 1_000,
            drop_end_ms: 10_000,
            max_supply: 0,
            minted_count: 0,
            active: true,
            soulbound: None,
        });
        assert!(!contract.get_sku("atelier_noir_set".to_string()).unwrap().soulbound);

        testing_env!(ctx("respite.cerria.testnet", 2_000).build());
        contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(65 * ONE_RESPITE),
            r#"{"sku_id":"atelier_noir_set","quantity":1}"#.to_string(),
        );

        let mut b = ctx("alice.cerria.testnet", 3_000);
        b.attached_deposit(NearToken::from_yoctonear(1));
        testing_env!(b.build());
        contract.mt_transfer(
            "bob.cerria.testnet".parse().unwrap(),
            "atelier_noir_set".to_string(),
            U128(1),
        );
        assert_eq!(
            contract.mt_balance_of("bob.cerria.testnet".parse().unwrap(), "atelier_noir_set".to_string()).0,
            1
        );
    }

    #[test]
    fn allows_nft_transfer_for_non_soulbound_deed() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        let respite: AccountId = "respite.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        let mut contract = CerriaAssetsContract::init(owner, treasury, respite);

        testing_env!(ctx("respite.cerria.testnet", 2_000).build());
        contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(250 * ONE_RESPITE),
            r#"{"sku_id":"spring_courtyard_villa","quantity":1}"#.to_string(),
        );

        let owned = contract.nft_tokens_for_owner("alice.cerria.testnet".parse().unwrap(), None, None);
        assert_eq!(owned.len(), 1);
        assert_eq!(owned[0].sku_id, "spring_courtyard_villa");

        let mut b = ctx("alice.cerria.testnet", 3_000);
        b.attached_deposit(NearToken::from_yoctonear(1));
        testing_env!(b.build());
        contract.nft_transfer("bob.cerria.testnet".parse().unwrap(), owned[0].token_id.clone());

        let bob_owned = contract.nft_tokens_for_owner("bob.cerria.testnet".parse().unwrap(), None, None);
        assert_eq!(bob_owned.len(), 1);
    }

    #[test]
    fn owner_can_toggle_soulbound_flag_and_transfer_follows() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        let respite: AccountId = "respite.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 1_000).build());
        let mut contract = CerriaAssetsContract::init(owner, treasury, respite);

        contract.upsert_sku(CatalogSkuInput {
            sku_id: "store_jacket_01".to_string(),
            title: "Store Jacket 01".to_string(),
            kind: "store_item".to_string(),
            price_respite: U128(20 * ONE_RESPITE),
            drop_start_ms: 0,
            drop_end_ms: 0,
            max_supply: 0,
            minted_count: 0,
            active: true,
            soulbound: None,
        });

        testing_env!(ctx("respite.cerria.testnet", 2_000).build());
        contract.ft_on_transfer(
            "alice.cerria.testnet".parse().unwrap(),
            U128(20 * ONE_RESPITE),
            r#"{"sku_id":"store_jacket_01","quantity":1}"#.to_string(),
        );

        // Owner updates soulbound -> false
        testing_env!(ctx("owner.cerria.testnet", 2_500).build());
        contract.upsert_sku(CatalogSkuInput {
            sku_id: "store_jacket_01".to_string(),
            title: "Store Jacket 01".to_string(),
            kind: "store_item".to_string(),
            price_respite: U128(20 * ONE_RESPITE),
            drop_start_ms: 0,
            drop_end_ms: 0,
            max_supply: 0,
            minted_count: 0,
            active: true,
            soulbound: Some(false),
        });
        assert!(!contract.get_sku("store_jacket_01".to_string()).unwrap().soulbound);

        let mut b = ctx("alice.cerria.testnet", 3_000);
        b.attached_deposit(NearToken::from_yoctonear(1));
        testing_env!(b.build());
        contract.mt_transfer(
            "bob.cerria.testnet".parse().unwrap(),
            "store_jacket_01".to_string(),
            U128(1),
        );
        assert_eq!(
            contract.mt_balance_of("bob.cerria.testnet".parse().unwrap(), "store_jacket_01".to_string()).0,
            1
        );
    }
}
