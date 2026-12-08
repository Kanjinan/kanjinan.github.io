-- Enregistrement d'une commande son du jeu CPS1 original (mame punisher).
--   SND_ENTRY  : entree QSound, 12 octets en hexa ("0114000000000010...")
--   SND_FRAMES : duree d'enregistrement apres la commande (trames)
--   SND_ENTRY2 / SND_AT2 : seconde entree, SND_AT2 trames apres la premiere
--                (recherche des sons qui arretent un bruitage en boucle)
-- Trame 300 : 68000 fige (bra sur lui-meme en $6AA, interruptions masquees),
-- sinon le jeu envoie ses propres commandes ; 301 : arret general ($FF00) ;
-- 310 : la commande. Ecriture comme le jeu ($4DB4) : octets 0-11 -> registres
-- impairs 1, 3, 7, 9, 13 (octet 5), 15, 17, 23, 25, 19, 21 de la RAM
-- partagee $F18000, puis $1F = 0 (le Z80 remet le bit 7 quand il est pret).
-- MAME doit etre lance avec -wavwrite : tools/render_sounds.py coupe le debut.
local cpu = manager.machine.devices[":maincpu"]
local sp = cpu.spaces["program"]
local hex = os.getenv("SND_ENTRY")
local dur = tonumber(os.getenv("SND_FRAMES") or "600")
local REGS = { 1, 3, 7, 9, nil, 13, 15, 17, 23, 25, 19, 21 }
local function bytes(h)
  local t = {}
  for i = 1, 24, 2 do t[#t + 1] = tonumber(h:sub(i, i + 1), 16) end
  return t
end
local queue, frames = {}, 0
local function send()
  if #queue == 0 or sp:read_u8(0xf1801f) < 0x80 then return end
  local e = table.remove(queue, 1)
  for i = 1, 12 do
    if REGS[i] then sp:write_u8(0xf18000 + REGS[i], e[i]) end
  end
  sp:write_u8(0xf1801f, 0)
end
emu.register_frame_done(function()
  frames = frames + 1
  if frames == 300 then
    cpu.state["SR"].value = 0x2700
    cpu.state["PC"].value = 0x6aa
  end
  if frames == 301 then queue[#queue + 1] = bytes("ff0000000000000000000000") end
  if frames == 310 then queue[#queue + 1] = bytes(hex) end
  if os.getenv("SND_ENTRY2") and frames == 310 + tonumber(os.getenv("SND_AT2") or "120") then
    queue[#queue + 1] = bytes(os.getenv("SND_ENTRY2"))
  end
  if frames >= 300 then send() end
  if frames >= 310 + dur then manager.machine:exit() end
end)
