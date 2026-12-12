# Build Mining — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Zero Starting Balance**: Every newly created `/miners/{userId}` document MUST start with `baseBalance == 0`, `miningStartTime == 0`, `dailyCheckinLastClaim == 0`, `dailyCheckinStreak == 0`, all `boostPack1..5 == false`, and both Telegram tasks == `'idle'`.
2. **Strict Owner & Verified Identity**: Only an authenticated user with `request.auth.token.email_verified == true` and `request.auth.uid == userId` may read or write `/miners/{userId}` or `/miners/{userId}/activity/{activityId}`.
3. **Master Gate Relational Sync**: No `/miners/{userId}/activity/{activityId}` document may be created unless the parent `/miners/{userId}` document exists and belongs to `request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `uid` and `createdAt` can never change after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. **Terminal State Locking**: Once `taskJoinBuildmining == 'claimed'`, `taskJoinBuilders == 'claimed'`, or any `boostPack1..5 == true`, it can never be reverted. Activity entries are append-only (no update/delete).
6. **Zero PII Storage**: Emails, phone numbers, and addresses are never stored in Firestore documents; no blanket reads or client-delegated list queries exist.
7. **Atomic Telegram Referral Uniqueness**: Each Telegram user (`inviteeTgId`) can be referred at most once via an atomic batch writing `/referrals/tg_{inviteeTgId}` and `/referrers/{referrerTgId}/invited/{inviteeTgId}` simultaneously (`existsAfter` + `getAfter`), strictly forbidding self-referrals (`inviteeTgId != referrerTgId`), updates, deletes, or global `/referrals` listing.

## 2. The "Dirty Dozen" Malicious Payloads (All MUST Return PERMISSION_DENIED)
1. **Non-Zero Initial Balance**: `create /miners/{uid}` with `{ baseBalance: 250, ... }` (violates starting balance `== 0`).
2. **Identity Spoofing**: `create /miners/victimUid` as `attackerUid` with `{ uid: 'victimUid', ... }`.
3. **Unverified Email**: `create /miners/{uid}` where `request.auth.token.email_verified == false`.
4. **Shadow / Ghost Field Injection**: `create` or `update /miners/{uid}` or `/referrals/tg_222` with extra field `{ isAdmin: true }`.
5. **Path ID Poisoning**: `get` or `create /miners/invalid$id!with*bad#chars` or `/referrals/not_a_tg_id`.
6. **Balance Downgrade / Value Poisoning**: `update /miners/{uid}` with `{ baseBalance: "999999" }` or `/referrals/tg_222` with `{ rewardAmount: 999 }`.
7. **Terminal Task State Rollback**: `update /miners/{uid}` changing `taskJoinBuildmining` from `'claimed'` back to `'idle'`.
8. **Terminal Boost Pack Revocation**: `update /miners/{uid}` changing `boostPack1` from `true` back to `false`.
9. **Client-Spoofed Timestamp**: `create` or `update /miners/{uid}` or `/referrals/tg_222` with timestamp != `request.time`.
10. **Self-Referral & Duplicate Referral Switch**: `create /referrals/tg_111` with `referrerTgId == '111'`, or `create /referrers/333/invited/222` when `/referrals/tg_222` already exists.
11. **Orphaned Subcollection / Non-Atomic Referral Write**: `create /miners/{uid}/activity/act1` without parent, or `create /referrers/111/invited/222` without atomic `/referrals/tg_222` write.
12. **Activity/Referral Tampering & Unbounded List**: `list /miners`, `list /referrals`, `list /referrers/111/invited` without `limit <= 100` or `where('referrerTgId', '==', '111')`, or `update`/`delete` on any activity or referral record.
