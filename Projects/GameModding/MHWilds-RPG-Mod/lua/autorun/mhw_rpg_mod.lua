-- Monster Hunter Wilds — Uncapped MMORPG Mod (REFramework Entry Point with Auto-Reload)
local Core, IPC, DevHarness, CombatHooks, QoLHooks
local state = {
    config = nil,
    profile = nil,
    telemetry = {},
    last_ipc_time = 0,
    last_qol_time = 0,
}
local ctx = {}

local function push_log(msg)
    table.insert(state.telemetry, {
        time = os.date("%H:%M:%S"),
        msg = tostring(msg),
    })
    if #state.telemetry > 100 then
        table.remove(state.telemetry, 1)
    end
end

local function load_modules(is_reload)
    if is_reload then
        for _, mod in ipairs({ "mhw_rpg.core", "mhw_rpg.ipc", "mhw_rpg.dev_harness", "mhw_rpg.hooks_combat", "mhw_rpg.hooks_qol" }) do
            package.loaded[mod] = nil
        end
    end
    Core        = require("mhw_rpg.core")
    IPC         = require("mhw_rpg.ipc")
    DevHarness  = require("mhw_rpg.dev_harness")
    CombatHooks = require("mhw_rpg.hooks_combat")
    QoLHooks    = require("mhw_rpg.hooks_qol")

    state.config = IPC.load_config()
    local load_warn
    state.profile, load_warn = IPC.load_save(Core, state.config.power_scale_mult)

    ctx.core = Core
    ctx.ipc = IPC
    ctx.qol = QoLHooks
    ctx.config = state.config
    ctx.profile = state.profile
    ctx.log = push_log

    if load_warn then
        push_log("[Save] " .. tostring(load_warn))
    end
    push_log((is_reload and "[Hot-Reload] " or "") .. "MH Wilds RPG Mod loaded. Total Level = " .. tostring(state.profile.total_level))
    CombatHooks.init(ctx)
    QoLHooks.init(ctx)
    IPC.write_state(state.profile, state.config, state.telemetry)
end

load_modules(false)

local function trigger_reset()
    IPC.flush_save_if_due(state.profile, true)
    if reframework and reframework.reset_scripts then
        push_log("[Hot-Reload] Calling reframework:reset_scripts()...")
        IPC.write_state(state.profile, state.config, state.telemetry)
        reframework:reset_scripts()
    else
        load_modules(true)
    end
end

local function handle_commands()
    local cmds = IPC.pop_commands()
    for _, cmd in ipairs(cmds) do
        if cmd.type == "dump_types" then
            local ok, msg = DevHarness.run_discovery()
            push_log((ok and "[Discovery] " or "[Discovery ERR] ") .. tostring(msg))
        elseif cmd.type == "reset_profile" then
            state.profile = Core.new_profile(state.config.power_scale_mult)
            ctx.profile = state.profile
            _G.__MHW_RPG_LOOT_LOG = {}
            _G.__MHW_RPG_LOOT_TOTALS = {}
            IPC.write_save(state.profile, true)
            push_log("Profile reset to Lv. 1 across all 14 weapons.")
        elseif cmd.type == "reload_scripts" then
            trigger_reset()
        end
    end
end

local last_err_log = 0
local function log_tick_error(tag, err)
    local now = os.clock()
    if now - last_err_log >= 5.0 then
        last_err_log = now
        push_log(string.format("[ERR %s] %s", tag, tostring(err)))
    end
end

local function run_game_tick()
    local now = os.clock()
    local ok_c, err_c = pcall(CombatHooks.on_frame, ctx)
    if not ok_c then log_tick_error("Combat", err_c) end

    if now - state.last_qol_time >= 0.20 then
        state.last_qol_time = now
        local ok_q, err_q = pcall(QoLHooks.on_tick, ctx)
        if not ok_q then log_tick_error("QoL", err_q) end
    end
end

-- Run ALL game-object mutations on the safe UpdateBehavior thread (never DX12 render thread)
local running_on_update = false
if re and re.on_pre_application_entry then
    re.on_pre_application_entry("UpdateBehavior", run_game_tick)
    running_on_update = true
end

if re and re.on_frame then
    re.on_frame(function()
        if not running_on_update then
            run_game_tick()
        end

        local now = os.clock()
        if now - state.last_ipc_time >= 0.75 then
            state.last_ipc_time = now
            local prev_pscale = state.config and state.config.power_scale_mult or 1.0
            state.config = IPC.load_config()
            ctx.config = state.config
            if state.config.power_scale_mult ~= prev_pscale then
                Core.recompute_stats(state.profile, state.config.power_scale_mult)
            end
            handle_commands()
            IPC.flush_save_if_due(state.profile, false)
            IPC.write_state(state.profile, state.config, state.telemetry)
        end
    end)
end

if re and re.on_draw_ui and imgui then
    re.on_draw_ui(function()
        if imgui.tree_node("MH Wilds RPG Mod") then
            imgui.text("Total Level: " .. tostring(state.profile.total_level))
            imgui.text("Run Speed: " .. string.format("%.2fx", state.config.run_speed_mult))
            if imgui.button("Hot-Reload Mod Scripts") then
                trigger_reset()
            end
            if imgui.button("Run Type Discovery (discovery.log)") then
                local ok, msg = DevHarness.run_discovery()
                push_log(tostring(msg))
            end
            imgui.tree_pop()
        end
    end)
end
