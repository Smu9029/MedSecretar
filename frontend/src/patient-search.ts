const months = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];
const normalize = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/ё/g, "е")
    .replace(/[.,/\-]+/g, " ")
    .replace(/\b0+(\d)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** The same date formats work in the card index and existing-patient picker. */
export function matchesPatient(
  patient: { name: string; birth_date?: string },
  query: string,
) {
  if (!query.trim()) return true;
  const [year, month, day] = (patient.birth_date || "").split("-");
  // Keep day/month order: 03.12 must not match a birthday on 12 March.
  const numericDate =
    /(?:^|\s)(\d{1,4})[./\s-]+(\d{1,2})(?:[./\s-]+(\d{2,4}))?(?=\s|$)/.exec(
      query.trim(),
    );
  if (numericDate) {
    if (!year || !month || !day) return false;
    const [, first, second, third] = numericDate;
    const iso = first.length === 4;
    if (
      Number(second) !== Number(month) ||
      (iso
        ? Number(first) !== Number(year) ||
          (third !== undefined && Number(third) !== Number(day))
        : Number(first) !== Number(day) ||
          (third !== undefined &&
            Number(third) !==
              (third.length === 2 ? Number(year) % 100 : Number(year))))
    )
      return false;
    query = query.trim().replace(numericDate[0], " ");
  }
  const tokens = normalize(query).split(" ").filter(Boolean);
  const dates =
    year && month && day
      ? [
          `${day}.${month}.${year}`,
          `${year}-${month}-${day}`,
          `${day}${month}${year}`,
          `${day} ${months[Number(month) - 1]} ${year}`,
        ]
      : [];
  const searchable = normalize([patient.name, ...dates].join(" ")).split(" ");
  return tokens.every((token) =>
    searchable.some((word) =>
      /^\d+$/.test(token) ? word === token : word.includes(token),
    ),
  );
}
