use near_sdk::borsh::{BorshDeserialize, BorshSerialize};
use near_sdk::collections::{LookupMap, LookupSet};
use near_sdk::json_types::U128;
use near_sdk::serde::{Deserialize, Serialize};
use near_sdk::{
    env, near_bindgen, require, AccountId, Gas, NearToken, PanicOnDefault, Promise, PromiseOrValue,
    PromiseResult,
};

/// 1 RESPITE = 10^8 base units (8 decimals, clean integer arithmetic).
pub const RESPITE_DECIMALS: u8 = 8;
pub const ONE_RESPITE: u128 = 100_000_000;
/// 1 NEAR = 10^24 yoctoNEAR.
pub const ONE_NEAR_YOCTO: u128 = 1_000_000_000_000_000_000_000_000;
/// Default Crown-aligned 1:1 rate: 1 NEAR = 100 RESPITE.
pub const DEFAULT_RESPITE_PER_NEAR: u128 = 100;
/// Starter pack grants 100 RESPITE (1x per account, non-arbitrageable).
pub const DEFAULT_STARTER_PACK_RESPITE: u128 = 100 * ONE_RESPITE;
pub const DEFAULT_STARTER_PACK_PRICE_YOCTO: u128 = ONE_NEAR_YOCTO;
/// Minimum NEP-141 storage deposit (0.00125 NEAR).
pub const STORAGE_DEPOSIT_YOCTO: u128 = 1_250_000_000_000_000_000_000;

const GAS_FOR_FT_TRANSFER_CALL_RESOLVE: Gas = Gas::from_tgas(5);

#[derive(BorshDeserialize, BorshSerialize, Serialize, Deserialize, Clone)]
#[serde(crate = "near_sdk::serde")]
pub struct FungibleTokenMetadata {
    pub spec: String,
    pub name: String,
    pub symbol: String,
    pub icon: Option<String>,
    pub reference: Option<String>,
    pub reference_hash: Option<String>,
    pub decimals: u8,
}

#[derive(BorshDeserialize, BorshSerialize, Serialize, Deserialize, Clone)]
#[serde(crate = "near_sdk::serde")]
pub struct StorageBalance {
    pub total: U128,
    pub available: U128,
}

#[derive(Serialize, Deserialize)]
#[serde(crate = "near_sdk::serde")]
pub struct RespiteOverview {
    pub owner: AccountId,
    pub treasury: AccountId,
    pub total_supply: U128,
    pub respite_per_near: u128,
    pub starter_pack_price_yocto: U128,
    pub starter_pack_respite: U128,
    pub total_near_swapped_yocto: U128,
    pub paused: bool,
}

#[near_sdk::near(contract_state)]
#[derive(PanicOnDefault)]
pub struct CerriaRespiteContract {
    pub owner: AccountId,
    pub treasury: AccountId,
    pub balances: LookupMap<AccountId, u128>,
    pub registered_accounts: LookupSet<AccountId>,
    pub starter_pack_claimed: LookupSet<AccountId>,
    pub total_supply: u128,
    pub respite_per_near: u128,
    pub starter_pack_price_yocto: u128,
    pub starter_pack_respite: u128,
    pub total_near_swapped_yocto: u128,
    pub paused: bool,
}

#[near_bindgen]
impl CerriaRespiteContract {
    #[init]
    pub fn init(owner: AccountId, treasury: AccountId) -> Self {
        Self {
            owner,
            treasury,
            balances: LookupMap::new(b"b"),
            registered_accounts: LookupSet::new(b"r"),
            starter_pack_claimed: LookupSet::new(b"s"),
            total_supply: 0,
            respite_per_near: DEFAULT_RESPITE_PER_NEAR,
            starter_pack_price_yocto: DEFAULT_STARTER_PACK_PRICE_YOCTO,
            starter_pack_respite: DEFAULT_STARTER_PACK_RESPITE,
            total_near_swapped_yocto: 0,
            paused: false,
        }
    }

    // -------------------------------------------------------------------------
    // Admin Controls (Least-Privilege, Owner Only)
    // -------------------------------------------------------------------------

    pub fn set_respite_per_near(&mut self, respite_per_near: u128) {
        self.assert_owner();
        require!(respite_per_near > 0 && respite_per_near <= 10_000, "Invalid rate");
        self.respite_per_near = respite_per_near;
    }

    pub fn set_treasury(&mut self, treasury: AccountId) {
        self.assert_owner();
        self.treasury = treasury;
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.assert_owner();
        self.paused = paused;
    }

    pub fn get_overview(&self) -> RespiteOverview {
        RespiteOverview {
            owner: self.owner.clone(),
            treasury: self.treasury.clone(),
            total_supply: U128(self.total_supply),
            respite_per_near: self.respite_per_near,
            starter_pack_price_yocto: U128(self.starter_pack_price_yocto),
            starter_pack_respite: U128(self.starter_pack_respite),
            total_near_swapped_yocto: U128(self.total_near_swapped_yocto),
            paused: self.paused,
        }
    }

    pub fn has_claimed_starter_pack(&self, account_id: AccountId) -> bool {
        self.starter_pack_claimed.contains(&account_id)
    }

    // -------------------------------------------------------------------------
    // 1-Way NEAR -> RESPITE Swap & Anti-Arbitrage Starter Pack
    // -------------------------------------------------------------------------

    /// 1-Way Swap: attaches NEAR, mints RESPITE to caller, and forwards NEAR
    /// immediately to the Treasury wallet (zero funds parked in contract).
    #[payable]
    pub fn swap_near_for_respite(&mut self) -> U128 {
        self.assert_not_paused();
        let attached = env::attached_deposit().as_yoctonear();
        require!(attached >= STORAGE_DEPOSIT_YOCTO, "Attach at least 0.00125 NEAR");

        let caller = env::predecessor_account_id();
        self.internal_register(&caller);

        let minted = attached
            .saturating_mul(self.respite_per_near)
            .saturating_mul(ONE_RESPITE)
            / ONE_NEAR_YOCTO;
        require!(minted > 0, "Attached NEAR too small to mint RESPITE");

        self.internal_mint(&caller, minted);
        self.total_near_swapped_yocto = self.total_near_swapped_yocto.saturating_add(attached);

        Promise::new(self.treasury.clone()).transfer(NearToken::from_yoctonear(attached));
        U128(minted)
    }

    /// 1x-per-account Starter Pack: mints `starter_pack_respite` directly to
    /// caller and forwards attached NEAR to Treasury (no liquid NEAR kickback).
    #[payable]
    pub fn buy_starter_pack(&mut self) -> U128 {
        self.assert_not_paused();
        let caller = env::predecessor_account_id();
        require!(
            !self.starter_pack_claimed.contains(&caller),
            "Starter pack already claimed by this account"
        );
        let attached = env::attached_deposit().as_yoctonear();
        require!(
            attached >= self.starter_pack_price_yocto,
            "Insufficient NEAR attached for starter pack"
        );

        self.starter_pack_claimed.insert(&caller);
        self.internal_register(&caller);
        self.internal_mint(&caller, self.starter_pack_respite);
        self.total_near_swapped_yocto = self.total_near_swapped_yocto.saturating_add(attached);

        Promise::new(self.treasury.clone()).transfer(NearToken::from_yoctonear(attached));
        U128(self.starter_pack_respite)
    }

    // -------------------------------------------------------------------------
    // NEP-141 / NEP-145 Standard Interface
    // -------------------------------------------------------------------------

    pub fn ft_metadata(&self) -> FungibleTokenMetadata {
        FungibleTokenMetadata {
            spec: "ft-1.0.0".to_string(),
            name: "Cerria Respite".to_string(),
            symbol: "RESPITE".to_string(),
            icon: None,
            reference: None,
            reference_hash: None,
            decimals: RESPITE_DECIMALS,
        }
    }

    pub fn ft_total_supply(&self) -> U128 {
        U128(self.total_supply)
    }

    pub fn ft_balance_of(&self, account_id: AccountId) -> U128 {
        U128(self.balances.get(&account_id).unwrap_or(0))
    }

    #[payable]
    pub fn storage_deposit(&mut self, account_id: Option<AccountId>) -> StorageBalance {
        let target = account_id.unwrap_or_else(env::predecessor_account_id);
        let deposit = env::attached_deposit().as_yoctonear();
        if !self.registered_accounts.contains(&target) {
            require!(deposit >= STORAGE_DEPOSIT_YOCTO, "Minimum storage deposit is 0.00125 NEAR");
            self.internal_register(&target);
            if deposit > STORAGE_DEPOSIT_YOCTO {
                Promise::new(env::predecessor_account_id())
                    .transfer(NearToken::from_yoctonear(deposit - STORAGE_DEPOSIT_YOCTO));
            }
        } else if deposit > 0 {
            Promise::new(env::predecessor_account_id()).transfer(NearToken::from_yoctonear(deposit));
        }
        StorageBalance {
            total: U128(STORAGE_DEPOSIT_YOCTO),
            available: U128(0),
        }
    }

    pub fn storage_balance_of(&self, account_id: AccountId) -> Option<StorageBalance> {
        if self.registered_accounts.contains(&account_id) {
            Some(StorageBalance {
                total: U128(STORAGE_DEPOSIT_YOCTO),
                available: U128(0),
            })
        } else {
            None
        }
    }

    #[payable]
    pub fn ft_transfer(&mut self, receiver_id: AccountId, amount: U128, _memo: Option<String>) {
        require!(env::attached_deposit().as_yoctonear() >= 1, "Requires 1 yoctoNEAR");
        let sender = env::predecessor_account_id();
        self.internal_transfer(&sender, &receiver_id, amount.0);
    }

    #[payable]
    pub fn ft_transfer_call(
        &mut self,
        receiver_id: AccountId,
        amount: U128,
        _memo: Option<String>,
        msg: String,
    ) -> PromiseOrValue<U128> {
        require!(env::attached_deposit().as_yoctonear() >= 1, "Requires 1 yoctoNEAR");
        let sender = env::predecessor_account_id();
        self.internal_transfer(&sender, &receiver_id, amount.0);

        let remaining_gas = env::prepaid_gas()
            .as_gas()
            .saturating_sub(env::used_gas().as_gas())
            .saturating_sub(GAS_FOR_FT_TRANSFER_CALL_RESOLVE.as_gas());
        require!(remaining_gas >= 10_000_000_000_000, "Insufficient gas for ft_transfer_call");

        let args = near_sdk::serde_json::json!({
            "sender_id": sender,
            "amount": amount,
            "msg": msg,
        })
        .to_string()
        .into_bytes();

        Promise::new(receiver_id.clone())
            .function_call(
                "ft_on_transfer".to_string(),
                args,
                NearToken::from_yoctonear(0),
                Gas::from_gas(remaining_gas),
            )
            .then(
                Promise::new(env::current_account_id()).function_call(
                    "ft_resolve_transfer".to_string(),
                    near_sdk::serde_json::json!({
                        "sender_id": sender,
                        "receiver_id": receiver_id,
                        "amount": amount,
                    })
                    .to_string()
                    .into_bytes(),
                    NearToken::from_yoctonear(0),
                    GAS_FOR_FT_TRANSFER_CALL_RESOLVE,
                ),
            )
            .into()
    }

    #[private]
    pub fn ft_resolve_transfer(
        &mut self,
        sender_id: AccountId,
        receiver_id: AccountId,
        amount: U128,
    ) -> U128 {
        let unused: u128 = match env::promise_result(0) {
            PromiseResult::Successful(val) => {
                near_sdk::serde_json::from_slice::<U128>(&val).map(|u| u.0).unwrap_or(0)
            }
            PromiseResult::Failed => amount.0,
        };
        let refund = unused.min(amount.0);
        if refund > 0 {
            let receiver_bal = self.balances.get(&receiver_id).unwrap_or(0);
            let actual_refund = refund.min(receiver_bal);
            if actual_refund > 0 {
                self.balances.insert(&receiver_id, &(receiver_bal - actual_refund));
                let sender_bal = self.balances.get(&sender_id).unwrap_or(0);
                self.balances.insert(&sender_id, &(sender_bal + actual_refund));
                return U128(amount.0 - actual_refund);
            }
        }
        amount
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    fn assert_owner(&self) {
        require!(env::predecessor_account_id() == self.owner, "Owner only");
    }

    fn assert_not_paused(&self) {
        require!(!self.paused, "Contract is paused");
    }

    fn internal_register(&mut self, account_id: &AccountId) {
        if !self.registered_accounts.contains(account_id) {
            self.registered_accounts.insert(account_id);
            if self.balances.get(account_id).is_none() {
                self.balances.insert(account_id, &0);
            }
        }
    }

    fn internal_mint(&mut self, account_id: &AccountId, amount: u128) {
        let bal = self.balances.get(account_id).unwrap_or(0);
        self.balances.insert(account_id, &(bal + amount));
        self.total_supply += amount;
    }

    fn internal_transfer(&mut self, sender: &AccountId, receiver: &AccountId, amount: u128) {
        require!(sender != receiver, "Sender and receiver must differ");
        require!(amount > 0, "Transfer amount must be positive");
        require!(self.registered_accounts.contains(receiver), "Receiver not registered");
        let sender_bal = self.balances.get(sender).unwrap_or(0);
        require!(sender_bal >= amount, "Insufficient RESPITE balance");
        self.balances.insert(sender, &(sender_bal - amount));
        let receiver_bal = self.balances.get(receiver).unwrap_or(0);
        self.balances.insert(receiver, &(receiver_bal + amount));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use near_sdk::test_utils::VMContextBuilder;
    use near_sdk::testing_env;

    fn ctx(predecessor: &str, deposit_yocto: u128) -> VMContextBuilder {
        let mut b = VMContextBuilder::new();
        b.predecessor_account_id(predecessor.parse().unwrap());
        b.attached_deposit(NearToken::from_yoctonear(deposit_yocto));
        b
    }

    #[test]
    fn swap_and_starter_pack_enforce_one_way_and_single_claim() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 0).build());
        let mut contract = CerriaRespiteContract::init(owner, treasury);

        testing_env!(ctx("alice.cerria.testnet", ONE_NEAR_YOCTO).build());
        let minted = contract.swap_near_for_respite();
        assert_eq!(minted.0, 100 * ONE_RESPITE);
        assert_eq!(
            contract.ft_balance_of("alice.cerria.testnet".parse().unwrap()).0,
            100 * ONE_RESPITE
        );

        testing_env!(ctx("alice.cerria.testnet", ONE_NEAR_YOCTO).build());
        let pack = contract.buy_starter_pack();
        assert_eq!(pack.0, 100 * ONE_RESPITE);
        assert!(contract.has_claimed_starter_pack("alice.cerria.testnet".parse().unwrap()));
        assert_eq!(
            contract.ft_balance_of("alice.cerria.testnet".parse().unwrap()).0,
            200 * ONE_RESPITE
        );
    }

    #[test]
    #[should_panic(expected = "Starter pack already claimed")]
    fn starter_pack_blocks_double_claim() {
        let owner: AccountId = "owner.cerria.testnet".parse().unwrap();
        let treasury: AccountId = "treasury.cerria.testnet".parse().unwrap();
        testing_env!(ctx("owner.cerria.testnet", 0).build());
        let mut contract = CerriaRespiteContract::init(owner, treasury);

        testing_env!(ctx("alice.cerria.testnet", ONE_NEAR_YOCTO).build());
        contract.buy_starter_pack();
        contract.buy_starter_pack();
    }
}
