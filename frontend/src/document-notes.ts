/** Keep the clinical content of legacy blocks, never their storage delimiters. */
export function documentNotes(notes: string) {
  return notes
    .replace(/\[\/?MedSecretar\]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
