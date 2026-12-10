/**
 * Centralized Image Assets Configuration for GitHub Repository
 *
 * Place or replace your custom image files inside the `/public/images/` folder
 * using the exact filenames listed below when uploading to GitHub:
 *
 * 1. Main Center Mining Logo:     /public/images/build-mining-logo.png
 * 2. Slider Card 1 (NFT Booster): /public/images/nft-card-booster.png
 * 3. Slider Card 2 Banner:        /public/images/slider-card-2.png
 * 4. Slider Card 3 Banner:        /public/images/slider-card-3.png
 * 5. Slider Card 4 Banner:        /public/images/slider-card-4.png
 * 6. App TON Connect Icon:        /public/images/ton-icon.png
 */

export const APP_IMAGES = {
  /** Main central logo on the Mining page */
  mainLogo: {
    primary: '/images/build-mining-logo.png',
    fallback: '/src/assets/images/build_mining_emblem_1796905790038.jpg',
    fileName: 'build-mining-logo.png',
  },
  /** First slider card: Telegram Blue "Buy NFT Card to Boost Mining" */
  nftBoosterCard: {
    primary: '/images/nft-card-booster.png',
    fallback: '/src/assets/images/nft_mining_booster_1796926685628.jpg',
    fileName: 'nft-card-booster.png',
  },
  /** Second slider card image slot */
  sliderCard2: {
    primary: '/images/slider-card-2.png',
    fileName: 'slider-card-2.png',
  },
  /** Third slider card image slot */
  sliderCard3: {
    primary: '/images/slider-card-3.png',
    fileName: 'slider-card-3.png',
  },
  /** Fourth slider card image slot */
  sliderCard4: {
    primary: '/images/slider-card-4.png',
    fileName: 'slider-card-4.png',
  },
} as const;
