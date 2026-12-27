-- Pure Lua uncapped RPG core for Monster Hunter Wilds
-- Zero RE Engine dependencies so logic is deterministic and testable offline.

local Core = {}

Core.WEAPONS = {
    { id = "great_sword",   name = "Great Sword",   short = "GS",  grants = { STR = 1.1, VIT = 0.4, DEX = 0.2, AGI = 0.1, INT = 0.1, LUCK = 0.1 } },
    { id = "long_sword",    name = "Long Sword",    short = "LS",  grants = { STR = 0.6, DEX = 0.8, AGI = 0.3, VIT = 0.1, INT = 0.1, LUCK = 0.1 } },
    { id = "sword_shield",  name = "Sword & Shield",short = "SnS", grants = { STR = 0.5, DEX = 0.5, VIT = 0.4, INT = 0.3, AGI = 0.2, LUCK = 0.1 } },
    { id = "dual_blades",   name = "Dual Blades",   short = "DB",  grants = { STR = 0.3, DEX = 0.9, AGI = 0.5, INT = 0.2, LUCK = 0.1, VIT = 0.0 } },
    { id = "hammer",        name = "Hammer",        short = "HM",  grants = { STR = 1.2, VIT = 0.5, AGI = 0.2, LUCK = 0.1, DEX = 0.0, INT = 0.0 } },
    { id = "hunting_horn",  name = "Hunting Horn",  short = "HH",  grants = { STR = 0.7, INT = 0.6, VIT = 0.4, LUCK = 0.2, AGI = 0.1, DEX = 0.0 } },
    { id = "lance",         name = "Lance",         short = "LN",  grants = { STR = 0.7, VIT = 0.9, DEX = 0.2, AGI = 0.1, LUCK = 0.1, INT = 0.0 } },
    { id = "gunlance",      name = "Gunlance",      short = "GL",  grants = { STR = 0.8, VIT = 0.6, INT = 0.4, DEX = 0.1, LUCK = 0.1, AGI = 0.0 } },
    { id = "switch_axe",    name = "Switch Axe",    short = "SA",  grants = { STR = 0.8, INT = 0.6, DEX = 0.3, AGI = 0.2, VIT = 0.1, LUCK = 0.0 } },
    { id = "charge_blade",  name = "Charge Blade",  short = "CB",  grants = { STR = 0.7, INT = 0.7, VIT = 0.3, DEX = 0.2, LUCK = 0.1, AGI = 0.0 } },
    { id = "insect_glaive", name = "Insect Glaive", short = "IG",  grants = { STR = 0.4, DEX = 0.6, AGI = 0.6, INT = 0.3, LUCK = 0.1, VIT = 0.0 } },
    { id = "light_bowgun",  name = "Light Bowgun",  short = "LBG", grants = { STR = 0.2, DEX = 0.8, AGI = 0.5, INT = 0.3, LUCK = 0.2, VIT = 0.0 } },
    { id = "heavy_bowgun",  name = "Heavy Bowgun",  short = "HBG", grants = { STR = 0.7, DEX = 0.6, VIT = 0.4, INT = 0.2, LUCK = 0.1, AGI = 0.0 } },
    { id = "bow",           name = "Bow",           short = "BOW", grants = { STR = 0.2, DEX = 0.8, INT = 0.5, AGI = 0.4, LUCK = 0.1, VIT = 0.0 } },
}

Core.UTILITY_SKILLS = {
    { id = "botany",         name = "Botany",         grants = { INT = 0.25, LUCK = 0.25 }, desc = "Auto-gather plants/herbs/berries & bonus yield chance" },
    { id = "mining",         name = "Mining",         grants = { STR = 0.25, LUCK = 0.25 }, desc = "Auto-mine outcrops & bonus ore chance" },
    { id = "bone_gathering", name = "Bone Gathering", grants = { VIT = 0.25, LUCK = 0.25 }, desc = "Auto-collect bonepiles & rare bone chance" },
    { id = "carving",        name = "Carving",        grants = { DEX = 0.25, LUCK = 0.40 }, desc = "Instant monster carve & bonus carve rolls" },
    { id = "fishing",        name = "Fishing",        grants = { AGI = 0.20, LUCK = 0.35 }, desc = "Skip fishing minigame & bonus catch chance" },
    { id = "athletics",      name = "Athletics",      grants = { AGI = 0.40, VIT = 0.20 },  desc = "Sprinting/traversal speed & stamina efficiency" },
}

Core.RANK_MULTIPLIERS = {
    low      = 1.0,
    high     = 1.6,
    tempered = 2.2,
    apex     = 2.6,
}

-- Uncapped XP curve: Lv 25-30 reachable in ~30 main story hunts without grinding
function Core.xp_to_next(level)
    local l = math.max(1, math.floor(level or 1))
    return math.floor(75 * (l ^ 1.32))
end

function Core.utility_xp_to_next(level)
    local l = math.max(1, math.floor(level or 1))
    return math.floor(80 * (l ^ 1.28))
end

-- Monster kill XP scaled from monster Max HP, Rank, and Part Breaks
function Core.calc_monster_xp(monster_max_hp, rank, part_breaks)
    local hp = math.max(100, monster_max_hp or 5000)
    local mult = Core.RANK_MULTIPLIERS[rank or "low"] or 1.0
    local breaks = math.max(0, part_breaks or 0)
    return math.floor((hp / 10.0) * mult * (1.0 + breaks * 0.08))
end

function Core.new_profile(power_scale)
    local weapons = {}
    for _, w in ipairs(Core.WEAPONS) do
        weapons[w.id] = { level = 1, xp = 0, xp_next = Core.xp_to_next(1), kills = 0, total_xp = 0 }
    end
    local skills = {}
    for _, s in ipairs(Core.UTILITY_SKILLS) do
        skills[s.id] = { level = 1, xp = 0, xp_next = Core.utility_xp_to_next(1), actions = 0, total_xp = 0 }
    end
    return Core.recompute_stats({
        version = 1,
        equipped_weapon = "great_sword",
        weapons = weapons,
        skills = skills,
        stats = { STR = 0, DEX = 0, INT = 0, VIT = 0, AGI = 0, LUCK = 0 },
        derived = {},
        total_level = 1,
    }, power_scale)
end

function Core.add_weapon_xp(profile, weapon_id, amount, xp_rate, power_scale)
    local w = profile.weapons[weapon_id]
    if not w then return false, 0, 0 end
    local gained = math.max(1, math.floor(amount * (xp_rate or 1.0)))
    w.xp = w.xp + gained
    w.total_xp = (w.total_xp or 0) + gained
    local leveled_up = 0
    while w.xp >= w.xp_next do
        w.xp = w.xp - w.xp_next
        w.level = w.level + 1
        w.xp_next = Core.xp_to_next(w.level)
        leveled_up = leveled_up + 1
    end
    Core.recompute_stats(profile, power_scale or profile._power_scale)
    return leveled_up > 0, leveled_up, gained
end

function Core.add_skill_xp(profile, skill_id, amount, xp_rate, power_scale)
    local s = profile.skills[skill_id]
    if not s then return false, 0, 0 end
    local gained = math.max(1, math.floor(amount * (xp_rate or 1.0)))
    s.xp = s.xp + gained
    s.total_xp = (s.total_xp or 0) + gained
    s.actions = (s.actions or 0) + 1
    local leveled_up = 0
    while s.xp >= s.xp_next do
        s.xp = s.xp - s.xp_next
        s.level = s.level + 1
        s.xp_next = Core.utility_xp_to_next(s.level)
        leveled_up = leveled_up + 1
    end
    Core.recompute_stats(profile, power_scale or profile._power_scale)
    return leveled_up > 0, leveled_up, gained
end

local function round2(n)
    return math.floor(n * 100 + 0.5) / 100
end

function Core.recompute_stats(profile, power_scale)
    local pscale = power_scale or profile._power_scale or 1.0
    profile._power_scale = pscale

    local stats = { STR = 0, DEX = 0, INT = 0, VIT = 0, AGI = 0, LUCK = 0 }
    local total_level = 1

    for _, def in ipairs(Core.WEAPONS) do
        local w = profile.weapons[def.id]
        if w then
            local bonus_levels = math.max(0, w.level - 1)
            total_level = total_level + bonus_levels
            for stat, per_lvl in pairs(def.grants) do
                stats[stat] = stats[stat] + bonus_levels * per_lvl
            end
        end
    end

    for _, def in ipairs(Core.UTILITY_SKILLS) do
        local s = profile.skills[def.id]
        if s then
            local bonus_levels = math.max(0, s.level - 1)
            for stat, per_lvl in pairs(def.grants) do
                stats[stat] = stats[stat] + bonus_levels * per_lvl
            end
        end
    end

    for k, v in pairs(stats) do
        stats[k] = round2(v)
    end

    profile.stats = stats
    profile.total_level = total_level

    -- Apply power_scale_mult once here so hooks and dashboard always match 1:1
    local eff_str  = stats.STR  * pscale
    local eff_dex  = stats.DEX  * pscale
    local eff_int  = stats.INT  * pscale
    local eff_vit  = stats.VIT  * pscale
    local eff_agi  = stats.AGI  * pscale
    local eff_luck = stats.LUCK * pscale

    local stam_save = math.min(75.0, eff_agi * 0.40)
    local roar_resist_lv   = (eff_vit >= 50) and 3 or ((eff_vit >= 30) and 2 or ((eff_vit >= 15) and 1 or 0))
    local stun_resist_lv   = (eff_vit >= 75) and 3 or ((eff_vit >= 45) and 2 or ((eff_vit >= 20) and 1 or 0))
    local flinch_free_lv   = (eff_vit >= 60) and 3 or ((eff_vit >= 35) and 2 or ((eff_vit >= 15) and 1 or 0))
    local wind_resist_lv   = (eff_vit >= 75) and 3 or ((eff_vit >= 45) and 2 or ((eff_vit >= 20) and 1 or 0))
    local status_immune_lv = (eff_vit >= 80) and 3 or ((eff_vit >= 55) and 2 or ((eff_vit >= 30) and 1 or 0))
    local tremor_resist_lv = (eff_str >= 75) and 3 or ((eff_str >= 45) and 2 or ((eff_str >= 20) and 1 or 0))
    local fast_eating_lv   = (eff_agi >= 60) and 3 or ((eff_agi >= 35) and 2 or ((eff_agi >= 15) and 1 or 0))
    local sharpen_skip     = (eff_dex >= 60) and 3 or ((eff_dex >= 35) and 2 or ((eff_dex >= 15) and 1 or 0))

    profile.derived = {
        true_raw_pct        = round2(eff_str * 0.50),
        partbreak_pct       = round2(eff_str * 0.30),
        ko_stun_pct         = round2(eff_str * 0.40),
        grab_escape_pct     = round2(eff_str * 0.80),
        guard_power_add     = math.floor(eff_str * 0.50),
        tremor_resist_lv    = tremor_resist_lv,
        egg_carry_pct       = round2(eff_str * 0.75),
        affinity_pct        = round2(eff_dex * 0.45),
        crit_damage_pct     = round2(eff_dex * 0.25),
        attack_speed_pct    = round2(math.min(50.0, eff_dex * 0.50)),
        reload_speed_pct    = round2(eff_dex * 0.50),
        charge_speed_pct    = round2(eff_dex * 0.45),
        morph_speed_pct     = round2(eff_dex * 0.45),
        razor_sharp_pct     = round2(math.min(90.0, eff_dex * 0.40)),
        sharpen_skip        = sharpen_skip,
        element_pct         = round2(eff_int * 0.80),
        item_duration_pct   = round2(eff_int * 0.80),
        gauge_duration_pct  = round2(eff_int * 0.80),
        mantle_duration_pct = round2(eff_int * 0.70),
        mantle_cd_save_pct  = round2(math.min(85.0, eff_int * 0.50)),
        wide_range_pct      = round2(eff_int * 1.00),
        palico_power_pct    = round2((eff_int + eff_luck) * 0.45),
        max_hp_bonus        = round2(eff_vit * 1.20),
        defense_bonus_pct   = round2(eff_vit * 0.60),
        defense_flat_bonus  = round2(eff_vit * 1.50),
        guard_chip_save_pct = round2(math.min(90.0, eff_vit * 0.45)),
        heal_speed_pct      = round2(eff_vit * 0.60),
        passive_regen       = round2(eff_vit * 0.08),
        roar_resist_lv      = roar_resist_lv,
        stun_resist_lv      = stun_resist_lv,
        flinch_free_lv      = flinch_free_lv,
        wind_resist_lv      = wind_resist_lv,
        status_immune_lv    = status_immune_lv,
        move_speed_pct      = round2(math.min(300.0, eff_agi * 0.35)),
        sheathe_speed_pct   = round2(eff_agi * 0.55),
        traversal_speed_pct = round2(eff_agi * 0.65),
        sneak_speed_pct     = round2(eff_agi * 0.75),
        fast_eating_lv      = fast_eating_lv,
        stamina_save_pct    = round2(stam_save),
        bonus_loot_pct      = round2(eff_luck * 0.60),
        free_meal_pct       = round2(math.min(90.0, eff_luck * 0.60)),
        spare_shot_pct      = round2(math.min(90.0, eff_luck * 0.50)),
    }

    return profile
end

return Core
