/**
 * Centralized Image Assets Configuration for GitHub Repository
 *
 * Place or replace your custom `.webp` image files inside the `/public/images/` folder
 * using the exact filenames listed below when uploading to GitHub:
 *
 * 1. Main Center Mining Logo:     /public/images/build-mining-logo.webp
 * 2. Slider Card 1 (NFT Booster): /public/images/nft-card-booster.webp
 * 3. Slider Card 2 Banner:        /public/images/slider-card-2.webp
 * 4. Slider Card 3 Banner:        /public/images/slider-card-3.webp
 * 5. Slider Card 4 Banner:        /public/images/slider-card-4.webp
 * 6. App TON Connect Icon:        /public/images/ton-icon.webp
 */

export const APP_IMAGES = {
  /** Main central logo on the Mining page */
  mainLogo: {
    primary: '/images/build-mining-logo.webp',
    fallback: '/src/assets/images/build_mining_emblem_1796905790038.jpg',
    fileName: 'build-mining-logo.webp',
  },
  /** First slider card: Telegram Blue "Buy NFT Card to Boost Mining" */
  nftBoosterCard: {
    primary: '/images/nft-card-booster.webp',
    fallback: '/src/assets/images/nft_mining_booster_1796926685628.jpg',
    fileName: 'nft-card-booster.webp',
  },
  /** Second slider card image slot */
  sliderCard2: {
    primary: '/images/slider-card-2.webp',
    fileName: 'slider-card-2.webp',
  },
  /** Third slider card image slot */
  sliderCard3: {
    primary: '/images/slider-card-3.webp',
    fileName: 'slider-card-3.webp',
  },
  /** Fourth slider card image slot */
  sliderCard4: {
    primary: '/images/slider-card-4.webp',
    fileName: 'slider-card-4.webp',
  },
} as const;
