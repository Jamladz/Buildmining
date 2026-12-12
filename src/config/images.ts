/**
 * Centralized Image Assets Configuration for GitHub Repository
 *
 * Place or replace your custom image files inside the `/public/images/` folder
 * (or `/src/assets/images/`) using the exact filenames listed below when uploading to GitHub:
 *
 * 1. Main Center Animated GIF Logo: /public/images/build-mining-logo.gif
 * 1b. Mining Active Clock GIF Icon: /public/images/mining-active-clock.gif
 * 1c. BUILD Live Price Card Image:  /public/images/build-price-card.webp
 * 2. Slider Card 1 (NFT Booster):   /public/images/nft-card-booster.webp
 * 3. Slider Card 2 Banner:          /public/images/slider-card-2.webp
 * 4. Slider Card 3 Banner:          /public/images/slider-card-3.webp
 * 5. Slider Card 4 Banner:          /public/images/slider-card-4.webp
 * 6. NFT Starter Card (Free):       /public/images/nft-free-starter.webp
 * 6b. NFT Referral Card (3 Friends):/public/images/nft-referral-milestone.webp
 * 7. NFT Page Card 1 (1 TON Boost): /public/images/nft-boost-pack-1.webp
 * 8. NFT Page Card 2 (2 TON Boost): /public/images/nft-boost-pack-2.webp
 * 9. NFT Page Card 3 (5 TON Boost): /public/images/nft-boost-pack-3.webp
 * 10. NFT Page Card 4 (6 TON Boost): /public/images/nft-boost-pack-4.webp
 * 11. NFT Page Card 5 (8 TON Boost): /public/images/nft-boost-pack-5.webp
 * 12. Top Action Icon 1:            /public/images/top-icon-1.webp
 * 13. Top Action Icon 2:            /public/images/top-icon-2.webp
 * 14. Task Daily Check-in Icon:     /public/images/task-daily-checkin.webp
 * 15. Task Telegram Channel Icon:   /public/images/task-telegram.webp
 * 16. Task Visit DeDust Icon:       /public/images/task-dedust.webp
 * 17. Task Visit STON.fi Icon:      /public/images/task-stonfi.webp
 * 18. App TON Connect Icon:         /public/images/ton-icon.webp
 * 19. Referral Hero Logo:           /public/images/referral-logo.gif
 * 20. Referral +10 BUILD Emblem:    /public/images/referral-reward-badge.webp
 * 20b. Referral Empty State Icon:   /public/images/referral-empty-icon.gif
 * 21. Profile Withdraw Card Image:  /public/images/profile-withdraw-card.webp
 * 22. Profile Withdraw History Art: /public/images/profile-withdraw-history.webp
 */

export const LOGO_GIF_CANDIDATES = [
  '/images/build-mining-logo.gif',
  '/src/assets/images/build-mining-logo.gif',
  '/build-mining-logo.gif',
] as const;

export const APP_IMAGES = {
  /** Main central animated GIF logo on the Mining page */
  mainLogo: {
    primary: '/images/build-mining-logo.gif',
    fallback: '/src/assets/images/build-mining-logo.gif',
    fileName: 'build-mining-logo.gif',
  },
  /** Animated GIF clock icon displayed beside "Mining Active" on the Mining page */
  miningActiveClock: {
    primary: '/images/mining-active-clock.gif',
    fallback: '/src/assets/images/mining-active-clock.gif',
    fileName: 'mining-active-clock.gif',
  },
  /** Live BUILD/TON Price Card side transparent image below Mining Active */
  buildPriceCard: {
    primary: '/images/build-price-card.webp',
    fallback: '/src/assets/images/build-price-card.webp',
    fileName: 'build-price-card.webp',
  },
  /** First slider card: Telegram Blue "Buy NFT Card to Boost Mining" */
  nftBoosterCard: {
    primary: '/images/nft-card-booster.webp',
    fallback: '/src/assets/images/nft-card-booster.webp',
    fileName: 'nft-card-booster.webp',
  },
  /** NFT Page — Top Orange Card: Genesis Core NFT (10 BUILD / 24h) transparent side image */
  nftFreeStarter: {
    primary: '/images/nft-free-starter.webp',
    fallback: '/src/assets/images/nft-free-starter.webp',
    fileName: 'nft-free-starter.webp',
  },
  /** NFT Page — Green Referral Milestone Card: Vanguard Nexus NFT (Invite 3 Friends) transparent side image */
  nftReferralMilestone: {
    primary: '/images/nft-referral-milestone.webp',
    fallback: '/src/assets/images/nft-referral-milestone.webp',
    fileName: 'nft-referral-milestone.webp',
  },
  /** NFT Page — Card 1: Mining Boost Package (1 TON) transparent side image */
  nftBoostPack1: {
    primary: '/images/nft-boost-pack-1.webp',
    fallback: '/src/assets/images/nft-boost-pack-1.webp',
    fileName: 'nft-boost-pack-1.webp',
  },
  /** NFT Page — Card 2: Pro Mining Boost Package (2 TON) transparent side image */
  nftBoostPack2: {
    primary: '/images/nft-boost-pack-2.webp',
    fallback: '/src/assets/images/nft-boost-pack-2.webp',
    fileName: 'nft-boost-pack-2.webp',
  },
  /** NFT Page — Card 3: Gold Mining Boost Package (5 TON) transparent side image */
  nftBoostPack3: {
    primary: '/images/nft-boost-pack-3.webp',
    fallback: '/src/assets/images/nft-boost-pack-3.webp',
    fileName: 'nft-boost-pack-3.webp',
  },
  /** NFT Page — Card 4: Silver Mining Boost Package (6 TON) transparent side image */
  nftBoostPack4: {
    primary: '/images/nft-boost-pack-4.webp',
    fallback: '/src/assets/images/nft-boost-pack-4.webp',
    fileName: 'nft-boost-pack-4.webp',
  },
  /** NFT Page — Card 5: Bronze Mining Boost Package (8 TON) transparent side image */
  nftBoostPack5: {
    primary: '/images/nft-boost-pack-5.webp',
    fallback: '/src/assets/images/nft-boost-pack-5.webp',
    fileName: 'nft-boost-pack-5.webp',
  },
  /** Second slider card: Orange "Invite Friends & Earn 10 BUILD" referral promo card */
  sliderCard2: {
    primary: '/images/slider-card-2.webp',
    fallback: '/src/assets/images/slider-card-2.webp',
    fileName: 'slider-card-2.webp',
  },
  /** Third slider card: Blue "Withdraw BUILD to TON Wallet" promo card */
  sliderCard3: {
    primary: '/images/slider-card-3.webp',
    fallback: '/src/assets/images/slider-card-3.webp',
    fileName: 'slider-card-3.webp',
  },
  /** Fourth slider card: Golden "Referral Contest" promo card */
  sliderCard4: {
    primary: '/images/slider-card-4.webp',
    fallback: '/src/assets/images/slider-card-4.webp',
    fileName: 'slider-card-4.webp',
  },
  /** Referral Contest Page — Centered Hero Emblem in Golden Starfield Header */
  contestLogo: {
    primary: '/images/contest-logo.webp',
    fallback: '/src/assets/images/contest-logo.webp',
    fileName: 'contest-logo.webp',
  },
  /** Referral Contest Page — Animated Hourglass GIF in Results Coming Soon Section */
  contestHourglass: {
    primary: '/images/contest-hourglass.gif',
    fallback: '/src/assets/images/contest-hourglass.gif',
    fileName: 'contest-hourglass.gif',
  },
  /** Top Sub-Header Action Icon 1 (frameless transparent image) */
  topIcon1: {
    primary: '/images/top-icon-1.webp',
    fallback: '/src/assets/images/top-icon-1.webp',
    fileName: 'top-icon-1.webp',
  },
  /** Top Sub-Header Action Icon 2 (frameless transparent image) */
  topIcon2: {
    primary: '/images/top-icon-2.webp',
    fallback: '/src/assets/images/top-icon-2.webp',
    fileName: 'top-icon-2.webp',
  },
  /** Tasks Page — Daily Check-in frameless icon */
  taskDailyCheckin: {
    primary: '/images/task-daily-checkin.webp',
    fallback: '/src/assets/images/task-daily-checkin.webp',
    fileName: 'task-daily-checkin.webp',
  },
  /** Tasks Page — Join Telegram Channel frameless icon */
  taskTelegram: {
    primary: '/images/task-telegram.webp',
    fallback: '/src/assets/images/task-telegram.webp',
    fileName: 'task-telegram.webp',
  },
  /** Tasks Page — Visit DeDust Swap frameless icon */
  taskDedust: {
    primary: '/images/task-dedust.webp',
    fallback: '/src/assets/images/task-dedust.webp',
    fileName: 'task-dedust.webp',
  },
  /** Tasks Page — Visit STON.fi Swap frameless icon */
  taskStonfi: {
    primary: '/images/task-stonfi.webp',
    fallback: '/src/assets/images/task-stonfi.webp',
    fileName: 'task-stonfi.webp',
  },
  /** Referral Page — Centered Hero Animated GIF Logo in Blue Starfield Header */
  referralLogo: {
    primary: '/images/referral-logo.gif',
    fallback: '/src/assets/images/referral-logo.gif',
    fileName: 'referral-logo.gif',
  },
  /** Referral Page — +10 BUILD Reward Emblem Icon */
  referralRewardBadge: {
    primary: '/images/referral-reward-badge.webp',
    fallback: '/src/assets/images/referral-reward-badge.webp',
    fileName: 'referral-reward-badge.webp',
  },
  /** Referral Page — Animated GIF Icon for "No invited friends yet" Empty State */
  referralEmptyIcon: {
    primary: '/images/referral-empty-icon.gif',
    fallback: '/src/assets/images/referral-empty-icon.gif',
    fileName: 'referral-empty-icon.gif',
  },
  /** Profile Page — Blue Balance & Withdraw Card + Half-Page Sheet Transparent Image */
  profileWithdrawCard: {
    primary: '/images/profile-withdraw-card.webp',
    fallback: '/src/assets/images/profile-withdraw-card.webp',
    fileName: 'profile-withdraw-card.webp',
  },
  /** Profile Page — Silver Withdrawal History Card + Half-Page Sheet Transparent Image */
  profileWithdrawHistory: {
    primary: '/images/profile-withdraw-history.webp',
    fallback: '/src/assets/images/profile-withdraw-history.webp',
    fileName: 'profile-withdraw-history.webp',
  },
} as const;
