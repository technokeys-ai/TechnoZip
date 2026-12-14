import en from "./en.json";
import ar from "./ar.json";
import zh from "./zh.json";
import es from "./es.json";
import fr from "./fr.json";
import de from "./de.json";
import tr from "./tr.json";
import ru from "./ru.json";
import type { LangCode } from "../types";

export const LANGUAGES: { code: LangCode; label: string; native: string; dir: "ltr" | "rtl" }[] = [
  { code: "en", label: "English", native: "English", dir: "ltr" },
  { code: "ar", label: "Arabic", native: "العربية", dir: "rtl" },
  { code: "zh", label: "Chinese", native: "简体中文", dir: "ltr" },
  { code: "es", label: "Spanish", native: "Español", dir: "ltr" },
  { code: "fr", label: "French", native: "Français", dir: "ltr" },
  { code: "de", label: "German", native: "Deutsch", dir: "ltr" },
  { code: "tr", label: "Turkish", native: "Türkçe", dir: "ltr" },
  { code: "ru", label: "Russian", native: "Русский", dir: "ltr" },
];

const DICTS: Record<LangCode, Record<string, string>> = {
  en,
  ar,
  zh,
  es,
  fr,
  de,
  tr,
  ru,
};

export function createTranslator(lang: LangCode) {
  const dict = DICTS[lang] ?? DICTS.en;
  return (key: string): string => dict[key] ?? DICTS.en[key] ?? key;
}

export function isRtl(lang: LangCode): boolean {
  return lang === "ar";
}
