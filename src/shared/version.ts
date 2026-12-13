export const GAME_VERSION = 'v0.1.0';

export type MpDeathSource =
  | 'busted'
  | 'out_of_bounds'
  | 'cop'
  | 'ram'
  | 'spikes'
  | 'barrel'
  | 'jammer'
  | 'boom'
  | 'guardian'
  | 'thingyan_splash'
  | 'oil_slick'
  | 'crash';

export const MP_DEATH_SOURCES: readonly MpDeathSource[] = [
  'busted',
  'out_of_bounds',
  'cop',
  'ram',
  'spikes',
  'barrel',
  'jammer',
  'boom',
  'guardian',
  'thingyan_splash',
  'oil_slick',
  'crash',
] as const;

export type SoloDeathSource = 'busted' | 'out_of_bounds' | 'cop' | 'crash';

export const SOLO_DEATH_SOURCES: readonly SoloDeathSource[] = [
  'busted',
  'out_of_bounds',
  'cop',
  'crash',
] as const;

export interface PatchNoteSection {
  title: string;
  items: string[];
}

export interface PatchRelease {
  version: string;
  date: string;
  headline: string;
  sections: PatchNoteSection[];
}

export const PATCH_NOTES: readonly PatchRelease[] = [
  {
    version: GAME_VERSION,
    date: '2026-12-13',
    headline: 'Balance Overhaul, Ability Reworks & New Expansion Roster',
    sections: [
      {
        title: 'New Abilities & Road Items',
        items: [
          'Added 3 Active skills: Thingyan Splash (cone water knockback & cop blind), Police Disguise (MP-only 5s cruiser stealth), and Tar-Bomb (map-targeted AoE tar drop).',
          'Added 3 Passive skills: Street Smart (dual passengers in Solo, fast wide pickup in MP), Adrenaline (low-HP speed tiers up to +50%), and Scavenger (random empty-slot item on crate smash + stronger item hits).',
          'Added 2 Road Items: Oil Slick (1s spinout puddle) and Toll Pass (auto-opens toll gates for 10s / 15s for Scavenger).',
        ],
      },
      {
        title: 'Ability Reworks & Balance',
        items: [
          'Accelerate now locks drifting for pure high-grip cornering, improved gas recovery, and clean-run combo score callouts.',
          'The Brute moved to Active (1.45× rig size, heavy PvP ramming, 70% damage reduction, knockback resistance) and The Guardian gained an Active shield detonation above 10 shield.',
          'Time Trace (15s CD) now restores max(currentHp, pastHp), Tar Spill slows the caster while active, and Apex Drifter triggers on Super Slide (5s), Monster Drift (14s), and God-Like (20s) without Tier-2 immunity.',
        ],
      },
      {
        title: 'Combat Fairness, MP Rules & Solo Modes',
        items: [
          'Tea now heals up to 50 HP over 5s (cancelled by combat hits, safe on light wall scrapes) and Repair Garages run on a 60s cooldown.',
          'Road items hold 1 charge with a 1s telegraphed drop windup, no auto-overwrite while full, and a shared world crate cap.',
          'Passenger pickups channel for 2s (contested in MP), MP deaths drop carried passengers on the road and deduct 1 fare every 3 deaths, and Solo offers Easy (3 lives), Normal (2 lives), and Hard (1 life).',
        ],
      },
    ],
  },
];
