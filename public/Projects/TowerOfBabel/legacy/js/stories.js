/**
 * stories.js — Bookwriting Story-Crafting System with Tag-Based Tower Compatibility
 *
 * Each Story Fragment specifies which tower categories/IDs it can be inscribed into:
 * - 'bookmark' (Bookmark Tower only)
 * - 'projectile' (Bookmark Tower, Inkwell Siphon, Glue Vat)
 * - 'impact' (Bookmark Tower, Oak Bookshelf, Bookbinder Press, Inkwell Siphon, Glue Vat)
 * - 'all' (Every combat tower)
 */

export const MAX_STORY_BAG = 16;

const STORY_ARCHETYPES = [
    {
        id: 'swelling_ember',
        titles: ['The Ember That Swelled', 'Cinder of the Margin', 'Blaze of Unread Chapters'],
        snippets: [
            '"...and the bookmark ballooned into a sun, scorching every spine nearby..."',
            '"...one slow spark grew heavy until the shelf itself shook..."',
            '"...it bloated with golden fire, then burst across the binding..."',
        ],
        color: '#ff7b3b',
        icon: '🔥',
        costBase: 55,
        compatible: ['catalog', 'bookshelf', 'press', 'inkwell', 'glue'],
        compatLabel: 'Projectile & Slam Towers',
        roll() {
            const dmg = 1.45 + Math.random() * 0.45;
            const rate = 0.42 + Math.random() * 0.14;
            return {
                summary: `Shots swell & explode in flames (+${Math.round((dmg - 1) * 100)}% DMG, AoE burn) · Rate -${Math.round((1 - rate) * 100)}%, Mag = 1`,
                mods: {
                    dmgMult: dmg,
                    rateMult: rate,
                    kbMult: 1.55,
                    forceMag: 1,
                    swellExplode: true,
                    ignite: true,
                    aoeRadius: 2.7,
                },
            };
        },
    },
    {
        id: 'twin_footnote',
        titles: ['The Twin Footnote', 'Parallel Translations', 'Echoes in the Index'],
        snippets: [
            '"...each sentence forked into two unruly clauses..."',
            '"...what was written once returned twice, lighter yet relentless..."',
            '"...a pair of spinning bookmarks leapt from the same drawer..."',
        ],
        color: '#6ec4ff',
        icon: '📑',
        costBase: 65,
        compatible: ['catalog', 'inkwell', 'glue'],
        compatLabel: 'Bookmark, Inkwell & Glue',
        roll() {
            const extra = Math.random() < 0.35 ? 2 : 1;
            const dmg = 0.68 + Math.random() * 0.14;
            return {
                summary: `+${extra} Extra Projectile${extra > 1 ? 's' : ''} per volley · DMG -${Math.round((1 - dmg) * 100)}%, +15% Range`,
                mods: {
                    extraShots: extra,
                    dmgMult: dmg,
                    rangeMult: 1.15,
                    ammoDelta: 2,
                },
            };
        },
    },
    {
        id: 'lead_bookmark',
        titles: ['Heavy Lead Bookmark', 'The Iron Colophon', 'Ballast of the Ribbon'],
        snippets: [
            '"...cast in foundry lead, every spinning bookmark pinned its prey to the cobbles..."',
            '"...so heavy was the tassel that books toppled sideways under its weight..."',
            '"...iron bookmarks dragged even the proudest tome off balance..."',
        ],
        color: '#a8b5c7',
        icon: '⚓',
        costBase: 50,
        compatible: ['catalog'],
        compatLabel: 'Bookmark Tower Only',
        roll() {
            const kb = 1.6 + Math.random() * 0.55;
            const wt = 2.0 + Math.random() * 1.0;
            return {
                summary: `+${Math.round((kb - 1) * 100)}% Knockback, ${wt.toFixed(1)}× Bookmark Weight (topples books!) · Rate -22%`,
                mods: {
                    kbMult: kb,
                    dartWeightMult: wt,
                    rateMult: 0.78,
                    dmgMult: 1.18,
                },
            };
        },
    },
    {
        id: 'feverish_scribe',
        titles: ['The Feverish Scribe', 'Margins of Haste', 'Unchecked Quill'],
        snippets: [
            '"...ink flew faster than thought, emptying the shelf in a heartbeat..."',
            '"...three chapters scribbled before the candle flickered once..."',
            '"...the quill chattered furiously, careless of precision..."',
        ],
        color: '#f7d154',
        icon: '⚡',
        costBase: 60,
        compatible: ['catalog', 'bookshelf', 'press', 'inkwell', 'lamp', 'glue'],
        compatLabel: 'All Combat Towers',
        roll() {
            const rate = 1.55 + Math.random() * 0.45;
            const mag = 3 + Math.floor(Math.random() * 4);
            return {
                summary: `+${Math.round((rate - 1) * 100)}% Fire Rate, +${mag} Magazine · DMG -24%, Range -12%`,
                mods: {
                    rateMult: rate,
                    ammoDelta: mag,
                    dmgMult: 0.76,
                    rangeMult: 0.88,
                },
            };
        },
    },
    {
        id: 'abyssal_margin',
        titles: ['Hymn of the Abyss', 'The Cliffside Clause', 'Wind Over Babel'],
        snippets: [
            '"...and the wind caught their covers, hurling them past the earth\'s rim..."',
            '"...a gust rose from the clouds, lifting heavy volumes like dry leaves..."',
            '"...nothing clings to stone when the margin calls..."',
        ],
        color: '#6ff2d1',
        icon: '🌪️',
        costBase: 70,
        compatible: ['catalog', 'bookshelf', 'press', 'inkwell'],
        compatLabel: 'Knockback & Impact Towers',
        roll() {
            const kb = 1.9 + Math.random() * 0.6;
            return {
                summary: `+${Math.round((kb - 1) * 100)}% Launch & Upward Toss (Ring-Out!) · DMG -20%, Mag -2`,
                mods: {
                    kbMult: kb,
                    upwardBoost: 2.2,
                    dmgMult: 0.80,
                    ammoDelta: -2,
                },
            };
        },
    },
    {
        id: 'monolith_verse',
        titles: ['Verse of the Spire', 'Far-Seeing Epilogue', 'The Telescope Gloss'],
        snippets: [
            '"...from the highest gallery, no runaway pamphlet could hide..."',
            '"...each line stretched across the valley to pierce winged codices..."',
            '"...patience rewarded with a single piercing verse..."',
        ],
        color: '#c98aff',
        icon: '🔭',
        costBase: 65,
        compatible: ['catalog', 'bookshelf', 'press', 'inkwell', 'lamp', 'glue'],
        compatLabel: 'All Combat Towers',
        roll() {
            const rng = 1.32 + Math.random() * 0.28;
            const dmg = 1.35 + Math.random() * 0.3;
            return {
                summary: `+${Math.round((rng - 1) * 100)}% Range, +${Math.round((dmg - 1) * 100)}% DMG, Anti-Air · Rate -28%`,
                mods: {
                    rangeMult: rng,
                    dmgMult: dmg,
                    rateMult: 0.72,
                    grantAntiAir: true,
                },
            };
        },
    },
    {
        id: 'deluge_psalm',
        titles: ['Psalm of the Deluge', 'Waterlogged Prologue', 'Tide of Blue Ink'],
        snippets: [
            '"...every strike burst a hidden spring, drenching the road in ink..."',
            '"...the pages grew heavy and sodden as water poured from the margins..."',
            '"...a miniature monsoon sealed between two commas..."',
        ],
        color: '#4ea8ff',
        icon: '💧',
        costBase: 55,
        compatible: ['catalog', 'bookshelf', 'press', 'inkwell', 'glue'],
        compatLabel: 'Non-Lamp Towers',
        roll() {
            return {
                summary: 'Strikes splash real flowing water & soak books · Range -10%, +2 Mag',
                mods: {
                    splashWater: true,
                    rangeMult: 0.90,
                    ammoDelta: 2,
                    kbMult: 1.2,
                },
            };
        },
    },
    {
        id: 'sticky_appendix',
        titles: ['The Sticky Appendix', 'Binding Paste Verse', 'Tangled Chapters'],
        snippets: [
            '"...amber glue seeped from the spine, fusing rivals together..."',
            '"...none could run while bound to their neighbor\'s cover..."',
            '"...a viscous footnote halted the entire procession..."',
        ],
        color: '#e5d963',
        icon: '🍯',
        costBase: 50,
        compatible: ['catalog', 'bookshelf', 'press', 'inkwell', 'lamp', 'glue'],
        compatLabel: 'All Combat Towers',
        roll() {
            return {
                summary: 'Hits glue books in place (-60% speed) · DMG -12%, +15% Range',
                mods: {
                    applyGlue: true,
                    dmgMult: 0.88,
                    rangeMult: 1.15,
                },
            };
        },
    },
];

let nextStoryId = 1;

export function isStoryCompatible(story, towerTypeId) {
    if (!story || !story.compatible) return true;
    return story.compatible.includes(towerTypeId);
}

export function generateStoryFragment(sourceBookSpec = null) {
    let pool = STORY_ARCHETYPES;
    if (sourceBookSpec && Math.random() < 0.55) {
        const biasMap = {
            crimson: ['swelling_ember', 'feverish_scribe'],
            cobalt: ['lead_bookmark', 'monolith_verse'],
            emerald: ['deluge_psalm', 'sticky_appendix'],
            violet: ['monolith_verse', 'abyssal_margin'],
            amber: ['twin_footnote', 'swelling_ember'],
            obsidian: ['swelling_ember', 'abyssal_margin', 'lead_bookmark'],
        };
        const ids = biasMap[sourceBookSpec.id];
        if (ids) {
            const matched = STORY_ARCHETYPES.filter(a => ids.includes(a.id));
            if (matched.length) pool = matched;
        }
    }

    const arch = pool[Math.floor(Math.random() * pool.length)];
    const rolled = arch.roll();
    const title = arch.titles[Math.floor(Math.random() * arch.titles.length)];
    const snippet = arch.snippets[Math.floor(Math.random() * arch.snippets.length)];
    const cost = Math.round(arch.costBase * (0.88 + Math.random() * 0.28));

    return {
        uid: `story_${nextStoryId++}`,
        archId: arch.id,
        title,
        snippet,
        icon: arch.icon,
        color: arch.color,
        cost,
        compatible: arch.compatible,
        compatLabel: arch.compatLabel,
        summary: rolled.summary,
        mods: rolled.mods,
        origin: sourceBookSpec ? sourceBookSpec.name : 'Ancient Margin',
    };
}

export function compileTowerStories(stories) {
    const out = {
        dmgMult: 1.0,
        rangeMult: 1.0,
        rateMult: 1.0,
        kbMult: 1.0,
        dartWeightMult: 1.0,
        extraShots: 0,
        ammoDelta: 0,
        forceMag: null,
        upwardBoost: 0,
        aoeRadius: 0,
        swellExplode: false,
        ignite: false,
        splashWater: false,
        applyGlue: false,
        grantAntiAir: false,
    };

    for (const s of stories) {
        if (!s || !s.mods) continue;
        const m = s.mods;
        if (m.dmgMult) out.dmgMult *= m.dmgMult;
        if (m.rangeMult) out.rangeMult *= m.rangeMult;
        if (m.rateMult) out.rateMult *= m.rateMult;
        if (m.kbMult) out.kbMult *= m.kbMult;
        if (m.dartWeightMult) out.dartWeightMult *= m.dartWeightMult;
        if (m.extraShots) out.extraShots += m.extraShots;
        if (m.ammoDelta) out.ammoDelta += m.ammoDelta;
        if (m.forceMag !== undefined && m.forceMag !== null) {
            out.forceMag = out.forceMag === null ? m.forceMag : Math.min(out.forceMag, m.forceMag);
        }
        if (m.upwardBoost) out.upwardBoost += m.upwardBoost;
        if (m.aoeRadius) out.aoeRadius = Math.max(out.aoeRadius, m.aoeRadius);
        if (m.swellExplode) out.swellExplode = true;
        if (m.ignite) out.ignite = true;
        if (m.splashWater) out.splashWater = true;
        if (m.applyGlue) out.applyGlue = true;
        if (m.grantAntiAir) out.grantAntiAir = true;
    }

    return out;
}
