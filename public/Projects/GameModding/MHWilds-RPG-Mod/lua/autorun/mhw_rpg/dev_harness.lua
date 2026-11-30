-- REFramework cHunterSkill & Earplugs Skill ID Discovery
local Harness = {}

function Harness.run_discovery()
    if not sdk then return false, "sdk not available" end
    local lines = { "=== cHunterSkill & Earplugs Discovery ===" }
    local ok_s, st = pcall(sdk.find_type_definition, "app.cHunterSkill")
    if ok_s and st then
        table.insert(lines, "[TYPE] app.cHunterSkill")
        for _, m in ipairs(st:get_methods()) do
            local n = m:get_name()
            local l = string.lower(n)
            if string.find(l, "skill", 1, true) or string.find(l, "lv", 1, true) or string.find(l, "level", 1, true) or string.find(l, "ear", 1, true) or string.find(l, "roar", 1, true) then
                local ptypes = m:get_param_types() or {}
                local args = {}
                for i = 1, #ptypes do table.insert(args, ptypes[i] and ptypes[i]:get_full_name() or "?") end
                local ret = m:get_return_type()
                table.insert(lines, "  M: " .. n .. "(" .. table.concat(args, ", ") .. ") -> " .. (ret and ret:get_full_name() or "void"))
            end
        end
    end

    local ok_e, et = pcall(sdk.find_type_definition, "app.HunterDef.Skill")
    if ok_e and et then
        table.insert(lines, "[ENUM] app.HunterDef.Skill (matching ear/roar/mimi/020..040)")
        for _, f in ipairs(et:get_fields()) do
            if f:is_static() then
                local fn = f:get_name()
                local fl = string.lower(fn)
                if string.find(fl, "ear", 1, true) or string.find(fl, "roar", 1, true) or string.find(fl, "mimi", 1, true) or string.find(fl, "hear", 1, true) or string.find(fl, "plug", 1, true) then
                    local _, v = pcall(f.get_data, f, nil)
                    table.insert(lines, "  " .. fn .. " = " .. tostring(v))
                end
            end
        end
    end

    local f = io.open("rpg_mod/discovery.log", "w")
    if f then f:write(table.concat(lines, "\n")); f:close() end
    return true, "Dumped cHunterSkill"
end

return Harness
