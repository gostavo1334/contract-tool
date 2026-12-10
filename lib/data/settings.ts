import "server-only";
import { supabase } from "@/lib/supabase";
import { type Settings } from "@/lib/shared";
import { CACHE_KEYS, CACHE_TTL, cacheDel, cacheGetOrSet } from "@/lib/cache";

export async function getRawSettingsMap(): Promise<Record<string, any>> {
  return cacheGetOrSet<Record<string, any>>(
    CACHE_KEYS.settingsAll,
    CACHE_TTL.SETTINGS,
    async () => {
      const { data, error } = await supabase.from("settings").select("*");
      if (error) throw error;
      const map: Record<string, any> = {};
      for (const s of data || []) {
        map[s.key] = s.value;
      }
      return map;
    }
  );
}

export async function getAppSettings(): Promise<Settings> {
  const map = await getRawSettingsMap();
  return {
    new_digit_style: map.new_digit_style || "khmer",
    old_digit_style: map.old_digit_style || "latin",
  };
}

export async function invalidateSettingsCache(): Promise<void> {
  await cacheDel(CACHE_KEYS.settingsAll, CACHE_KEYS.authUsers);
}
