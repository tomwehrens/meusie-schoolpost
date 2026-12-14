// Kleine opslag op de Pi: instellingen, wat al is doorgestuurd en een kort logboek.
// Alles staat in /data van de add-on en verlaat de Pi niet.
import fs from "node:fs";

const DATA = process.env.MEUSIE_DATA || "/data";
const STAAT = `${DATA}/staat.json`;

export const PROFIEL = `${DATA}/profiel`;
// Sessiecookies (zonder einddatum) gooit Chromium weg als de browser sluit. Die bewaren we hier,
// zodat de browser na een ronde ingelogd blijft alsof hij open was gebleven. Geen wachtwoorden.
export const KOEKJES = `${DATA}/sessie-cookies.json`;

export function instellingen() {
  let o = {};
  try { o = JSON.parse(fs.readFileSync(`${DATA}/options.json`, "utf8")); } catch { /* standaard */ }
  return {
    gezin_code: String(o.gezin_code || "").trim(),
    brievenbus: String(o.brievenbus || "").trim(),
    tijden: Array.isArray(o.tijden) && o.tijden.length ? o.tijden : ["07:15", "17:30"],
    // korte nachtcontrole zodat Parro en Isy de inlog niet sluiten (er wordt niets gelezen)
    parroOpen: o.parro_open_houden === true,
    // automatisch opnieuw inloggen bij Parro (alleen als beide zijn ingevuld)
    parroEmail: String(o.parro_email || "").trim(),
    parroWachtwoord: String(o.parro_wachtwoord || ""),
    wakker: Array.isArray(o.wakker_tijden) ? o.wakker_tijden.filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) : ["21:00", "00:30", "04:00"],
    parro: o.parro !== false,
    parro_chats_toestaan: Array.isArray(o.parro_chats_toestaan) ? o.parro_chats_toestaan.map((s) => String(s).toLowerCase().trim()).filter(Boolean) : ["kindgesprek"],
    parro_chats_openen: o.parro_chats_openen === true,
    isy: o.isy === true,
    isy_adres: String(o.isy_adres || "").replace(/\/+$/, ""),
  };
}

let staat = null;
export function lees() {
  if (staat) return staat;
  try { staat = JSON.parse(fs.readFileSync(STAAT, "utf8")); } catch { staat = {}; }
  staat.gezien ||= {};
  staat.log ||= [];
  staat.bronnen ||= {};
  return staat;
}
export function bewaar() {
  const s = lees();
  // wat langer dan 180 dagen geleden is gezien, mag weg
  const grens = Date.now() - 180 * 864e5;
  for (const [k, t] of Object.entries(s.gezien)) if (t < grens) delete s.gezien[k];
  s.log = s.log.slice(-200);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(STAAT + ".tmp", JSON.stringify(s));
  fs.renameSync(STAAT + ".tmp", STAAT);
}
export function log(tekst) {
  const regel = `${new Date().toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}  ${tekst}`;
  console.log(regel);
  lees().log.push(regel);
}
