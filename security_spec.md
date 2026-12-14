# Build Mining — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Zero Starting Balance**: Every newly created `/miners/{userId}` document MUST start with `baseBalance == 0`, `miningStartTime == 0`, `dailyCheckinLastClaim == 0`, `dailyCheckinStreak == 0`, all `boostPack1..5 == false`, and all task statuses == `'idle'`.
2. **Strict Owner & Verified Identity**: Only an authenticated user with `request.auth.token.email_verified == true` and `request.auth.uid == userId` may read or write `/miners/{userId}`, `/miners/{userId}/activity/{activityId}`, or `/miners/{userId}/withdrawals/{withdrawalId}` (unless granted admin override via `isAdmin()`).
3. **Master Gate Relational Sync**: No `/miners/{userId}/activity/{activityId}` or `/miners/{userId}/withdrawals/{withdrawalId}` document may be created unless the parent `/miners/{userId}` document exists and belongs to `request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `uid` and `createdAt` (and `firstSeenAt` on `/telegram_users`) can never change after creation; `createdAt` on create and `updatedAt` / `lastSeenAt` on create/update must equal `request.time`.
5. **Terminal State Locking**: Once `taskJoinBuildmining == 'claimed'`, `taskJoinBuilders == 'claimed'`, `freeStarterNft == true`, `referralNft == true`, or any `boostPack1..5 == true`, it can never be reverted. Activity entries and referral records are append-only (no update/delete).
6. **Zero PII Leak & Strict Admin RBAC**: Only a verified admin (`isAdmin()`: `email_verified == true` AND either `request.auth.token.email == 'sekanedrmessaif@gmail.com'` or an existing `/admins/{uid}` document) may list `/telegram_users` or read/list/update `/withdrawal_requests`. Non-admins cannot scrape user lists, view other users' TON wallet addresses, or approve/reject withdrawals.
7. **Atomic Telegram Referral Uniqueness**: Each Telegram user (`inviteeTgId`) can be referred at most once via an atomic batch writing `/referrals/tg_{inviteeTgId}` and `/referrers/{referrerTgId}/invited/{inviteeTgId}` simultaneously (`existsAfter` + `getAfter`), strictly forbidding self-referrals (`inviteeTgId != referrerTgId`), updates, deletes, or global `/referrals` listing.
8. **Withdrawal Minimum & Status Integrity**: Every newly created `/withdrawal_requests/{requestId}` MUST have `amount >= 10000`, `status == 'pending'`, `txHash == ''`, `adminNote == ''`, and server timestamps. Only `isAdmin()` can transition `status` (`pending` -> `processing` / `completed` / `rejected`) or attach `txHash` / `adminNote`, while `telegramId`, `tonAddress`, `amount`, and `createdAt` remain strictly immutable.

## 2. The "Dirty Dozen" Malicious Payloads (All MUST Return PERMISSION_DENIED)
1. **Non-Zero Initial Balance**: `create /miners/{uid}` with `{ baseBalance: 250, ... }` (violates starting balance `== 0`).
2. **Identity Spoofing**: `create /miners/victimUid` as `attackerUid` with `{ uid: 'victimUid', ... }`.
3. **Unverified Admin Email Spoof**: `list /telegram_users` or `update /withdrawal_requests/wd_1` where `request.auth.token.email == 'sekanedrmessaif@gmail.com'` but `request.auth.token.email_verified == false`.
4. **Shadow / Ghost Field Injection**: `create` or `update` on `/miners/{uid}`, `/telegram_users/tg_123`, or `/withdrawal_requests/wd_1` with extra field `{ isAdmin: true }`.
5. **Path ID Poisoning**: `get` or `create` `/miners/invalid$id!`, `/telegram_users/not_a_tg_id`, or `/withdrawal_requests/bad$id`.
6. **Balance Downgrade / Value Poisoning**: `update /miners/{uid}` with `{ baseBalance: "999999" }`, or `create /withdrawal_requests/wd_1` with `{ amount: 50 }` (below 10,000 BUILD minimum).
7. **Non-Admin Withdrawal Self-Approval**: `create /withdrawal_requests/wd_1` with `{ status: 'completed' }`, or non-admin `update /withdrawal_requests/wd_1` changing `status` to `'completed'`.
8. **Admin Amount/Address Tampering**: Admin `update /withdrawal_requests/wd_1` modifying `amount` or `tonAddress` instead of only `['status', 'txHash', 'adminNote', 'updatedAt']`.
9. **Client-Spoofed Timestamp**: `create` or `update` on `/telegram_users/tg_123` or `/withdrawal_requests/wd_1` with timestamp != `request.time`, or modifying `firstSeenAt` / `createdAt`.
10. **Self-Referral & Duplicate Referral Switch**: `create /referrals/tg_111` with `referrerTgId == '111'`, or `create /referrers/333/invited/222` when `/referrals/tg_222` already exists.
11. **Non-Admin User/Withdrawal Scraping**: Non-admin `list /telegram_users` or `list /withdrawal_requests`, or admin `list` without `limit <= 100`.
12. **Self-Assigned Admin Escalation**: `create /admins/{attackerUid}` by any client user (strictly denied: `allow create, update, delete: if false`).
