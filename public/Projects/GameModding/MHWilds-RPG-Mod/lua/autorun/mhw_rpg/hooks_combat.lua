-- Combat, Equipped Weapon Detection, Stat Scaling, Mount Speed & Enemy XP Hooks
local CombatHooks = {}

local last_weapon_id = nil
local speed_was_modified = false
local porter_speed_was_modified = false
local atk_speed_was_modified = false
local last_vital_refresh = 0
local enemy_tracker = {}
local last_enemy_poll = 0
local logged_enemy_list_diag = false

local function audit_log(ctx, line)
    if not ctx or not ctx.config or not ctx.config.dev_logging then return end
    local f = io.open("rpg_mod/damage_audit.log", "a")
    if f then
        f:write(os.date("[%H:%M:%S] ") .. line .. "\n")
        f:close()
    end
end

local function to_signed_i32(ptr)
    local raw = sdk.to_int64(ptr) & 0xFFFFFFFF
    if raw >= 0x80000000 then
        return raw - 0x100000000
    end
    return raw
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

local function install_damage_hooks(ctx)
    _G.__MHW_RPG_CTX = ctx
    if not sdk or not sdk.hook then return end

    -- Delegate handlers so soft hot-reloads always execute the latest guarded logic
    _G.__MHW_RPG_COMBAT_HANDLERS = {
        on_atk = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived or not c.config then return retval end
            local raw_pct = (c.profile.derived.true_raw_pct or 0) * (c.config.power_scale_mult or 1.0)
            local base = sdk.to_float(retval)
            local final_val = (raw_pct > 0) and (base * (1.0 + raw_pct / 100.0)) or base
            audit_log(c, string.format("calcOnHitAttackPower weapon=%s STR=%.1f raw_pct=+%.2f%% power_scale=%.2fx -> final_atk=%.2f",
                tostring(c.profile.equipped_weapon), c.profile.stats.STR or 0,
                c.profile.derived.true_raw_pct or 0, c.config.power_scale_mult or 1.0, final_val))
            if raw_pct > 0 then return sdk.float_to_ptr(final_val) end
            return retval
        end,
        on_attr = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived or not c.config then return retval end
            local elem_pct = (c.profile.derived.element_pct or 0) * (c.config.power_scale_mult or 1.0)
            local base = sdk.to_float(retval)
            local final_val = (elem_pct > 0) and (base * (1.0 + elem_pct / 100.0)) or base
            audit_log(c, string.format("calcOnHitAttrPower weapon=%s INT=%.1f elem_pct=+%.2f%% -> final_attr=%.2f",
                tostring(c.profile.equipped_weapon), c.profile.stats.INT or 0,
                c.profile.derived.element_pct or 0, final_val))
            if elem_pct > 0 then return sdk.float_to_ptr(final_val) end
            return retval
        end,
        on_crit = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived or not c.config then return retval end
            local aff_bonus = math.floor((c.profile.derived.affinity_pct or 0) * (c.config.power_scale_mult or 1.0))
            local base = to_signed_i32(retval)
            local final_val = (aff_bonus > 0) and math.min(100, base + aff_bonus) or base
            audit_log(c, string.format("calcOnHitCriticalRate weapon=%s DEX=%.1f aff_bonus=+%.2f%% -> final_crit=%d%%",
                tostring(c.profile.equipped_weapon), c.profile.stats.DEX or 0,
                c.profile.derived.affinity_pct or 0, final_val))
            if aff_bonus > 0 then return sdk.to_ptr(final_val) end
            return retval
        end,
        on_crit_dmg = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.derived or not c.config then return retval end
            local cd_pct = (c.profile.derived.crit_damage_pct or 0) * (c.config.power_scale_mult or 1.0)
            if cd_pct > 0 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(base + (cd_pct / 100.0))
            end
            return retval
        end,
        on_def = function(retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.stats or not c.profile.derived or not c.config then return retval end
            local vit = c.profile.stats.VIT or 0
            local dr_pct = c.profile.derived.damage_reduction_pct or 0
            local pscale = c.config.power_scale_mult or 1.0
            if vit > 0 then
                local base = sdk.to_float(retval)
                return sdk.float_to_ptr(base * (1.0 + (dr_pct / 100.0)) + (vit * 1.5 * pscale))
            end
            return retval
        end,
        on_earplug = function(ear_lv, retval)
            local c = _G.__MHW_RPG_CTX
            if not c or not c.profile or not c.profile.stats or not c.config then return retval end
            local eff_vit = (c.profile.stats.VIT or 0) * (c.config.power_scale_mult or 1.0)
            local resist_lv = (eff_vit >= 50) and 3 or ((eff_vit >= 30) and 2 or ((eff_vit >= 15) and 1 or 0))
            if resist_lv > 0 and ear_lv <= resist_lv then
                if c.log then
                    c.log(string.format("Shrugged off roar Lv.%d (VIT Roar Resist Lv.%d)!", ear_lv, resist_lv))
                end
                return sdk.to_ptr(1)
            end
            return retval
        end,
    }

    if not _G.__MHW_RPG_EARPLUG_HOOKED then
        _G.__MHW_RPG_EARPLUG_HOOKED = true
        local skill_tdef = sdk.find_type_definition("app.cHunterSkill")
        if skill_tdef then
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

local function poll_enemies(ctx)
    if not sdk then return end
    local ok_em, em = pcall(sdk.get_managed_singleton, "app.EnemyManager")
    if not ok_em or not em then return end

    local ok_list, list = pcall(function() return em._EnemyList end)
    if not ok_list or not list then
        ok_list, list = pcall(em.get_EnemyCharacterValidList_Old, em)
    end
    if not ok_list or not list then return end

    local ok_cap, count = pcall(function() return list:get_Capacity() end)
    if not ok_cap or type(count) ~= "number" or count <= 0 then
        ok_cap, count = pcall(function() return list:get_Count() end)
    end
    if not ok_cap or type(count) ~= "number" then
        ok_cap, count = pcall(function() return list.Count end)
    end
    if not logged_enemy_list_diag then
        logged_enemy_list_diag = true
        local td = list.get_type_definition and list:get_type_definition()
        ctx.log(string.format("[EnemyPoll] list=%s capacity=%s", tostring(td and td:get_full_name() or "?"), tostring(count)))
    end
    if not ok_cap or type(count) ~= "number" then return end

    local wid = ctx.profile.equipped_weapon or "great_sword"
    local xp_rate = ctx.config.xp_rate_mult or 1.0
    local dirty = false
    local seen = {}

    for i = 0, count - 1 do
        local ok_it, info = pcall(function() return list:get_Item(i) end)
        if ok_it and info then
            local ok_ch, ch = pcall(info.get_Character, info)
            if ok_ch and ch then
                local ok_hm, hm = pcall(ch.get_HealthMgr, ch)
                if ok_hm and hm then
                    local ok_hp, hp = pcall(hm.get_Health, hm)
                    local ok_max, max_hp = pcall(hm.get_MaxHealth, hm)
                    local ok_dead, is_dead = pcall(hm.get_IsDead, hm)
                    if ok_hp and ok_max and max_hp > 0 then
                        local key = tostring(ch:get_address())
                        seen[key] = true
                        local prev = enemy_tracker[key]
                        if not prev or math.abs((prev.max_hp or 0) - max_hp) > 5.0 then
                            -- New monster or reused heap address with genuinely different max_hp
                            enemy_tracker[key] = { hp = hp, max_hp = max_hp, dead = is_dead and true or false }
                        else
                            if hp < prev.hp and not prev.dead then
                                local dmg = prev.hp - hp
                                local hit_xp = math.max(1, math.floor(dmg * 0.15))
                                local leveled, lvls, gained = ctx.core.add_weapon_xp(ctx.profile, wid, hit_xp, xp_rate)
                                dirty = true
                                audit_log(ctx, string.format("ENEMY_HIT weapon=%s dmg=%.1f (hp %.1f->%.1f / %.1f) STR=%.1f DEX=%.1f INT=%.1f",
                                    wid, dmg, prev.hp, hp, max_hp,
                                    ctx.profile.stats.STR or 0, ctx.profile.stats.DEX or 0, ctx.profile.stats.INT or 0))
                                if leveled then
                                    ctx.log(string.format("LEVEL UP! %s -> Lv. %d (+%d)", wid, ctx.profile.weapons[wid].level, lvls))
                                elseif dmg >= 20 then
                                    ctx.log(string.format("Hit %d dmg -> +%d %s XP", math.floor(dmg), gained, wid))
                                end
                            end
                            if is_dead and not prev.dead then
                                prev.dead = true
                                local rank = (max_hp >= 22000) and "tempered" or ((max_hp >= 14000) and "high" or "low")
                                local kill_xp = ctx.core.calc_monster_xp(max_hp, rank, 0)
                                local leveled, lvls, gained = ctx.core.add_weapon_xp(ctx.profile, wid, kill_xp, xp_rate)
                                ctx.profile.weapons[wid].kills = (ctx.profile.weapons[wid].kills or 0) + 1
                                dirty = true
                                ctx.log(string.format("Monster Slain (MaxHP=%d, %s)! +%d %s XP", math.floor(max_hp), rank, gained, wid))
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
        end
    end

    -- Prune despawned enemies so reused heap addresses never stay stuck as dead
    for key in pairs(enemy_tracker) do
        if not seen[key] then
            enemy_tracker[key] = nil
        end
    end

    if dirty then
        ctx.ipc.write_save(ctx.profile)
    end
end

function CombatHooks.init(ctx)
    install_damage_hooks(ctx)
    ctx.log("CombatHooks initialized (UpdateBehavior thread-safe + all combat stats active)")
end

function CombatHooks.on_frame(ctx)
    local hunter = get_hunter_character()
    if not hunter then return end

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

    -- 2. Run Speed Multiplier (Slider * AGI bonus) — Hunter AND Seikret Mount
    local agi_bonus = 1.0 + ((ctx.profile.derived.move_speed_pct or 0) / 100.0)
    local target_mult = (ctx.config.run_speed_mult or 1.0) * agi_bonus
    local porter = get_master_porter()
    if math.abs(target_mult - 1.0) > 0.01 then
        if Vector3f then
            local v = Vector3f.new(target_mult, 1.0, target_mult)
            pcall(hunter.set_ActionRootTransRate, hunter, v)
            speed_was_modified = true
            if porter then
                pcall(porter.set_ActionRootTransRate, porter, v)
                pcall(porter.set_StateRootTransRate, porter, v)
                pcall(porter.set_BaseMotionSpeed, porter, target_mult)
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
            pcall(porter.set_BaseMotionSpeed, porter, 1.0)
            porter_speed_was_modified = false
        end
    end

    -- 2b. DEX -> Attack Animation Speed (active when weapon is drawn, on foot or mounted)
    local ok_drawn, is_drawn = pcall(function() return hunter._IsWeaponOn end)
    local dex_spd_pct = (ctx.profile.derived.attack_speed_pct or 0) * (ctx.config.power_scale_mult or 1.0)
    if ok_drawn and is_drawn and dex_spd_pct > 0.5 then
        local atk_mult = 1.0 + (dex_spd_pct / 100.0)
        pcall(hunter.set_ActionMotionSpeed, hunter, atk_mult)
        pcall(hunter.set_SubActionMotionSpeed, hunter, atk_mult)
        atk_speed_was_modified = true
    elseif atk_speed_was_modified then
        pcall(hunter.set_ActionMotionSpeed, hunter, 1.0)
        pcall(hunter.set_SubActionMotionSpeed, hunter, 1.0)
        atk_speed_was_modified = false
    end

    -- 2c. VIT -> Extra Max HP & AGI -> Stamina Rates (refreshed every 2s so quest/cart/meal never clears them)
    local now = os.clock()
    if now - last_vital_refresh >= 2.0 then
        last_vital_refresh = now
        local pscale = ctx.config.power_scale_mult or 1.0

        local ok_hh_live, hh_live = pcall(hunter.get_HunterHealth, hunter)
        if ok_hh_live and hh_live then
            local hp_bonus = (ctx.profile.derived.max_hp_bonus or 0) * pscale
            if hp_bonus > 0.5 then
                pcall(hh_live.set_SkillExtraMaxHealth, hh_live, hp_bonus)
                pcall(hh_live.updateMaxHealth, hh_live)
            end
        end

        local ok_hs_live, hs_live = pcall(hunter.get_HunterStamina, hunter)
        if ok_hs_live and hs_live then
            local stam_save = math.min(75.0, (ctx.profile.derived.stamina_save_pct or 0) * pscale)
            local use_rate = math.max(0.25, 1.0 - (stam_save / 100.0))
            pcall(hs_live.set_UseStaminaRateContinuous, hs_live, use_rate)
            pcall(hs_live.set_UseStaminaRateTrigger, hs_live, use_rate)
            pcall(hs_live.set_StaminaRecoveryRate, hs_live, 1.0 + (stam_save / 200.0))
        end
    end

    -- 3. Snapshot live weapon stats (Before -> After) for dashboard
    local ok_st, st = pcall(hunter.get_HunterStatus, hunter)
    if ok_st and st then
        local pscale = ctx.config.power_scale_mult or 1.0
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
        local raw_pct = (ctx.profile.derived.true_raw_pct or 0) * pscale
        local elem_pct = (ctx.profile.derived.element_pct or 0) * pscale
        local aff_add = (ctx.profile.derived.affinity_pct or 0) * pscale
        local hp_add = (ctx.profile.derived.max_hp_bonus or 0) * pscale
        -- current_hp already includes SkillExtraMaxHealth, so subtract hp_add for accurate Before -> After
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

    -- 4. Poll enemies for hit/kill XP every 0.25s
    if now - last_enemy_poll >= 0.25 then
        last_enemy_poll = now
        poll_enemies(ctx)
    end
end

return CombatHooks
