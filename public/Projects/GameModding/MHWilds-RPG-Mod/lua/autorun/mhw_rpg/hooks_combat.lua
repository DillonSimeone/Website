-- Combat, Equipped Weapon Detection, Stat Scaling, Superhuman Skill Hooks, Mount Speed & Enemy XP Hooks
local CombatHooks = {}

local last_weapon_id = nil
local speed_was_modified = false
local porter_speed_was_modified = false
local atk_speed_was_modified = false
local hp_bonus_was_modified = false
local last_vital_refresh = 0
local last_audit_flush = 0
local last_roar_log_time = 0
local last_player_hit_time = 0
local was_riding_enemy = false
local last_mount_xp_time = 0
local audit_buffer = {}
local enemy_tracker = {}
local last_enemy_poll = 0
local logged_enemy_list_diag = false

local function audit_log(ctx, line)
    if not ctx or not ctx.config or not ctx.config.dev_logging then return end
    table.insert(audit_buffer, os.date("[%H:%M:%S] ") .. line .. "\n")
    if #audit_buffer > 500 then
        table.remove(audit_buffer, 1)
    end
end

local function flush_audit_log()
    if #audit_buffer == 0 then return end
    local f = io.open("rpg_mod/damage_audit.log", "a")
    if f then
        f:write(table.concat(audit_buffer))
        f:close()
    end
    audit_buffer = {}
end

local function to_signed_i32(ptr)
    local raw = sdk.to_int64(ptr) & 0xFFFFFFFF
    if raw >= 0x80000000 then
        return raw - 0x100000000
    end
    return raw
end

local function scale_rate_retval(retval, bonus_pct)
    if not bonus_pct or bonus_pct <= 0 then return retval end
    local base = sdk.to_float(retval)
    local eff_base = (base > 0.01) and base or 1.0
    return sdk.float_to_ptr(eff_base * (1.0 + bonus_pct / 100.0))
end

local function reduce_rate_retval(retval, save_pct, min_rate)
    if not save_pct or save_pct <= 0 then return retval end
    local base = sdk.to_float(retval)
    local eff_base = (base > 0.01) and base or 1.0
    return sdk.float_to_ptr(eff_base * math.max(min_rate or 0.15, 1.0 - (save_pct / 100.0)))
end

local function add_percent_retval(retval, add_pct, max_pct)
    if not add_pct or add_pct <= 0 then return retval end
    local base = sdk.to_float(retval)
    return sdk.float_to_ptr(math.min(max_pct or 95.0, base + add_pct))
end

local function max_int_retval(retval, min_lv)
    if not min_lv or min_lv <= 0 then return retval end
    local base = to_signed_i32(retval)
    if min_lv > base then
        return sdk.to_ptr(min_lv)
    end
    return retval
end

-- Exact app.WeaponDef.TYPE mapping from MH Wilds discovery.log
local WEAPON_TYPE_MAP = {
    [0]  = "great_sword",   -- LONG_SWORD
    [1]  = "sword_shield",  -- SHORT_SWORD
    [2]  = "dual_blades",   -- TWIN_SWORD
    [3]  = "long_sword",    -- TACHI
    [4]  = "hammer",        -- HAMMER
    [5]  = "hunting_horn",  -- WHISTLE
    [6]  = "lance",         -- LANCE
    [7]  = "gunlance",      -- GUN_LANCE
    [8]  = "switch_axe",    -- SLASH_AXE
    [9]  = "charge_blade",  -- CHARGE_AXE
    [10] = "insect_glaive", -- ROD
    [11] = "bow",           -- BOW
    [12] = "heavy_bowgun",  -- HEAVY_BOWGUN
    [13] = "light_bowgun",  -- LIGHT_BOWGUN
}

local function get_hunter_character()
    if not sdk then return nil end
    local ok_pm, pm = pcall(sdk.get_managed_singleton, "app.PlayerManager")
    if not ok_pm or not pm then return nil end
    local ok_info, info = pcall(pm.getMasterPlayer, pm)
    if not ok_info or not info then return nil end
    if info.get_Character then
        local ok_ch, ch = pcall(info.get_Character, info)
        if ok_ch and ch then return ch end
    end
    return nil
end

local function get_master_porter()
    if not sdk then return nil end
    local ok_pm, pm = pcall(sdk.get_managed_singleton, "app.PorterManager")
    if not ok_pm or not pm then return nil end
    local ok_info, info = pcall(pm.getMasterPlayerPorter, pm)
    if not ok_info or not info then return nil end
    if info.get_Character then
        local ok_ch, ch = pcall(info.get_Character, info)
        if ok_ch and ch then return ch end
    end
    return nil
end

local function hook_skill_post(skill_tdef, method_name, handler_key, guard_global)
    if _G[guard_global] then return false end
    local m = skill_tdef:get_method(method_name)
    if not m then return false end
    _G[guard_global] = true
    sdk.hook(m, nil, function(retval)
        local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS[handler_key]
        if h then
            local ok, res = pcall(h, retval)
            if ok and res ~= nil then return res end
        end
        return retval
    end)
    return true
end

local function install_damage_hooks(ctx)
    _G.__MHW_RPG_CTX = ctx
    if not sdk or not sdk.hook then return end

    -- Delegate handlers so soft hot-reloads always execute the latest guarded logic.
    -- All derived values already include power_scale_mult from Core.recompute_stats.
    _G.__MHW_RPG_COMBAT_HANDLERS = {
        on_atk = function(retval)
            last_player_hit_time = os.clock()
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local raw_pct = c.profile.derived.true_raw_pct or 0
            local base = sdk.to_float(retval)
            local final_val = (raw_pct > 0) and (base * (1.0 + raw_pct / 100.0)) or base
            audit_log(c, string.format("calcOnHitAttackPower weapon=%s STR=%.1f raw_pct=+%.2f%% -> final_atk=%.2f",
                tostring(c.profile.equipped_weapon), c.profile.stats.STR or 0, raw_pct, final_val))
            if raw_pct > 0 then return sdk.float_to_ptr(final_val) end
            return retval
        end,
        on_attr = function(retval)
            last_player_hit_time = os.clock()
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local elem_pct = c.profile.derived.element_pct or 0
            local base = sdk.to_float(retval)
            local final_val = (elem_pct > 0) and (base * (1.0 + elem_pct / 100.0)) or base
            audit_log(c, string.format("calcOnHitAttrPower weapon=%s INT=%.1f elem_pct=+%.2f%% -> final_attr=%.2f",
                tostring(c.profile.equipped_weapon), c.profile.stats.INT or 0, elem_pct, final_val))
            if elem_pct > 0 then return sdk.float_to_ptr(final_val) end
            return retval
        end,
        on_crit = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local aff_bonus = math.floor(c.profile.derived.affinity_pct or 0)
            local base = to_signed_i32(retval)
            local final_val = (aff_bonus > 0) and math.min(100, base + aff_bonus) or base
            audit_log(c, string.format("calcOnHitCriticalRate weapon=%s DEX=%.1f aff_bonus=+%d%% -> final_crit=%d%%",
                tostring(c.profile.equipped_weapon), c.profile.stats.DEX or 0, aff_bonus, final_val))
            if aff_bonus > 0 then return sdk.to_ptr(final_val) end
            return retval
        end,
        on_crit_dmg = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local cd_pct = c.profile.derived.crit_damage_pct or 0
            if cd_pct > 0 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(base + (cd_pct / 100.0))
            end
            return retval
        end,
        on_def = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local def_pct = c.profile.derived.defense_bonus_pct or 0
            local def_flat = c.profile.derived.defense_flat_bonus or 0
            if def_pct > 0 or def_flat > 0 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(base * (1.0 + (def_pct / 100.0)) + def_flat)
            end
            return retval
        end,
        on_earplug = function(ear_lv, retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local resist_lv = c.profile.derived.roar_resist_lv or 0
            if resist_lv > 0 and ear_lv <= resist_lv then
                local now = os.clock()
                if c.log and (now - last_roar_log_time >= 3.0) then
                    last_roar_log_time = now
                    c.log(string.format("Shrugged off roar Lv.%d (VIT Roar Resist Lv.%d)!", ear_lv, resist_lv))
                end
                return sdk.to_ptr(1)
            end
            return retval
        end,

        -- Superhuman Hunter Skill Handlers (app.cHunterSkill)
        on_fast_eating = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return max_int_retval(retval, c.profile.derived.fast_eating_lv or 0)
        end,
        on_heal_speed = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.heal_speed_pct or 0)
        end,
        on_whetstone = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return max_int_retval(retval, c.profile.derived.sharpen_skip or 0)
        end,
        on_reload_speed = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.reload_speed_pct or 0)
        end,
        on_charge_speed = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.charge_speed_pct or 0)
        end,
        on_grab_escape = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.grab_escape_pct or 0)
        end,
        on_stun_resist_lv = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return max_int_retval(retval, c.profile.derived.stun_resist_lv or 0)
        end,
        on_stun_check = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            if (c.profile.derived.stun_resist_lv or 0) >= 3 then
                return sdk.to_ptr(1)
            end
            return retval
        end,
        on_ko_stun = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.ko_stun_pct or 0)
        end,
        on_sheathe_speed = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.sheathe_speed_pct or 0)
        end,
        on_cable_traversal = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.traversal_speed_pct or 0)
        end,
        on_climber_stamina = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return reduce_rate_retval(retval, c.profile.derived.stamina_save_pct or 0, 0.15)
        end,
        on_item_duration = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.item_duration_pct or 0)
        end,
        on_partbreak = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.partbreak_pct or 0)
        end,
        on_flinch_free = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return max_int_retval(retval, c.profile.derived.flinch_free_lv or 0)
        end,
        on_wind_check = function(wind_lv, retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local resist = c.profile.derived.wind_resist_lv or 0
            if resist > 0 and wind_lv <= resist then return sdk.to_ptr(1) end
            return retval
        end,
        on_quake_check = function(quake_lv, retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local resist = c.profile.derived.tremor_resist_lv or 0
            if resist > 0 and quake_lv <= resist then return sdk.to_ptr(1) end
            return retval
        end,
        on_auto_regen_val = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local regen = c.profile.derived.passive_regen or 0
            if regen > 0.1 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(base + regen)
            end
            return retval
        end,
        on_auto_regen_interval = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local regen = c.profile.derived.passive_regen or 0
            if regen <= 0.1 then return retval end
            local heal_spd = c.profile.derived.heal_speed_pct or 0
            local base = sdk.to_float(retval)
            local eff_base = (base > 0.05) and base or 4.0
            return sdk.float_to_ptr(math.max(0.5, eff_base / (1.0 + heal_spd / 100.0)))
        end,
        on_status_t1 = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            if (c.profile.derived.status_immune_lv or 0) >= 1 then return sdk.to_ptr(1) end
            return retval
        end,
        on_status_t2 = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            if (c.profile.derived.status_immune_lv or 0) >= 2 then return sdk.to_ptr(1) end
            return retval
        end,
        on_status_t3 = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            if (c.profile.derived.status_immune_lv or 0) >= 3 then return sdk.to_ptr(1) end
            return retval
        end,
        on_morph_speed = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.morph_speed_pct or 0)
        end,
        on_morph_atk = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, (c.profile.derived.morph_speed_pct or 0) * 0.5)
        end,
        on_razor_sharp = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return add_percent_retval(retval, c.profile.derived.razor_sharp_pct or 0, 95.0)
        end,
        on_spare_shot = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return add_percent_retval(retval, c.profile.derived.spare_shot_pct or 0, 95.0)
        end,
        on_guard_power = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local add = c.profile.derived.guard_power_add or 0
            if add > 0 then
                return sdk.to_ptr(to_signed_i32(retval) + add)
            end
            return retval
        end,
        on_guard_chip = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return reduce_rate_retval(retval, c.profile.derived.guard_chip_save_pct or 0, 0.10)
        end,
        on_gauge_duration = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.gauge_duration_pct or 0)
        end,
        on_mantle_duration = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.mantle_duration_pct or 0)
        end,
        on_mantle_cd = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return reduce_rate_retval(retval, c.profile.derived.mantle_cd_save_pct or 0, 0.15)
        end,
        on_free_meal = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return add_percent_retval(retval, c.profile.derived.free_meal_pct or 0, 95.0)
        end,
        on_wide_range_rate = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local pct = c.profile.derived.wide_range_pct or 0
            if pct > 0 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(base + (pct / 100.0))
            end
            return retval
        end,
        on_wide_range_radius = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            local pct = c.profile.derived.wide_range_pct or 0
            if pct >= 10 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(math.max(base, 15.0 + (pct * 0.40)))
            end
            return retval
        end,
        on_egg_carry = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.egg_carry_pct or 0)
        end,
        on_sneak_speed = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.sneak_speed_pct or 0)
        end,
        on_palico_power = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived then return retval end
            return scale_rate_retval(retval, c.profile.derived.palico_power_pct or 0)
        end,
    }

    local skill_tdef = sdk.find_type_definition("app.cHunterSkill")
    if skill_tdef then
        if not _G.__MHW_RPG_EARPLUG_HOOKED then
            _G.__MHW_RPG_EARPLUG_HOOKED = true
            local m_ear = skill_tdef:get_method("checkSkillEarPlug")
            if m_ear then
                sdk.hook(m_ear,
                    function(args)
                        local ear_lv = args[3] and (sdk.to_int64(args[3]) & 0xFF) or 1
                        thread.get_hook_storage()["ear_lv"] = ear_lv
                    end,
                    function(retval)
                        local ear_lv = thread.get_hook_storage()["ear_lv"] or 1
                        local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_earplug
                        if h then
                            local ok, res = pcall(h, ear_lv, retval)
                            if ok and res ~= nil then return res end
                        end
                        return retval
                    end
                )
                ctx.log("Hooked app.cHunterSkill:checkSkillEarPlug (VIT Roar Resist)")
            end
        end

        if not _G.__MHW_RPG_WIND_HOOKED then
            _G.__MHW_RPG_WIND_HOOKED = true
            local m_wind = skill_tdef:get_method("checkSkillWind")
            if m_wind then
                sdk.hook(m_wind,
                    function(args)
                        thread.get_hook_storage()["wind_lv"] = args[3] and (sdk.to_int64(args[3]) & 0xFF) or 1
                    end,
                    function(retval)
                        local lv = thread.get_hook_storage()["wind_lv"] or 1
                        local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_wind_check
                        if h then
                            local ok, res = pcall(h, lv, retval)
                            if ok and res ~= nil then return res end
                        end
                        return retval
                    end
                )
            end
        end

        if not _G.__MHW_RPG_QUAKE_HOOKED then
            _G.__MHW_RPG_QUAKE_HOOKED = true
            local m_quake = skill_tdef:get_method("checkSkillResistQuake")
            if m_quake then
                sdk.hook(m_quake,
                    function(args)
                        thread.get_hook_storage()["quake_lv"] = args[3] and (sdk.to_int64(args[3]) & 0xFF) or 1
                    end,
                    function(retval)
                        local lv = thread.get_hook_storage()["quake_lv"] or 1
                        local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_quake_check
                        if h then
                            local ok, res = pcall(h, lv, retval)
                            if ok and res ~= nil then return res end
                        end
                        return retval
                    end
                )
            end
        end

        local superhuman_hooks = {
            { "getSkillFastEatingSkillLv",                  "on_fast_eating",        "__MHW_RPG_HOOK_FAST_EAT" },
            { "getSkillHealSpeedRate",                      "on_heal_speed",         "__MHW_RPG_HOOK_HEAL_SPD" },
            { "getSkillHealUpRate",                         "on_heal_speed",         "__MHW_RPG_HOOK_HEAL_UP" },
            { "getSkillRedHealthSpeedRate",                 "on_heal_speed",         "__MHW_RPG_HOOK_RED_HP_SPD" },
            { "getSkillAutoRecoverHealValue",               "on_auto_regen_val",     "__MHW_RPG_HOOK_REGEN_VAL" },
            { "getSkillAutoRecoverIntervalTime",            "on_auto_regen_interval","__MHW_RPG_HOOK_REGEN_INT" },
            { "getSkillToishiHighSpeedCount",               "on_whetstone",          "__MHW_RPG_HOOK_TOISHI" },
            { "getSkillReloadUpMotionSpeed",                "on_reload_speed",       "__MHW_RPG_HOOK_RELOAD_SPD" },
            { "getSkillFirstShotReloadSpeedRate",           "on_reload_speed",       "__MHW_RPG_HOOK_RELOAD_1ST" },
            { "getSkillConcentrationChargeTimeSpeedRate",   "on_charge_speed",       "__MHW_RPG_HOOK_CHARGE_SPD" },
            { "getSkillConcentrationGaugeUpRate",           "on_charge_speed",       "__MHW_RPG_HOOK_CHARGE_GAUGE" },
            { "getSkillWpTransformSpeedUpMotionSpeedRate",  "on_morph_speed",        "__MHW_RPG_HOOK_MORPH_SPD" },
            { "getSkillWpTransformSpeedUpAttackRate",       "on_morph_atk",          "__MHW_RPG_HOOK_MORPH_ATK" },
            { "getSkillWazamonoPercent",                    "on_razor_sharp",        "__MHW_RPG_HOOK_WAZAMONO" },
            { "getSkillDanganPercent",                      "on_spare_shot",         "__MHW_RPG_HOOK_DANGAN" },
            { "getSkillGuardAbility_GuardPowerAdd",         "on_guard_power",        "__MHW_RPG_HOOK_GUARD_PWR" },
            { "getSkillGuardAbility_StaminaRate",           "on_climber_stamina",    "__MHW_RPG_HOOK_GUARD_STAM" },
            { "getSkillGuardPowerDamageRate",               "on_guard_chip",         "__MHW_RPG_HOOK_GUARD_CHIP" },
            { "getSkillRestraintResistanceInputSpeedRate",  "on_grab_escape",        "__MHW_RPG_HOOK_GRAB_ESC" },
            { "getSkillStunResistanceLv",                   "on_stun_resist_lv",     "__MHW_RPG_HOOK_STUN_LV" },
            { "checkSkillStun",                             "on_stun_check",         "__MHW_RPG_HOOK_STUN_CHK" },
            { "getSkillFlinchFreeLv",                       "on_flinch_free",        "__MHW_RPG_HOOK_FLINCH" },
            { "checkSkillPoison",                           "on_status_t1",          "__MHW_RPG_HOOK_POISON" },
            { "checkSkillBleed",                            "on_status_t1",          "__MHW_RPG_HOOK_BLEED" },
            { "checkSkillParalyze",                         "on_status_t2",          "__MHW_RPG_HOOK_PARALYZE" },
            { "checkSkillSleep",                            "on_status_t2",          "__MHW_RPG_HOOK_SLEEP" },
            { "checkSkillBlast",                            "on_status_t3",          "__MHW_RPG_HOOK_BLAST" },
            { "checkSkillFrozen",                           "on_status_t3",          "__MHW_RPG_HOOK_FROZEN" },
            { "getSkillKOStunRate",                         "on_ko_stun",            "__MHW_RPG_HOOK_KO_STUN" },
            { "getSkillWpOffMotionSpeedRate",               "on_sheathe_speed",      "__MHW_RPG_HOOK_SHEATHE" },
            { "getSkillWpOffIaiMotionSpeedRate",            "on_sheathe_speed",      "__MHW_RPG_HOOK_IAI_SHEATHE" },
            { "getSkillHunterLifeCableMoveMotSpeedRate",    "on_cable_traversal",    "__MHW_RPG_HOOK_CABLE_MOT" },
            { "getSkillHunterLifeCableMoveTransRate",       "on_cable_traversal",    "__MHW_RPG_HOOK_CABLE_TR" },
            { "getSkillClimberStaminaRate",                 "on_climber_stamina",    "__MHW_RPG_HOOK_CLIMBER" },
            { "getSkillHunterLifeEggMoveMotSpeedRate",      "on_egg_carry",          "__MHW_RPG_HOOK_EGG_MOT" },
            { "getSkillHunterLifeEggMoveTransRate",         "on_egg_carry",          "__MHW_RPG_HOOK_EGG_TR" },
            { "getSkillHidingCrouchMotSpeedRate",           "on_sneak_speed",        "__MHW_RPG_HOOK_SNEAK" },
            { "getSkillItemUsePowerUpTimeRate",             "on_item_duration",      "__MHW_RPG_HOOK_ITEM_DUR" },
            { "getSkillPowerProlongeTimeRate",              "on_gauge_duration",     "__MHW_RPG_HOOK_PROLONGE" },
            { "getActiveSkillActiveTimeRate",               "on_mantle_duration",    "__MHW_RPG_HOOK_MANTLE_DUR" },
            { "getActiveSkillCoolTimeRate",                 "on_mantle_cd",          "__MHW_RPG_HOOK_MANTLE_CD" },
            { "getSkillManzokuNoUseRate",                   "on_free_meal",          "__MHW_RPG_HOOK_FREE_MEAL" },
            { "getSkillItemWideEffectiveRate",              "on_wide_range_rate",    "__MHW_RPG_HOOK_WIDE_RATE" },
            { "getSkillItemWideEffectiveRadius",            "on_wide_range_radius",  "__MHW_RPG_HOOK_WIDE_RAD" },
            { "getSkillOtomoPowerUpAttackRate",             "on_palico_power",       "__MHW_RPG_HOOK_OTOMO_ATK" },
            { "getSkillOtomoPowerUpDefensekRate",           "on_palico_power",       "__MHW_RPG_HOOK_OTOMO_DEF" },
            { "getSkillBreakKingPartsAttackRate",           "on_partbreak",          "__MHW_RPG_HOOK_PARTBREAK" },
            { "getSkillBreakKingScarAttackRate",            "on_partbreak",          "__MHW_RPG_HOOK_SCARBREAK" },
        }
        local hooked_count = 0
        for _, spec in ipairs(superhuman_hooks) do
            if hook_skill_post(skill_tdef, spec[1], spec[2], spec[3]) then
                hooked_count = hooked_count + 1
            end
        end
        if hooked_count > 0 then
            ctx.log(string.format("Hooked %d superhuman cHunterSkill getters", hooked_count))
        end
    end

    if not _G.__MHW_RPG_CRIT_DMG_HOOKED then
        _G.__MHW_RPG_CRIT_DMG_HOOKED = true
        local crit_tdef = sdk.find_type_definition("app.cHunterCritical")
        if crit_tdef then
            local m_cd = crit_tdef:get_method("getCriticalAttackRate")
            if m_cd then
                sdk.hook(m_cd, nil, function(retval)
                    local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_crit_dmg
                    if h then
                        local ok, res = pcall(h, retval)
                        if ok and res ~= nil then return res end
                    end
                    return retval
                end)
                ctx.log("Hooked app.cHunterCritical:getCriticalAttackRate (DEX Crit Damage)")
            end
        end
    end

    if not _G.__MHW_RPG_DEF_HOOKED then
        _G.__MHW_RPG_DEF_HOOKED = true
        local def_tdef = sdk.find_type_definition("app.cHunterDefencePower")
        if def_tdef then
            local m_def = def_tdef:get_method("get_CurrentDefencePower")
            if m_def then
                sdk.hook(m_def, nil, function(retval)
                    local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_def
                    if h then
                        local ok, res = pcall(h, retval)
                        if ok and res ~= nil then return res end
                    end
                    return retval
                end)
                ctx.log("Hooked app.cHunterDefencePower:get_CurrentDefencePower (VIT Defense)")
            end
        end
    end

    if _G.__MHW_RPG_HOOKS_INSTALLED then return end
    _G.__MHW_RPG_HOOKS_INSTALLED = true

    local atk_tdef = sdk.find_type_definition("app.cHunterAttackPower")
    if atk_tdef then
        local m_atk = atk_tdef:get_method("calcOnHitAttackPower")
        if m_atk then
            sdk.hook(m_atk, nil, function(retval)
                local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_atk
                if h then
                    local ok, res = pcall(h, retval)
                    if ok and res ~= nil then return res end
                end
                return retval
            end)
            ctx.log("Hooked app.cHunterAttackPower:calcOnHitAttackPower")
        end

        local m_attr = atk_tdef:get_method("calcOnHitAttrPower")
        if m_attr then
            sdk.hook(m_attr, nil, function(retval)
                local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_attr
                if h then
                    local ok, res = pcall(h, retval)
                    if ok and res ~= nil then return res end
                end
                return retval
            end)
            ctx.log("Hooked app.cHunterAttackPower:calcOnHitAttrPower")
        end
    end

    local crit_tdef = sdk.find_type_definition("app.cHunterCritical")
    if crit_tdef then
        local m_crit = crit_tdef:get_method("calcOnHitCriticalRate")
        if m_crit then
            sdk.hook(m_crit, nil, function(retval)
                local h = _G.__MHW_RPG_COMBAT_HANDLERS and _G.__MHW_RPG_COMBAT_HANDLERS.on_crit
                if h then
                    local ok, res = pcall(h, retval)
                    if ok and res ~= nil then return res end
                end
                return retval
            end)
            ctx.log("Hooked app.cHunterCritical:calcOnHitCriticalRate")
        end
    end
end

local function check_enemy_captured(info, ch)
    local ok, res = pcall(function()
        local ctx_holder = info:get_Context()
        if ctx_holder then
            local em_ctx = ctx_holder:get_Em()
            if em_ctx then
                local cap_mod = em_ctx.Capture
                if cap_mod and cap_mod.get_IsCapture and cap_mod:get_IsCapture() then
                    return true
                end
            end
        end
        return false
    end)
    return (ok and res) and true or false
end

local function collect_enemy_infos(em)
    local out = {}
    local seen_ptr = {}
    local function add_from_list(list)
        if not list then return end
        local added = 0
        -- 1. Try list:get_Array() with indexed get_element(i) (never get_elements(), which stops at nil holes!)
        local ok_arr, arr = pcall(function() return list:get_Array() end)
        if ok_arr and arr then
            local ok_len, len = pcall(function() return arr:get_Length() end)
            if ok_len and type(len) == "number" and len > 0 then
                for i = 0, len - 1 do
                    local ok_el, it = pcall(arr.get_element, arr, i)
                    if ok_el and it then
                        local ptr = it:get_address()
                        if not seen_ptr[ptr] then
                            seen_ptr[ptr] = true
                            table.insert(out, it)
                            added = added + 1
                        end
                    end
                end
            end
        end
        -- 2. Fallback to list:get_Item(i) over 0..get_Count()-1
        if added == 0 then
            local ok_cnt, cnt = pcall(function() return list:get_Count() end)
            if ok_cnt and type(cnt) == "number" and cnt > 0 then
                for i = 0, cnt - 1 do
                    local ok_it, it = pcall(list.get_Item, list, i)
                    if ok_it and it then
                        local ptr = it:get_address()
                        if not seen_ptr[ptr] then
                            seen_ptr[ptr] = true
                            table.insert(out, it)
                        end
                    end
                end
            end
        end
    end

    local ok_l1, l1 = pcall(function() return em._EnemyList end)
    if ok_l1 and l1 then add_from_list(l1) end
    local ok_l2, l2 = pcall(function() return em._EnemyCharacterValidList end)
    if ok_l2 and l2 then add_from_list(l2) end
    return out
end

local function poll_enemies(ctx)
    if not sdk then return end
    local ok_em, em = pcall(sdk.get_managed_singleton, "app.EnemyManager")
    if not ok_em or not em then return end

    local elems = collect_enemy_infos(em)
    if not logged_enemy_list_diag then
        logged_enemy_list_diag = true
        ctx.log(string.format("[EnemyPoll] collected active=%d enemies", #elems))
    end
    if #elems == 0 then return end

    local wid = ctx.profile.equipped_weapon or "great_sword"
    local xp_rate = ctx.config.xp_rate_mult or 1.0
    local pscale = ctx.config.power_scale_mult or 1.0
    local now = os.clock()
    local player_recently_hit = (now - last_player_hit_time) <= 0.80
    local urgent_save = false
    local seen = {}

    for _, info in pairs(elems) do
        if info then
            pcall(function()
                local ok_ch, ch = pcall(info.get_Character, info)
                if ok_ch and ch then
                    local ok_hm, hm = pcall(ch.get_HealthMgr, ch)
                    if ok_hm and hm then
                        local ok_hp, hp = pcall(hm.get_Health, hm)
                        local ok_max, max_hp = pcall(hm.get_MaxHealth, hm)
                        local ok_dead, is_dead = pcall(hm.get_IsDead, hm)
                        local is_captured = check_enemy_captured(info, ch)
                        if ok_hp and ok_max and type(hp) == "number" and type(max_hp) == "number" and max_hp > 0 then
                            local key = tostring(ch:get_address())
                            seen[key] = true
                            local prev = enemy_tracker[key]
                            if not prev or math.abs((prev.max_hp or 0) - max_hp) > 5.0 then
                                -- New monster or reused heap address with genuinely different max_hp
                                enemy_tracker[key] = { hp = hp, max_hp = max_hp, dead = (is_dead or is_captured) and true or false }
                            else
                                if hp < prev.hp and not prev.dead and player_recently_hit then
                                    local dmg = prev.hp - hp
                                    local hit_xp = math.max(1, math.floor(dmg * 0.15))
                                    local leveled, lvls, gained = ctx.core.add_weapon_xp(ctx.profile, wid, hit_xp, xp_rate, pscale)
                                    ctx.ipc.mark_dirty()
                                    audit_log(ctx, string.format("ENEMY_HIT weapon=%s dmg=%.1f (hp %.1f->%.1f / %.1f) STR=%.1f DEX=%.1f INT=%.1f",
                                        wid, dmg, prev.hp, hp, max_hp,
                                        ctx.profile.stats.STR or 0, ctx.profile.stats.DEX or 0, ctx.profile.stats.INT or 0))
                                    if leveled then
                                        urgent_save = true
                                        ctx.log(string.format("LEVEL UP! %s -> Lv. %d (+%d)", wid, ctx.profile.weapons[wid].level, lvls))
                                    elseif dmg >= 20 then
                                        ctx.log(string.format("Hit %d dmg -> +%d %s XP", math.floor(dmg), gained, wid))
                                    end
                                end
                                if (is_dead or is_captured) and not prev.dead then
                                    prev.dead = true
                                    local rank = (max_hp >= 22000) and "tempered" or ((max_hp >= 14000) and "high" or "low")
                                    local kill_xp = ctx.core.calc_monster_xp(max_hp, rank, 0)
                                    if is_captured then
                                        kill_xp = math.floor(kill_xp * 1.15)
                                    end
                                    local leveled, lvls, gained = ctx.core.add_weapon_xp(ctx.profile, wid, kill_xp, xp_rate, pscale)
                                    ctx.profile.weapons[wid].kills = (ctx.profile.weapons[wid].kills or 0) + 1
                                    urgent_save = true
                                    ctx.log(string.format("Monster %s (MaxHP=%d, %s)! +%d %s XP",
                                        is_captured and "Captured" or "Slain", math.floor(max_hp), rank, gained, wid))
                                    if leveled then
                                        ctx.log(string.format("LEVEL UP! %s -> Lv. %d (+%d)", wid, ctx.profile.weapons[wid].level, lvls))
                                    end
                                end
                                prev.hp = hp
                                prev.max_hp = max_hp
                            end
                        end
                    end
                end
            end)
        end
    end

    -- Prune despawned enemies so reused heap addresses never stay stuck as dead
    for key in pairs(enemy_tracker) do
        if not seen[key] then
            enemy_tracker[key] = nil
        end
    end

    if urgent_save then
        ctx.ipc.write_save(ctx.profile)
    end
end

function CombatHooks.init(ctx)
    install_damage_hooks(ctx)
    ctx.log("CombatHooks initialized (UpdateBehavior thread-safe + superhuman skills active)")
end

function CombatHooks.on_frame(ctx)
    local hunter = get_hunter_character()
    if not hunter then return end

    local now = os.clock()

    -- 1. Live Equipped Weapon Detection
    local ok_wt, wt = pcall(hunter.get_WeaponType, hunter)
    if ok_wt and wt ~= nil then
        local wid = WEAPON_TYPE_MAP[wt]
        if wid and wid ~= ctx.profile.equipped_weapon then
            ctx.profile.equipped_weapon = wid
            if last_weapon_id ~= wid then
                last_weapon_id = wid
                ctx.log("Equipped weapon -> " .. wid .. " (type=" .. tostring(wt) .. ")")
                ctx.ipc.write_save(ctx.profile)
            end
        end
    end

    -- Weapon drawn state
    local ok_drawn, is_drawn = pcall(function() return hunter._IsWeaponOn end)
    local weapon_drawn = ok_drawn and is_drawn and true or false

    -- 2. Run Speed Multiplier (Slider * AGI bonus), capped at 4.0x vanilla speed
    -- Hunter: only apply when weapon is sheathed so dodges, attack lunges, and knockback stay normal.
    -- Seikret Mount: apply ActionRootTransRate / StateRootTransRate only (never also BaseMotionSpeed, which squares it).
    local agi_bonus = 1.0 + ((ctx.profile.derived.move_speed_pct or 0) / 100.0)
    local target_mult = math.min(4.0, (ctx.config.run_speed_mult or 1.0) * agi_bonus)
    local porter = get_master_porter()
    if math.abs(target_mult - 1.0) > 0.01 then
        if Vector3f then
            local v = Vector3f.new(target_mult, 1.0, target_mult)
            if not weapon_drawn then
                pcall(hunter.set_ActionRootTransRate, hunter, v)
                speed_was_modified = true
            elseif speed_was_modified then
                pcall(hunter.set_ActionRootTransRate, hunter, Vector3f.new(1.0, 1.0, 1.0))
                speed_was_modified = false
            end
            if porter then
                pcall(porter.set_ActionRootTransRate, porter, v)
                pcall(porter.set_StateRootTransRate, porter, v)
                porter_speed_was_modified = true
            end
        end
    else
        if speed_was_modified then
            if Vector3f then pcall(hunter.set_ActionRootTransRate, hunter, Vector3f.new(1.0, 1.0, 1.0)) end
            speed_was_modified = false
        end
        if porter_speed_was_modified and porter then
            if Vector3f then
                local one = Vector3f.new(1.0, 1.0, 1.0)
                pcall(porter.set_ActionRootTransRate, porter, one)
                pcall(porter.set_StateRootTransRate, porter, one)
            end
            porter_speed_was_modified = false
        end
    end

    -- 2b. DEX -> Attack Animation Speed (active when weapon is drawn, capped at 1.50x to prevent physics/yeet glitches)
    local dex_spd_pct = ctx.profile.derived.attack_speed_pct or 0
    if weapon_drawn and dex_spd_pct > 0.5 then
        local atk_mult = math.min(1.50, 1.0 + (dex_spd_pct / 100.0))
        pcall(hunter.set_ActionMotionSpeed, hunter, atk_mult)
        pcall(hunter.set_SubActionMotionSpeed, hunter, atk_mult)
        atk_speed_was_modified = true
    elseif atk_speed_was_modified then
        pcall(hunter.set_ActionMotionSpeed, hunter, 1.0)
        pcall(hunter.set_SubActionMotionSpeed, hunter, 1.0)
        atk_speed_was_modified = false
    end

    -- 2c. Monster Mount XP detection (edge-triggered with 20s cooldown)
    local is_riding_enemy = false
    if hunter.get_IsRideEnemy then
        local ok_r, r = pcall(hunter.get_IsRideEnemy, hunter)
        if ok_r and r then is_riding_enemy = true end
    elseif hunter.get_IsBattleRide then
        local ok_r, r = pcall(hunter.get_IsBattleRide, hunter)
        if ok_r and r then is_riding_enemy = true end
    end
    if is_riding_enemy and not was_riding_enemy and (now - last_mount_xp_time >= 20.0) then
        last_mount_xp_time = now
        local wid = ctx.profile.equipped_weapon or "great_sword"
        local xp_rate = ctx.config.xp_rate_mult or 1.0
        local pscale = ctx.config.power_scale_mult or 1.0
        local w_lvl, _, w_xp = ctx.core.add_weapon_xp(ctx.profile, wid, 180, xp_rate, pscale)
        local a_lvl, _, a_xp = ctx.core.add_skill_xp(ctx.profile, "athletics", 40, xp_rate, pscale)
        ctx.ipc.mark_dirty()
        ctx.log(string.format("Monster Mounted! +%d %s XP, +%d Athletics XP%s",
            w_xp, wid, a_xp, (w_lvl or a_lvl) and " [LEVEL UP!]" or ""))
    end
    was_riding_enemy = is_riding_enemy

    -- 2d. VIT -> Extra Max HP & AGI -> Stamina Rates (refreshed every 2s)
    if now - last_vital_refresh >= 2.0 then
        last_vital_refresh = now

        local ok_hh_live, hh_live = pcall(hunter.get_HunterHealth, hunter)
        if ok_hh_live and hh_live then
            local hp_bonus = ctx.profile.derived.max_hp_bonus or 0
            if hp_bonus > 0.5 then
                pcall(hh_live.set_SkillExtraMaxHealth, hh_live, hp_bonus)
                pcall(hh_live.updateMaxHealth, hh_live)
                hp_bonus_was_modified = true
            elseif hp_bonus_was_modified then
                pcall(hh_live.set_SkillExtraMaxHealth, hh_live, 0.0)
                pcall(hh_live.updateMaxHealth, hh_live)
                hp_bonus_was_modified = false
            end
        end

        local ok_hs_live, hs_live = pcall(hunter.get_HunterStamina, hunter)
        if ok_hs_live and hs_live then
            local stam_save = math.min(75.0, ctx.profile.derived.stamina_save_pct or 0)
            local use_rate = math.max(0.25, 1.0 - (stam_save / 100.0))
            pcall(hs_live.set_UseStaminaRateContinuous, hs_live, use_rate)
            pcall(hs_live.set_UseStaminaRateTrigger, hs_live, use_rate)
            pcall(hs_live.set_StaminaRecoveryRate, hs_live, 1.0 + (stam_save / 200.0))
        end
    end

    -- 3. Snapshot live weapon stats (Before -> After) for dashboard
    local ok_st, st = pcall(hunter.get_HunterStatus, hunter)
    if ok_st and st then
        local base_raw, base_elem, base_aff, current_hp = 0, 0, 0, 100
        local ok_ap, ap = pcall(st.get_AttackPower, st)
        if ok_ap and ap then
            local ok1, r = pcall(ap.get_CurrentAttackPower, ap)
            local ok2, e = pcall(ap.get_CurrentAttrPower, ap)
            if ok1 and type(r) == "number" then base_raw = math.floor(r * 10 + 0.5) / 10 end
            if ok2 and type(e) == "number" then base_elem = math.floor(e * 10 + 0.5) / 10 end
        end
        local ok_cr, cr = pcall(st.get_CriticalRate, st)
        if ok_cr and cr then
            local ok3, c = pcall(cr.get_CurrentCriticalRate, cr)
            if ok3 and type(c) == "number" then base_aff = math.floor(c * 10 + 0.5) / 10 end
        end
        local ok_hh, hh = pcall(st.get_Health, st)
        if ok_hh and hh then
            local ok_hm, hm = pcall(hh.get_HealthMgr, hh)
            if ok_hm and hm then
                local ok5, mh = pcall(hm.get_MaxHealth, hm)
                if ok5 and type(mh) == "number" then current_hp = math.floor(mh * 10 + 0.5) / 10 end
            end
        end
        local raw_pct = ctx.profile.derived.true_raw_pct or 0
        local elem_pct = ctx.profile.derived.element_pct or 0
        local aff_add = ctx.profile.derived.affinity_pct or 0
        local hp_add = ctx.profile.derived.max_hp_bonus or 0
        local base_hp = math.max(100, math.floor((current_hp - hp_add) * 10 + 0.5) / 10)
        ctx.profile.live_weapon = {
            base_raw = base_raw,
            after_raw = math.floor((base_raw * (1.0 + raw_pct / 100.0)) * 10 + 0.5) / 10,
            base_elem = base_elem,
            after_elem = math.floor((base_elem * (1.0 + elem_pct / 100.0)) * 10 + 0.5) / 10,
            base_aff = base_aff,
            after_aff = math.min(100, math.floor((base_aff + aff_add) * 10 + 0.5) / 10),
            base_hp = base_hp,
            after_hp = current_hp,
        }
    end

    -- 4. Flush buffered audit logs once per second
    if now - last_audit_flush >= 1.0 then
        last_audit_flush = now
        flush_audit_log()
    end

    -- 5. Poll enemies for hit/kill/capture XP every 0.25s
    if now - last_enemy_poll >= 0.25 then
        last_enemy_poll = now
        poll_enemies(ctx)
    end
end

return CombatHooks
