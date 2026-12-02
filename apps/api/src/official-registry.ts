export const PERSONAL_OFFICIAL_IDS: readonly string[] = Object.freeze([
  'official-claudette', 'official-whitedragon', 'official-whale', 'official-hakimi', 'official-deskcats',
])

/** Server-owned website IDs, mirrored from apps/web/data/official.json.
 * These are website IDs, never replacements for IDs inside immutable ZIP files.
 */
export const OFFICIAL_WORK_IDS: readonly string[] = Object.freeze([
  'official-vermilion',
  'official-skyport',
  'official-astral', 'official-sakura', 'official-tactical', 'official-celadon',
  'official-neonstreet', 'official-rooftop', 'official-flowerfield',
  'official-dawn', 'official-harbor', 'official-ink', 'official-moss',
  'official-aurora', 'official-stardust', 'official-sunset',
  'official-press', 'official-slate',
  'official-midnight', 'official-mocha', 'official-gruv', 'official-nordic', 'official-obsidian',
  'official-rainydesk', 'official-meadow', 'official-orbit', 'official-bamboo',
  'official-forge', 'official-kyotorain', 'official-alpinelodge',
  ...PERSONAL_OFFICIAL_IDS,
])
