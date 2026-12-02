-- Instant Carve (Hagitori + pickupItem popup), Endemic Auto-Collect (cEmModuleCollect),
-- Proximity Auto-Gather (Mining / Bone / Botany), Athletics traversal XP,
-- Partbreak / Wound Drop / Manual Carve & Gather XP, and Global Loot Tracker
local QoLHooks = {}

local cooldowns = {}
local last_player_pos = nil
local dist_accum = 0
_G.__MHW_RPG_LOOTED_ICS = _G.__MHW_RPG_LOOTED_ICS or {}
_G.__MHW_RPG_CARVED_EMS = _G.__MHW_RPG_CARVED_EMS or {}
_G.__MHW_RPG_COLLECTED_EMS = _G.__MHW_RPG_COLLECTED_EMS or {}
_G.__MHW_RPG_LOOT_LOG = _G.__MHW_RPG_LOOT_LOG or {}
_G.__MHW_RPG_LOOT_TOTALS = _G.__MHW_RPG_LOOT_TOTALS or {}

local item_util_send_method = nil
local item_util_pickup_method = nil
local item_def_name_method = nil

local function get_item_methods()
    if not sdk then return nil, nil, nil end
    if not item_util_send_method or not item_util_pickup_method then
        local tdef = sdk.find_type_definition("app.ItemUtil")
        if tdef then
            item_util_send_method = tdef:get_method("sendItemToBox")
            item_util_pickup_method = tdef:get_method("pickupItem")
        end
    end
    if not item_def_name_method then
        local idef = sdk.find_type_definition("app.ItemDef")
        if idef then
            item_def_name_method = idef:get_method("NameString")
        end
    end
    return item_util_send_method, item_util_pickup_method, item_def_name_method
end

local function get_item_name(item_id)
    if type(item_id) ~= "number" or item_id <= 0 then return "Unknown Item" end
    local _, _, name_m = get_item_methods()
    if name_m then
        local ok, str = pcall(name_m.call, name_m, nil, item_id)
        if ok and str and tostring(str) ~= "" then
            return tostring(str)
        end
    end
    return "Item #" .. tostring(item_id)
end

local function classify_skill_by_item_and_node(item_name, owner_name)
    local lower_item = string.lower(tostring(item_name or ""))
    local lower_node = string.lower(tostring(owner_name or ""))

    -- Mining keywords (works across all maps & outcrops)
    for _, kw in ipairs({ "ore", "crystal", "stone", "shard", "fulgurite", "pebble", "wylk", "copper", "flint", "machalite", "dragonite", "carbalite", "fucium", "gracium", "earth", "iron", "coral", "amber", "relic", "chalice", "mine" }) do
        if string.find(lower_item, kw, 1, true) or string.find(lower_node, kw, 1, true) then
            return "mining", "Mining"
        end
    end
    -- Bone Gathering keywords
    for _, kw in ipairs({ "bone", "skull", "fossil", "marrow", "remains" }) do
        if string.find(lower_item, kw, 1, true) or string.find(lower_node, kw, 1, true) then
            return "bone_gathering", "Bone Gathering"
        end
    end
    return "botany", "Botany"
end

local function record_loot(item_id, qty, source)
    local name = get_item_name(item_id)
    local count = (type(qty) == "number" and qty > 0) and qty or 1
    table.insert(_G.__MHW_RPG_LOOT_LOG, {
        time = os.date("%H:%M:%S"),
        item_id = item_id,
        name = name,
        qty = count,
        source = source or "Pickup",
    })
    if #_G.__MHW_RPG_LOOT_LOG > 120 then
        table.remove(_G.__MHW_RPG_LOOT_LOG, 1)
    end
    _G.__MHW_RPG_LOOT_TOTALS[name] = (_G.__MHW_RPG_LOOT_TOTALS[name] or 0) + count
    return name
end

local LOG_TYPE_LABELS = {
    [8]  = "Gather",
    [9]  = "Endemic",
    [10] = "Carve",
    [12] = "Partbreak",
    [13] = "Drop",
    [14] = "Carve",
}

local function award_loot_event_xp(log_type, item_id, qty)
    local c = _G.__MHW_RPG_CTX
    if not c or not c.core or not c.profile or not c.config then return end
    local wid = c.profile.equipped_weapon or "great_sword"
    local xp_rate = c.config.xp_rate_mult or 1.0
    local pscale = c.config.power_scale_mult or 1.0
    local count = (type(qty) == "number" and qty > 0) and qty or 1

    if log_type == 12 then
        -- Part Break bonus weapon XP
        local leveled, _, gained = c.core.add_weapon_xp(c.profile, wid, 250 * count, xp_rate, pscale)
        if c.ipc then c.ipc.mark_dirty() end
        if c.log then
            c.log(string.format("Part Break! +%d %s XP%s", gained, wid, leveled and " [LEVEL UP!]" or ""))
        end
    elseif log_type == 13 then
        -- Wound Pop / Monster Drop bonus weapon XP
        local leveled, _, gained = c.core.add_weapon_xp(c.profile, wid, 100 * count, xp_rate, pscale)
        if c.ipc then c.ipc.mark_dirty() end
        if c.log then
            c.log(string.format("Wound/Drop! +%d %s XP%s", gained, wid, leveled and " [LEVEL UP!]" or ""))
        end
    elseif (log_type == 10 or log_type == 14) and not c.config.instant_carve then
        -- Manual carve XP when instant_carve is toggled off
        local leveled, _, gained = c.core.add_skill_xp(c.profile, "carving", 40 * count, xp_rate, pscale)
        if c.ipc then c.ipc.mark_dirty() end
        if c.log then
            c.log(string.format("Manual Carve (+%d Carving XP)%s", gained, leveled and " [LEVEL UP!]" or ""))
        end
    elseif (log_type == 8 or log_type == 9) and not c.config.auto_gather then
        -- Manual gathering XP when auto_gather is toggled off
        local item_name = get_item_name(item_id)
        local skill_id, skill_label = classify_skill_by_item_and_node(item_name, "")
        local leveled, _, gained = c.core.add_skill_xp(c.profile, skill_id, 25 * count, xp_rate, pscale)
        if c.ipc then c.ipc.mark_dirty() end
        if c.log then
            c.log(string.format("Gathered %s (+%d %s XP)%s", item_name, gained, skill_label, leveled and " [LEVEL UP!]" or ""))
        end
    end
end

local function install_qol_hooks()
    if not sdk or not sdk.hook then return end

    if not _G.__MHW_RPG_QOL_DISP_HOOK then
        _G.__MHW_RPG_QOL_DISP_HOOK = true
        local ic_tdef = sdk.find_type_definition("app.InteractController")
        if ic_tdef then
            local m_disp = ic_tdef:get_method("getEnableDisp")
            if m_disp then
                sdk.hook(m_disp,
                    function(args)
                        -- Store raw integer pointer key (zero managed-object or string allocation per frame)
                        thread.get_hook_storage()["this_ic_ptr"] = args[2] and sdk.to_int64(args[2]) or 0
                    end,
                    function(retval)
                        local ptr = thread.get_hook_storage()["this_ic_ptr"]
                        if ptr and ptr ~= 0 and _G.__MHW_RPG_LOOTED_ICS[ptr] then
                            return sdk.to_ptr(0)
                        end
                        return retval
                    end
                )
            end
        end
    end

    -- Global Loot Tracker & Event XP hooks on ItemUtil:pickupItem + ItemUtil:pickItemFromEnemy
    _G.__MHW_RPG_RECORD_LOOT = record_loot
    _G.__MHW_RPG_AWARD_LOOT_XP = award_loot_event_xp

    if not _G.__MHW_RPG_LOOT_TRACK_HOOK then
        _G.__MHW_RPG_LOOT_TRACK_HOOK = true
        local iu_tdef = sdk.find_type_definition("app.ItemUtil")
        if iu_tdef then
            local m_pu = iu_tdef:get_method("pickupItem")
            if m_pu then
                sdk.hook(m_pu, function(args)
                    pcall(function()
                        if not args[2] or not args[3] or not args[5] then return end
                        local item_id = sdk.to_int64(args[2]) & 0xFFFFFFFF
                        local num = sdk.to_int64(args[3]) & 0xFFFF
                        local log_type = sdk.to_int64(args[5]) & 0xFF
                        local src = LOG_TYPE_LABELS[log_type] or "Pickup"
                        local qty = num > 0 and num or 1
                        if _G.__MHW_RPG_RECORD_LOOT and item_id > 0 then
                            _G.__MHW_RPG_RECORD_LOOT(item_id, qty, src)
                        end
                        if _G.__MHW_RPG_AWARD_LOOT_XP and item_id > 0 then
                            _G.__MHW_RPG_AWARD_LOOT_XP(log_type, item_id, qty)
                        end
                    end)
                end, nil)
            end
        end
    end
    if not _G.__MHW_RPG_ENEMY_LOOT_HOOK then
        _G.__MHW_RPG_ENEMY_LOOT_HOOK = true
        local iu_tdef = sdk.find_type_definition("app.ItemUtil")
        if iu_tdef then
            local m_pe = iu_tdef:get_method("pickItemFromEnemy")
            if m_pe then
                sdk.hook(m_pe, function(args)
                    pcall(function()
                        if not args[2] or not args[4] or not args[5] then return end
                        local log_type = sdk.to_int64(args[2]) & 0xFF
                        local item_id = sdk.to_int64(args[4]) & 0xFFFFFFFF
                        local num = sdk.to_int64(args[5]) & 0xFFFF
                        local src = LOG_TYPE_LABELS[log_type] or "Carve"
                        local qty = num > 0 and num or 1
                        if _G.__MHW_RPG_RECORD_LOOT and item_id > 0 then
                            _G.__MHW_RPG_RECORD_LOOT(item_id, qty, src)
                        end
                        if _G.__MHW_RPG_AWARD_LOOT_XP and item_id > 0 then
                            _G.__MHW_RPG_AWARD_LOOT_XP(log_type, item_id, qty)
                        end
                    end)
                end, nil)
            end
        end
    end
end

local function get_player_pos_and_mount()
    if not sdk then return nil, false end
    local ok_pm, pm = pcall(sdk.get_managed_singleton, "app.PlayerManager")
    if not ok_pm or not pm then return nil, false end
    local ok_info, info = pcall(pm.getMasterPlayer, pm)
    if not ok_info or not info then return nil, false end
    local is_mounted = false
    if info.get_Character then
        local ok_ch, ch = pcall(info.get_Character, info)
        if ok_ch and ch and ch.get_IsRidePorter then
            local ok_rp, rp = pcall(ch.get_IsRidePorter, ch)
            if ok_rp and rp then is_mounted = true end
        end
    end
    local ok_obj, obj = pcall(info.get_Object, info)
    if not ok_obj or not obj then return nil, is_mounted end
    local ok_tr, tr = pcall(obj.get_Transform, obj)
    if not ok_tr or not tr then return nil, is_mounted end
    local ok_pos, pos = pcall(tr.get_Position, tr)
    if ok_pos and pos then return pos, is_mounted end
    return nil, is_mounted
end

local function dist_sq(a, b)
    local dx = (a.x or 0) - (b.x or 0)
    local dy = (a.y or 0) - (b.y or 0)
    local dz = (a.z or 0) - (b.z or 0)
    return dx * dx + dy * dy + dz * dz
end

local function extract_send_info_item(send_info)
    if not send_info then return 0, 1, 0 end
    local ok_id, item_id = pcall(function() return send_info.ItemId or (send_info.get_ItemId and send_info:get_ItemId()) end)
    local ok_num, item_num = pcall(function() return send_info.Num or (send_info.get_Num and send_info:get_Num()) end)
    local ok_eid, eid = pcall(send_info.get_EnemyId, send_info)
    local id = (ok_id and type(item_id) == "number") and item_id or 0
    local qty = (ok_num and type(item_num) == "number" and item_num > 0) and item_num or 1
    local em_id = (ok_eid and type(eid) == "number") and eid or 0
    return id, qty, em_id
end

local function roll_luck_bonus(ctx, item_id, em_id, log_type)
    if not item_id or item_id <= 0 then return 0 end
    local luck_pct = ctx.profile.derived.bonus_loot_pct or 0
    if luck_pct <= 0 then return 0 end
    local guaranteed = math.floor(luck_pct / 100.0)
    local rem = luck_pct - (guaranteed * 100.0)
    local extra = guaranteed + ((math.random() * 100.0 < rem) and 1 or 0)
    if extra > 0 then
        local _, pickup_m = get_item_methods()
        if pickup_m then
            pcall(pickup_m.call, pickup_m, nil, item_id, extra, em_id or 0, log_type or 8)
            ctx.log(string.format("[LUCK BONUS!] +%dx %s", extra, get_item_name(item_id)))
            return extra
        end
    end
    return 0
end

local function pop_and_deliver_gimmick(ctx, ic, max_pops)
    local delivered = 0
    local last_item_name = ""
    local send_m, pickup_m = get_item_methods()

    for _ = 1, (max_pops or 6) do
        local ok_rem, rem = pcall(ic.getReawrdItemDataRemainCount, ic, 0)
        if not ok_rem or type(rem) ~= "number" or rem <= 0 then break end

        local ok_pop, send_info = pcall(ic.popRewardItem, ic, 0)
        if not ok_pop or not send_info then break end

        local item_id, qty, em_id = extract_send_info_item(send_info)
        if item_id > 0 then last_item_name = get_item_name(item_id) end

        local ok_sent = false
        if pickup_m and item_id > 0 then
            ok_sent = pcall(pickup_m.call, pickup_m, nil, item_id, qty, em_id, 8) -- LOG_TYPE.FIELD
        end
        if not ok_sent and send_m then
            pcall(send_info.set_LogType, send_info, 8)
            ok_sent = pcall(send_m.call, send_m, nil, 7, send_info, true, em_id, true)
            if ok_sent and item_id > 0 then record_loot(item_id, qty, "Gather") end
        end
        if not ok_sent then
            ok_sent = pcall(send_info.getReward, send_info, true, false)
            if ok_sent and item_id > 0 then record_loot(item_id, qty, "Gather") end
        end
        if ok_sent then
            delivered = delivered + 1
            if item_id > 0 then roll_luck_bonus(ctx, item_id, em_id, 8) end
        else
            break
        end
    end
    return delivered, last_item_name
end

local function collect_qol_enemy_infos(em_mgr)
    local out = {}
    local seen_ptr = {}
    local function add_from_list(list)
        if not list then return end
        local added = 0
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

    local ok_l1, l1 = pcall(function() return em_mgr._EnemyList end)
    if ok_l1 and l1 then add_from_list(l1) end
    local ok_l2, l2 = pcall(function() return em_mgr._EnemyCharacterValidList end)
    if ok_l2 and l2 then add_from_list(l2) end
    return out
end

local function scan_enemies_for_qol(ctx, ppos)
    local ok_em, em_mgr = pcall(sdk.get_managed_singleton, "app.EnemyManager")
    if not ok_em or not em_mgr then return false end

    local elems = collect_qol_enemy_infos(em_mgr)
    if #elems == 0 then return false end

    local rad = ctx.config.gather_radius_m or 12.0
    local rad_sq = rad * rad
    local xp_rate = ctx.config.xp_rate_mult or 1.0
    local pscale = ctx.config.power_scale_mult or 1.0
    local urgent_save = false
    local did_endemic = false
    local seen_ems = {}
    local send_m, pickup_m = get_item_methods()

    local carve_diag_logged = _G.__MHW_RPG_CARVE_DIAG or {}
    _G.__MHW_RPG_CARVE_DIAG = carve_diag_logged

    for _, info in pairs(elems) do
        if info then
            pcall(function()
                local ok_ch, ctx_holder = pcall(info.get_Context, info)
                local ok_ec, em_ctx = false, nil
                if ok_ch and ctx_holder then ok_ec, em_ctx = pcall(ctx_holder.get_Em, ctx_holder) end
                if ok_ec and em_ctx then
                    local addr = tostring(em_ctx:get_address())
                    seen_ems[addr] = true

                    -- A) Instant Carve via Hagitori + RewardController -> ItemUtil.pickupItem
                    if ctx.config.instant_carve and not _G.__MHW_RPG_CARVED_EMS[addr] then
                        local ok_h, hag = pcall(function() return em_ctx.Hagitori end)
                        if ok_h and hag then
                            local ok_en, is_en = pcall(hag.get_IsEnableHagitori, hag)
                            local ok_done, is_done = pcall(function() return hag._IsPopCompleted end)
                            if ok_en and is_en and not (ok_done and is_done) then
                                local ok_rc, rc = pcall(function() return em_ctx.RewardController end)
                                if ok_rc and rc then
                                    local ok_pt, push_type = pcall(function() return hag._CurrentPushType end)
                                    local ptype = (ok_pt and type(push_type) == "number") and push_type or 0
                                    local ok_rt, reward_type = pcall(function() return hag._CurrentRewardType end)
                                    local rtype = (ok_rt and type(reward_type) == "number") and reward_type or 0
                                    local ok_rem, rem = pcall(rc.getRemainingRewardNum, rc, ptype, rtype)
                                    if not (ok_rem and type(rem) == "number" and rem > 0) then
                                        for try_pt = 0, 2 do
                                            for try_rt = 0, 5 do
                                                local ok_tr, tr = pcall(rc.getRemainingRewardNum, rc, try_pt, try_rt)
                                                if ok_tr and type(tr) == "number" and tr > 0 then
                                                    ptype = try_pt
                                                    rtype = try_rt
                                                    rem = tr
                                                    ok_rem = true
                                                    break
                                                end
                                            end
                                            if ok_rem and type(rem) == "number" and rem > 0 then break end
                                        end
                                    end
                                    local ok_num, hnum = pcall(function() return hag._HagitoriNum end)
                                    local to_pick = (ok_rem and type(rem) == "number" and rem > 0) and rem or ((ok_num and type(hnum) == "number" and hnum > 0) and hnum or 1)
                                    local picked = 0
                                    for _ = 1, math.min(to_pick, 8) do
                                        local carved_one = false
                                        local ok_pk, peek = pcall(rc.checkRewardItem, rc, ptype, rtype)
                                        if ok_pk and peek then
                                            local item_id, qty, em_id = extract_send_info_item(peek)
                                            if em_id > 0 then
                                                carved_one = pcall(rc.pickReward_Enemy, rc, em_id, ptype, rtype, 10, 1, -1, 0)
                                                if carved_one and item_id > 0 then
                                                    roll_luck_bonus(ctx, item_id, em_id, 10)
                                                end
                                            end
                                        end
                                        if not carved_one then
                                            local ok_pi, send_info = pcall(rc.pickRewardItem, rc, ptype, rtype)
                                            if ok_pi and send_info then
                                                local item_id, qty, em_id = extract_send_info_item(send_info)
                                                if pickup_m and item_id > 0 then
                                                    carved_one = pcall(pickup_m.call, pickup_m, nil, item_id, qty, em_id, 10)
                                                elseif send_m then
                                                    pcall(send_info.set_LogType, send_info, 10)
                                                    carved_one = pcall(send_m.call, send_m, nil, 7, send_info, false, em_id, false)
                                                    if carved_one and item_id > 0 then record_loot(item_id, qty, "Carve") end
                                                end
                                            end
                                        end
                                        if not carved_one then
                                            local ok_pr, pr_res = pcall(rc.pickReward, rc, ptype, rtype, 1)
                                            carved_one = ok_pr and pr_res ~= false and pr_res ~= nil
                                        end
                                        if carved_one then
                                            picked = picked + 1
                                        else
                                            break
                                        end
                                    end
                                    if picked > 0 then
                                        _G.__MHW_RPG_CARVED_EMS[addr] = true
                                        pcall(function()
                                            hag._IsPopCompleted = true
                                            hag._IsEnableHagitori = false
                                            hag._IsEnableHagitoriIgnorePopComplete = false
                                        end)
                                        local leveled, _, gained = ctx.core.add_skill_xp(ctx.profile, "carving", 40 * picked, xp_rate, pscale)
                                        ctx.ipc.mark_dirty()
                                        if leveled then urgent_save = true end
                                        ctx.log(string.format("Instant Carve (Hagitori) x%d (+%d Carving XP)%s", picked, gained, leveled and " [LEVEL UP!]" or ""))
                                    elseif not carve_diag_logged[addr] then
                                        carve_diag_logged[addr] = true
                                        ctx.log(string.format("[CarveDiag] 0 picked (pt=%d rt=%d rem=%s hnum=%s)", ptype, rtype, tostring(rem), tostring(hnum)))
                                    end
                                end
                            end
                        end
                    end

                    -- B) Endemic Life Auto-Collect via cEmModuleCollect (guarded & 1 per tick)
                    if not did_endemic and ctx.config.auto_gather and ppos and not _G.__MHW_RPG_COLLECTED_EMS[addr] then
                        local ok_col, col = pcall(function() return em_ctx.Collect end)
                        if ok_col and col then
                            local ok_act, is_active = pcall(col.get_IsActive, col)
                            local ok_c1, is_collectable = pcall(col.get_IsCollectable, col)
                            local ok_c2, is_collected = pcall(col.get_IsCollected, col)
                            if ok_act and is_active and ok_c1 and is_collectable and not is_collected then
                                local ok_ep, epos = pcall(info.get_Pos, info)
                                if ok_ep and epos and dist_sq(ppos, epos) <= rad_sq then
                                    local ok_rc2, rc2 = pcall(function() return col._RewardController end)
                                    local ok_rem2, rem2 = false, 0
                                    if ok_rc2 and rc2 then
                                        ok_rem2, rem2 = pcall(rc2.getRemainingRewardNum, rc2, 0, 0)
                                    end
                                    if ok_rem2 and type(rem2) == "number" and rem2 > 0 then
                                        _G.__MHW_RPG_COLLECTED_EMS[addr] = true
                                        local ok_pr = pcall(col.pickReward, col)
                                        if ok_pr then
                                            pcall(col.notifyCollected, col)
                                            pcall(col.disableCollect, col)
                                            local leveled, _, gained = ctx.core.add_skill_xp(ctx.profile, "botany", 25, xp_rate, pscale)
                                            ctx.ipc.mark_dirty()
                                            if leveled then urgent_save = true end
                                            did_endemic = true
                                            ctx.log(string.format("Auto-Collected Endemic (+%d Botany XP)%s", gained, leveled and " [LEVEL UP!]" or ""))
                                        end
                                    end
                                end
                            end
                        end
                    end
                end
            end)
        end
    end

    -- Prune despawned enemy addresses so reused heap memory is never skipped
    for addr in pairs(_G.__MHW_RPG_CARVED_EMS) do
        if not seen_ems[addr] then _G.__MHW_RPG_CARVED_EMS[addr] = nil end
    end
    for addr in pairs(_G.__MHW_RPG_COLLECTED_EMS) do
        if not seen_ems[addr] then _G.__MHW_RPG_COLLECTED_EMS[addr] = nil end
    end

    return urgent_save
end

function QoLHooks.init(ctx)
    _G.__MHW_RPG_CTX = ctx
    install_qol_hooks()
    ctx.log("QoLHooks initialized (Carve/Partbreak/Drop XP + Mining/Bone/Botany + Athletics + Loot Tracker)")
end

function QoLHooks.on_tick(ctx)
    if not sdk then return end

    local ppos, is_mounted = get_player_pos_and_mount()
    local urgent_save = false
    local pscale = ctx.config.power_scale_mult or 1.0

    -- 0. Athletics XP from on-foot traversal distance (excludes Seikret riding & fast travel)
    if ppos then
        if last_player_pos and not is_mounted then
            local d = math.sqrt(dist_sq(ppos, last_player_pos))
            if d > 0.2 and d < 12.0 then
                dist_accum = dist_accum + d
                if dist_accum >= 10.0 then
                    local chunks = math.floor(dist_accum / 10.0)
                    dist_accum = dist_accum - (chunks * 10.0)
                    local leveled, _, gained = ctx.core.add_skill_xp(ctx.profile, "athletics", 10 * chunks, ctx.config.xp_rate_mult or 1.0, pscale)
                    ctx.ipc.mark_dirty()
                    if leveled then
                        urgent_save = true
                        ctx.log(string.format("Athletics LEVEL UP! -> Lv. %d (+%d XP)", ctx.profile.skills.athletics.level, gained))
                    end
                end
            end
        end
        last_player_pos = { x = ppos.x, y = ppos.y, z = ppos.z }
    end

    if not ctx.config.auto_gather and not ctx.config.instant_carve then
        if urgent_save then ctx.ipc.write_save(ctx.profile) end
        return
    end

    if scan_enemies_for_qol(ctx, ppos) then urgent_save = true end

    -- C) Plants / Mushrooms / Bonepiles / Mining Outcrops via InteractManager
    -- Mission 5 ("Village of Whispering Winds") requires manual honey gather triggers
    local STORY_HONEY_MISSION_ID = 5
    local skip_gather_for_story = false
    local ok_mm, mm = pcall(sdk.get_managed_singleton, "app.MissionManager")
    if ok_mm and mm then
        local ok_mid, mid = pcall(mm.getEnableMainMissionID, mm)
        if ok_mid and mid == STORY_HONEY_MISSION_ID then skip_gather_for_story = true end
    end

    if ctx.config.auto_gather and ppos and not skip_gather_for_story then
        local ok_pm, pm = pcall(sdk.get_managed_singleton, "app.PlayerManager")
        local ok_im, im = false, nil
        if ok_pm and pm then ok_im, im = pcall(pm.get_InteractManager, pm) end
        local ok_list, list = false, nil
        if ok_im and im then ok_list, list = pcall(function() return im._InteractList end) end
        local ok_cnt, count = false, 0
        if ok_list and list then ok_cnt, count = pcall(function() return list:get_Count() end) end

        if ok_cnt and type(count) == "number" then
            local now = os.clock()
            local rad = ctx.config.gather_radius_m or 12.0
            local rad_sq = rad * rad
            local xp_rate = ctx.config.xp_rate_mult or 1.0
            local seen_ics = {}
            local did_gather = false

            for i = 0, count - 1 do
                local ok_ic, ic = pcall(function() return list:get_Item(i) end)
                if ok_ic and ic then
                    local ptr = ic:get_address()
                    seen_ics[ptr] = true

                    -- If a previously looted node has regrown (remain > 0), unhide it
                    local ok_rem, remain = pcall(ic.getReawrdItemDataRemainCount, ic, 0)
                    if ok_rem and type(remain) == "number" and remain > 0 and _G.__MHW_RPG_LOOTED_ICS[ptr] then
                        _G.__MHW_RPG_LOOTED_ICS[ptr] = nil
                    end

                    if not did_gather and (not cooldowns[ptr] or (now - cooldowns[ptr]) > 0.6) then
                        local ok_gm, gm = pcall(ic.get_Gimmick, ic)
                        if ok_gm and gm then
                            local ok_en, enabled = pcall(ic.isEnableInteract, ic)
                            if ok_en and enabled and ok_rem and type(remain) == "number" and remain > 0 then
                                local ok_opos, opos = pcall(ic.getObjectPosition, ic)
                                if ok_opos and opos and dist_sq(ppos, opos) <= rad_sq then
                                    cooldowns[ptr] = now
                                    local got, item_name = pop_and_deliver_gimmick(ctx, ic, 5)
                                    if got > 0 then
                                        _G.__MHW_RPG_LOOTED_ICS[ptr] = true
                                        local ok_own, own = pcall(ic.get_Owner, ic)
                                        local own_name = "?"
                                        if ok_own and own then
                                            local ok_n, n = pcall(own.get_Name, own)
                                            if ok_n and n then own_name = tostring(n) end
                                        end
                                        local ok_r2, rem_after = pcall(ic.getReawrdItemDataRemainCount, ic, 0)
                                        if ok_r2 and rem_after == 0 and not string.find(own_name, "Gm000_178", 1, true) then
                                            pcall(gm.requestChangeState, gm, 1)
                                        end
                                        local skill_id, skill_label = classify_skill_by_item_and_node(item_name, own_name)
                                        local leveled, _, gained = ctx.core.add_skill_xp(ctx.profile, skill_id, 25 * got, xp_rate, pscale)
                                        ctx.ipc.mark_dirty()
                                        if leveled then urgent_save = true end
                                        did_gather = true
                                        ctx.log(string.format("Auto-Gathered %s (%s) x%d (+%d %s XP)%s",
                                            item_name ~= "" and item_name or own_name, own_name, got, gained, skill_label,
                                            leveled and " [LEVEL UP!]" or ""))
                                    end
                                end
                            end
                        end
                    end
                end
            end

            -- Prune despawned InteractController addresses
            for ptr in pairs(_G.__MHW_RPG_LOOTED_ICS) do
                if not seen_ics[ptr] then _G.__MHW_RPG_LOOTED_ICS[ptr] = nil end
            end
            for ptr in pairs(cooldowns) do
                if not seen_ics[ptr] then cooldowns[ptr] = nil end
            end
        end
    end

    if urgent_save then
        ctx.ipc.write_save(ctx.profile)
    end
end

return QoLHooks
