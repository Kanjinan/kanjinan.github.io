-- Rendu de commandes son du jeu original : le V30 demarre (copie du programme Z80, liberation du Z80) jusqu'a
-- l'entree du jeu (1000:0000), puis est suspendu ; commandes ecrites sur ses ports d'E/S.
-- LS_SEQ = "port:cmd@seconde,..." (hexa, secondes apres la suspension) ; LS_SECONDS = duree apres la suspension
local m = manager.machine
local dbg = m.debugger
local cpu = m.devices[":maincpu"]
local iosp = cpu.spaces["io"]
local secs = tonumber(os.getenv("LS_SECONDS") or "10")
local seq = {}
for p, c, t in string.gmatch(os.getenv("LS_SEQ") or "", "(%x+):(%x+)@([%d%.]+)") do
  seq[#seq + 1] = {math.floor(tonumber(t) * 55 + 0.5), tonumber(p, 16), tonumber(c, 16)}
end
cpu.debug:bpset(0x10000, "1", "")
dbg.execution_state = "run"
local t0 = nil
local frame = 0
emu.register_periodic(function()
  if t0 == nil and dbg.execution_state == "stop" then
    dbg:command("bpclear")
    if os.getenv("LS_NOSUSPEND") == nil then dbg:command("suspend 0") end
    t0 = frame
    local f = os.getenv("LS_T0FILE")
    if f then local h = io.open(f, "w") h:write(string.format("%.6f", m.time:as_double())) h:close() end
    dbg.execution_state = "run"
  end
end)
emu.register_frame_done(function()
  frame = frame + 1
  if t0 == nil then return end
  local f = frame - t0
  for _, s in ipairs(seq) do
    if s[1] == f then iosp:write_u16(s[2], s[3], 0xff) end
  end
  if f >= secs * 55 then m:exit() end
end)
