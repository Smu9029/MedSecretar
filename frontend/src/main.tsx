import { createRoot, hydrateRoot } from "react-dom/client";
import App from "./App";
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
import "./landing-cinematic.css";
import "./responsive.css";
import "./workspace.css";

// Resolve the application palette before the first React paint.
if (location.pathname === "/app" || location.pathname === "/app/") {
  const choice = localStorage.getItem("priem-appearance") || "system";
  document.documentElement.dataset.appOpen = "true";
  document.documentElement.dataset.themeChoice = choice;
  document.documentElement.dataset.appearance =
    choice === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "night"
        : "ivory"
      : choice;
}

const root = document.getElementById("root");
if (!root) throw new Error("Не найден корневой элемент приложения");
const application = (
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
if (location.pathname === "/") hydrateRoot(root, application);
else createRoot(root).render(application);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
