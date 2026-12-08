-- Rendu de commandes son du jeu original : programme principal suspendu
-- (debogueur), commandes ecrites dans le soundlatch (port 0x00), son
-- enregistre par -wavwrite.
-- UC_SEQ = "cmd@seconde,..." (hexa, secondes depuis le demarrage) ; le driver
-- son attend 00 puis 20 avant toute commande (envoyes a 0,6 et 0,8 s).
-- UC_SECONDS = duree totale
local m = manager.machine
local dbg = m.debugger
local cpu = m.devices[":maincpu"]
local iosp = cpu.spaces["io"]
local secs = tonumber(os.getenv("UC_SECONDS") or "10")
local seq = {{36, 0x00}, {48, 0x20}}
for c, t in string.gmatch(os.getenv("UC_SEQ") or "", "(%x+)@([%d%.]+)") do
  seq[#seq + 1] = {math.floor(tonumber(t) * 60 + 0.5), tonumber(c, 16)}
end
if os.getenv("UC_NOSUSPEND") == nil then dbg:command("suspend 0") end
dbg.execution_state = "run"
local frame = 0
sub = emu.add_machine_frame_notifier(function()
  frame = frame + 1
  for _, s in ipairs(seq) do
    if s[1] == frame then iosp:write_u16(0, s[2], 0xff) end
  end
  if frame >= secs * 60 then m:exit() end
end)
