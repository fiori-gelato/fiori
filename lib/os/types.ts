/**
 * Fiori OS — domain model.
 *
 * One vault object holds every collection. Records reference each other by
 * id so a change in one module flows to the rest without duplicate entry:
 * purchases feed inventory and finance, recipes cost themselves from
 * inventory, production consumes stock and creates finished goods, and
 * sales draw down finished goods and post revenue.
 */

export type ID = string;
/** ISO date, YYYY-MM-DD. */
export type ISODate = string;

export type Unit = "g" | "kg" | "ml" | "L" | "unit";

export type InventoryCategory =
  | "ingredient"
  | "packaging"
  | "label"
  | "consumable"
  | "finished";

export interface InventoryItem {
  id: ID;
  name: string;
  category: InventoryCategory;
  unit: Unit;
  /** Cost of one `unit`, in rand. Maintained by purchases (weighted average). */
  unitCost: number;
  stock: number;
  reorderLevel: number;
  supplierId?: ID;
  notes?: string;
  /** Finished goods only — which recipe produced them. */
  recipeId?: ID;
  archived?: boolean;
}

export interface Supplier {
  id: ID;
  name: string;
  contact?: string;
  email?: string;
  phone?: string;
  notes?: string;
  /** Drive links to quotes, invoices, certificates. */
  documentIds?: ID[];
}

export interface PurchaseLine {
  itemId: ID;
  /** Total quantity received, in the item's own unit — packs × packSize. */
  qty: number;
  /** How many containers were bought (bags, boxes, cases, or loose units). */
  packs?: number;
  /** How much of the item's unit is in each container, e.g. 5 for a 5kg bag. */
  packSize?: number;
  /** Total paid for this line, in rand (not per unit). */
  lineTotal: number;
}

/**
 * Stock rises only through purchases. It falls through production, sales,
 * and the movements recorded here — a recipe trial, something used or
 * spoiled, or a counted stock take. Every fall has a reason attached.
 */
export type MovementKind = "trial" | "usage" | "waste" | "count";

export interface StockAdjustment {
  id: ID;
  date: ISODate;
  itemId: ID;
  kind: MovementKind;
  /** Amount used, in the item's unit. A count carries the difference. */
  qty: number;
  from: number;
  to: number;
  reason: string;
  /** Set when a recipe trial consumed it, so R&D cost is traceable. */
  recipeId?: ID;
  /** Spoilage writes what it cost into the ledger; this is that entry. */
  expenseId?: ID;
}

export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  trial: "Trial batch",
  usage: "Used",
  waste: "Spoiled",
  count: "Stock take",
};

export interface Purchase {
  id: ID;
  date: ISODate;
  supplierId?: ID;
  reference?: string;
  lines: PurchaseLine[];
  /** Which finance bucket this purchase lands in. */
  category: ExpenseCategory;
  /** Capital purchases are funded from the loan, not from trading cash. */
  fundedFromCapital?: boolean;
  funding?: Funding;
  notes?: string;
}

export type RecipeStage = "idea" | "trial" | "testing" | "approved" | "archived";

/**
 * A recipe line is either linked to inventory — so its cost tracks the real
 * purchase price and production can draw it down — or typed in freely for
 * something not stocked, carrying its own name, unit and cost.
 */
export interface RecipeIngredient {
  /** Set when the line is linked to an inventory item. */
  itemId?: ID;
  /** Quantity used per batch, in the line's unit. */
  qty: number;
  /** Free-text line only. */
  name?: string;
  unit?: Unit;
  /** Free-text line only — cost of the quantity used, in rand. */
  cost?: number;
}

/**
 * A flavour: what goes into a batch, and what a batch gives you.
 *
 * It carries no selling price. What something sells for is decided at the
 * till, sale by sale, so a recipe only ever needs to answer what it costs.
 */
export interface Recipe {
  id: ID;
  name: string;
  version: number;
  /** Set when this version was created from an approved parent. */
  parentId?: ID;
  stage: RecipeStage;
  /** Kilograms of finished gelato the batch yields. */
  yieldKg: number;
  /** Which finished-goods item a batch produces, and how many. */
  outputItemId?: ID;
  outputUnits: number;
  /** What one of those units is called — "120ml cup", "1L tub". */
  unitType?: string;
  /** The row this flavour is in the website's stock sheet, when its name
   *  there differs from the name here. Left unset, the name is used. */
  sheetFlavour?: string;
  ingredients: RecipeIngredient[];
  notes: string;
  createdAt: ISODate;
  /** Approved recipes are read-only; edits fork a new version. */
  lockedAt?: ISODate;
}

export interface ProductionBatch {
  id: ID;
  date: ISODate;
  recipeId: ID;
  /** Multiples of the recipe's batch size. */
  batches: number;
  kgProduced: number;
  unitsProduced: number;
  labourMinutes: number;
  downtimeMinutes: number;
  notes?: string;
  /** Set once stock movements have been applied — prevents double-posting. */
  posted?: boolean;
}

export type SalesChannel =
  | "market"
  | "event"
  | "stockist"
  | "direct"
  | "platform"
  | "wholesale";

/**
 * One part of a packaging type — the cup, the lid, the sticker, the spoon.
 *
 * It can point at a stocked item so its cost follows the purchase price, or
 * carry its own cost when it is something bought ad hoc and never counted.
 */
export interface PackagingComponent {
  id: ID;
  /** Set when the part is a stocked item; its cost then follows purchases. */
  itemId?: ID;
  name: string;
  /** How many of this part go into one unit of packaging. */
  qty: number;
  /** Cost of one, used when the part is not a stocked item. */
  unitCost: number;
}

/**
 * A way of selling the gelato: a 120ml cup with its lid, sticker and spoon.
 *
 * The format is not settled early on, so these are made up as they are tried
 * and locked once a price is being quoted off one. Locking does not freeze
 * the costs — purchases still move them — it stops the parts being edited by
 * accident once sales are referring to it.
 */
export interface PackagingType {
  id: ID;
  name: string;
  /** Gelato it holds, in millilitres, for working out the scoop's cost. */
  volumeMl: number;
  components: PackagingComponent[];
  locked?: boolean;
  archived?: boolean;
  notes?: string;
}

export interface SaleLine {
  /**
   * The finished-stock item, when the sale is drawn from the freezer. Sales
   * are not tied to stock: a batch can be made fresh for an order, so this
   * and `fromStock` are both optional.
   */
  itemId?: ID;
  /** Whether this line moves stock. */
  fromStock?: boolean;
  /** The flavour sold, when it came off a recipe rather than stock. */
  recipeId?: ID;
  /** What was sold, in words, when it is neither. */
  description?: string;
  /** The packaging it went out in, which carries part of the cost. */
  packagingId?: ID;
  qty: number;
  unitPrice: number;
  /** Cost per unit captured at the time of sale: gelato plus packaging. */
  unitCost: number;
}

export interface Sale {
  id: ID;
  date: ISODate;
  channel: SalesChannel;
  customerId?: ID;
  lines: SaleLine[];
  /** Commission, stall fee or delivery cost carried by this sale. */
  channelCost: number;
  paymentMethod: "cash" | "card" | "eft" | "platform";
  notes?: string;
  posted?: boolean;
}

export type CustomerType =
  | "stockist"
  | "cafe"
  | "hotel"
  | "restaurant"
  | "wholesale"
  | "private";

export interface Customer {
  id: ID;
  name: string;
  type: CustomerType;
  contact?: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
  /** Next contact date — surfaces on the dashboard when due. */
  followUpOn?: ISODate;
}

export type ExpenseCategory =
  | "equipment"
  | "ingredients"
  | "packaging"
  | "certification"
  | "branding"
  | "marketing"
  | "electricity"
  | "transport"
  | "stallFees"
  | "staff"
  | "dryIce"
  | "cardFees"
  | "consumables"
  | "spoilage"
  | "other";

export interface Expense {
  id: ID;
  date: ISODate;
  category: ExpenseCategory;
  description: string;
  amount: number;
  supplierId?: ID;
  /** Older entries carry a flag meaning the whole amount came from the loan.
   *  `funding` supersedes it and is read first. */
  fundedFromCapital?: boolean;
  funding?: Funding;
  /** Set when generated by a purchase, so the two stay in step. */
  purchaseId?: ID;
}

export interface CapitalEvent {
  id: ID;
  date: ISODate;
  kind: "loan" | "owner" | "repayment";
  amount: number;
  note?: string;
}

/**
 * How an outlay was paid for. Amounts rather than a flag, because one purchase
 * is often split: a blast freezer might take R15,000 from the loan capital
 * with the rest put in personally. Whatever is left over after these two came
 * out of trading cash.
 */
export interface Funding {
  /** Drawn against the loan capital. */
  capital?: number;
  /** Put in from the owner's own pocket. */
  owner?: number;
}

export interface Equipment {
  id: ID;
  name: string;
  purchaseDate: ISODate;
  purchasePrice: number;
  serial?: string;
  supplierId?: ID;
  warrantyUntil?: ISODate;
  lifespanYears?: number;
  condition: "new" | "good" | "fair" | "needs service";
  serviceIntervalMonths?: number;
  lastServicedOn?: ISODate;
  serviceLog: { date: ISODate; note: string }[];
  documentIds?: ID[];
  /** Links back to the expense so assets and cash agree. */
  expenseId?: ID;
}

export interface Survey {
  id: ID;
  date: ISODate;
  recipeId?: ID;
  respondent?: string;
  demographic?: string;
  /** 1–5. */
  ratingOverall: number;
  ratingTaste: number;
  ratingTexture: number;
  ratingPackaging: number;
  pricePerception: "cheap" | "fair" | "expensive";
  purchaseLikelihood: number;
  favouriteFlavour?: string;
  comments?: string;
}

export type PlanKind =
  | "task"
  | "production"
  | "event"
  | "marketing"
  | "purchase"
  | "repayment"
  | "milestone";

export interface PlanItem {
  id: ID;
  date: ISODate;
  title: string;
  kind: PlanKind;
  done?: boolean;
  notes?: string;
  /** Optional link to the record this plan item is about. */
  linkType?: "recipe" | "equipment" | "customer" | "production";
  linkId?: ID;
  /** Repeat every N weeks, for recurring production or market days. */
  repeatWeeks?: number;
}

/** Built-in keys live in DOC_LABEL; anything else is a user-made category. */
export type DocCategory = string;

export interface DocCategoryDef {
  id: ID;
  label: string;
}

export interface DocLink {
  id: ID;
  title: string;
  category: DocCategory;
  url: string;
  addedOn: ISODate;
  notes?: string;
  /** Brand assets are visible without the admin gate; the rest are not. */
  brandAsset?: boolean;
  /** Set for records pulled from the linked Drive folder. */
  driveFileId?: string;
  mimeType?: string;
  modifiedAt?: string;
  /** Flagged when a synced file is no longer in the Drive folder. */
  missingFromDrive?: boolean;
}

/**
 * A change to the website's cup count that has not reached the sheet yet.
 *
 * A sale recorded at a market with no signal still has to come off the
 * count, so it waits here until the sheet can be reached. Each one carries
 * what it is for, so the log on the sheet reads the same either way.
 */
export interface PendingStockWrite {
  id: ID;
  at: string;
  flavour: string;
  /** Negative sells, positive adds. */
  delta: number;
  why: string;
}

/**
 * Something owed to someone, or owed by them.
 *
 * Separate from the planner, which is dated work of your own. A follow-up
 * is always with a person or a company, and it can be sitting with them
 * rather than with you — which is the state worth seeing, because nothing
 * moves until they answer.
 */
export type FollowUpStatus = "open" | "waiting" | "done";

export interface FollowUp {
  id: ID;
  title: string;
  /** The person or company it is with. */
  withWhom?: string;
  dueOn?: ISODate;
  status: FollowUpStatus;
  notes?: string;
  /** Where it lives — a mail thread, a quote, a document. */
  link?: string;
  createdAt: ISODate;
  /** When it was marked done, so the list can show what was cleared. */
  doneAt?: ISODate;
}

export const FOLLOW_UP_LABEL: Record<FollowUpStatus, string> = {
  open: "Open",
  waiting: "Waiting on them",
  done: "Done",
};

export interface Settings {
  businessName: string;
  /** Opening loan capital, per the investor pack. */
  loanCapital: number;
  theme: "light" | "dark" | "system";
  /** Set once the admin passphrase has been configured. */
  adminHash?: string;
  lastBackupAt?: string;
  /** The website's stock sheet, and whether Fiori OS posts to it. */
  stockSheetId?: string;
  stockSheetLinked?: boolean;
  lastStockSyncAt?: string;
  /** Linked Google Drive folder for business documents. */
  driveFolderUrl?: string;
  driveFolderId?: string;
  /** OAuth client ID, only needed to sync a private folder's file list. */
  driveClientId?: string;
  lastDriveSyncAt?: string;
  /** Keep every device in step through Drive without being asked. */
  autoSync?: boolean;
  /** When this vault last changed, used to settle which copy is newer. */
  updatedAt?: number;
}

/** A line of the Phase 1 capital plan, ticked off as it is actually bought. */
export interface CapitalPlanItem {
  id: ID;
  name: string;
  amount: number;
  category: ExpenseCategory;
  boughtOn?: ISODate;
  /** Set when converted into a real expense, so it can't be double-counted. */
  expenseId?: ID;
}

export interface Vault {
  version: number;
  settings: Settings;
  capitalPlan: CapitalPlanItem[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  purchases: Purchase[];
  recipes: Recipe[];
  /** Ways the gelato is sold: cup sizes, tubs, cones, with their parts. */
  packaging: PackagingType[];
  production: ProductionBatch[];
  sales: Sale[];
  customers: Customer[];
  expenses: Expense[];
  capital: CapitalEvent[];
  equipment: Equipment[];
  surveys: Survey[];
  plan: PlanItem[];
  /** Things owed to or by someone, with a date and a state. */
  followUps: FollowUp[];
  /** Cup-count changes still to be posted to the website's sheet. */
  pendingStock: PendingStockWrite[];
  docs: DocLink[];
  /** Categories the user has added beyond the built-in set. */
  docCategories: DocCategoryDef[];
  adjustments: StockAdjustment[];
}

export const CHANNEL_LABEL: Record<SalesChannel, string> = {
  market: "Market",
  event: "Event",
  stockist: "Stockist",
  direct: "Direct",
  platform: "Uber Eats / Mr D",
  wholesale: "Wholesale",
};

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  equipment: "Equipment",
  ingredients: "Ingredients",
  packaging: "Packaging",
  certification: "Certification",
  branding: "Branding",
  marketing: "Marketing",
  electricity: "Electricity",
  transport: "Transport & fuel",
  stallFees: "Stall fees",
  staff: "Staff",
  dryIce: "Dry ice",
  cardFees: "Card fees",
  consumables: "Consumables",
  spoilage: "Spoilage",
  other: "Other",
};

export const STAGE_LABEL: Record<RecipeStage, string> = {
  idea: "Idea",
  trial: "Trial",
  testing: "Testing",
  approved: "Approved",
  archived: "Archived",
};

export const DOC_LABEL: Record<string, string> = {
  uncategorised: "Uncategorised",
  registration: "Company registration",
  tax: "Tax",
  insurance: "Insurance",
  contract: "Contracts",
  quote: "Quotes",
  invoice: "Invoices",
  receipt: "Receipts",
  manual: "Equipment manuals",
  foodSafety: "Food safety",
  minutes: "Meeting minutes",
  legal: "Legal",
  brand: "Brand assets",
};
