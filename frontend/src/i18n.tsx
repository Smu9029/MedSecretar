import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import messages from "./translations.json";

import { interfaceText, languageChoice, type Language } from "./i18n-core";
const catalog: Record<string, string> = messages;
let language = languageChoice(localStorage.getItem("priem-language"));
const LanguageContext = createContext<{
  lang: Language;
  changeLang: () => void;
}>({ lang: language, changeLang() {} });

/** Translate interface copy only; never pass editable or clinical values here. */
export function tr(text: string): string {
  return interfaceText(text, language, catalog);
}
export function L({ text }: { text: string }) {
  useContext(LanguageContext);
  return <>{tr(text)}</>;
}
export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(language);
  const switching = useRef(false);
  const queued = useRef(false);
  const animation = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === "ru"
        ? "Приём — рабочее пространство врача"
        : "Priem — doctor’s workspace";
    return () => animation.current?.cancel();
  }, [lang]);
  async function changeLang() {
    if (switching.current) {
      queued.current = !queued.current;
      return;
    }
    switching.current = true;
    const root = document.getElementById("root");
    const reduced =
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.reducedMotion === "true";
    const animate = async (frames: Keyframe[]) => {
      if (!root || reduced) return;
      animation.current = root.animate(frames, {
        duration: 120,
        easing: "ease-out",
      });
      await animation.current.finished.catch(() => {});
    };
    try {
      await animate([{ opacity: 1 }, { opacity: 0 }]);
      language = language === "ru" ? "en" : "ru";
      localStorage.setItem("priem-language", language);
      document.documentElement.lang = language;
      flushSync(() => setLang(language));
      await animate([{ opacity: 0 }, { opacity: 1 }]);
    } finally {
      switching.current = false;
      if (queued.current) {
        queued.current = false;
        void changeLang();
      }
    }
  }
  return (
    <LanguageContext.Provider value={{ lang, changeLang }}>
      {children}
    </LanguageContext.Provider>
  );
}
