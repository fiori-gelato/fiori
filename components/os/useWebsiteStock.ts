"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useVault } from "./VaultProvider";
import {
  applyChanges,
  normalise,
  readStock,
  type SheetStockRow,
  type StockChange,
} from "@/lib/os/sheets";
import { uid } from "@/lib/os/format";
import type { Vault } from "@/lib/os/types";

type State = "off" | "idle" | "working" | "error";

/** Is the link set up enough to try? */
export function sheetReady(v: Vault | null): boolean {
  return !!(v?.settings.stockSheetLinked && v.settings.stockSheetId && v.settings.driveClientId);
}

/**
 * What a flavour is called on the sheet.
 *
 * A recipe can carry its own name for the sheet when the two differ;
 * otherwise its own name is used, and a sale typed in by hand uses whatever
 * was typed. The match itself is loose about case and spacing.
 */
export function sheetNameFor(v: Vault, recipeId?: string, typed?: string): string | undefined {
  if (recipeId) {
    const r = v.recipes.find((x) => x.id === recipeId);
    if (r) return (r.sheetFlavour?.trim() || r.name).trim() || undefined;
  }
  return typed?.trim() || undefined;
}

/**
 * Queues a change for the website's cup count.
 *
 * It goes into the vault rather than straight to Google, so a sale recorded
 * with no signal is not lost. The queue is drained the next time the sheet
 * can be reached.
 */
export function queueStockChange(d: Vault, change: StockChange): void {
  if (!change.delta || !change.flavour.trim()) return;
  d.pendingStock.push({
    id: uid("psw_"),
    at: new Date().toISOString(),
    flavour: change.flavour.trim(),
    delta: change.delta,
    why: change.why,
  });
}

/**
 * One flush at a time, across the whole app.
 *
 * This hook is mounted on more than one screen at once — the stock list and
 * the sale form both want the live counts. A guard held on the component
 * would let two of them post the same queued change, taking the cups off
 * twice. The guard belongs to the module, so whichever starts first does
 * the work and the others wait for it.
 */
let inFlight: Promise<void> | null = null;

export function useWebsiteStock() {
  const { vault, update } = useVault();
  const [rows, setRows] = useState<SheetStockRow[] | null>(null);
  const [state, setState] = useState<State>("off");
  const [message, setMessage] = useState("");
  const busy = useRef(false);

  const ready = sheetReady(vault);
  const clientId = vault?.settings.driveClientId ?? "";
  const sheetId = vault?.settings.stockSheetId ?? "";
  const pendingCount = vault?.pendingStock.length ?? 0;

  /**
   * Reads the sheet, posting anything queued first so that what comes back
   * already includes it.
   */
  const refresh = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!ready || busy.current) return;
      /* Another screen is already talking to the sheet. Wait for it and
         take its result rather than repeating the work. */
      if (inFlight) {
        await inFlight;
        return;
      }
      busy.current = true;
      let release: () => void = () => {};
      inFlight = new Promise<void>((r) => (release = r));
      if (!opts?.silent) setState("working");
      try {
        const queued = vault?.pendingStock ?? [];
        let next: SheetStockRow[];
        if (queued.length) {
          const result = await applyChanges(
            clientId,
            sheetId,
            queued.map((p) => ({ flavour: p.flavour, delta: p.delta, why: p.why }))
          );
          next = result.rows;
          const stuck = new Set(result.unmatched.map((u) => normalise(u.flavour)));
          update((d) => {
            /* Anything the sheet has no row for stays queued, named, so it
               can be pointed at a row rather than silently dropped. */
            d.pendingStock = d.pendingStock.filter((p) => stuck.has(normalise(p.flavour)));
            d.settings.lastStockSyncAt = new Date().toISOString();
          });
          setMessage(
            result.unmatched.length
              ? `${result.unmatched.length} change${result.unmatched.length === 1 ? "" : "s"} had no matching flavour on the sheet`
              : ""
          );
        } else {
          next = await readStock(clientId, sheetId);
          update((d) => void (d.settings.lastStockSyncAt = new Date().toISOString()));
          setMessage("");
        }
        setRows(next);
        setState("idle");
      } catch (e) {
        setState("error");
        setMessage(e instanceof Error ? e.message : "Could not reach the sheet.");
      } finally {
        busy.current = false;
        release();
        inFlight = null;
      }
    },
    [ready, clientId, sheetId, vault?.pendingStock, update]
  );

  /* Read once when the link is set up, and again whenever something is
     waiting to go out. */
  useEffect(() => {
    if (!ready) {
      setState("off");
      setRows(null);
      return;
    }
    if (rows === null || pendingCount > 0) void refresh({ silent: rows !== null });
    /* refresh changes identity with the queue, which is the trigger here. */
  }, [ready, pendingCount, rows, refresh]);

  const stockFor = useCallback(
    (name?: string) =>
      name && rows
        ? rows.find((r) => normalise(r.flavour) === normalise(name))
        : undefined,
    [rows]
  );

  return { rows, state, message, refresh, stockFor, pendingCount, ready };
}

export type { SheetStockRow, StockChange };
