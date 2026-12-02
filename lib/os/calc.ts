/**
 * Derived figures — the connective tissue between modules.
 *
 * Nothing here is stored: every number is computed from the source records,
 * so a purchase, a batch or a sale posted once shows up everywhere it
 * should without being re-entered. Stock levels are the one exception,
 * carried on the item and moved by posting a purchase, batch or sale.
 */

import type {
  ExpenseCategory,
  FollowUp,
  Funding,
  ID,
  InventoryItem,
  PackagingType,
  Recipe,
  SaleLine,
  SalesChannel,
  Unit,
  Vault,
} from "./types";
import { CHANNEL_LABEL, MOVEMENT_LABEL } from "./types";
import { monthKey } from "./format";

/* ------------------------------------------------------------------ */
/* Funding                                                             */
/* ------------------------------------------------------------------ */

export interface FundingSplit {
  /** Drawn against the loan capital. */
  capital: number;
  /** Put in by the owner personally. */
  owner: number;
  /** Paid for out of the money the business itself has made. */
  trading: number;
}

/**
 * Splits one outlay across the three ways it can be paid for.
 *
 * Entries made before funding could be split carry a plain flag, so that is
 * honoured as "all of it from the loan". Anything the split does not account
 * for came out of trading cash, which keeps the three parts adding up to the
 * amount however the record was written.
 */
export function fundingOf(e: {
  amount: number;
  funding?: Funding;
  fundedFromCapital?: boolean;
}): FundingSplit {
  if (!e.funding) {
    return e.fundedFromCapital
      ? { capital: e.amount, owner: 0, trading: 0 }
      : { capital: 0, owner: 0, trading: e.amount };
  }
  const capital = Math.max(0, e.funding.capital ?? 0);
  const owner = Math.max(0, e.funding.owner ?? 0);
  return {
    capital,
    owner,
    trading: Math.max(0, e.amount - capital - owner),
  };
}

/** The label a split earns in a ledger, shortest true description first. */
export function fundingLabel(split: FundingSplit): string {
  const parts: string[] = [];
  if (split.capital > 0) parts.push("Capital");
  if (split.owner > 0) parts.push("Own money");
  if (split.trading > 0) parts.push("Trading");
  return parts.join(" + ") || "Trading";
}

/* ------------------------------------------------------------------ */
/* Recipes                                                             */
/* ------------------------------------------------------------------ */

export interface RecipeCost {
  ingredientCost: number;
  totalCost: number;
  costPerKg: number;
  costPerUnit: number;
  missingPrice: boolean;
}

/**
 * What a batch costs, from what the ingredients actually cost.
 *
 * Nothing is added for waste. What is thrown away is recorded when it is
 * thrown away, as spoilage against the real item, rather than guessed at
 * here as a percentage on every batch.
 */
export function recipeCost(v: Vault, r: Recipe): RecipeCost {
  let ingredientCost = 0;
  let missingPrice = false;
  for (const line of r.ingredients) {
    if (!line.itemId) {
      /* Typed-in ingredient — the cost is carried on the line itself. */
      if (!line.cost) missingPrice = true;
      ingredientCost += line.cost ?? 0;
      continue;
    }
    const item = v.inventory.find((i) => i.id === line.itemId);
    if (!item) {
      missingPrice = true;
      continue;
    }
    if (!item.unitCost) missingPrice = true;
    ingredientCost += item.unitCost * line.qty;
  }
  const totalCost = ingredientCost;
  const costPerKg = r.yieldKg > 0 ? totalCost / r.yieldKg : 0;
  const costPerUnit = r.outputUnits > 0 ? totalCost / r.outputUnits : 0;
  return { ingredientCost, totalCost, costPerKg, costPerUnit, missingPrice };
}

/**
 * Everything typed into an ingredient line before, so it can be offered
 * again rather than retyped.
 *
 * Stocked items come first, since picking one links the line to real
 * purchase prices. After them come the names typed in by hand, each
 * remembering the unit and cost it last carried.
 */
export interface RememberedIngredient {
  name: string;
  itemId?: ID;
  unit: Unit;
  /** What the quantity last cost, for a typed-in line. */
  cost?: number;
  qty?: number;
}

export function rememberedIngredients(v: Vault): RememberedIngredient[] {
  const out: RememberedIngredient[] = v.inventory
    .filter((i) => i.category !== "finished" && !i.archived)
    .map((i) => ({ name: i.name, itemId: i.id, unit: i.unit }));

  const seen = new Set(out.map((o) => o.name.toLowerCase()));
  for (const r of v.recipes) {
    for (const line of r.ingredients) {
      const name = line.name?.trim();
      if (!line.itemId && name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        out.push({ name, unit: line.unit ?? "g", cost: line.cost, qty: line.qty });
      }
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The names already used for what a batch is divided into — "120ml cup",
 * "1L tub". Packaging formats count too: they are usually the same thing.
 */
export function rememberedUnitTypes(v: Vault): string[] {
  const seen = new Set<string>();
  const add = (s?: string) => {
    const t = s?.trim();
    if (t) seen.add(t);
  };
  v.recipes.forEach((r) => add(r.unitType));
  v.packaging.filter((p) => !p.archived).forEach((p) => add(p.name));
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                          */
/* ------------------------------------------------------------------ */

export interface FollowUpBuckets {
  overdue: FollowUp[];
  dueSoon: FollowUp[];
  later: FollowUp[];
  undated: FollowUp[];
  done: FollowUp[];
  /** Overdue plus due soon — what the dashboard puts at the top. */
  needsAttention: FollowUp[];
}

/**
 * Sorts follow-ups by when they are due.
 *
 * "Due soon" is the next seven days counting today, which is what a week of
 * work actually looks like; a calendar week would call Sunday's job urgent
 * on Saturday and not on Monday. Anything already done drops out of the
 * dated groups however late it was.
 */
export function followUpBuckets(v: Vault, from: string): FollowUpBuckets {
  const horizon = new Date(`${from}T00:00:00`);
  horizon.setDate(horizon.getDate() + 6);
  const until = horizon.toISOString().slice(0, 10);

  const byDue = (a: FollowUp, b: FollowUp) =>
    (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") ||
    a.title.localeCompare(b.title);

  const live = v.followUps.filter((f) => f.status !== "done").sort(byDue);
  const overdue = live.filter((f) => f.dueOn && f.dueOn < from);
  const dueSoon = live.filter((f) => f.dueOn && f.dueOn >= from && f.dueOn <= until);
  const later = live.filter((f) => f.dueOn && f.dueOn > until);
  const undated = live.filter((f) => !f.dueOn);
  const done = v.followUps
    .filter((f) => f.status === "done")
    .sort((a, b) => (b.doneAt ?? b.createdAt).localeCompare(a.doneAt ?? a.createdAt));

  return { overdue, dueSoon, later, undated, done, needsAttention: [...overdue, ...dueSoon] };
}

/* ------------------------------------------------------------------ */
/* Finance                                                             */
/* ------------------------------------------------------------------ */

export interface Financials {
  capitalIn: number;
  ownerIn: number;
  repaid: number;
  loanOutstanding: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossMargin: number;
  operatingCosts: number;
  netProfit: number;
  capitalSpend: number;
  ownerSpend: number;
  tradingSpend: number;
  cashAvailable: number;
  inventoryValue: number;
  assetValue: number;
  totalAssets: number;
}

/** Optionally scoped to a month key (YYYY-MM) for period views. */
export function financials(v: Vault, month?: string): Financials {
  const inPeriod = (d: string) => (month ? monthKey(d) === month : true);

  const capitalIn = v.capital
    .filter((c) => c.kind === "loan" && inPeriod(c.date))
    .reduce((a, c) => a + c.amount, 0);
  const ownerIn = v.capital
    .filter((c) => c.kind === "owner" && inPeriod(c.date))
    .reduce((a, c) => a + c.amount, 0);
  const repaid = v.capital
    .filter((c) => c.kind === "repayment" && inPeriod(c.date))
    .reduce((a, c) => a + c.amount, 0);

  let revenue = 0;
  let cogs = 0;
  let channelCosts = 0;
  for (const s of v.sales) {
    if (!inPeriod(s.date)) continue;
    for (const l of s.lines) {
      revenue += l.qty * l.unitPrice;
      cogs += l.qty * l.unitCost;
    }
    channelCosts += s.channelCost;
  }
  const grossProfit = revenue - cogs;

  /* Every outlay splits three ways. Only the trading share is an operating
     cost — the other two are the business being built, not run. */
  let capitalSpend = 0;
  let ownerSpend = 0;
  let tradingSpend = 0;
  for (const e of v.expenses) {
    if (!inPeriod(e.date)) continue;
    const f = fundingOf(e);
    capitalSpend += f.capital;
    ownerSpend += f.owner;
    tradingSpend += f.trading;
  }

  const operatingCosts = tradingSpend + channelCosts;
  const netProfit = grossProfit - operatingCosts;

  const inventoryValue = v.inventory
    .filter((i) => !i.archived)
    .reduce((a, i) => a + i.stock * i.unitCost, 0);
  const assetValue = v.equipment.reduce((a, e) => a + e.purchasePrice, 0);

  /* Cash is a running position, so it always spans all time. Money the owner
     paid straight to a supplier goes in and out on the same day, so it is
     counted on both sides and nets to nothing. */
  const allCapital =
    v.capital.reduce(
      (a, c) => a + (c.kind === "repayment" ? -c.amount : c.amount),
      0
    ) + v.expenses.reduce((a, e) => a + fundingOf(e).owner, 0);
  const allSpend = v.expenses.reduce((a, e) => a + e.amount, 0);
  const allRevenue = v.sales.reduce(
    (a, s) =>
      a + s.lines.reduce((b, l) => b + l.qty * l.unitPrice, 0) - s.channelCost,
    0
  );
  const cashAvailable = allCapital + allRevenue - allSpend;

  return {
    capitalIn,
    ownerIn,
    repaid,
    loanOutstanding: Math.max(
      0,
      v.settings.loanCapital -
        v.capital
          .filter((c) => c.kind === "repayment")
          .reduce((a, c) => a + c.amount, 0)
    ),
    revenue,
    cogs,
    grossProfit,
    grossMargin: revenue > 0 ? grossProfit / revenue : 0,
    operatingCosts,
    netProfit,
    capitalSpend,
    ownerSpend,
    tradingSpend,
    cashAvailable,
    inventoryValue,
    assetValue,
    totalAssets: cashAvailable + inventoryValue + assetValue,
  };
}

export function expensesByCategory(v: Vault, month?: string) {
  const out = new Map<ExpenseCategory, number>();
  for (const e of v.expenses) {
    if (month && monthKey(e.date) !== month) continue;
    out.set(e.category, (out.get(e.category) ?? 0) + e.amount);
  }
  return [...out.entries()].sort((a, b) => b[1] - a[1]);
}

/** Capital still unspent — drives the purchase planner. */
export function capitalRemaining(v: Vault): number {
  const drawn = v.expenses.reduce((a, e) => a + fundingOf(e).capital, 0);
  return v.settings.loanCapital - drawn;
}

/** Everything the owner has put in personally: contributions recorded on their
 *  own, plus the parts of purchases paid for out of their own pocket. */
export function ownerCapital(v: Vault): number {
  const contributions = v.capital
    .filter((c) => c.kind === "owner")
    .reduce((a, c) => a + c.amount, 0);
  const inPurchases = v.expenses.reduce((a, e) => a + fundingOf(e).owner, 0);
  return contributions + inPurchases;
}

/* ------------------------------------------------------------------ */
/* Packaging                                                           */
/* ------------------------------------------------------------------ */

/**
 * What one unit of a packaging type costs to put together.
 *
 * A part that points at a stocked item is priced from that item, so the cup
 * price follows what was actually paid for cups; anything else carries its
 * own figure.
 */
export function packagingCost(v: Vault, pkg: PackagingType): number {
  return pkg.components.reduce((total, c) => {
    const stocked = c.itemId ? v.inventory.find((i) => i.id === c.itemId) : undefined;
    const each = stocked ? stocked.unitCost : c.unitCost;
    return total + (c.qty || 0) * (each || 0);
  }, 0);
}

/**
 * What one serving costs: one unit of the flavour, plus its packaging.
 *
 * The gelato side is the recipe's own cost per unit — a batch says how many
 * units it makes, so a unit is already the thing being sold. No volume is
 * converted and no density is assumed.
 *
 * Either half can be missing — a flavour with no costed recipe yet, or a
 * sale with no packaging chosen — and the total is simply what is known.
 */
export function servingCost(
  v: Vault,
  recipeId: string | undefined,
  packagingId: string | undefined
): { gelato: number; packaging: number; total: number } {
  const pkg = packagingId ? v.packaging.find((p) => p.id === packagingId) : undefined;
  const packaging = pkg ? packagingCost(v, pkg) : 0;

  const recipe = recipeId ? v.recipes.find((r) => r.id === recipeId) : undefined;
  const gelato = recipe ? recipeCost(v, recipe).costPerUnit : 0;

  return { gelato, packaging, total: gelato + packaging };
}

/* ------------------------------------------------------------------ */
/* Sales                                                               */
/* ------------------------------------------------------------------ */

export function saleTotals(v: Vault, saleId: string) {
  const s = v.sales.find((x) => x.id === saleId);
  if (!s) return { revenue: 0, cost: 0, gross: 0, net: 0 };
  const revenue = s.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  const cost = s.lines.reduce((a, l) => a + l.qty * l.unitCost, 0);
  return {
    revenue,
    cost,
    gross: revenue - cost,
    net: revenue - cost - s.channelCost,
  };
}

export function salesByChannel(v: Vault, month?: string) {
  const out = new Map<SalesChannel, { revenue: number; profit: number }>();
  for (const s of v.sales) {
    if (month && monthKey(s.date) !== month) continue;
    const revenue = s.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
    const cost = s.lines.reduce((a, l) => a + l.qty * l.unitCost, 0);
    const prev = out.get(s.channel) ?? { revenue: 0, profit: 0 };
    out.set(s.channel, {
      revenue: prev.revenue + revenue,
      profit: prev.profit + revenue - cost - s.channelCost,
    });
  }
  return [...out.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
}

/** What a line was, in words — however it was recorded. */
export function saleLineLabel(v: Vault, l: SaleLine): string {
  if (l.recipeId) {
    const r = v.recipes.find((x) => x.id === l.recipeId);
    if (r) return r.name;
  }
  if (l.itemId) {
    const i = v.inventory.find((x) => x.id === l.itemId);
    if (i) return i.name;
  }
  return l.description?.trim() || "—";
}

/**
 * Grouped by what was sold rather than by stock item, since a sale may be a
 * flavour made fresh for an order and never have been a stock item at all.
 */
export function bestSellers(v: Vault, limit = 5) {
  const out = new Map<string, { qty: number; revenue: number }>();
  for (const s of v.sales) {
    for (const l of s.lines) {
      const name = saleLineLabel(v, l);
      const prev = out.get(name) ?? { qty: 0, revenue: 0 };
      out.set(name, {
        qty: prev.qty + l.qty,
        revenue: prev.revenue + l.qty * l.unitPrice,
      });
    }
  }
  return [...out.entries()]
    .map(([name, t]) => ({ itemId: name, name, ...t }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

export function monthlySeries(v: Vault, months = 6) {
  const keys: string[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(d.toISOString().slice(0, 7));
  }
  return keys.map((k) => {
    const f = financials(v, k);
    return { key: k, revenue: f.revenue, profit: f.netProfit };
  });
}

export function customerTotals(v: Vault, customerId: string) {
  const rows = v.sales.filter((s) => s.customerId === customerId);
  const revenue = rows.reduce(
    (a, s) => a + s.lines.reduce((b, l) => b + l.qty * l.unitPrice, 0),
    0
  );
  return {
    orders: rows.length,
    revenue,
    average: rows.length ? revenue / rows.length : 0,
    lastOrder: rows.map((r) => r.date).sort().at(-1) ?? "",
  };
}

/* ------------------------------------------------------------------ */
/* Inventory                                                           */
/* ------------------------------------------------------------------ */

export function lowStock(v: Vault): InventoryItem[] {
  return v.inventory.filter(
    (i) => !i.archived && i.reorderLevel > 0 && i.stock <= i.reorderLevel
  );
}

export interface Movement {
  date: string;
  label: string;
  detail: string;
  delta: number;
  balance: number;
  /** True for the derived opening row, which is not a real movement. */
  opening?: boolean;
}

/** Stock accounted for by recorded events — what the item should read. */
export function netMovements(v: Vault, itemId: string): number {
  return itemHistory(v, itemId)
    .filter((m) => !m.opening)
    .reduce((a, m) => a + m.delta, 0);
}

/**
 * Every event that touched an item's stock, oldest first, with a running
 * balance. Anything the running total can't account for is shown as an
 * opening balance rather than left to look like stock appearing by itself.
 */
export function itemHistory(v: Vault, itemId: string): Movement[] {
  const item = v.inventory.find((i) => i.id === itemId);
  if (!item) return [];
  const rows: Omit<Movement, "balance">[] = [];

  for (const p of v.purchases) {
    for (const l of p.lines) {
      if (l.itemId !== itemId) continue;
      const packs = l.packs ?? l.qty;
      const size = l.packSize ?? 1;
      rows.push({
        date: p.date,
        label: "Purchase",
        detail:
          l.packs && l.packSize && l.packSize !== 1
            ? `${packs} × ${size} ${item.unit}${p.reference ? ` · ${p.reference}` : ""}`
            : p.reference || "received",
        delta: l.qty,
      });
    }
  }

  for (const b of v.production) {
    const recipe = v.recipes.find((r) => r.id === b.recipeId);
    if (!recipe || !b.posted) continue;
    const line = recipe.ingredients.find((x) => x.itemId === itemId);
    if (line) {
      rows.push({
        date: b.date,
        label: "Production",
        detail: `${b.batches} batch${b.batches === 1 ? "" : "es"} of ${recipe.name}`,
        delta: -line.qty * b.batches,
      });
    }
    if (recipe.outputItemId === itemId) {
      rows.push({
        date: b.date,
        label: "Produced",
        detail: `${recipe.name} v${recipe.version}`,
        delta: b.unitsProduced,
      });
    }
  }

  for (const s of v.sales) {
    if (!s.posted) continue;
    for (const l of s.lines) {
      if (l.itemId !== itemId) continue;
      rows.push({
        date: s.date,
        label: "Sale",
        detail: CHANNEL_LABEL[s.channel],
        delta: -l.qty,
      });
    }
  }

  for (const a of v.adjustments) {
    if (a.itemId !== itemId) continue;
    rows.push({
      date: a.date,
      label: MOVEMENT_LABEL[a.kind],
      detail: a.reason,
      delta: a.to - a.from,
    });
  }

  rows.sort((x, y) => x.date.localeCompare(y.date));
  const net = rows.reduce((a, r) => a + r.delta, 0);
  const opening = item.stock - net;

  const out: Movement[] = [];
  let balance = 0;
  if (Math.abs(opening) > 0.0001) {
    balance = opening;
    out.push({
      date: "",
      label: "Opening balance",
      detail: "Not from a purchase — starter data or an old edit",
      delta: opening,
      balance,
      opening: true,
    });
  }
  for (const r of rows) {
    balance += r.delta;
    out.push({ ...r, balance });
  }
  return out;
}

/** How many more batches the current ingredient stock supports. */
export function batchesAvailable(v: Vault, r: Recipe): number {
  if (!r.ingredients.length) return 0;
  let min = Infinity;
  for (const line of r.ingredients) {
    /* Typed-in ingredients aren't stocked, so they don't limit a batch. */
    if (!line.itemId) continue;
    const item = v.inventory.find((i) => i.id === line.itemId);
    if (!item || line.qty <= 0) continue;
    min = Math.min(min, Math.floor(item.stock / line.qty));
  }
  return Number.isFinite(min) ? Math.max(0, min) : 0;
}
