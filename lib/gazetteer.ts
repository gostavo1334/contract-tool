import gazetteerDataRaw from "./gazetteer.json";
import { toLatinDigits, transliterateKhmerToLatin } from "./khmer";

export interface VillageItem {
  val: string;
  label: string;
}

export interface CommuneItem {
  en: string;
  villages: VillageItem[];
}

export interface DistrictItem {
  en: string;
  communes: Record<string, CommuneItem>;
}

export interface ProvinceItem {
  en: string;
  districts: Record<string, DistrictItem>;
}

export type GazetteerType = Record<string, ProvinceItem>;

export const gazetteerData: GazetteerType = gazetteerDataRaw as GazetteerType;

// Strip prefix helper for flexible matching
export function stripAddressPrefix(str: string): string {
  if (!str) return "";
  return str
    .trim()
    .replace(/^(រាជធានី|ខេត្ត|ស្រុក|ក្រុង|ខណ្ឌ|ឃុំ|សង្កាត់|ភូមិ)\s*/, "")
    .trim();
}

function normKhmer(s: string): string {
  return (s || "")
    .replace(/^(រាជធានី|ខេត្ត|ស្រុក|ក្រុង|ខណ្ឌ|ឃុំ|សង្កាត់|ភូមិ)\s*/, "")
    .replace(/[\s\u200B]+/g, "")
    .replace(/រ+/g, "រ")
    .trim();
}

export function findFuzzyGazetteerKey(items: string[], query: string): string | null {
  if (!query) return null;
  const qClean = query.trim();
  const qNorm = normKhmer(qClean);

  // 1. Exact or normalized exact
  for (const it of items) {
    if (it === qClean || normKhmer(it) === qNorm) return it;
  }
  // 2. Contains match
  for (const it of items) {
    const itNorm = normKhmer(it);
    if (itNorm.includes(qNorm) || qNorm.includes(itNorm)) return it;
  }
  return null;
}

// Find matching key in record or array by exact or stripped match
export function findMatchingItem(items: string[], query: string): string | null {
  if (!query) return null;
  const qClean = query.trim();
  const qStripped = stripAddressPrefix(qClean);

  // 1. Exact match
  if (items.includes(qClean)) return qClean;

  // 2. Exact match on stripped
  for (const it of items) {
    if (it === qClean || it === qStripped) return it;
    if (stripAddressPrefix(it) === qStripped) return it;
  }

  // 3. Substring match
  for (const it of items) {
    if (it.includes(qStripped) || qStripped.includes(stripAddressPrefix(it))) {
      return it;
    }
  }

  return null;
}

function normLatinPlace(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[\u1780-\u17FF]+/g, " ")
    .replace(/\b(province|municipality|capital|city|district|khan|krong|srok|commune|sangkat|khum|village|phum)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

function extractKhmerPart(s: string): string {
  const m = (s || "").match(/[\u1780-\u17FF][\u1780-\u17FF\s\u200B0-9០-៩]*/g);
  return m ? m.join(" ").trim() : "";
}

function levenshteinSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return 1 - dp[n] / Math.max(m, n);
}

function matchGazetteerEntry(
  entries: Array<{ key: string; en: string }>,
  rawQuery: string,
  minSimilarity = 0.72
): string | null {
  if (!rawQuery || !rawQuery.trim()) return null;
  const qClean = rawQuery.trim();
  const keys = entries.map((e) => e.key);

  // 1. Try Khmer exact / fuzzy match
  const khPart = extractKhmerPart(qClean);
  if (khPart) {
    const khMatch = findMatchingItem(keys, khPart) || findFuzzyGazetteerKey(keys, khPart);
    if (khMatch) return khMatch;
  }

  // 2. Try Latin normalized exact match
  const qEn = normLatinPlace(qClean);
  if (!qEn) return null;

  for (const e of entries) {
    const enNorm = normLatinPlace(e.en);
    if (enNorm && enNorm === qEn) return e.key;
  }

  // 3. Try Latin substring match (prefer closest length)
  let bestSub: { key: string; diff: number } | null = null;
  for (const e of entries) {
    const enNorm = normLatinPlace(e.en);
    if (enNorm && (enNorm.includes(qEn) || qEn.includes(enNorm))) {
      const diff = Math.abs(enNorm.length - qEn.length);
      if (!bestSub || diff < bestSub.diff) {
        bestSub = { key: e.key, diff };
      }
    }
  }
  if (bestSub) return bestSub.key;

  // 4. Try fuzzy Levenshtein similarity (handles romanization differences like Mangkul Bourei vs Mongkol Borei)
  let bestSim = { key: "", score: 0 };
  for (const e of entries) {
    const enNorm = normLatinPlace(e.en);
    if (!enNorm) continue;
    const score = levenshteinSimilarity(qEn, enNorm);
    if (score > bestSim.score) {
      bestSim = { key: e.key, score };
    }
  }
  if (bestSim.score >= minSimilarity) return bestSim.key;

  return null;
}

export interface ResolvedGazetteerAddress {
  province: string;
  district: string;
  commune: string;
  village: string;
  house_no: string;
  street: string;
}

/**
 * Resolves Khmer or English/Latin address fields (and/or address_full) into canonical
 * Khmer gazetteer keys so AddressCascadePicker auto-populates accurately.
 */
export function resolveGazetteerAddress(input: AddressInput): ResolvedGazetteerAddress {
  let house_no = (input.house_no || "").trim();
  let street = (input.street || "").trim();
  let rawVillage = (input.village || "").trim();
  let rawCommune = (input.commune || "").trim();
  let rawDistrict = (input.district || "").trim();
  let rawProvince = (input.province || "").trim();
  const full = (input.address_full || "").trim();

  // Fill missing parts from address_full if available
  if (full && (!rawProvince || !rawDistrict || !rawCommune || !rawVillage)) {
    const parsedKh = parseKhmerAddressTokens(full);
    if (!house_no && parsedKh.house_no) house_no = parsedKh.house_no;
    if (!street && parsedKh.street) street = parsedKh.street;
    if (!rawVillage && parsedKh.village) rawVillage = parsedKh.village;
    if (!rawCommune && parsedKh.commune) rawCommune = parsedKh.commune;
    if (!rawDistrict && parsedKh.district) rawDistrict = parsedKh.district;
    if (!rawProvince && parsedKh.province) rawProvince = parsedKh.province;

    // Also handle comma-separated English address: "Village, Commune, District, Province"
    if (!rawProvince && full.includes(",")) {
      const parts = full.split(",").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        if (!rawProvince) rawProvince = parts[parts.length - 1];
        if (!rawDistrict && parts.length >= 2) rawDistrict = parts[parts.length - 2];
        if (!rawCommune && parts.length >= 3) rawCommune = parts[parts.length - 3];
        if (!rawVillage && parts.length >= 4) rawVillage = parts[parts.length - 4];
      }
    }
  }

  const provEntries = Object.entries(gazetteerData).map(([key, val]) => ({
    key,
    en: val.en || "",
  }));
  const matchedProvince = matchGazetteerEntry(provEntries, rawProvince, 0.72) || "";

  let matchedDistrict = "";
  if (matchedProvince && rawDistrict) {
    const distEntries = Object.entries(gazetteerData[matchedProvince]?.districts || {}).map(
      ([key, val]) => ({ key, en: val.en || "" })
    );
    matchedDistrict = matchGazetteerEntry(distEntries, rawDistrict, 0.68) || "";
  }

  let matchedCommune = "";
  if (matchedProvince && matchedDistrict && rawCommune) {
    const commEntries = Object.entries(
      gazetteerData[matchedProvince]?.districts?.[matchedDistrict]?.communes || {}
    ).map(([key, val]) => ({ key, en: val.en || "" }));
    matchedCommune = matchGazetteerEntry(commEntries, rawCommune, 0.72) || "";
  }

  let matchedVillage = "";
  if (matchedProvince && matchedDistrict && matchedCommune && rawVillage) {
    const villages =
      gazetteerData[matchedProvince]?.districts?.[matchedDistrict]?.communes?.[matchedCommune]
        ?.villages || [];
    const vilEntries = villages.map((v) => {
      const m = v.label.match(/\(([^)]+)\)/);
      return { key: v.val, en: m ? m[1].trim() : "" };
    });
    matchedVillage = matchGazetteerEntry(vilEntries, rawVillage, 0.74) || "";
  }

  return {
    province: matchedProvince,
    district: matchedDistrict,
    commune: matchedCommune,
    village: matchedVillage,
    house_no,
    street,
  };
}

export interface AddressInput {
  house_no?: string;
  street?: string;
  village?: string;
  commune?: string;
  district?: string;
  province?: string;
  address_full?: string;
}

export function parseKhmerAddressTokens(addr: string): AddressInput {
  if (!addr) return {};
  const parts: AddressInput = {};
  const tokens = addr.split(/(?=ផ្ទះ(?:លេខ)?|ផ្លូវ|ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ក្រុង|ខណ្ឌ|ខេត្ត|រាជធានី)/g);
  for (const t of tokens) {
    const s = t.trim();
    if (s.startsWith("ផ្ទះ")) {
      parts.house_no = s.replace(/^ផ្ទះ(?:លេខ)?\s*/, "").replace(/,$/, "").trim();
    } else if (s.startsWith("ផ្លូវ")) {
      parts.street = s.replace(/^ផ្លូវ\s*/, "").replace(/,$/, "").trim();
    } else if (s.startsWith("ភូមិ")) {
      parts.village = s.replace(/^ភូមិ\s*/, "").replace(/,$/, "").trim();
    } else if (s.startsWith("ឃុំ") || s.startsWith("សង្កាត់")) {
      parts.commune = s.replace(/^(?:ឃុំ|សង្កាត់)\s*/, "").replace(/,$/, "").trim();
    } else if (s.startsWith("ស្រុក") || s.startsWith("ក្រុង") || s.startsWith("ខណ្ឌ")) {
      parts.district = s.replace(/^(?:ស្រុក|ក្រុង|ខណ្ឌ)\s*/, "").replace(/,$/, "").trim();
    } else if (s.startsWith("ខេត្ត") || s.startsWith("រាជធានី")) {
      parts.province = s.replace(/^(?:ខេត្ត|រាជធានី)\s*/, "").replace(/,$/, "").trim();
    }
  }
  return parts;
}

export function composeEnglishAddress(input: AddressInput): string {
  if (!input) return "";

  let { house_no, street, village, commune, district, province, address_full } = input;

  if (address_full && (!province || !district || !commune || !village)) {
    const parsed = parseKhmerAddressTokens(address_full);
    if (!house_no) house_no = parsed.house_no;
    if (!street) street = parsed.street;
    if (!village) village = parsed.village;
    if (!commune) commune = parsed.commune;
    if (!district) district = parsed.district;
    if (!province) province = parsed.province;
  }

  let provEn = "";
  let distEn = "";
  let commEn = "";
  let villEn = "";

  // 1. Province resolution
  let provObj: ProvinceItem | null = null;
  if (province) {
    const pKey = findFuzzyGazetteerKey(Object.keys(gazetteerData), province);
    if (pKey) {
      provObj = gazetteerData[pKey];
      provEn = provObj.en === "Phnom Penh" ? "Phnom Penh" : `${provObj.en} Province`;
    } else {
      for (const p of Object.values(gazetteerData)) {
        if (p.en.toLowerCase() === province.toLowerCase()) {
          provObj = p;
          provEn = p.en === "Phnom Penh" ? "Phnom Penh" : `${p.en} Province`;
          break;
        }
      }
      if (!provEn) provEn = `${province} Province`;
    }
  }

  // 2. District resolution
  let distObj: DistrictItem | null = null;
  if (provObj && district) {
    const dKey = findFuzzyGazetteerKey(Object.keys(provObj.districts), district);
    if (dKey) {
      distObj = provObj.districts[dKey];
      if (dKey.startsWith("ក្រុង")) distEn = `${distObj.en} Municipality`;
      else if (dKey.startsWith("ខណ្ឌ")) distEn = `Khan ${distObj.en}`;
      else distEn = `${distObj.en} District`;
    } else {
      for (const [k, d] of Object.entries(provObj.districts)) {
        if (d.en.toLowerCase() === district.toLowerCase()) {
          distObj = d;
          if (k.startsWith("ក្រុង")) distEn = `${d.en} Municipality`;
          else if (k.startsWith("ខណ្ឌ")) distEn = `Khan ${d.en}`;
          else distEn = `${d.en} District`;
          break;
        }
      }
      if (!distEn) distEn = `${district} District`;
    }
  }

  // 3. Commune resolution
  let commObj: CommuneItem | null = null;
  if (distObj && commune) {
    const cKey = findFuzzyGazetteerKey(Object.keys(distObj.communes), commune);
    if (cKey) {
      commObj = distObj.communes[cKey];
      if (cKey.startsWith("សង្កាត់")) commEn = `Sangkat ${commObj.en}`;
      else commEn = `${commObj.en} Commune`;
    } else {
      for (const [k, c] of Object.entries(distObj.communes)) {
        if (c.en.toLowerCase() === commune.toLowerCase()) {
          commObj = c;
          if (k.startsWith("សង្កាត់")) commEn = `Sangkat ${c.en}`;
          else commEn = `${c.en} Commune`;
          break;
        }
      }
      if (!commEn) commEn = `${commune} Commune`;
    }
  }

  // 4. Village resolution
  if (commObj && village) {
    const vClean = stripAddressPrefix(village);
    for (const v of commObj.villages) {
      const match = v.label.match(/\(([^)]+)\)/);
      const en = match ? match[1].trim() : "";
      if (
        v.val === village ||
        stripAddressPrefix(v.val) === vClean ||
        findFuzzyGazetteerKey([v.val], village) ||
        (en && en.toLowerCase() === vClean.toLowerCase())
      ) {
        villEn = `${en || vClean} Village`;
        break;
      }
    }
    if (!villEn && vClean) {
      villEn = `${vClean} Village`;
    }
  } else if (village) {
    villEn = `${stripAddressPrefix(village)} Village`;
  }

  const out: string[] = [];
  if (house_no) {
    const h = toLatinDigits(house_no.replace(/^ផ្ទះ(?:លេខ)?\s*/, "")).trim();
    if (h) out.push(`House No. ${h}`);
  }
  if (street) {
    const st = toLatinDigits(street.replace(/^ផ្លូវ\s*/, "")).trim();
    if (st) out.push(`Street ${st}`);
  }
  if (villEn) out.push(villEn);
  if (commEn) out.push(commEn);
  if (distEn) out.push(distEn);
  if (provEn) out.push(provEn);

  if (out.length === 0 && address_full) {
    return address_full;
  }
  return out.join(", ");
}

/**
 * Converts a Khmer or structured Cambodian address into clean Latin/English text.
 * Uses the official gazetteer first, then transliterates any remaining Khmer script/digits.
 */
export function toLatinAddress(input: AddressInput): string {
  const raw = (input.address_full || "").trim();
  const hasKhmer = (s: string) => /[\u1780-\u17FF]/.test(s);

  let result = raw;
  if (
    hasKhmer(raw) ||
    input.province ||
    input.district ||
    input.commune ||
    input.village ||
    input.house_no ||
    input.street
  ) {
    const composed = composeEnglishAddress(input);
    if (composed) result = composed;
  }

  if (hasKhmer(result)) {
    result = toLatinDigits(result).replace(/[\u1780-\u17FF]+/g, (seg) =>
      transliterateKhmerToLatin(seg)
    );
  }
  return result.replace(/\s+/g, " ").trim();
}
