/**
 * Sample data of a demo instance: an IT department with three warehouses,
 * a catalog of consumables and a few weeks of bookings. Texts come in
 * English and German (`[en, de]`), see `DEMO_LOCALE`.
 *
 * The bookings are not listed one by one: `plan.ts` generates the
 * withdrawals that lead from `initial` to `final` and adds the receipts,
 * returns, transfers, corrections, reversals, issued reservations and
 * stocktakes listed here.
 */
import type { Role, Unit, WarehouseRole } from "@prisma/client";

/** A text in English and German. */
export type DemoText = readonly [en: string, de: string];

export type DemoUserKey = "admin" | "demo" | "lena" | "tobias" | "mira";

export type DemoUser = {
  key: DemoUserKey;
  userName: string;
  displayName: DemoText | string;
  role: Role;
  email: string | null;
};

/** Order matters: the index is the user id. */
export const DEMO_USERS: readonly DemoUser[] = [
  {
    key: "admin",
    userName: "admin",
    displayName: "Administrator",
    role: "ADMINISTRATOR",
    email: null,
  },
  {
    key: "demo",
    userName: "demo",
    displayName: ["Demo User", "Demo-Benutzer"],
    role: "OPERATOR",
    email: null,
  },
  {
    key: "lena",
    userName: "l.krause",
    displayName: "Lena Krause",
    role: "USER",
    email: "lena.krause@example.com",
  },
  {
    key: "tobias",
    userName: "t.berger",
    displayName: "Tobias Berger",
    role: "OPERATOR",
    email: "tobias.berger@example.com",
  },
  {
    key: "mira",
    userName: "m.yilmaz",
    displayName: "Mira Yilmaz",
    role: "USER",
    email: "mira.yilmaz@example.com",
  },
];

export type DemoWarehouseKey = "main" | "branch" | "server" | "old";

export type DemoWarehouse = {
  key: DemoWarehouseKey;
  name: DemoText;
  description: DemoText;
  archived?: boolean;
  createdBy: DemoUserKey;
  /** Everybody else can read the warehouse (implicit READER). */
  members: readonly { user: DemoUserKey; role: WarehouseRole }[];
};

export const DEMO_WAREHOUSES: readonly DemoWarehouse[] = [
  {
    key: "main",
    name: ["Main store", "Hauptlager"],
    description: [
      "IT store room on the ground floor, room 0.12.",
      "IT-Lager im Erdgeschoss, Raum 0.12.",
    ],
    createdBy: "admin",
    members: [
      { user: "demo", role: "MANAGER" },
      { user: "lena", role: "STAFF" },
    ],
  },
  {
    key: "branch",
    name: ["North branch", "Außenstelle Nord"],
    description: [
      "Small stock for the branch office, cabinet in the copy room.",
      "Kleiner Bestand für die Außenstelle, Schrank im Kopierraum.",
    ],
    createdBy: "admin",
    members: [
      { user: "tobias", role: "MANAGER" },
      { user: "demo", role: "STAFF" },
    ],
  },
  {
    key: "server",
    name: ["Server room", "Serverraum"],
    description: [
      "Spare parts for the network and the servers.",
      "Ersatzteile für Netzwerk und Server.",
    ],
    createdBy: "tobias",
    members: [{ user: "tobias", role: "MANAGER" }],
  },
  {
    key: "old",
    name: ["Old basement store", "Altes Kellerlager"],
    description: [
      "Cleared out after the move; kept for the history.",
      "Nach dem Umzug geräumt; bleibt für die Historie erhalten.",
    ],
    archived: true,
    createdBy: "admin",
    members: [],
  },
];

export type DemoCategoryKey =
  | "cables"
  | "network"
  | "peripherals"
  | "printing"
  | "storage"
  | "power"
  | "small";

export const DEMO_CATEGORIES: readonly {
  key: DemoCategoryKey;
  name: DemoText;
}[] = [
  { key: "cables", name: ["Cables & adapters", "Kabel & Adapter"] },
  { key: "network", name: ["Network", "Netzwerk"] },
  { key: "peripherals", name: ["Peripherals", "Peripherie"] },
  { key: "printing", name: ["Toner & ink", "Toner & Tinte"] },
  { key: "storage", name: ["Storage media", "Speichermedien"] },
  { key: "power", name: ["Batteries", "Batterien & Akkus"] },
  { key: "small", name: ["Small parts", "Kleinmaterial"] },
];

export type DemoStock = {
  warehouse: DemoWarehouseKey;
  /** Counted stock when the article was added to the warehouse. */
  initial: number;
  /** Stock today; withdrawals make up the difference. */
  final: number;
  min?: number;
  location?: DemoText;
  /** Goods receipts; those `ofOrder` were a part of the pending order. */
  receipts?: readonly {
    daysAgo: number;
    quantity: number;
    ofOrder?: boolean;
  }[];
  /** A pending reorder with the quantity that is still to come. */
  ordered?: { quantity: number; daysAgo: number; by: DemoUserKey };
  /** Something that was handed back. */
  returned?: {
    daysAgo: number;
    quantity: number;
    from: DemoText;
    ticket: string;
    comment: DemoText;
  };
  /** A correction of the stock. */
  adjustment?: { daysAgo: number; delta: number; comment: DemoText };
  /** A withdrawal that was booked by mistake and reversed right away. */
  reversed?: { daysAgo: number; quantity: number; comment: DemoText };
};

export type DemoArticle = {
  key: string;
  name: DemoText;
  category: DemoCategoryKey;
  unit: Unit;
  manufacturer?: string;
  manufacturerNumber?: string;
  supplier?: string;
  /** Sample links point to the reserved example.com domain. */
  orderUrl?: string;
  description?: DemoText;
  /** The devices it is made for. */
  compatibleWith?: readonly string[];
  active?: boolean;
  labelPrinted?: boolean;
  createdBy: DemoUserKey;
  stocks: readonly DemoStock[];
};

const SHOP = "https://shop.example.com/p/";
const SUPPLIER = "TechSupply GmbH";
const OFFICE_SUPPLIER = "Büro-Partner KG";

/** Order matters: the index is the article id (and so its barcode). */
export const DEMO_ARTICLES: readonly DemoArticle[] = [
  {
    key: "hdmi",
    name: ["HDMI cable 2 m", "HDMI-Kabel 2 m"],
    category: "cables",
    unit: "PIECE",
    manufacturer: "Delock",
    manufacturerNumber: "84714",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}84714`,
    description: [
      "High speed with Ethernet, 4K at 60 Hz.",
      "High Speed mit Ethernet, 4K bei 60 Hz.",
    ],
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 25,
        final: 14,
        min: 10,
        location: ["Shelf A1", "Regal A1"],
        receipts: [{ daysAgo: 30, quantity: 10 }],
      },
      {
        warehouse: "branch",
        initial: 4,
        final: 5,
        min: 3,
        location: ["Cabinet, top", "Schrank oben"],
      },
    ],
  },
  {
    key: "displayport",
    name: ["DisplayPort cable 1.8 m", "DisplayPort-Kabel 1,8 m"],
    category: "cables",
    unit: "PIECE",
    manufacturer: "Delock",
    manufacturerNumber: "82424",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}82424`,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 15,
        final: 9,
        min: 5,
        location: ["Shelf A1", "Regal A1"],
      },
    ],
  },
  {
    key: "usbc",
    name: ["USB-C charging cable 1 m", "USB-C-Ladekabel 1 m"],
    category: "cables",
    unit: "PIECE",
    manufacturer: "Anker",
    manufacturerNumber: "A8752",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}A8752`,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 30,
        final: 8,
        min: 10,
        location: ["Shelf A2", "Regal A2"],
        // 20 were ordered, 5 have arrived
        receipts: [{ daysAgo: 1, quantity: 5, ofOrder: true }],
        ordered: { quantity: 15, daysAgo: 6, by: "demo" },
      },
    ],
  },
  {
    key: "patch",
    name: ["Patch cable Cat6 3 m", "Patchkabel Cat6 3 m"],
    category: "network",
    unit: "PIECE",
    manufacturer: "goobay",
    manufacturerNumber: "91573",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}91573`,
    createdBy: "tobias",
    stocks: [
      {
        warehouse: "main",
        initial: 40,
        final: 28,
        min: 15,
        location: ["Shelf B1", "Regal B1"],
      },
      {
        warehouse: "server",
        initial: 20,
        final: 17,
        min: 10,
        location: ["Rack 2, drawer", "Rack 2, Schublade"],
      },
    ],
  },
  {
    key: "installation",
    name: ["Installation cable Cat7", "Verlegekabel Cat7"],
    category: "network",
    unit: "METER",
    manufacturer: "Draka",
    manufacturerNumber: "UC900 SS23",
    supplier: SUPPLIER,
    description: [
      "Sold by the metre; cut off what you need and book the length.",
      "Meterware: benötigte Länge abschneiden und buchen.",
    ],
    createdBy: "tobias",
    stocks: [
      {
        warehouse: "server",
        initial: 100,
        final: 64,
        min: 50,
        location: ["Cable drum by the door", "Kabeltrommel an der Tür"],
      },
    ],
  },
  {
    key: "sfp",
    name: ["SFP+ transceiver 10G SR", "SFP+-Transceiver 10G SR"],
    category: "network",
    unit: "PIECE",
    manufacturer: "FS",
    manufacturerNumber: "SFP-10GSR-85",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}SFP-10GSR-85`,
    createdBy: "tobias",
    stocks: [
      {
        warehouse: "server",
        initial: 6,
        final: 3,
        min: 2,
        location: ["Cabinet 1", "Schrank 1"],
      },
    ],
  },
  {
    key: "mouse",
    name: ["Wireless mouse", "Funkmaus"],
    category: "peripherals",
    unit: "PIECE",
    manufacturer: "Logitech",
    manufacturerNumber: "910-002238",
    supplier: OFFICE_SUPPLIER,
    orderUrl: `${SHOP}910-002238`,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 12,
        final: 3,
        min: 5,
        location: ["Shelf C1", "Regal C1"],
      },
      {
        // more than needed: the main store can have some
        warehouse: "branch",
        initial: 9,
        final: 7,
        min: 2,
        location: ["Cabinet, middle", "Schrank Mitte"],
      },
    ],
  },
  {
    key: "keyboard",
    name: ["USB keyboard", "USB-Tastatur"],
    category: "peripherals",
    unit: "PIECE",
    manufacturer: "Cherry",
    manufacturerNumber: "JK-0800DE-2",
    supplier: OFFICE_SUPPLIER,
    orderUrl: `${SHOP}JK-0800DE-2`,
    description: ["German layout (QWERTZ).", "Deutsches Layout (QWERTZ)."],
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 10,
        final: 6,
        min: 4,
        location: ["Shelf C1", "Regal C1"],
        reversed: {
          daysAgo: 3,
          quantity: 2,
          comment: ["Booked twice by mistake", "Versehentlich doppelt gebucht"],
        },
      },
    ],
  },
  {
    key: "headset",
    name: ["USB headset", "USB-Headset"],
    category: "peripherals",
    unit: "PIECE",
    manufacturer: "Jabra",
    manufacturerNumber: "23089-999-979",
    supplier: OFFICE_SUPPLIER,
    orderUrl: `${SHOP}23089-999-979`,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 8,
        final: 4,
        min: 3,
        location: ["Shelf C2", "Regal C2"],
      },
    ],
  },
  {
    key: "dock",
    name: ["USB-C docking station", "USB-C-Dockingstation"],
    category: "peripherals",
    unit: "PIECE",
    manufacturer: "Dell",
    manufacturerNumber: "WD19S",
    supplier: OFFICE_SUPPLIER,
    orderUrl: `${SHOP}WD19S`,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 5,
        final: 2,
        min: 2,
        location: ["Shelf D1", "Regal D1"],
        ordered: { quantity: 3, daysAgo: 1, by: "demo" },
        returned: {
          daysAgo: 4,
          quantity: 1,
          from: ["Purchasing", "Einkauf"],
          ticket: "REQ-2091",
          comment: ["Desk cleared", "Arbeitsplatz aufgelöst"],
        },
      },
    ],
  },
  {
    key: "toner",
    name: ["Toner HP 59A black", "Toner HP 59A schwarz"],
    category: "printing",
    unit: "PIECE",
    manufacturer: "HP",
    manufacturerNumber: "CF259A",
    supplier: OFFICE_SUPPLIER,
    orderUrl: `${SHOP}CF259A`,
    description: [
      "For the LaserJet printers on every floor.",
      "Für die LaserJet-Drucker auf allen Etagen.",
    ],
    compatibleWith: [
      "HP LaserJet Pro M304a",
      "HP LaserJet Pro M404dn",
      "HP LaserJet Pro M404dw",
      "HP LaserJet Pro MFP M428fdw",
    ],
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 6,
        final: 1,
        min: 2,
        location: ["Shelf E1", "Regal E1"],
        receipts: [{ daysAgo: 40, quantity: 4 }],
      },
      {
        warehouse: "branch",
        initial: 2,
        final: 1,
        min: 1,
        location: ["Cabinet, bottom", "Schrank unten"],
      },
    ],
  },
  {
    key: "ink",
    name: [
      "Ink cartridges Brother LC-3219XL",
      "Tintenpatronen Brother LC-3219XL",
    ],
    category: "printing",
    unit: "PACK",
    manufacturer: "Brother",
    manufacturerNumber: "LC3219XLVAL",
    supplier: OFFICE_SUPPLIER,
    orderUrl: `${SHOP}LC3219XLVAL`,
    description: [
      "Set of four colours for the colour printer in the branch office.",
      "Vierfarb-Set für den Farbdrucker der Außenstelle.",
    ],
    compatibleWith: [
      "Brother MFC-J5330DW",
      "Brother MFC-J5730DW",
      "Brother MFC-J5930DW",
      "Brother MFC-J6530DW",
      "Brother MFC-J6930DW",
    ],
    createdBy: "tobias",
    stocks: [
      {
        warehouse: "branch",
        initial: 4,
        final: 2,
        min: 2,
        location: ["Cabinet, bottom", "Schrank unten"],
      },
    ],
  },
  {
    key: "usbstick",
    name: ["USB flash drive 64 GB", "USB-Stick 64 GB"],
    category: "storage",
    unit: "PIECE",
    manufacturer: "SanDisk",
    manufacturerNumber: "SDCZ73-064G-G46",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}SDCZ73-064G-G46`,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 20,
        final: 11,
        min: 5,
        location: ["Shelf D2", "Regal D2"],
      },
    ],
  },
  {
    key: "ssd",
    name: ["SSD 1 TB (SATA)", "SSD 1 TB (SATA)"],
    category: "storage",
    unit: "PIECE",
    manufacturer: "Samsung",
    manufacturerNumber: "MZ-77E1T0B/EU",
    supplier: SUPPLIER,
    orderUrl: `${SHOP}MZ-77E1T0B`,
    createdBy: "tobias",
    stocks: [
      {
        warehouse: "server",
        initial: 6,
        final: 4,
        min: 2,
        location: ["Cabinet 1", "Schrank 1"],
      },
    ],
  },
  {
    key: "batteries",
    name: ["AA batteries (pack of 10)", "AA-Batterien (10er-Pack)"],
    category: "power",
    unit: "PACK",
    manufacturer: "Varta",
    manufacturerNumber: "4106101461",
    supplier: OFFICE_SUPPLIER,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 10,
        final: 7,
        min: 3,
        location: ["Shelf F1", "Regal F1"],
        adjustment: {
          daysAgo: 8,
          delta: -1,
          comment: ["One pack had leaked", "Eine Packung war ausgelaufen"],
        },
      },
    ],
  },
  {
    key: "labeltape",
    name: ["Label tape 12 mm", "Schriftband 12 mm"],
    category: "small",
    unit: "ROLL",
    manufacturer: "Brother",
    manufacturerNumber: "TZe-231",
    supplier: OFFICE_SUPPLIER,
    compatibleWith: [
      "Brother P-touch PT-H105",
      "Brother P-touch PT-D210",
      "Brother P-touch PT-D460BT",
    ],
    labelPrinted: false,
    createdBy: "demo",
    stocks: [
      {
        warehouse: "main",
        initial: 8,
        final: 5,
        min: 3,
        location: ["Shelf F2", "Regal F2"],
      },
    ],
  },
  {
    key: "cableties",
    name: ["Cable ties 200 mm (100 pcs)", "Kabelbinder 200 mm (100 Stück)"],
    category: "small",
    unit: "PACK",
    labelPrinted: false,
    createdBy: "tobias",
    stocks: [
      {
        warehouse: "server",
        initial: 5,
        final: 4,
        min: 2,
        location: ["Rack 2, drawer", "Rack 2, Schublade"],
      },
    ],
  },
  {
    key: "vga",
    name: ["VGA cable 1.8 m", "VGA-Kabel 1,8 m"],
    category: "cables",
    unit: "PIECE",
    manufacturer: "Delock",
    manufacturerNumber: "84346",
    description: [
      "No longer stocked: every screen has HDMI now.",
      "Wird nicht mehr geführt: alle Bildschirme haben inzwischen HDMI.",
    ],
    active: false,
    createdBy: "admin",
    stocks: [],
  },
];

/** Stock moved between two warehouses (both halves of a transfer). */
export const DEMO_TRANSFERS: readonly {
  article: string;
  from: DemoWarehouseKey;
  to: DemoWarehouseKey;
  quantity: number;
  daysAgo: number;
  by: DemoUserKey;
}[] = [
  {
    article: "hdmi",
    from: "main",
    to: "branch",
    quantity: 3,
    daysAgo: 12,
    by: "demo",
  },
  {
    article: "toner",
    from: "main",
    to: "branch",
    quantity: 1,
    daysAgo: 20,
    by: "demo",
  },
];

/** What some withdrawals were for, picked in turn. */
export const DEMO_WITHDRAWAL_NOTES: readonly {
  comment?: DemoText;
  recipient?: DemoText;
  ticket?: string;
}[] = [
  { comment: ["Workstation 2.14", "Arbeitsplatz 2.14"] },
  { recipient: ["Accounting", "Buchhaltung"], ticket: "INC-4711" },
  {
    comment: ["New colleague", "Neue Kollegin"],
    recipient: ["Purchasing", "Einkauf"],
    ticket: "REQ-2087",
  },
  { comment: ["Meeting room B", "Besprechungsraum B"] },
  {
    comment: ["Replaces a defective one", "Ersatz für defektes Gerät"],
    ticket: "INC-4736",
  },
  {
    comment: ["Home office set-up", "Ausstattung Homeoffice"],
    recipient: ["Sales team", "Vertrieb"],
  },
];

/** Address of the made-up ticket system, on the reserved example domain. */
export const DEMO_TICKET_URL = "https://example.com/?ticket={ticket}";

export type DemoKit = {
  name: DemoText;
  description: DemoText;
  createdBy: DemoUserKey;
  items: readonly { article: string; quantity: number }[];
};

/** Order matters: the index is the kit id (and so its SET- barcode). */
export const DEMO_KITS: readonly DemoKit[] = [
  {
    name: ["Workstation kit", "Arbeitsplatz-Set"],
    description: [
      "Everything a new desk needs besides the computer.",
      "Alles, was ein neuer Arbeitsplatz außer dem Rechner braucht.",
    ],
    createdBy: "admin",
    items: [
      { article: "mouse", quantity: 1 },
      { article: "keyboard", quantity: 1 },
      { article: "headset", quantity: 1 },
      { article: "displayport", quantity: 1 },
      { article: "patch", quantity: 1 },
    ],
  },
  {
    name: ["Meeting room kit", "Besprechungsraum-Set"],
    description: [
      "Cables for a screen and the network outlet at the table.",
      "Kabel für Bildschirm und Netzwerkdose am Tisch.",
    ],
    createdBy: "admin",
    items: [
      { article: "hdmi", quantity: 2 },
      { article: "usbc", quantity: 1 },
      { article: "patch", quantity: 2 },
    ],
  },
];

export type DemoReservation = {
  title: DemoText;
  warehouse: DemoWarehouseKey;
  recipient: DemoText;
  ticket: string;
  dueInDays: number;
  createdBy: DemoUserKey;
  /** Who handed out the `issued` pieces, yesterday. */
  issuedBy?: DemoUserKey;
  items: readonly { article: string; quantity: number; issued?: number }[];
};

export const DEMO_RESERVATIONS: readonly DemoReservation[] = [
  {
    title: [
      "Rollout sales: 2 new desks",
      "Rollout Vertrieb: 2 neue Arbeitsplätze",
    ],
    warehouse: "main",
    recipient: ["Sales team", "Vertrieb"],
    ticket: "CHG-1042",
    dueInDays: 5,
    createdBy: "demo",
    items: [
      { article: "mouse", quantity: 2 },
      { article: "keyboard", quantity: 2 },
      { article: "headset", quantity: 2 },
    ],
  },
  {
    title: ["Move of meeting room B", "Umzug Besprechungsraum B"],
    warehouse: "main",
    recipient: ["Facility management", "Gebäudemanagement"],
    ticket: "CHG-1057",
    dueInDays: 1,
    createdBy: "demo",
    issuedBy: "lena",
    items: [
      { article: "hdmi", quantity: 3, issued: 1 },
      { article: "displayport", quantity: 2, issued: 2 },
      { article: "patch", quantity: 6, issued: 2 },
    ],
  },
];

export type DemoStocktake = {
  warehouse: DemoWarehouseKey;
  comment: DemoText;
  daysAgo: number;
  blind: boolean;
  /** Who counted, in turn. */
  countedBy: readonly DemoUserKey[];
  /** Who started and completed it. */
  managedBy: DemoUserKey;
  /** Counted minus stock on record, by article; all others were right. */
  differences: Readonly<Record<string, number>>;
};

/** Completed stocktakes of everything a warehouse holds. */
export const DEMO_STOCKTAKES: readonly DemoStocktake[] = [
  {
    warehouse: "main",
    comment: ["Quarterly stocktaking", "Quartalsinventur"],
    daysAgo: 15,
    blind: true,
    countedBy: ["lena", "demo"],
    managedBy: "demo",
    differences: { patch: 2, headset: -1, usbstick: -1 },
  },
];
