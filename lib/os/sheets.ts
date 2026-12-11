/**
 * The website's stock sheet.
 *
 * The cup count that the shop sells against lives in a Google Sheet, and a
 * paid order on the website takes its cups off that sheet by itself. This
 * module lets Fiori OS read the same count and post its own changes to it,
 * so a cup sold at a market and a cup sold online come off one number
 * rather than two that drift apart.
 *
 * Everything here runs in the browser against Google's API with the token
 * the Drive sign-in already obtains. Nothing passes through a server of
 * ours, because there isn't one.
 */

import { ensureToken } from "./drive";

const API = "https://sheets.googleapis.com/v4/spreadsheets";

/** The flavour table. Read a row past the end so a seventh flavour is found. */
const STOCK_RANGE = "Stock!A2:C9";
/** Where the movement log begins; Google appends beneath the last used row. */
const MOVEMENTS_ANCHOR = "Stock!A12";

export interface SheetStockRow {
  /** 1-based row in the sheet, so a write goes back to the right place. */
  row: number;
  flavour: string;
  cups: number;
  lastChange: string;
}

export interface StockChange {
  flavour: string;
  /** Negative sells, positive adds. */
  delta: number;
  why: string;
}

/** Accepts a full spreadsheet URL or a bare id. */
export function parseSheetId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : null;
}

export function sheetUrl(sheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
}

/**
 * Flavour names are matched loosely, so "  Caramel & Pecan " still lands.
 *
 * Deliberately the same rule the checkout worker uses on the same names —
 * case, curly apostrophes and runs of spaces — so a flavour either matches
 * in both places or neither, and the website and Fiori OS can never
 * disagree about which row a cup came off.
 */
export function normalise(name: string): string {
  return String(name || "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function api<T>(
  clientId: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const token = await ensureToken(clientId);
  const res = await fetch(`${API}/${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      "Google wouldn't allow that. Sign in again, and check the account you " +
        "pick can open the sheet."
    );
  }
  if (res.status === 404) {
    throw new Error("That sheet id doesn't open. Check it in Settings.");
  }
  if (!res.ok) {
    throw new Error(`Sheets error ${res.status}: ${(await res.text()).slice(0, 180)}`);
  }
  return res.json() as Promise<T>;
}

/** The live flavour counts, in sheet order. */
export async function readStock(
  clientId: string,
  sheetId: string
): Promise<SheetStockRow[]> {
  const data = await api<{ values?: string[][] }>(
    clientId,
    `${sheetId}/values/${encodeURIComponent(STOCK_RANGE)}`
  );
  const rows: SheetStockRow[] = [];
  /* The table ends at the first row with no flavour. Stopping there rather
     than skipping blanks keeps the note that sits below it out of the list. */
  for (const [i, r] of (data.values ?? []).entries()) {
    const flavour = (r[0] ?? "").trim();
    if (!flavour) break;
    rows.push({
      row: i + 2,
      flavour,
      cups: Number(r[1] ?? 0) || 0,
      lastChange: r[2] ?? "",
    });
  }
  return rows;
}

function dmy(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function longDate(d: Date): string {
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export interface ApplyResult {
  rows: SheetStockRow[];
  applied: StockChange[];
  /** Changes whose flavour is not a row in the sheet. */
  unmatched: StockChange[];
}

/**
 * Posts changes to the sheet.
 *
 * The count is read again immediately before the write and each change is
 * applied as an adjustment to what is there, never as a figure worked out
 * earlier. A website order landing while Fiori OS is open would otherwise
 * be wiped by a stale number. That narrows the window to the moment between
 * this read and this write; Sheets offers nothing that would close it
 * entirely, so a count taken on the sheet remains the final word.
 */
export async function applyChanges(
  clientId: string,
  sheetId: string,
  changes: StockChange[]
): Promise<ApplyResult> {
  const live = await readStock(clientId, sheetId);
  const byName = new Map(live.map((r) => [normalise(r.flavour), r]));

  const applied: StockChange[] = [];
  const unmatched: StockChange[] = [];
  const touched = new Map<number, { row: SheetStockRow; after: number; why: string[] }>();

  for (const c of changes) {
    const target = byName.get(normalise(c.flavour));
    if (!target || !c.delta) {
      if (!target) unmatched.push(c);
      continue;
    }
    const entry =
      touched.get(target.row) ?? { row: target, after: target.cups, why: [] };
    entry.after = Math.max(0, entry.after + c.delta);
    entry.why.push(c.why);
    touched.set(target.row, entry);
    applied.push(c);
  }

  if (touched.size === 0) return { rows: live, applied, unmatched };

  const now = new Date();
  const stamp = longDate(now);

  /* One request for the counts and their notes. */
  const data = [...touched.values()].map((e) => ({
    range: `Stock!B${e.row.row}:C${e.row.row}`,
    values: [[e.after, `${stamp}: ${e.why.join("; ")} (Fiori OS)`]],
  }));
  await api(clientId, `${sheetId}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
  });

  /* Then the log, in the same shape the website's own entries use. */
  const movements = [...touched.values()].map((e) => [
    dmy(now),
    e.row.flavour,
    e.after - e.row.cups,
    e.after,
    `${e.why.join("; ")} — recorded in Fiori OS`,
  ]);
  await api(
    clientId,
    `${sheetId}/values/${encodeURIComponent(MOVEMENTS_ANCHOR)}:append` +
      `?valueInputOption=USER_ENTERED&insertDataOption=OVERWRITE`,
    { method: "POST", body: JSON.stringify({ values: movements }) }
  );

  const rows = live.map((r) => {
    const e = touched.get(r.row);
    return e ? { ...r, cups: e.after } : r;
  });
  return { rows, applied, unmatched };
}
