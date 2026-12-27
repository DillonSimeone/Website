-- Atomic-friendly JSON IPC bridge between REFramework Lua and Express.js dashboard
local IPC = {}

local DATA_DIR = "rpg_mod"
local CONFIG_FILE = DATA_DIR .. "/config.json"
local STATE_FILE  = DATA_DIR .. "/state.json"
local SAVE_FILE   = DATA_DIR .. "/rpg_save.json"
local SAVE_BAK1   = DATA_DIR .. "/rpg_save.bak1.json"
local SAVE_BAK2   = DATA_DIR .. "/rpg_save.bak2.json"
local CMD_FILE    = DATA_DIR .. "/commands.json"

IPC.default_config = {
    version = 1,
    run_speed_mult = 1.0,
    xp_rate_mult = 1.0,
    power_scale_mult = 1.0,
    gather_radius_m = 12.0,
    instant_carve = true,
    auto_gather = true,
    skip_fishing = true,
    dev_logging = false,
}

local last_good_config = nil
local save_dirty = false
local last_save_time = 0
local save_corrupt_lock = false
local SAVE_DEBOUNCE_SEC = 5.0

local function copy_file(src, dst)
    local rf = io.open(src, "rb")
    if not rf then return false end
    local content = rf:read("*a")
    rf:close()
    if not content or #content < 2 then return false end
    local wf = io.open(dst, "wb")
    if not wf then return false end
    wf:write(content)
    wf:close()
    return true
end

local function copy_defaults()
    local copy = {}
    for k, v in pairs(IPC.default_config) do copy[k] = v end
    return copy
end

local function file_exists(path)
    local f = io.open(path, "r")
    if f then f:close(); return true end
    return false
end

local function safe_load_json(path, fallback)
    if not json or not json.load_file then return fallback end
    local ok, data = pcall(json.load_file, path)
    if ok and type(data) == "table" then
        return data
    end
    return fallback
end

local function safe_save_json(path, tbl)
    if not json or not json.dump_file then return false end
    local ok = pcall(json.dump_file, path, tbl)
    return ok
end

function IPC.load_config()
    local cfg = safe_load_json(CONFIG_FILE, nil)
    if not cfg then
        -- Never wipe config.json on a transient read race; only create if missing
        if not file_exists(CONFIG_FILE) then
            local fresh = copy_defaults()
            safe_save_json(CONFIG_FILE, fresh)
            last_good_config = fresh
            return fresh
        end
        return last_good_config or copy_defaults()
    end
    for k, v in pairs(IPC.default_config) do
        if cfg[k] == nil then cfg[k] = v end
    end
    last_good_config = cfg
    return cfg
end

local function hydrate_save(core, saved, pscale)
    -- Backfill any missing weapons/skills on schema upgrades
    for _, w in ipairs(core.WEAPONS) do
        if not saved.weapons[w.id] then
            saved.weapons[w.id] = { level = 1, xp = 0, xp_next = core.xp_to_next(1), kills = 0, total_xp = 0 }
        end
    end
    for _, s in ipairs(core.UTILITY_SKILLS) do
        if not saved.skills[s.id] then
            saved.skills[s.id] = { level = 1, xp = 0, xp_next = core.utility_xp_to_next(1), actions = 0, total_xp = 0 }
        end
    end
    return core.recompute_stats(saved, pscale)
end

function IPC.load_save(core, pscale)
    save_corrupt_lock = false
    local saved = safe_load_json(SAVE_FILE, nil)
    if saved and saved.weapons and saved.skills then
        return hydrate_save(core, saved, pscale), nil
    end

    -- Never wipe an existing save file on parse error or transient file lock.
    -- Try rotating backups first; if all fail, lock writes and return in-memory fallback.
    if file_exists(SAVE_FILE) then
        local bak1 = safe_load_json(SAVE_BAK1, nil)
        if bak1 and bak1.weapons and bak1.skills then
            return hydrate_save(core, bak1, pscale), "Recovered save from rpg_save.bak1.json"
        end
        local bak2 = safe_load_json(SAVE_BAK2, nil)
        if bak2 and bak2.weapons and bak2.skills then
            return hydrate_save(core, bak2, pscale), "Recovered save from rpg_save.bak2.json"
        end
        save_corrupt_lock = true
        return core.new_profile(pscale), "WARNING: rpg_save.json could not be parsed; write protection active (fix file or Reset Save)"
    end

    local fresh = core.new_profile(pscale)
    safe_save_json(SAVE_FILE, fresh)
    last_save_time = os.clock()
    return fresh, nil
end

function IPC.mark_dirty()
    save_dirty = true
end

function IPC.write_save(profile, force)
    if save_corrupt_lock and not force then
        return false
    end
    if force then
        save_corrupt_lock = false
    end
    -- Rotate backups before overwriting primary save
    if file_exists(SAVE_BAK1) then
        copy_file(SAVE_BAK1, SAVE_BAK2)
    end
    if file_exists(SAVE_FILE) then
        copy_file(SAVE_FILE, SAVE_BAK1)
    end
    local ok = safe_save_json(SAVE_FILE, profile)
    if ok then
        save_dirty = false
        last_save_time = os.clock()
    end
    return ok
end

function IPC.flush_save_if_due(profile, force)
    if not save_dirty and not force then return false end
    local now = os.clock()
    if force or (now - last_save_time >= SAVE_DEBOUNCE_SEC) then
        return IPC.write_save(profile, force)
    end
    return false
end

function IPC.write_state(profile, config, telemetry, loot_log, loot_totals)
    local payload = {
        heartbeat_ms = math.floor(os.time() * 1000),
        profile = profile,
        config = config,
        telemetry = telemetry or {},
        loot_log = _G.__MHW_RPG_LOOT_LOG or loot_log or {},
        loot_totals = _G.__MHW_RPG_LOOT_TOTALS or loot_totals or {},
    }
    return safe_save_json(STATE_FILE, payload)
end

function IPC.pop_commands()
    local f = io.open(CMD_FILE, "r")
    if not f then return {} end
    local sz = f:seek("end")
    f:close()
    if not sz or sz < 2 then return {} end

    local cmds = safe_load_json(CMD_FILE, {})
    if type(cmds) == "table" and #cmds > 0 then
        local wf = io.open(CMD_FILE, "w")
        if wf then wf:write("[]"); wf:close() end
        return cmds
    end
    return {}
end

return IPC
