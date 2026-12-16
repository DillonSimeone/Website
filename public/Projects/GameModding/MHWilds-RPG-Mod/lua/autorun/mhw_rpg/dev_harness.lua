-- Probe app.EnemyManager fields, lists, and live enemies
local Harness = {}

function Harness.run_discovery()
    if not sdk then return false, "sdk not available" end
    local lines = { "=== app.EnemyManager Live Probe ===" }
    local ok_em, em = pcall(sdk.get_managed_singleton, "app.EnemyManager")
    if ok_em and em then
        local td = em:get_type_definition()
        if td then
            table.insert(lines, "[FIELDS matching List/Enemy/Boss/Array/Pool/Manage]")
            for _, f in ipairs(td:get_fields()) do
                local fn = f:get_name()
                local ft = f:get_type()
                local ftn = ft and ft:get_full_name() or "?"
                local fl = string.lower(fn) .. " " .. string.lower(ftn)
                if string.find(fl, "list", 1, true) or string.find(fl, "enemy", 1, true) or string.find(fl, "boss", 1, true) or string.find(fl, "array", 1, true) or string.find(fl, "info", 1, true) then
                    local ok_v, val = pcall(function() return em:get_field(fn) end)
                    local extra = ""
                    if ok_v and val then
                        local ok_c, c = pcall(function() return val:get_Count() end)
                        local ok_cap, cap = pcall(function() return val:get_Capacity() end)
                        local ok_len, len = pcall(function() return val:get_Length() end)
                        if ok_c then extra = extra .. " Count=" .. tostring(c) end
                        if ok_cap then extra = extra .. " Cap=" .. tostring(cap) end
                        if ok_len then extra = extra .. " Len=" .. tostring(len) end
                        local ok_arr, arr = pcall(function() return val:get_Array() end)
                        if ok_arr and arr then
                            local ok_al, al = pcall(function() return arr:get_Length() end)
                            local ok_el, el = pcall(function() return arr:get_elements() end)
                            local n = 0
                            if ok_el and type(el) == "table" then for _ in pairs(el) do n = n + 1 end end
                            extra = extra .. string.format(" ArrLen=%s Pairs=%d", tostring(al), n)
                        end
                    end
                    table.insert(lines, string.format("  F: %s : %s%s", fn, ftn, extra))
                end
            end
            table.insert(lines, "[METHODS matching List/Enemy/Boss/Valid/Browse]")
            for _, m in ipairs(td:get_methods()) do
                local mn = m:get_name()
                local ml = string.lower(mn)
                if string.find(ml, "list", 1, true) or string.find(ml, "boss", 1, true) or string.find(ml, "browse", 1, true) or string.find(ml, "valid", 1, true) then
                    local ret = m:get_return_type()
                    table.insert(lines, string.format("  M: %s() -> %s", mn, ret and ret:get_full_name() or "void"))
                end
            end
        end

        -- Probe _EnemyList directly
        if em._EnemyList then
            local list = em._EnemyList
            local ltd = list:get_type_definition()
            table.insert(lines, "[_EnemyList type = " .. tostring(ltd and ltd:get_full_name() or "?") .. "]")
            if ltd then
                for _, f in ipairs(ltd:get_fields()) do
                    local fn = f:get_name()
                    local _, fv = pcall(function() return list:get_field(fn) end)
                    table.insert(lines, string.format("  _EnemyList.%s = %s", fn, tostring(fv)))
                end
            end
        end
    end
    local f = io.open("rpg_mod/discovery.log", "w")
    if f then f:write(table.concat(lines, "\n")); f:close() end
    return true, "Dumped EnemyManager probe (" .. tostring(#lines) .. " lines)"
end

return Harness
