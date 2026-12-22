/**
 * State, Feed Database (118 feeds), Persistence (localStorage),
 * Price Sync (fiyatlar.json), Security Sanitization, and Scenario A/B Manager.
 */

import { BREEDS, numOr, calculateRation } from './nasemEngine.js';

export const CATEGORIES = [
  { id: 'all', label: 'Tümü' },
  { id: 'forage', label: 'Kaba Yem' },
  { id: 'energy', label: 'Tahıl / Enerji' },
  { id: 'protein', label: 'Protein / Küspe' },
  { id: 'byproduct', label: 'Yan Ürün' },
  { id: 'compound', label: 'Karma Yem' },
  { id: 'mineral', label: 'Mineral / Katkı' }
];
export const CAT_MAP = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));

export const FEEDS_BASE = [
  // Kaba Yemler (18)
  { id: 'corn_silage', cat: 'forage', name: 'Mısır Silajı', isForage: true, step: 1, price: 4.53, dm: 32, nel: 1.48, cp: 8.5, rdpPct: 68, ndf: 45, adf: 28, nfc: 39, ca: 0.28, p: 0.26 },
  { id: 'alfalfa_hay', cat: 'forage', name: 'Yonca Kuru Otu', isForage: true, step: 0.5, price: 13.75, dm: 90, nel: 1.28, cp: 18.5, rdpPct: 72, ndf: 43, adf: 33, nfc: 27, ca: 1.40, p: 0.26 },
  { id: 'alfalfa_silage', cat: 'forage', name: 'Yonca Silajı (Haylage)', isForage: true, step: 1, price: 4.8, dm: 40, nel: 1.32, cp: 19.0, rdpPct: 76, ndf: 42, adf: 33, nfc: 25, ca: 1.45, p: 0.28 },
  { id: 'wheat_straw', cat: 'forage', name: 'Buğday Samanı', isForage: true, step: 0.5, price: 4.00, dm: 92, nel: 0.85, cp: 4.0, rdpPct: 60, ndf: 78, adf: 50, nfc: 8, ca: 0.22, p: 0.08 },
  { id: 'barley_straw', cat: 'forage', name: 'Arpa Samanı', isForage: true, step: 0.5, price: 4.2, dm: 91, nel: 0.90, cp: 4.5, rdpPct: 62, ndf: 74, adf: 47, nfc: 11, ca: 0.26, p: 0.09 },
  { id: 'oat_hay', cat: 'forage', name: 'Fiğ–Yulaf Karışımı Kuru Ot', isForage: true, step: 0.5, price: 8.5, dm: 90, nel: 1.18, cp: 12.0, rdpPct: 68, ndf: 56, adf: 35, nfc: 22, ca: 0.65, p: 0.24 },
  { id: 'vetch_silage', cat: 'forage', name: 'Fiğ Silajı', isForage: true, step: 1, price: 3.9, dm: 34, nel: 1.30, cp: 16.5, rdpPct: 73, ndf: 48, adf: 34, nfc: 24, ca: 1.10, p: 0.30 },
  { id: 'barley_silage', cat: 'forage', name: 'Arpa Silajı (Hasıl)', isForage: true, step: 1, price: 3.4, dm: 33, nel: 1.34, cp: 11.2, rdpPct: 70, ndf: 53, adf: 32, nfc: 25, ca: 0.42, p: 0.28 },
  { id: 'wheat_silage', cat: 'forage', name: 'Buğday Silajı', isForage: true, step: 1, price: 3.3, dm: 33, nel: 1.30, cp: 10.5, rdpPct: 70, ndf: 55, adf: 34, nfc: 24, ca: 0.38, p: 0.26 },
  { id: 'triticale_silage', cat: 'forage', name: 'Tritikale Silajı', isForage: true, step: 1, price: 3.5, dm: 34, nel: 1.33, cp: 11.5, rdpPct: 71, ndf: 54, adf: 33, nfc: 23, ca: 0.40, p: 0.27 },
  { id: 'meadow_hay', cat: 'forage', name: 'Çayır Kuru Otu', isForage: true, step: 0.5, price: 7.8, dm: 90, nel: 1.14, cp: 9.8, rdpPct: 65, ndf: 60, adf: 37, nfc: 21, ca: 0.52, p: 0.22 },
  { id: 'ryegrass_hay', cat: 'forage', name: 'Reygras (İtalyan Çimi) Kuru Otu', isForage: true, step: 0.5, price: 9.2, dm: 89, nel: 1.36, cp: 13.5, rdpPct: 69, ndf: 50, adf: 30, nfc: 26, ca: 0.55, p: 0.30 },
  { id: 'ryegrass_silage', cat: 'forage', name: 'Reygras Silajı', isForage: true, step: 1, price: 4.0, dm: 35, nel: 1.42, cp: 14.0, rdpPct: 72, ndf: 48, adf: 29, nfc: 27, ca: 0.58, p: 0.32 },
  { id: 'sainfoin_hay', cat: 'forage', name: 'Korunga Kuru Otu', isForage: true, step: 0.5, price: 9.5, dm: 90, nel: 1.24, cp: 15.8, rdpPct: 62, ndf: 47, adf: 34, nfc: 26, ca: 1.20, p: 0.24 },
  { id: 'sorghum_silage', cat: 'forage', name: 'Sorgum / Sudan Otu Silajı', isForage: true, step: 1, price: 3.1, dm: 30, nel: 1.26, cp: 8.8, rdpPct: 67, ndf: 58, adf: 36, nfc: 24, ca: 0.45, p: 0.22 },
  { id: 'corn_stover', cat: 'forage', name: 'Mısır Sapı / Kuru Samanı', isForage: true, step: 0.5, price: 3.0, dm: 88, nel: 1.02, cp: 5.5, rdpPct: 60, ndf: 70, adf: 43, nfc: 15, ca: 0.40, p: 0.12 },
  { id: 'fresh_alfalfa', cat: 'forage', name: 'Taze Yonca (Yeşil)', isForage: true, step: 1, price: 2.6, dm: 22, nel: 1.40, cp: 21.0, rdpPct: 78, ndf: 38, adf: 28, nfc: 29, ca: 1.50, p: 0.30 },
  { id: 'fresh_grass', cat: 'forage', name: 'Taze Çayır Otu (Mera)', isForage: true, step: 1, price: 2.0, dm: 20, nel: 1.44, cp: 16.5, rdpPct: 75, ndf: 46, adf: 27, nfc: 27, ca: 0.60, p: 0.32 },

  // Tahıl ve Enerji (12)
  { id: 'barley', cat: 'energy', name: 'Arpa Ezme', isForage: false, step: 0.5, price: 15.86, dm: 91, nel: 1.90, cp: 12.0, rdpPct: 73, ndf: 20, adf: 7, nfc: 63, ca: 0.06, p: 0.38 },
  { id: 'barley_ground', cat: 'energy', name: 'Arpa Kırma', isForage: false, step: 0.5, price: 15.80, dm: 90, nel: 1.88, cp: 11.8, rdpPct: 74, ndf: 21, adf: 7, nfc: 62, ca: 0.06, p: 0.38 },
  { id: 'corn', cat: 'energy', name: 'Mısır Kırma', isForage: false, step: 0.5, price: 13.98, dm: 88, nel: 2.02, cp: 9.0, rdpPct: 48, ndf: 9.5, adf: 3.4, nfc: 76, ca: 0.04, p: 0.30 },
  { id: 'corn_flaked', cat: 'energy', name: 'Mısır Flake (Buhar Ezme)', isForage: false, step: 0.5, price: 13.5, dm: 86, nel: 2.18, cp: 9.2, rdpPct: 52, ndf: 9.0, adf: 3.2, nfc: 76, ca: 0.04, p: 0.30 },
  { id: 'wheat_ground', cat: 'energy', name: 'Buğday Kırma', isForage: false, step: 0.5, price: 17.10, dm: 89, nel: 2.02, cp: 13.5, rdpPct: 77, ndf: 13, adf: 4.2, nfc: 68, ca: 0.05, p: 0.42 },
  { id: 'oats', cat: 'energy', name: 'Yulaf Ezme', isForage: false, step: 0.5, price: 10.8, dm: 90, nel: 1.72, cp: 12.8, rdpPct: 75, ndf: 30, adf: 14, nfc: 48, ca: 0.10, p: 0.38 },
  { id: 'triticale', cat: 'energy', name: 'Tritikale Kırma', isForage: false, step: 0.5, price: 10.0, dm: 89, nel: 1.94, cp: 13.0, rdpPct: 74, ndf: 15, adf: 5, nfc: 66, ca: 0.06, p: 0.39 },
  { id: 'rye', cat: 'energy', name: 'Çavdar Kırma', isForage: false, step: 0.5, price: 9.8, dm: 89, nel: 1.90, cp: 12.2, rdpPct: 75, ndf: 16, adf: 5, nfc: 66, ca: 0.06, p: 0.36 },
  { id: 'sorghum_grain', cat: 'energy', name: 'Sorgum (Darı) Kırma', isForage: false, step: 0.5, price: 10.4, dm: 89, nel: 1.96, cp: 10.5, rdpPct: 45, ndf: 11, adf: 5.5, nfc: 73, ca: 0.05, p: 0.32 },
  { id: 'carob', cat: 'energy', name: 'Keçiboynuzu Kırması', isForage: false, step: 0.5, price: 12.0, dm: 88, nel: 1.62, cp: 5.2, rdpPct: 60, ndf: 24, adf: 18, nfc: 62, ca: 0.38, p: 0.12 },
  { id: 'veg_oil', cat: 'energy', name: 'Bitkisel Sıvı Yağ', isForage: false, step: 0.05, price: 48.0, dm: 99, nel: 4.50, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'bypass_fat', cat: 'energy', name: 'Korunmuş Yağ (By-pass Yağ)', isForage: false, step: 0.05, price: 62.0, dm: 97, nel: 4.80, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 8.5, p: 0 },

  // Protein ve Küspe (12)
  { id: 'soy', cat: 'protein', name: 'Soya Küspesi (%44)', isForage: false, step: 0.25, price: 35.00, dm: 89, nel: 2.04, cp: 49.0, rdpPct: 62, ndf: 14, adf: 9, nfc: 28, ca: 0.35, p: 0.70 },
  { id: 'soy48', cat: 'protein', name: 'Soya Küspesi (%48)', isForage: false, step: 0.25, price: 37.5, dm: 90, nel: 2.10, cp: 53.5, rdpPct: 60, ndf: 10, adf: 6.5, nfc: 29, ca: 0.32, p: 0.72 },
  { id: 'fullfat_soy', cat: 'protein', name: 'Tam Yağlı Soya (Kavrulmuş)', isForage: false, step: 0.25, price: 26.0, dm: 91, nel: 2.38, cp: 40.5, rdpPct: 54, ndf: 16, adf: 10, nfc: 22, ca: 0.28, p: 0.65 },
  { id: 'sunflower', cat: 'protein', name: 'Ayçiçeği Küspesi (%28)', isForage: false, step: 0.5, price: 20.50, dm: 90, nel: 1.38, cp: 31.0, rdpPct: 72, ndf: 40, adf: 28, nfc: 20, ca: 0.42, p: 0.95 },
  { id: 'sunflower36', cat: 'protein', name: 'Ayçiçeği Küspesi (%36)', isForage: false, step: 0.5, price: 14.0, dm: 91, nel: 1.54, cp: 39.5, rdpPct: 70, ndf: 31, adf: 21, nfc: 21, ca: 0.40, p: 1.05 },
  { id: 'csm28', cat: 'protein', name: 'Pamuk Tohumu Küspesi (%28)', isForage: false, step: 0.5, price: 13.0, dm: 90, nel: 1.48, cp: 31.0, rdpPct: 58, ndf: 36, adf: 26, nfc: 22, ca: 0.22, p: 0.98 },
  { id: 'csm36', cat: 'protein', name: 'Pamuk Tohumu Küspesi (%36)', isForage: false, step: 0.5, price: 15.8, dm: 91, nel: 1.66, cp: 40.0, rdpPct: 57, ndf: 28, adf: 19, nfc: 22, ca: 0.20, p: 1.10 },
  { id: 'cottonseed_whole', cat: 'protein', name: 'Çiğit (Tüm Pamuk Tohumu)', isForage: false, step: 0.5, price: 14.5, dm: 91, nel: 2.18, cp: 23.0, rdpPct: 68, ndf: 48, adf: 38, nfc: 8, ca: 0.17, p: 0.60 },
  { id: 'canola_meal', cat: 'protein', name: 'Kanola Küspesi', isForage: false, step: 0.5, price: 15.2, dm: 90, nel: 1.72, cp: 37.8, rdpPct: 64, ndf: 29, adf: 20, nfc: 22, ca: 0.72, p: 1.12 },
  { id: 'corn_gluten_feed', cat: 'protein', name: 'Mısır Gluten Yemi (%21)', isForage: false, step: 0.5, price: 11.8, dm: 89, nel: 1.82, cp: 23.5, rdpPct: 70, ndf: 35, adf: 12, nfc: 31, ca: 0.08, p: 1.00 },
  { id: 'corn_gluten_meal', cat: 'protein', name: 'Mısır Gluten Unu (%60)', isForage: false, step: 0.25, price: 32.0, dm: 91, nel: 2.14, cp: 65.5, rdpPct: 38, ndf: 8, adf: 5, nfc: 20, ca: 0.06, p: 0.60 },
  { id: 'flax_meal', cat: 'protein', name: 'Keten Tohumu Küspesi', isForage: false, step: 0.25, price: 17.5, dm: 90, nel: 1.80, cp: 35.5, rdpPct: 62, ndf: 24, adf: 15, nfc: 30, ca: 0.42, p: 0.88 },

  // Yan Ürünler (10)
  { id: 'beet_pulp', cat: 'byproduct', name: 'Şeker Pancarı Posası (Yaş)', isForage: false, step: 1, price: 2.8, dm: 24, nel: 1.55, cp: 9.8, rdpPct: 55, ndf: 44, adf: 23, nfc: 39, ca: 0.85, p: 0.10 },
  { id: 'beet_pulp_dry', cat: 'byproduct', name: 'Şeker Pancarı Posası (Kuru/Pelet)', isForage: false, step: 0.5, price: 9.8, dm: 90, nel: 1.66, cp: 9.5, rdpPct: 55, ndf: 45, adf: 24, nfc: 37, ca: 0.90, p: 0.10 },
  { id: 'wheat_bran', cat: 'byproduct', name: 'Buğday Kepeği', isForage: false, step: 0.5, price: 8.2, dm: 89, nel: 1.60, cp: 16.5, rdpPct: 75, ndf: 42, adf: 13, nfc: 31, ca: 0.13, p: 1.15 },
  { id: 'wheat_midds', cat: 'byproduct', name: 'Buğday Razmolü', isForage: false, step: 0.5, price: 9.0, dm: 89, nel: 1.70, cp: 17.2, rdpPct: 72, ndf: 36, adf: 11, nfc: 35, ca: 0.15, p: 1.02 },
  { id: 'wheat_bonkalite', cat: 'byproduct', name: 'Buğday Bonkalite', isForage: false, step: 0.5, price: 9.8, dm: 89, nel: 1.84, cp: 15.8, rdpPct: 73, ndf: 22, adf: 7, nfc: 52, ca: 0.10, p: 0.72 },
  { id: 'corn_ddgs', cat: 'byproduct', name: 'Mısır DDGS', isForage: false, step: 0.5, price: 14.5, dm: 90, nel: 2.02, cp: 30.0, rdpPct: 48, ndf: 35, adf: 16, nfc: 18, ca: 0.08, p: 0.85 },
  { id: 'brewers_wet', cat: 'byproduct', name: 'Bira Posası (Yaş)', isForage: false, step: 1, price: 3.2, dm: 24, nel: 1.76, cp: 26.5, rdpPct: 42, ndf: 48, adf: 23, nfc: 14, ca: 0.30, p: 0.62 },
  { id: 'brewers_dry', cat: 'byproduct', name: 'Bira Posası (Kuru)', isForage: false, step: 0.5, price: 12.2, dm: 91, nel: 1.72, cp: 27.5, rdpPct: 42, ndf: 49, adf: 23, nfc: 12, ca: 0.32, p: 0.65 },
  { id: 'molasses', cat: 'byproduct', name: 'Şeker Pancarı Melası', isForage: false, step: 0.25, price: 7.5, dm: 75, nel: 1.72, cp: 8.5, rdpPct: 85, ndf: 0.5, adf: 0.2, nfc: 80, ca: 0.18, p: 0.04 },
  { id: 'grape_pomace', cat: 'byproduct', name: 'Üzüm Posası (Kuru)', isForage: false, step: 0.5, price: 5.5, dm: 90, nel: 1.05, cp: 12.0, rdpPct: 50, ndf: 54, adf: 42, nfc: 20, ca: 0.60, p: 0.22 },

  // Karma Yemler (5)
  { id: 'pellet18', cat: 'compound', name: 'Süt Yemi (18 Protein)', isForage: false, step: 0.5, price: 14.0, dm: 89, nel: 1.68, cp: 20.2, rdpPct: 63, ndf: 29, adf: 13, nfc: 39, ca: 0.92, p: 0.56 },
  { id: 'pellet19', cat: 'compound', name: 'Süt Yemi (19 Protein)', isForage: false, step: 0.5, price: 21.78, dm: 89, nel: 1.72, cp: 21.3, rdpPct: 62, ndf: 27, adf: 12, nfc: 40, ca: 0.95, p: 0.58 },
  { id: 'pellet21', cat: 'compound', name: 'Süt Yemi (21 Protein)', isForage: false, step: 0.5, price: 15.8, dm: 89, nel: 1.80, cp: 23.6, rdpPct: 58, ndf: 24, adf: 11, nfc: 42, ca: 1.00, p: 0.62 },
  { id: 'dry_cow_feed', cat: 'compound', name: 'Kuru Dönem Yemi', isForage: false, step: 0.5, price: 13.0, dm: 89, nel: 1.56, cp: 15.5, rdpPct: 65, ndf: 34, adf: 16, nfc: 36, ca: 0.65, p: 0.45 },
  { id: 'heifer_feed', cat: 'compound', name: 'Düve Büyütme Yemi', isForage: false, step: 0.5, price: 13.8, dm: 89, nel: 1.66, cp: 17.5, rdpPct: 64, ndf: 30, adf: 14, nfc: 38, ca: 0.85, p: 0.52 },

  // Mineral ve Katkı (7)
  { id: 'vitmin', cat: 'mineral', name: 'Vitamin-Mineral Premiksi', isForage: false, step: 0.05, price: 85.0, dm: 98, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 18.0, p: 8.0 },
  { id: 'salt', cat: 'mineral', name: 'Tuz (NaCl)', isForage: false, step: 0.05, price: 8.0, dm: 99, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'soda', cat: 'mineral', name: 'Sodyum Bikarbonat (Soda)', isForage: false, step: 0.05, price: 24.0, dm: 99, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'limestone', cat: 'mineral', name: 'Mermer Tozu (CaCO₃)', isForage: false, step: 0.05, price: 6.5, dm: 99, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 36.0, p: 0 },
  { id: 'dcp', cat: 'mineral', name: 'Dikalsiyum Fosfat (DCP)', isForage: false, step: 0.05, price: 42.0, dm: 98, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 24.0, p: 18.0 },
  { id: 'mgo', cat: 'mineral', name: 'Magnezyum Oksit (MgO)', isForage: false, step: 0.02, price: 55.0, dm: 99, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'yeast_buffer', cat: 'mineral', name: 'Canlı Maya / Tampon Katkısı', isForage: false, step: 0.02, price: 180.0, dm: 95, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },

  // Ek Kaba Yemler (12)
  { id: 'vetch_triticale_sil', cat: 'forage', name: 'Fiğ-Tritikale Karışım Silajı', isForage: true, step: 1, price: 3.7, dm: 34, nel: 1.32, cp: 14.5, rdpPct: 72, ndf: 50, adf: 33, nfc: 24, ca: 0.78, p: 0.28 },
  { id: 'vetch_barley_sil', cat: 'forage', name: 'Fiğ-Arpa Karışım Silajı', isForage: true, step: 1, price: 3.7, dm: 34, nel: 1.35, cp: 14.8, rdpPct: 71, ndf: 49, adf: 32, nfc: 25, ca: 0.80, p: 0.29 },
  { id: 'oat_silage', cat: 'forage', name: 'Yulaf Silajı', isForage: true, step: 1, price: 3.3, dm: 32, nel: 1.24, cp: 9.8, rdpPct: 68, ndf: 58, adf: 36, nfc: 21, ca: 0.36, p: 0.24 },
  { id: 'rye_silage', cat: 'forage', name: 'Çavdar Silajı', isForage: true, step: 1, price: 3.2, dm: 31, nel: 1.26, cp: 11.0, rdpPct: 71, ndf: 56, adf: 35, nfc: 22, ca: 0.35, p: 0.26 },
  { id: 'earlage', cat: 'forage', name: 'Mısır Koçanı Silajı (Earlage)', isForage: true, step: 1, price: 6.8, dm: 60, nel: 1.88, cp: 8.6, rdpPct: 52, ndf: 24, adf: 11, nfc: 60, ca: 0.08, p: 0.27 },
  { id: 'alfalfa_pellet', cat: 'forage', name: 'Yonca Peleti (Kurutulmuş)', isForage: true, step: 0.5, price: 12.8, dm: 91, nel: 1.32, cp: 18.0, rdpPct: 65, ndf: 42, adf: 32, nfc: 27, ca: 1.42, p: 0.26 },
  { id: 'vetch_hay', cat: 'forage', name: 'Fiğ Kuru Otu (Saf)', isForage: true, step: 0.5, price: 10.2, dm: 90, nel: 1.24, cp: 17.2, rdpPct: 70, ndf: 45, adf: 32, nfc: 26, ca: 1.15, p: 0.28 },
  { id: 'lentil_straw', cat: 'forage', name: 'Mercimek Samanı', isForage: true, step: 0.5, price: 5.2, dm: 91, nel: 1.05, cp: 7.5, rdpPct: 60, ndf: 58, adf: 40, nfc: 22, ca: 1.25, p: 0.14 },
  { id: 'chickpea_straw', cat: 'forage', name: 'Nohut Samanı', isForage: true, step: 0.5, price: 4.8, dm: 91, nel: 1.00, cp: 6.2, rdpPct: 58, ndf: 62, adf: 44, nfc: 19, ca: 1.10, p: 0.12 },
  { id: 'rice_straw', cat: 'forage', name: 'Çeltik Samanı', isForage: true, step: 0.5, price: 3.4, dm: 90, nel: 0.80, cp: 3.8, rdpPct: 55, ndf: 72, adf: 48, nfc: 8, ca: 0.30, p: 0.08 },
  { id: 'fresh_ryegrass', cat: 'forage', name: 'Taze Reygras (Yeşil)', isForage: true, step: 1, price: 2.3, dm: 21, nel: 1.50, cp: 17.5, rdpPct: 76, ndf: 42, adf: 25, nfc: 29, ca: 0.58, p: 0.34 },
  { id: 'fodder_beet', cat: 'forage', name: 'Hayvan Pancarı (Yaş)', isForage: true, step: 1, price: 2.2, dm: 16, nel: 1.78, cp: 8.5, rdpPct: 78, ndf: 18, adf: 10, nfc: 64, ca: 0.28, p: 0.18 },

  // Ek Tahıl ve Enerji (9)
  { id: 'hm_corn', cat: 'energy', name: 'Yüksek Nemli Mısır (HMC)', isForage: false, step: 0.5, price: 11.8, dm: 72, nel: 2.12, cp: 9.0, rdpPct: 60, ndf: 9.5, adf: 3.5, nfc: 74, ca: 0.04, p: 0.30 },
  { id: 'barley_flaked', cat: 'energy', name: 'Arpa Flake (Buhar Ezme)', isForage: false, step: 0.5, price: 17.2, dm: 87, nel: 2.02, cp: 12.2, rdpPct: 70, ndf: 19, adf: 6.8, nfc: 63, ca: 0.06, p: 0.38 },
  { id: 'broken_rice', cat: 'energy', name: 'Kırık Pirinç', isForage: false, step: 0.5, price: 14.2, dm: 89, nel: 2.08, cp: 8.2, rdpPct: 52, ndf: 3.0, adf: 1.5, nfc: 84, ca: 0.04, p: 0.18 },
  { id: 'millet', cat: 'energy', name: 'Darı (Millet) Kırma', isForage: false, step: 0.5, price: 12.8, dm: 89, nel: 1.88, cp: 12.0, rdpPct: 52, ndf: 14, adf: 7, nfc: 66, ca: 0.05, p: 0.32 },
  { id: 'pea_grain', cat: 'energy', name: 'Yemlik Bezelye Kırması', isForage: false, step: 0.5, price: 16.5, dm: 89, nel: 1.98, cp: 24.5, rdpPct: 74, ndf: 14, adf: 8, nfc: 55, ca: 0.12, p: 0.44 },
  { id: 'faba_bean', cat: 'energy', name: 'Bakla Kırması', isForage: false, step: 0.5, price: 15.8, dm: 88, nel: 1.94, cp: 28.5, rdpPct: 76, ndf: 16, adf: 10, nfc: 48, ca: 0.16, p: 0.52 },
  { id: 'bakery_waste', cat: 'energy', name: 'Fırın / Kuru Ekmek Yan Ürünü', isForage: false, step: 0.5, price: 10.5, dm: 90, nel: 2.15, cp: 11.5, rdpPct: 72, ndf: 8.0, adf: 3.0, nfc: 66, ca: 0.14, p: 0.28 },
  { id: 'glycerol', cat: 'energy', name: 'Gliserol (Sıvı Enerji)', isForage: false, step: 0.1, price: 24.0, dm: 85, nel: 2.28, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 95, ca: 0, p: 0 },
  { id: 'propylene_glycol', cat: 'energy', name: 'Propilen Glikol', isForage: false, step: 0.05, price: 78.0, dm: 99, nel: 3.20, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },

  // Ek Protein ve Küspeler (11)
  { id: 'soyhulls', cat: 'byproduct', name: 'Soya Kabuğu (Soyhulls)', isForage: false, step: 0.5, price: 12.6, dm: 90, nel: 1.72, cp: 12.5, rdpPct: 60, ndf: 60, adf: 44, nfc: 20, ca: 0.55, p: 0.18 },
  { id: 'bypass_soy', cat: 'protein', name: 'Korunmuş Soya Küspesi (By-pass)', isForage: false, step: 0.25, price: 42.0, dm: 90, nel: 2.08, cp: 50.0, rdpPct: 30, ndf: 15, adf: 8, nfc: 26, ca: 0.34, p: 0.68 },
  { id: 'bypass_canola', cat: 'protein', name: 'Korunmuş Kanola Küspesi', isForage: false, step: 0.25, price: 22.5, dm: 90, nel: 1.76, cp: 39.0, rdpPct: 36, ndf: 28, adf: 19, nfc: 22, ca: 0.72, p: 1.10 },
  { id: 'peanut_meal', cat: 'protein', name: 'Yer Fıstığı Küspesi', isForage: false, step: 0.25, price: 19.5, dm: 91, nel: 1.88, cp: 46.0, rdpPct: 66, ndf: 16, adf: 10, nfc: 26, ca: 0.20, p: 0.62 },
  { id: 'sesame_meal', cat: 'protein', name: 'Susam Küspesi', isForage: false, step: 0.25, price: 18.8, dm: 91, nel: 1.72, cp: 42.0, rdpPct: 64, ndf: 21, adf: 14, nfc: 20, ca: 2.00, p: 1.30 },
  { id: 'safflower_meal', cat: 'protein', name: 'Aspir Küspesi', isForage: false, step: 0.5, price: 10.5, dm: 90, nel: 1.24, cp: 24.0, rdpPct: 68, ndf: 52, adf: 36, nfc: 14, ca: 0.38, p: 0.74 },
  { id: 'hazelnut_meal', cat: 'protein', name: 'Fındık Küspesi', isForage: false, step: 0.5, price: 16.0, dm: 91, nel: 1.74, cp: 38.0, rdpPct: 66, ndf: 26, adf: 18, nfc: 22, ca: 0.36, p: 0.78 },
  { id: 'wheat_ddgs', cat: 'protein', name: 'Buğday DDGS', isForage: false, step: 0.5, price: 15.2, dm: 90, nel: 1.88, cp: 34.0, rdpPct: 56, ndf: 36, adf: 17, nfc: 18, ca: 0.14, p: 0.92 },
  { id: 'urea', cat: 'protein', name: 'Yemlik Üre (NPN %281 HP)', isForage: false, step: 0.02, price: 28.0, dm: 99, nel: 0, cp: 281.0, rdpPct: 100, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'slow_urea', cat: 'protein', name: 'Yavaş Salınımlı Üre (SRU)', isForage: false, step: 0.02, price: 64.0, dm: 98, nel: 0, cp: 250.0, rdpPct: 90, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'blood_meal', cat: 'protein', name: 'Kan Unu (Yüksek RUP)', isForage: false, step: 0.1, price: 52.0, dm: 92, nel: 2.02, cp: 88.0, rdpPct: 18, ndf: 0, adf: 0, nfc: 0, ca: 0.32, p: 0.24 },

  // Ek Yan Ürünler (9)
  { id: 'rice_bran', cat: 'byproduct', name: 'Pirinç Kepeği (Tam Yağlı)', isForage: false, step: 0.5, price: 9.6, dm: 90, nel: 1.86, cp: 13.8, rdpPct: 68, ndf: 26, adf: 12, nfc: 34, ca: 0.08, p: 1.60 },
  { id: 'rice_bran_defat', cat: 'byproduct', name: 'Pirinç Kepeği (Yağı Alınmış)', isForage: false, step: 0.5, price: 8.4, dm: 90, nel: 1.48, cp: 16.0, rdpPct: 70, ndf: 31, adf: 14, nfc: 32, ca: 0.10, p: 1.75 },
  { id: 'corn_bran', cat: 'byproduct', name: 'Mısır Kepeği', isForage: false, step: 0.5, price: 9.2, dm: 89, nel: 1.68, cp: 10.2, rdpPct: 58, ndf: 44, adf: 13, nfc: 36, ca: 0.06, p: 0.42 },
  { id: 'corn_germ_meal', cat: 'byproduct', name: 'Mısır Özü Küspesi', isForage: false, step: 0.5, price: 11.4, dm: 90, nel: 1.78, cp: 21.5, rdpPct: 64, ndf: 38, adf: 11, nfc: 28, ca: 0.07, p: 0.78 },
  { id: 'citrus_pulp_dry', cat: 'byproduct', name: 'Narenciye Posası (Kuru)', isForage: false, step: 0.5, price: 9.5, dm: 90, nel: 1.74, cp: 6.8, rdpPct: 62, ndf: 22, adf: 15, nfc: 60, ca: 1.85, p: 0.12 },
  { id: 'apple_pomace_wet', cat: 'byproduct', name: 'Elma Posası (Yaş)', isForage: false, step: 1, price: 2.1, dm: 22, nel: 1.48, cp: 5.5, rdpPct: 58, ndf: 38, adf: 28, nfc: 48, ca: 0.18, p: 0.10 },
  { id: 'tomato_pomace_dry', cat: 'byproduct', name: 'Domates Posası (Kuru)', isForage: false, step: 0.5, price: 7.2, dm: 91, nel: 1.38, cp: 21.0, rdpPct: 54, ndf: 48, adf: 36, nfc: 12, ca: 0.35, p: 0.50 },
  { id: 'malt_sprouts', cat: 'byproduct', name: 'Malt Çimi', isForage: false, step: 0.5, price: 9.8, dm: 90, nel: 1.60, cp: 26.0, rdpPct: 72, ndf: 42, adf: 18, nfc: 22, ca: 0.22, p: 0.78 },
  { id: 'olive_pomace', cat: 'byproduct', name: 'Zeytin Pirinası (Çekirdeksiz)', isForage: false, step: 0.5, price: 4.5, dm: 88, nel: 0.98, cp: 8.2, rdpPct: 48, ndf: 58, adf: 44, nfc: 16, ca: 0.65, p: 0.14 },

  // Ek Karma Yemler (4)
  { id: 'pellet16', cat: 'compound', name: 'Süt Yemi (16 Protein)', isForage: false, step: 0.5, price: 19.2, dm: 89, nel: 1.62, cp: 18.0, rdpPct: 65, ndf: 32, adf: 14, nfc: 38, ca: 0.88, p: 0.54 },
  { id: 'pellet22', cat: 'compound', name: 'Süt Yemi (22 Protein)', isForage: false, step: 0.5, price: 23.4, dm: 89, nel: 1.84, cp: 24.7, rdpPct: 56, ndf: 23, adf: 10, nfc: 42, ca: 1.05, p: 0.65 },
  { id: 'transition_feed', cat: 'compound', name: 'Geçiş Dönemi (Doğum Öncesi) Yemi', isForage: false, step: 0.5, price: 22.0, dm: 89, nel: 1.68, cp: 17.5, rdpPct: 60, ndf: 30, adf: 14, nfc: 36, ca: 0.55, p: 0.44 },
  { id: 'calf_starter', cat: 'compound', name: 'Buzağı Başlangıç Yemi', isForage: false, step: 0.25, price: 24.5, dm: 89, nel: 1.92, cp: 22.0, rdpPct: 58, ndf: 16, adf: 8, nfc: 48, ca: 0.95, p: 0.60 },

  // Ek Mineral, Tampon ve Katkılar (9)
  { id: 'mcp', cat: 'mineral', name: 'Monokalsiyum Fosfat (MCP)', isForage: false, step: 0.02, price: 54.0, dm: 98, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 16.0, p: 22.7 },
  { id: 'k2co3', cat: 'mineral', name: 'Potasyum Karbonat (DCAD)', isForage: false, step: 0.02, price: 68.0, dm: 99, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'anionic_salt', cat: 'mineral', name: 'Anyonik Tuz (Amonyum Klorür, NPN %163 HP eşd.)', isForage: false, step: 0.02, price: 46.0, dm: 99, nel: 0, cp: 163.0, rdpPct: 100, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'bentonite', cat: 'mineral', name: 'Bentonit / Toksin Bağlayıcı', isForage: false, step: 0.02, price: 18.0, dm: 96, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0.8, p: 0 },
  { id: 'zeolite', cat: 'mineral', name: 'Zeolit (Klinoptilolit)', isForage: false, step: 0.02, price: 14.0, dm: 95, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 1.5, p: 0 },
  { id: 'rp_met', cat: 'mineral', name: 'Rumen Korumalı Metiyonin', isForage: false, step: 0.01, price: 420.0, dm: 98, nel: 0, cp: 55.0, rdpPct: 15, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'rp_lys', cat: 'mineral', name: 'Rumen Korumalı Lizin', isForage: false, step: 0.01, price: 310.0, dm: 98, nel: 0, cp: 60.0, rdpPct: 15, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'choline', cat: 'mineral', name: 'Korumalı Kolin Klorür', isForage: false, step: 0.01, price: 240.0, dm: 97, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 },
  { id: 'niacin', cat: 'mineral', name: 'Niyasin (B3 Vitamini)', isForage: false, step: 0.01, price: 380.0, dm: 98, nel: 0, cp: 0, rdpPct: 0, ndf: 0, adf: 0, nfc: 0, ca: 0, p: 0 }
];

// Standard mineral macromineral/electrolyte profiles (% KM) for DCAD calculation:
// DCAD (mEq/kg KM) = 435*Na + 256*K - 282*Cl - 624*S  (NASEM 2021 / Ender-Goff)
export const ELECT_EXACT = {
  salt: { na: 39.0, k: 0.0, mg: 0.0, cl: 61.0, s: 0.0 },
  soda: { na: 27.4, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  k2co3: { na: 0.0, k: 56.5, mg: 0.0, cl: 0.0, s: 0.0 },
  mgo: { na: 0.0, k: 0.0, mg: 54.0, cl: 0.0, s: 0.0 },
  anionic_salt: { na: 0.0, k: 0.0, mg: 0.0, cl: 66.0, s: 0.0 },
  limestone: { na: 0.06, k: 0.12, mg: 0.6, cl: 0.03, s: 0.04 },
  dcp: { na: 0.05, k: 0.07, mg: 0.6, cl: 0.04, s: 0.05 },
  mcp: { na: 0.06, k: 0.07, mg: 0.6, cl: 0.04, s: 0.05 },
  vitmin: { na: 0.0, k: 0.0, mg: 4.0, cl: 0.0, s: 0.5 },
  corn_silage: { na: 0.02, k: 1.05, mg: 0.16, cl: 0.28, s: 0.12 },
  alfalfa_hay: { na: 0.08, k: 2.35, mg: 0.28, cl: 0.50, s: 0.24 },
  alfalfa_silage: { na: 0.08, k: 2.45, mg: 0.27, cl: 0.52, s: 0.25 },
  wheat_straw: { na: 0.06, k: 1.25, mg: 0.11, cl: 0.32, s: 0.14 },
  barley_straw: { na: 0.12, k: 1.75, mg: 0.14, cl: 0.45, s: 0.16 },
  barley: { na: 0.03, k: 0.55, mg: 0.14, cl: 0.18, s: 0.16 },
  corn: { na: 0.02, k: 0.38, mg: 0.11, cl: 0.06, s: 0.11 },
  wheat_ground: { na: 0.02, k: 0.44, mg: 0.14, cl: 0.10, s: 0.16 },
  soy: { na: 0.03, k: 2.18, mg: 0.30, cl: 0.06, s: 0.40 },
  soy48: { na: 0.03, k: 2.25, mg: 0.31, cl: 0.06, s: 0.42 },
  sunflower: { na: 0.04, k: 1.38, mg: 0.62, cl: 0.16, s: 0.35 },
  beet_pulp: { na: 0.20, k: 0.90, mg: 0.25, cl: 0.15, s: 0.20 },
  molasses: { na: 0.90, k: 3.60, mg: 0.40, cl: 1.80, s: 0.45 },
  urea: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  slow_urea: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  veg_oil: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  bypass_fat: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  glycerol: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  propylene_glycol: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 },
  blood_meal: { na: 0.35, k: 0.12, mg: 0.05, cl: 0.30, s: 0.55 },
  alfalfa_pellet: { na: 0.08, k: 2.35, mg: 0.28, cl: 0.50, s: 0.24 },
  fresh_alfalfa: { na: 0.08, k: 2.45, mg: 0.28, cl: 0.50, s: 0.25 },
  vetch_silage: { na: 0.06, k: 2.30, mg: 0.25, cl: 0.45, s: 0.22 },
  sainfoin_hay: { na: 0.07, k: 2.30, mg: 0.26, cl: 0.45, s: 0.22 },
  earlage: { na: 0.02, k: 0.55, mg: 0.13, cl: 0.12, s: 0.12 },
  corn_ddgs: { na: 0.22, k: 1.05, mg: 0.32, cl: 0.18, s: 0.55 },
  wheat_ddgs: { na: 0.20, k: 1.15, mg: 0.30, cl: 0.20, s: 0.55 },
  corn_gluten_meal: { na: 0.06, k: 0.22, mg: 0.08, cl: 0.08, s: 0.65 },
  canola_meal: { na: 0.05, k: 1.25, mg: 0.55, cl: 0.12, s: 0.60 },
  soyhulls: { na: 0.03, k: 1.20, mg: 0.22, cl: 0.05, s: 0.10 },
  oat_hay: { na: 0.12, k: 1.85, mg: 0.22, cl: 0.55, s: 0.18 },
  barley_silage: { na: 0.06, k: 1.65, mg: 0.17, cl: 0.48, s: 0.16 },
  wheat_silage: { na: 0.05, k: 1.55, mg: 0.16, cl: 0.45, s: 0.15 },
  triticale_silage: { na: 0.05, k: 1.70, mg: 0.17, cl: 0.50, s: 0.16 },
  oat_silage: { na: 0.08, k: 1.85, mg: 0.18, cl: 0.55, s: 0.17 },
  rye_silage: { na: 0.06, k: 1.95, mg: 0.18, cl: 0.52, s: 0.17 },
  meadow_hay: { na: 0.06, k: 1.75, mg: 0.20, cl: 0.48, s: 0.17 },
  ryegrass_hay: { na: 0.14, k: 2.35, mg: 0.22, cl: 0.72, s: 0.22 },
  ryegrass_silage: { na: 0.15, k: 2.50, mg: 0.23, cl: 0.78, s: 0.24 },
  sorghum_silage: { na: 0.04, k: 1.45, mg: 0.22, cl: 0.40, s: 0.14 },
  corn_stover: { na: 0.04, k: 1.15, mg: 0.14, cl: 0.30, s: 0.11 },
  fresh_grass: { na: 0.10, k: 2.60, mg: 0.24, cl: 0.65, s: 0.24 },
  fresh_ryegrass: { na: 0.14, k: 2.75, mg: 0.23, cl: 0.75, s: 0.25 },
  vetch_triticale_sil: { na: 0.06, k: 1.95, mg: 0.22, cl: 0.48, s: 0.20 },
  vetch_barley_sil: { na: 0.06, k: 1.90, mg: 0.21, cl: 0.47, s: 0.19 },
  vetch_hay: { na: 0.06, k: 2.25, mg: 0.26, cl: 0.44, s: 0.22 },
  lentil_straw: { na: 0.05, k: 1.10, mg: 0.15, cl: 0.25, s: 0.14 },
  chickpea_straw: { na: 0.05, k: 1.05, mg: 0.16, cl: 0.24, s: 0.13 },
  rice_straw: { na: 0.18, k: 1.45, mg: 0.14, cl: 0.50, s: 0.12 },
  fodder_beet: { na: 0.45, k: 2.20, mg: 0.18, cl: 0.60, s: 0.18 },
  beet_pulp_dry: { na: 0.20, k: 0.90, mg: 0.25, cl: 0.15, s: 0.20 },
  wheat_bran: { na: 0.05, k: 1.38, mg: 0.62, cl: 0.08, s: 0.23 },
  wheat_midds: { na: 0.04, k: 1.15, mg: 0.48, cl: 0.07, s: 0.20 },
  wheat_bonkalite: { na: 0.03, k: 0.95, mg: 0.40, cl: 0.07, s: 0.19 },
  brewers_wet: { na: 0.04, k: 0.15, mg: 0.20, cl: 0.06, s: 0.36 },
  brewers_dry: { na: 0.05, k: 0.16, mg: 0.21, cl: 0.06, s: 0.38 },
  rice_bran: { na: 0.04, k: 1.65, mg: 0.85, cl: 0.08, s: 0.20 },
  rice_bran_defat: { na: 0.05, k: 1.85, mg: 0.92, cl: 0.09, s: 0.22 },
  corn_bran: { na: 0.03, k: 0.62, mg: 0.22, cl: 0.07, s: 0.15 },
  corn_germ_meal: { na: 0.06, k: 0.90, mg: 0.32, cl: 0.12, s: 0.32 },
  citrus_pulp_dry: { na: 0.09, k: 0.85, mg: 0.17, cl: 0.06, s: 0.10 },
  malt_sprouts: { na: 0.08, k: 1.10, mg: 0.22, cl: 0.18, s: 0.28 },
  grape_pomace: { na: 0.05, k: 1.35, mg: 0.16, cl: 0.10, s: 0.16 },
  apple_pomace_wet: { na: 0.04, k: 0.65, mg: 0.08, cl: 0.05, s: 0.08 },
  tomato_pomace_dry: { na: 0.08, k: 1.15, mg: 0.20, cl: 0.12, s: 0.24 },
  olive_pomace: { na: 0.06, k: 1.25, mg: 0.15, cl: 0.15, s: 0.12 }
};
export const ELECT_CAT = {
  forage: { na: 0.05, k: 1.65, mg: 0.20, cl: 0.38, s: 0.18 },
  energy: { na: 0.03, k: 0.45, mg: 0.13, cl: 0.10, s: 0.13 },
  protein: { na: 0.04, k: 1.45, mg: 0.35, cl: 0.12, s: 0.35 },
  byproduct: { na: 0.12, k: 1.15, mg: 0.26, cl: 0.22, s: 0.22 },
  compound: { na: 0.25, k: 1.05, mg: 0.24, cl: 0.35, s: 0.20 },
  mineral: { na: 0.0, k: 0.0, mg: 0.0, cl: 0.0, s: 0.0 }
};

export const EE_EXACT = {
  veg_oil: 99.0, bypass_fat: 84.0, fullfat_soy: 19.0, cottonseed_whole: 19.0, csm28: 5.5, csm36: 3.0, flax_meal: 8.5,
  corn_ddgs: 10.5, wheat_ddgs: 4.5, corn: 3.9, earlage: 3.6, corn_silage: 3.1,
  barley: 2.1, wheat_ground: 2.0, oats: 4.8, soy: 1.8, soy48: 1.5, canola_meal: 3.5,
  sunflower: 2.5, soyhulls: 2.2, beet_pulp: 0.9, molasses: 0.5, blood_meal: 1.5,
  urea: 0.0, slow_urea: 0.0, glycerol: 0.0, propylene_glycol: 0.0,
  alfalfa_hay: 2.1, alfalfa_silage: 2.6, alfalfa_pellet: 2.5, fresh_alfalfa: 2.8,
  wheat_straw: 1.4, barley_straw: 1.5, oat_hay: 2.4, vetch_silage: 2.7, vetch_hay: 2.2,
  barley_silage: 2.8, wheat_silage: 2.6, triticale_silage: 2.7, oat_silage: 2.9, rye_silage: 2.8,
  meadow_hay: 2.2, ryegrass_hay: 2.6, ryegrass_silage: 3.1, sainfoin_hay: 2.3,
  sorghum_silage: 2.7, corn_stover: 1.3, fresh_grass: 3.2, fresh_ryegrass: 3.4,
  vetch_triticale_sil: 2.7, vetch_barley_sil: 2.7, lentil_straw: 1.5, chickpea_straw: 1.6,
  rice_straw: 1.4, fodder_beet: 0.5, beet_pulp_dry: 0.9,
  wheat_bran: 3.9, wheat_midds: 4.2, wheat_bonkalite: 3.8,
  brewers_wet: 6.5, brewers_dry: 6.8, rice_bran: 13.5, rice_bran_defat: 1.5,
  corn_bran: 4.2, corn_germ_meal: 2.5, citrus_pulp_dry: 2.5, malt_sprouts: 2.0,
  grape_pomace: 5.5, apple_pomace_wet: 3.8, tomato_pomace_dry: 11.0, olive_pomace: 8.5,
  salt: 0.0, soda: 0.0, k2co3: 0.0, mgo: 0.0, anionic_salt: 0.0, limestone: 0.0, dcp: 0.0, mcp: 0.0, vitmin: 0.0
};
export const EE_CAT = { forage: 2.4, energy: 3.5, protein: 2.8, byproduct: 3.8, compound: 4.0, mineral: 0.0 };

export const CARB_EXACT = {
  corn: { ndfd: 48, stFrac: 0.90, rdSt: 0.65 },
  barley: { ndfd: 50, stFrac: 0.88, rdSt: 0.82 },
  wheat_ground: { ndfd: 50, stFrac: 0.90, rdSt: 0.86 },
  oats: { ndfd: 46, stFrac: 0.85, rdSt: 0.85 },
  earlage: { ndfd: 52, stFrac: 0.86, rdSt: 0.72 },
  corn_silage: { ndfd: 52, stFrac: 0.82, rdSt: 0.72 },
  alfalfa_hay: { ndfd: 45, stFrac: 0.15, rdSt: 0.80 },
  alfalfa_silage: { ndfd: 47, stFrac: 0.12, rdSt: 0.82 },
  wheat_straw: { ndfd: 38, stFrac: 0.10, rdSt: 0.60 },
  barley_straw: { ndfd: 40, stFrac: 0.10, rdSt: 0.60 },
  soyhulls: { ndfd: 72, stFrac: 0.25, rdSt: 0.70 },
  beet_pulp: { ndfd: 70, stFrac: 0.20, rdSt: 0.75 },
  corn_ddgs: { ndfd: 58, stFrac: 0.35, rdSt: 0.68 },
  wheat_ddgs: { ndfd: 56, stFrac: 0.35, rdSt: 0.72 },
  molasses: { ndfd: 0, stFrac: 0.05, rdSt: 0.90 },
  soy: { ndfd: 60, stFrac: 0.25, rdSt: 0.75 },
  soy48: { ndfd: 60, stFrac: 0.25, rdSt: 0.75 },
  cottonseed_whole: { ndfd: 42, stFrac: 0.15, rdSt: 0.70 },
  glycerol: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  propylene_glycol: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  veg_oil: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  bypass_fat: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  urea: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  slow_urea: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  blood_meal: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 },
  oat_hay: { ndfd: 48, stFrac: 0.18, rdSt: 0.78 },
  vetch_silage: { ndfd: 48, stFrac: 0.15, rdSt: 0.80 },
  vetch_hay: { ndfd: 46, stFrac: 0.15, rdSt: 0.78 },
  sainfoin_hay: { ndfd: 46, stFrac: 0.15, rdSt: 0.78 },
  alfalfa_pellet: { ndfd: 45, stFrac: 0.15, rdSt: 0.80 },
  fresh_alfalfa: { ndfd: 50, stFrac: 0.15, rdSt: 0.82 },
  barley_silage: { ndfd: 50, stFrac: 0.65, rdSt: 0.82 },
  wheat_silage: { ndfd: 49, stFrac: 0.65, rdSt: 0.84 },
  triticale_silage: { ndfd: 50, stFrac: 0.60, rdSt: 0.82 },
  oat_silage: { ndfd: 50, stFrac: 0.55, rdSt: 0.82 },
  rye_silage: { ndfd: 52, stFrac: 0.50, rdSt: 0.82 },
  meadow_hay: { ndfd: 46, stFrac: 0.12, rdSt: 0.75 },
  ryegrass_hay: { ndfd: 52, stFrac: 0.15, rdSt: 0.78 },
  ryegrass_silage: { ndfd: 56, stFrac: 0.12, rdSt: 0.80 },
  sorghum_silage: { ndfd: 48, stFrac: 0.55, rdSt: 0.68 },
  corn_stover: { ndfd: 40, stFrac: 0.10, rdSt: 0.60 },
  fresh_grass: { ndfd: 58, stFrac: 0.18, rdSt: 0.82 },
  fresh_ryegrass: { ndfd: 60, stFrac: 0.20, rdSt: 0.84 },
  vetch_triticale_sil: { ndfd: 50, stFrac: 0.42, rdSt: 0.80 },
  vetch_barley_sil: { ndfd: 50, stFrac: 0.42, rdSt: 0.80 },
  lentil_straw: { ndfd: 38, stFrac: 0.10, rdSt: 0.60 },
  chickpea_straw: { ndfd: 38, stFrac: 0.10, rdSt: 0.60 },
  rice_straw: { ndfd: 35, stFrac: 0.08, rdSt: 0.55 },
  fodder_beet: { ndfd: 70, stFrac: 0.10, rdSt: 0.90 },
  beet_pulp_dry: { ndfd: 70, stFrac: 0.20, rdSt: 0.75 },
  wheat_bran: { ndfd: 52, stFrac: 0.68, rdSt: 0.82 },
  wheat_midds: { ndfd: 54, stFrac: 0.72, rdSt: 0.84 },
  wheat_bonkalite: { ndfd: 55, stFrac: 0.75, rdSt: 0.85 },
  brewers_wet: { ndfd: 52, stFrac: 0.35, rdSt: 0.72 },
  brewers_dry: { ndfd: 52, stFrac: 0.35, rdSt: 0.72 },
  rice_bran: { ndfd: 48, stFrac: 0.60, rdSt: 0.78 },
  rice_bran_defat: { ndfd: 48, stFrac: 0.60, rdSt: 0.78 },
  corn_bran: { ndfd: 60, stFrac: 0.55, rdSt: 0.72 },
  corn_germ_meal: { ndfd: 58, stFrac: 0.45, rdSt: 0.72 },
  citrus_pulp_dry: { ndfd: 72, stFrac: 0.15, rdSt: 0.82 },
  malt_sprouts: { ndfd: 55, stFrac: 0.40, rdSt: 0.78 },
  grape_pomace: { ndfd: 32, stFrac: 0.15, rdSt: 0.65 },
  apple_pomace_wet: { ndfd: 58, stFrac: 0.15, rdSt: 0.80 },
  tomato_pomace_dry: { ndfd: 40, stFrac: 0.15, rdSt: 0.70 },
  olive_pomace: { ndfd: 28, stFrac: 0.10, rdSt: 0.60 }
};
export const CARB_CAT = {
  forage: { ndfd: 46, stFrac: 0.20, rdSt: 0.75 },
  energy: { ndfd: 48, stFrac: 0.85, rdSt: 0.72 },
  protein: { ndfd: 56, stFrac: 0.25, rdSt: 0.72 },
  byproduct: { ndfd: 60, stFrac: 0.35, rdSt: 0.70 },
  compound: { ndfd: 54, stFrac: 0.70, rdSt: 0.74 },
  mineral: { ndfd: 0, stFrac: 0.0, rdSt: 0.0 }
};

for (const f of FEEDS_BASE) {
  const e = ELECT_EXACT[f.id] || ELECT_CAT[f.cat] || ELECT_CAT.byproduct;
  f.na = e.na; f.k = e.k; f.mg = e.mg; f.cl = e.cl; f.s = e.s;
  f.ee = Object.prototype.hasOwnProperty.call(EE_EXACT, f.id) ? EE_EXACT[f.id] : (EE_CAT[f.cat] ?? 2.5);
  const cb = CARB_EXACT[f.id] || CARB_CAT[f.cat] || CARB_CAT.byproduct;
  f.ndfd = cb.ndfd; f.stFrac = cb.stFrac; f.rdSt = cb.rdSt;
}

export const PRESETS = {
  mid20: {
    animal: { breed: 'holstein', type: 'lactating', parity: 2, bw: 650, bcs: 3.0, milk: 20, milkPrice: 19, fat: 3.5, prot: 3.2, lac: 4.8, dim: 183, preg: 100, temp: 20, stress: 'none', adg: 680, age: 54, firstCalvingAge: 24, calvingInterval: 12, lactNo: 3, matureBw: 650, autoMatureBw: false, bda: 43, autoBda: false, useTargetAdg: false, coatCond: 'clean', hairLen: 1, prevTemp: 20, windSpeed: 1, nightCooling: false, grazing: false, terrain: 'flat', grazeDist: 1, grazeTrips: 1, headCount: 1, leadFactor: 0 },
    items: [
      { feedId: 'corn_silage', kg: 20 },
      { feedId: 'alfalfa_hay', kg: 4.5 },
      { feedId: 'wheat_straw', kg: 1.5 },
      { feedId: 'barley', kg: 3.0 },
      { feedId: 'soy', kg: 1.0 },
      { feedId: 'pellet19', kg: 3.5 },
      { feedId: 'vitmin', kg: 0.1 },
      { feedId: 'salt', kg: 0.05 }
    ]
  },
  high30: {
    animal: { breed: 'holstein', type: 'lactating', parity: 2, bw: 650, bcs: 2.75, milk: 30, milkPrice: 19, fat: 3.6, prot: 3.2, lac: 4.8, dim: 90, preg: 30, temp: 20, stress: 'none', adg: 680, age: 54, firstCalvingAge: 24, calvingInterval: 12, lactNo: 3, matureBw: 650, autoMatureBw: false, bda: 43, autoBda: false, useTargetAdg: false, coatCond: 'clean', hairLen: 1, prevTemp: 20, windSpeed: 1, nightCooling: false, grazing: false, terrain: 'flat', grazeDist: 1, grazeTrips: 1, headCount: 1, leadFactor: 0 },
    items: [
      { feedId: 'corn_silage', kg: 22 },
      { feedId: 'alfalfa_hay', kg: 5.0 },
      { feedId: 'wheat_straw', kg: 1.0 },
      { feedId: 'corn', kg: 3.5 },
      { feedId: 'barley', kg: 2.0 },
      { feedId: 'soy', kg: 2.0 },
      { feedId: 'pellet21', kg: 4.5 },
      { feedId: 'vitmin', kg: 0.15 },
      { feedId: 'salt', kg: 0.05 }
    ]
  },
  dry: {
    animal: { breed: 'holstein', type: 'dry', parity: 2, bw: 650, bcs: 3.5, milk: 0, milkPrice: 19, fat: 3.6, prot: 3.2, lac: 4.8, dim: 0, preg: 245, temp: 20, stress: 'none', adg: 0, age: 54, firstCalvingAge: 24, calvingInterval: 12, lactNo: 3, matureBw: 650, autoMatureBw: false, bda: 43, autoBda: false, useTargetAdg: false, coatCond: 'clean', hairLen: 1, prevTemp: 20, windSpeed: 1, nightCooling: false, grazing: false, terrain: 'flat', grazeDist: 1, grazeTrips: 1, headCount: 1, leadFactor: 0 },
    items: [
      { feedId: 'corn_silage', kg: 12 },
      { feedId: 'oat_hay', kg: 5.0 },
      { feedId: 'wheat_straw', kg: 3.5 },
      { feedId: 'sunflower', kg: 1.5 },
      { feedId: 'barley', kg: 1.0 },
      { feedId: 'vitmin', kg: 0.1 },
      { feedId: 'salt', kg: 0.05 }
    ]
  }
};

export const MARKET_PRICES_DEC2026 = {
  updatedAt: '2026-12-18',
  source: 'Aralık 2026 Türkiye Piyasa Referansı (KTB / USK / TZOB / Hayvancı)',
  prices: {
    corn_silage: 4.53,
    alfalfa_hay: 13.75,
    wheat_straw: 4.00,
    barley: 15.86,
    barley_ground: 15.80,
    corn: 13.98,
    wheat_ground: 17.10,
    soy: 35.00,
    sunflower: 20.50,
    pellet19: 21.78
  }
};

export const STORE_KEY = 'kolay_rasyon_v1';
export const deepClone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
export const BASE_FEED_IDS = new Set(FEEDS_BASE.map(f => f.id));
export const BASE_FEED_MAP = new Map(FEEDS_BASE.map(f => [f.id, f]));
export const LAB_KEYS = ['ee', 'ndfd', 'na', 'k', 'cl', 's'];
export const LAB_LIMITS = {
  ee: { label: 'EE / Ham Yağ (% KM)', min: 0, max: 100, dec: 1 },
  ndfd: { label: 'NDFD (% NDF)', min: 0, max: 100, dec: 1 },
  na: { label: 'Na (% KM)', min: 0, max: 50, dec: 2 },
  k: { label: 'K (% KM)', min: 0, max: 60, dec: 2 },
  cl: { label: 'Cl (% KM)', min: 0, max: 70, dec: 2 },
  s: { label: 'S (% KM)', min: 0, max: 30, dec: 2 }
};

export const makeId = () => 'it_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const csvSafeText = (s) => {
  const str = String(s ?? '');
  return /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
};
export const xmlEsc = (s) => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch]));

export const sanitizeLabMap = (raw) => {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [fid, val] of Object.entries(raw)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const clean = {};
      for (const k of LAB_KEYS) {
        if (val[k] === true) clean[k] = true;
      }
      if (Object.keys(clean).length > 0) out[fid] = clean;
    }
  }
  return out;
};

const sanitizeScenarios = (raw, knownIds) => {
  const out = { A: null, B: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const slot of ['A', 'B']) {
    const sc = raw[slot];
    if (!sc || typeof sc !== 'object' || Array.isArray(sc)) continue;
    if (!sc.animal || typeof sc.animal !== 'object' || !Array.isArray(sc.items)) continue;
    const cleanItems = sc.items.filter(it => it && typeof it === 'object' && typeof it.feedId === 'string' && (!knownIds || knownIds.has(it.feedId)));
    out[slot] = {
      label: typeof sc.label === 'string' ? sc.label : `Senaryo ${slot}`,
      savedAt: typeof sc.savedAt === 'string' ? sc.savedAt : '',
      animal: { ...PRESETS.mid20.animal, ...sc.animal },
      items: cleanItems.map(it => ({ ...it }))
    };
  }
  return out;
};

export const state = {
  activeTab: 'animal',
  feeds: deepClone(FEEDS_BASE),
  animal: { ...PRESETS.mid20.animal },
  items: PRESETS.mid20.items.map((x, i) => ({ id: 'it_init_' + i, ...x })),
  userPriceOverrides: {},
  userLabOverrides: {},
  retailMarginPct: 0,
  priceSourceMap: {},
  usdTry: null,
  priceUpdatedLabel: '',
  scenarios: { A: null, B: null },
  tmr: { feedingsPerDay: 2, targetDmPct: 50, fixedBatchKg: 0 }
};

export const undoStack = [];
export function pushUndo(snapshot) {
  undoStack.push(snapshot);
  if (undoStack.length > 10) undoStack.shift();
}
export function popUndo() {
  return undoStack.pop();
}

export const getFeed = (id) => state.feeds.find(f => f.id === id) || state.feeds[0];

export function getDefaultLabValues(feed) {
  if (!feed) return { vals: { ee: 0, ndfd: 0, na: 0, k: 0, cl: 0, s: 0 }, src: { ee: 'cat', ndfd: 'cat', elect: 'cat' } };
  const base = BASE_FEED_MAP.get(feed.id);
  if (base) {
    return {
      vals: { ee: base.ee, ndfd: base.ndfd, na: base.na, k: base.k, cl: base.cl, s: base.s },
      src: {
        ee: Object.prototype.hasOwnProperty.call(EE_EXACT, base.id) ? 'exact' : 'cat',
        ndfd: Object.prototype.hasOwnProperty.call(CARB_EXACT, base.id) ? 'exact' : 'cat',
        elect: Object.prototype.hasOwnProperty.call(ELECT_EXACT, base.id) ? 'exact' : 'cat'
      }
    };
  }
  const cat = feed.cat || (feed.isForage ? 'forage' : 'byproduct');
  const e = ELECT_CAT[cat] || ELECT_CAT.byproduct;
  const cb = CARB_CAT[cat] || CARB_CAT.byproduct;
  const ee = EE_CAT[cat] ?? 2.5;
  return {
    vals: { ee, ndfd: cb.ndfd, na: e.na, k: e.k, cl: e.cl, s: e.s },
    src: { ee: 'cat', ndfd: 'cat', elect: 'cat' }
  };
}

export function isLabEdited(feedId) {
  const m = state.userLabOverrides && state.userLabOverrides[feedId];
  return Boolean(m && Object.keys(m).length > 0);
}

export function countLabOverrides() {
  if (!state.userLabOverrides) return 0;
  return Object.keys(state.userLabOverrides).filter(id => isLabEdited(id)).length;
}

export function getHerdCostSummary(req, sup) {
  const headCount = Math.max(1, Math.round(Number(req?.headCount ?? state.animal.headCount) || 1));
  const dailyHeadCost = Number(sup?.cost) || 0;
  const dailyGroupCost = dailyHeadCost * headCount;
  const monthlyGroupCost = dailyGroupCost * 30;
  const dailyGroupAsFed = (Number(sup?.asFed) || 0) * headCount;
  const monthlyGroupTon = (dailyGroupAsFed * 30) / 1000;
  return { headCount, dailyHeadCost, dailyGroupCost, monthlyGroupCost, dailyGroupAsFed, monthlyGroupTon };
}

let _saveWarned = false;
let _onQuotaWarning = null;
export function setSaveWarningHandler(fn) {
  _onQuotaWarning = typeof fn === 'function' ? fn : null;
}

export function save() {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    _saveWarned = false;
    return true;
  } catch (e) {
    if (!_saveWarned) {
      _saveWarned = true;
      if (_onQuotaWarning) _onQuotaWarning(e);
    }
    return false;
  }
}

export function load() {
  const summary = { loaded: false, droppedCount: 0, priceUpdatedLabel: '' };
  try {
    if (typeof localStorage === 'undefined') return summary;
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return summary;
    const p = JSON.parse(raw);
    if (p && Array.isArray(p.feeds) && p.animal && Array.isArray(p.items)) {
      const byId = new Map(p.feeds.map(f => [f.id, f]));
      const merged = FEEDS_BASE.map(base => {
        const saved = byId.get(base.id);
        return saved ? { ...base, ...saved, cat: CATEGORIES.some(c => c.id === (saved.cat || base.cat)) ? (saved.cat || base.cat) : base.cat } : deepClone(base);
      });
      const baseIds = new Set(FEEDS_BASE.map(f => f.id));
      for (const f of p.feeds) {
        if (!baseIds.has(f.id)) merged.push({ ...f, cat: f.cat || (f.isForage ? 'forage' : 'byproduct') });
      }
      const knownIds = new Set(merged.map(f => f.id));
      const validItems = p.items.filter(it => it && typeof it === 'object' && typeof it.feedId === 'string' && knownIds.has(it.feedId));
      const droppedCount = p.items.length - validItems.length;
      Object.assign(state, {
        activeTab: ['animal', 'ration', 'summary', 'library', 'presets', 'help'].includes(p.activeTab) ? p.activeTab : 'animal',
        animal: { ...PRESETS.mid20.animal, ...p.animal },
        feeds: merged,
        items: validItems,
        userPriceOverrides: (p.userPriceOverrides && typeof p.userPriceOverrides === 'object' && !Array.isArray(p.userPriceOverrides)) ? p.userPriceOverrides : {},
        userLabOverrides: sanitizeLabMap(p.userLabOverrides),
        retailMarginPct: [0, 5, 10].includes(Number(p.retailMarginPct)) ? Number(p.retailMarginPct) : 0,
        priceSourceMap: (p.priceSourceMap && typeof p.priceSourceMap === 'object' && !Array.isArray(p.priceSourceMap)) ? p.priceSourceMap : {},
        usdTry: (typeof p.usdTry === 'number' && Number.isFinite(p.usdTry) && p.usdTry > 0) ? p.usdTry : null,
        priceUpdatedLabel: typeof p.priceUpdatedLabel === 'string' ? p.priceUpdatedLabel : '',
        scenarios: sanitizeScenarios(p.scenarios, knownIds),
        tmr: {
          feedingsPerDay: (p.tmr && Number.isFinite(Number(p.tmr.feedingsPerDay))) ? Math.min(6, Math.max(1, Math.round(Number(p.tmr.feedingsPerDay)))) : 2,
          targetDmPct: (p.tmr && Number.isFinite(Number(p.tmr.targetDmPct))) ? Math.min(70, Math.max(0, Number(p.tmr.targetDmPct))) : 50,
          fixedBatchKg: (p.tmr && Number.isFinite(Number(p.tmr.fixedBatchKg))) ? Math.max(0, Number(p.tmr.fixedBatchKg)) : 0
        }
      });
      summary.loaded = true;
      summary.droppedCount = droppedCount;
      summary.priceUpdatedLabel = state.priceUpdatedLabel;
    } else {
      try { localStorage.removeItem(STORE_KEY); } catch (_) {}
    }
  } catch (e) {
    try { localStorage.removeItem(STORE_KEY); } catch (_) {}
  }
  return summary;
}

export function saveScenario(slot, label = '') {
  if (slot !== 'A' && slot !== 'B') return null;
  if (!state.scenarios || typeof state.scenarios !== 'object') state.scenarios = { A: null, B: null };
  const snap = {
    label: label || `Senaryo ${slot}`,
    savedAt: new Date().toISOString(),
    animal: deepClone(state.animal),
    items: deepClone(state.items)
  };
  state.scenarios[slot] = snap;
  save();
  return snap;
}

export function clearScenario(slot) {
  if (slot !== 'A' && slot !== 'B') return;
  if (!state.scenarios || typeof state.scenarios !== 'object') state.scenarios = { A: null, B: null };
  state.scenarios[slot] = null;
  save();
}

export function compareScenarios() {
  if (!state.scenarios || !state.scenarios.A || !state.scenarios.B) return null;
  const scA = state.scenarios.A;
  const scB = state.scenarios.B;
  const resA = calculateRation(scA.animal, scA.items, state.feeds);
  const resB = calculateRation(scB.animal, scB.items, state.feeds);
  const headA = Math.max(1, Math.round(Number(scA.animal.headCount) || 1));
  const headB = Math.max(1, Math.round(Number(scB.animal.headCount) || 1));
  const groupDailyA = resA.sup.cost * headA;
  const groupDailyB = resB.sup.cost * headB;
  return {
    a: { label: scA.label, savedAt: scA.savedAt, headCount: headA, ...resA, groupDailyCost: groupDailyA, groupMonthlyCost: groupDailyA * 30 },
    b: { label: scB.label, savedAt: scB.savedAt, headCount: headB, ...resB, groupDailyCost: groupDailyB, groupMonthlyCost: groupDailyB * 30 },
    diff: {
      dm: resB.sup.dm - resA.sup.dm,
      nel: resB.sup.nel - resA.sup.nel,
      mp: resB.sup.mp - resA.sup.mp,
      dcad: resB.sup.dcad - resA.sup.dcad,
      eePct: resB.sup.eePct - resA.sup.eePct,
      milkFromNel: resB.sup.milkFromNel - resA.sup.milkFromNel,
      milkFromMp: resB.sup.milkFromMp - resA.sup.milkFromMp,
      cost: resB.sup.cost - resA.sup.cost,
      groupDailyCost: groupDailyB - groupDailyA,
      groupMonthlyCost: (groupDailyB - groupDailyA) * 30,
      iofcHead: (resB.sup.econ?.iofcHead || 0) - (resA.sup.econ?.iofcHead || 0),
      iofcGroupMonth: (resB.sup.econ?.iofcGroupMonth || 0) - (resA.sup.econ?.iofcGroupMonth || 0),
      costPerMilk: (resB.sup.econ?.costPerMilk || 0) - (resA.sup.econ?.costPerMilk || 0)
    }
  };
}

export function applyRetailMargin(pct) {
  const m = [0, 5, 10].includes(Number(pct)) ? Number(pct) : 0;
  state.retailMarginPct = m;
  for (const f of state.feeds) {
    if (state.userPriceOverrides && state.userPriceOverrides[f.id]) continue;
    const base = Number.isFinite(Number(f.basePrice)) ? Number(f.basePrice) : (Number(f.price) || 0);
    f.basePrice = base;
    f.price = Number((base * (1 + m / 100)).toFixed(2));
  }
  return m;
}

export function applyPriceMap(priceObj, labelText, respectOverrides = false, markOverrides = false) {
  if (!priceObj || typeof priceObj !== 'object') return 0;
  const map = priceObj.prices || priceObj;
  let count = 0;
  if (!state.userPriceOverrides) state.userPriceOverrides = {};
  const margin = [0, 5, 10].includes(Number(state.retailMarginPct)) ? Number(state.retailMarginPct) : 0;

  if (typeof priceObj.usdTry === 'number' && Number.isFinite(priceObj.usdTry) && priceObj.usdTry >= 5 && priceObj.usdTry <= 500) {
    state.usdTry = priceObj.usdTry;
  }
  if (priceObj.priceSourceTier && typeof priceObj.priceSourceTier === 'object' && !Array.isArray(priceObj.priceSourceTier)) {
    const nextMap = {};
    for (const tierKey of ['direct', 'indexed', 'fx']) {
      const arr = priceObj.priceSourceTier[tierKey];
      if (Array.isArray(arr)) {
        for (const fid of arr) {
          if (typeof fid === 'string') nextMap[fid] = tierKey;
        }
      }
    }
    if (Object.keys(nextMap).length > 0) state.priceSourceMap = nextMap;
  }

  for (const f of state.feeds) {
    if (respectOverrides && state.userPriceOverrides[f.id]) continue;
    if (Object.prototype.hasOwnProperty.call(map, f.id)) {
      const rawVal = map[f.id];
      if (rawVal === null || rawVal === '' || typeof rawVal === 'boolean') continue;
      const val = Number(rawVal);
      if (Number.isFinite(val) && val >= 0) {
        f.basePrice = val;
        f.price = Number((val * (1 + margin / 100)).toFixed(2));
        if (markOverrides) state.userPriceOverrides[f.id] = true;
        count++;
      }
    }
  }
  if (count > 0) {
    state.priceUpdatedLabel = labelText || (priceObj.updatedAt ? `Güncelleme: ${priceObj.updatedAt}` : 'Fiyatlar güncellendi');
  }
  return count;
}

export async function tryAutoFetchPrices(url, options = {}) {
  const {
    silent = false,
    clearOverrides = false,
    protocol = (typeof window !== 'undefined' && window.location ? window.location.protocol : '')
  } = options;
  if (protocol === 'file:') {
    return { ok: false, skippedFileProtocol: true, count: 0, label: '' };
  }
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (clearOverrides && data && typeof data === 'object' && state.userPriceOverrides) {
      const map = data.prices || data;
      Object.keys(map).forEach(id => delete state.userPriceOverrides[id]);
    }
    const label = (data && data.updatedAt)
      ? (data.source ? `${data.source} (${data.updatedAt})` : `Otomatik çekildi: ${data.updatedAt}`)
      : 'JSON bağlantısından güncellendi';
    const n = applyPriceMap(data, label, silent, !silent && !clearOverrides);
    return { ok: true, skippedFileProtocol: false, count: n, label };
  } catch (err) {
    return { ok: false, skippedFileProtocol: false, count: 0, error: err };
  }
}

export { BREEDS, numOr };
