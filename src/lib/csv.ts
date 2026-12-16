/** Texts of others (public tags) can start like a formula, which a spreadsheet would run. */
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s) && !/^-?[\d.]+$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (head: string[], rows: unknown[][]) => [head.join(","), ...rows.map((r) => r.map(cell).join(","))].join("\r\n");
