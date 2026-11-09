import { createRoot } from "react-dom/client";
import App from "./App";
import { LanguageProvider } from "./i18n";
import { initializeAppearance } from "./appearance";
import { ErrorBoundary } from "./ErrorBoundary";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/500-italic.css";
import "./style.css";
import "./account.css";
import "./responsive.css";
import "./workspace.css";

// Resolve one shared theme before the first React paint.
initializeAppearance();
document.documentElement.dataset.appOpen = "true";

const root = document.getElementById("root");
if (!root) throw new Error("Не найден корневой элемент приложения");
const application = (
  <ErrorBoundary>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </ErrorBoundary>
);
createRoot(root).render(application);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
