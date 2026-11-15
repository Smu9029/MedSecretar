import { useLanguage } from "./i18n";
export function Count({
  value,
  className = "",
}: {
  value: number;
  className?: string;
}) {
  const { lang } = useLanguage();
  const exact = value.toLocaleString(lang);
  const compact = new Intl.NumberFormat(lang, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
  return (
    <span
      className={`numeric-count ${value >= 1000 ? "count-large" : ""} ${className}`}
      title={exact}
      aria-label={exact}
    >
      {value >= 1000 ? compact : exact}
    </span>
  );
}
