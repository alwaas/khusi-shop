if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile();
  } catch {
    // .env optional in CI / production containers
  }
}
import {
  PrismaClient,
  RoleCode,
  PricingTier,
  MovementType,
  PaymentMode,
  PaymentStatus,
  SaleStatus,
  LedgerEntryType,
  ReturnType,
  ReturnDisposition,
  ReturnSettlement,
  NotificationEventType,
  NotificationChannel,
  SupplierLedgerEntryType,
  ExpenseCategory,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_ROLE_PERMISSIONS } from "../src/server/rbac";
import { computeLineGst } from "../src/lib/gst";
import {
  getIndianFinancialYear,
  formatInvoiceNumber,
} from "../src/lib/invoice-number";

const prisma = new PrismaClient();

async function hashPass(password: string): Promise<string> {
  try {
    const argon2 = await import("@node-rs/argon2");
    return await argon2.hash(password, {
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  } catch {
    return bcrypt.hash(password, 12);
  }
}

export async function runSeed(client: PrismaClient = prisma) {
  // Check idempotency: if main branch already seeded with >= 50 items, return early
  const existingBranch = await client.branch.findUnique({
    where: { code: "MAIN" },
  });
  if (existingBranch) {
    const itemCount = await client.item.count({
      where: { branchId: existingBranch.id },
    });
    if (itemCount >= 50) {
      console.log(`Seed already applied (${itemCount} items). Skipping.`);
      return { branchId: existingBranch.id, skipped: true };
    }
  }

  console.log("Seeding Khusi Mobile Accessories Shop ERP database...");

  // 1. Branch
  const branch = await client.branch.upsert({
    where: { code: "MAIN" },
    update: {},
    create: {
      code: "MAIN",
      name: "Khusi Mobile Accessories — Main Shop",
      address: "Shop 14, Indra Market, Mobile Plaza, Lucknow, UP 226001",
      phone: "9876543210",
      gstin: "09AABCK1234F1Z5",
      stateCode: "09",
      isDefault: true,
    },
  });

  // 2. Settings & Late Fee Rule (Conservative default: 0.05%/day, 7d grace, 10% cap)
  await client.setting.upsert({
    where: { branchId: branch.id },
    update: {},
    create: {
      branchId: branch.id,
      shopName: "Khusi Mobile Accessories Shop",
      shopTagline: "Retail & Wholesale Mobile Accessories Hub",
      shopPhone: "9876543210",
      shopAddress: "Shop 14, Indra Market, Mobile Plaza, Lucknow, UP 226001",
      shopGstin: "09AABCK1234F1Z5",
      stateCode: "09",
      invoicePrefix: "INV",
      invoiceFooter:
        "Thank you for shopping at Khusi Mobile Accessories! Goods once sold will be exchanged within 7 days with original box.",
      upiVpa: "khusimobile@upi",
      upiPayeeName: "Khusi Mobile Accessories",
      bankDetails:
        "SBI Current A/C: 30981234567 | IFSC: SBIN0001234 | Indra Market Branch",
      paymentNotes: "Pay via UPI QR and share UTR reference for verification.",
      allowNegativeStock: false,
      creditLimitMode: "WARN",
      defaultDueDays: 15,
    },
  });

  await client.lateFeeRule.upsert({
    where: { branchId: branch.id },
    update: {},
    create: {
      branchId: branch.id,
      enabled: true,
      feeType: "PERCENT_PER_DAY",
      rateBps: 5, // 0.05% per day (conservative)
      flatFeePaise: 0n,
      gracePeriodDays: 7,
      maxCapPercentBps: 1000, // max 10% cap
      maxCapPaise: 500000n, // max ₹5,000 cap
      calculationMode: "SIMPLE",
    },
  });

  // 3. Roles
  const roleDefs: { code: RoleCode; name: string; description: string }[] = [
    {
      code: "OWNER",
      name: "Shop Owner",
      description: "Full access to all financials, stock, staff & backups",
    },
    {
      code: "STAFF",
      name: "Counter Staff",
      description:
        "Fast billing, inventory lookup, customer dues (no profit/cost visibility)",
    },
    {
      code: "ACCOUNTANT",
      name: "Accountant",
      description:
        "Ledger, GST reports, purchases, payment verification, returns",
    },
    {
      code: "CUSTOMER",
      name: "Wholesale Customer",
      description:
        "Self-service portal for own invoices, ledger & UPI UTR submission",
    },
  ];

  const rolesMap = new Map<RoleCode, string>();
  for (const r of roleDefs) {
    const role = await client.role.upsert({
      where: { code: r.code },
      update: { permissions: DEFAULT_ROLE_PERMISSIONS[r.code] },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        permissions: DEFAULT_ROLE_PERMISSIONS[r.code],
      },
    });
    rolesMap.set(r.code, role.id);
  }

  // 4. Users
  const ownerPass = await hashPass("KhusiOwner@2026");
  const staffPass = await hashPass("KhusiStaff@2026");
  const accPass = await hashPass("KhusiAcc@2026");
  const custPass = await hashPass("KhusiCust@2026");

  const ownerUser = await client.user.upsert({
    where: { email: "owner@khusishop.local" },
    update: {},
    create: {
      branchId: branch.id,
      roleId: rolesMap.get("OWNER")!,
      name: "Ramesh Gupta (Owner)",
      email: "owner@khusishop.local",
      phone: "9876543210",
      passwordHash: ownerPass,
    },
  });

  const staffUser = await client.user.upsert({
    where: { email: "staff@khusishop.local" },
    update: {},
    create: {
      branchId: branch.id,
      roleId: rolesMap.get("STAFF")!,
      name: "Vikram Verma (Counter)",
      email: "staff@khusishop.local",
      phone: "9876500001",
      passwordHash: staffPass,
    },
  });

  await client.user.upsert({
    where: { email: "accountant@khusishop.local" },
    update: {},
    create: {
      branchId: branch.id,
      roleId: rolesMap.get("ACCOUNTANT")!,
      name: "Priya Sharma (Accountant)",
      email: "accountant@khusishop.local",
      phone: "9876500002",
      passwordHash: accPass,
    },
  });

  // 5. Suppliers
  const supplierData = [
    {
      name: "Gaffar Market Wholesale Hub",
      phone: "9811001122",
      gstin: "07AAACG1122A1Z1",
      address: "Karol Bagh, New Delhi",
      paymentTerms: "Net 15 Days",
    },
    {
      name: "Shree Balaji Mobile Distributors",
      phone: "9820002233",
      gstin: "27AAACB2233B1Z2",
      address: "Lamington Road, Mumbai",
      paymentTerms: "Net 30 Days",
    },
    {
      name: "Lucknow Electro Accessories",
      phone: "9839003344",
      gstin: "09AAACL3344C1Z3",
      address: "Naka Hindola, Lucknow",
      paymentTerms: "Cash / Net 7 Days",
    },
    {
      name: "Apex Mobile Spares & Tempered",
      phone: "9818004455",
      gstin: "07AAACA4455D1Z4",
      address: "Nehru Place, New Delhi",
      paymentTerms: "Net 15 Days",
    },
  ];

  const suppliers: { id: string; name: string }[] = [];
  for (const s of supplierData) {
    const sup = await client.supplier.upsert({
      where: { branchId_name: { branchId: branch.id, name: s.name } },
      update: {},
      create: { branchId: branch.id, ...s },
    });
    suppliers.push(sup);
  }

  // 6. Brands, Categories, Models
  const brandNames = [
    "Apple",
    "Samsung",
    "OnePlus",
    "Xiaomi",
    "boAt",
    "Anker",
    "Spigen",
    "Portronics",
    "Ambrane",
    "Generic",
  ];
  const brandMap = new Map<string, string>();
  for (const b of brandNames) {
    const brand = await client.brand.upsert({
      where: { name: b },
      update: {},
      create: { name: b },
    });
    brandMap.set(b, brand.id);
  }

  const categoryNames = [
    "Tempered Glass",
    "Back Cover",
    "Charging Cable",
    "Wall Adapter",
    "TWS Earbuds",
    "Neckband",
    "Power Bank",
    "Car Charger",
    "Mobile Holder",
    "Battery & Spares",
  ];
  const categoryMap = new Map<string, string>();
  for (const c of categoryNames) {
    const cat = await client.category.upsert({
      where: { name: c },
      update: {},
      create: { name: c },
    });
    categoryMap.set(c, cat.id);
  }

  const modelDefs: { brand: string; name: string }[] = [
    { brand: "Apple", name: "iPhone 15" },
    { brand: "Apple", name: "iPhone 14" },
    { brand: "Apple", name: "iPhone 13" },
    { brand: "Samsung", name: "Galaxy S24" },
    { brand: "Samsung", name: "Galaxy A55" },
    { brand: "OnePlus", name: "OnePlus 12R" },
    { brand: "Xiaomi", name: "Redmi Note 13" },
    { brand: "Generic", name: "Universal" },
  ];
  const modelMap = new Map<string, string>();
  for (const m of modelDefs) {
    const brandId = brandMap.get(m.brand)!;
    const mod = await client.model.upsert({
      where: { brandId_name: { brandId, name: m.name } },
      update: {},
      create: { brandId, name: m.name },
    });
    modelMap.set(m.name, mod.id);
  }

  // 7. Create 55 Realistic Mobile Accessory Products with Multiple Variants (110+ variants)
  const productTemplates: Array<{
    name: string;
    brand: string;
    model: string;
    category: string;
    componentType: string;
    hsn: string;
    gst: number;
    cost: number; // rupees
    retail: number;
    wholesale: number;
    bulk: number;
    variants: Array<{
      vName: string;
      colour: string;
      grade: string;
      stock: number;
      reorder: number;
    }>;
  }> = [
    {
      name: "11D Edge-to-Edge Tempered Glass",
      brand: "Generic",
      model: "iPhone 15",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 28,
      retail: 150,
      wholesale: 55,
      bulk: 42,
      variants: [
        {
          vName: "Clear HD",
          colour: "Transparent",
          grade: "OG",
          stock: 85,
          reorder: 20,
        },
        {
          vName: "Matte Anti-Glare",
          colour: "Frosted",
          grade: "Premium",
          stock: 12,
          reorder: 15,
        },
      ],
    },
    {
      name: "Privacy Anti-Spy Tempered Glass",
      brand: "Generic",
      model: "iPhone 15",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 45,
      retail: 250,
      wholesale: 90,
      bulk: 75,
      variants: [
        {
          vName: "28-Deg Privacy",
          colour: "Smoked Black",
          grade: "AAA+",
          stock: 40,
          reorder: 15,
        },
        {
          vName: "Full Glue Curved",
          colour: "Black Border",
          grade: "Premium",
          stock: 4,
          reorder: 10,
        },
      ],
    },
    {
      name: "SuperX 9H Tempered Glass",
      brand: "Generic",
      model: "iPhone 14",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 22,
      retail: 120,
      wholesale: 45,
      bulk: 35,
      variants: [
        {
          vName: "Clear",
          colour: "Transparent",
          grade: "Standard",
          stock: 60,
          reorder: 20,
        },
        {
          vName: "Blue Light Cut",
          colour: "Tint",
          grade: "Premium",
          stock: 22,
          reorder: 10,
        },
      ],
    },
    {
      name: "D+ Gorilla Tempered Glass",
      brand: "Generic",
      model: "iPhone 13",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 25,
      retail: 130,
      wholesale: 48,
      bulk: 38,
      variants: [
        {
          vName: "Clear",
          colour: "Transparent",
          grade: "OG",
          stock: 50,
          reorder: 15,
        },
        {
          vName: "Matte Gaming",
          colour: "Matte",
          grade: "AAA+",
          stock: 18,
          reorder: 12,
        },
      ],
    },
    {
      name: "UV Curved Tempered Glass",
      brand: "Generic",
      model: "Galaxy S24",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 65,
      retail: 350,
      wholesale: 130,
      bulk: 105,
      variants: [
        {
          vName: "UV Kit Clear",
          colour: "Transparent",
          grade: "OG",
          stock: 24,
          reorder: 10,
        },
        {
          vName: "Glass Only",
          colour: "Transparent",
          grade: "Standard",
          stock: 8,
          reorder: 10,
        },
      ],
    },
    {
      name: "6D Ceramic Unbreakable Film",
      brand: "Generic",
      model: "Galaxy A55",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 30,
      retail: 150,
      wholesale: 58,
      bulk: 45,
      variants: [
        {
          vName: "Ceramic Clear",
          colour: "Transparent",
          grade: "Standard",
          stock: 45,
          reorder: 15,
        },
        {
          vName: "Ceramic Matte",
          colour: "Matte",
          grade: "Premium",
          stock: 0,
          reorder: 10,
        },
      ],
    },
    {
      name: "Full Glue 11D Glass",
      brand: "Generic",
      model: "OnePlus 12R",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 32,
      retail: 160,
      wholesale: 62,
      bulk: 50,
      variants: [
        {
          vName: "Clear Border",
          colour: "Black",
          grade: "AAA+",
          stock: 34,
          reorder: 12,
        },
        {
          vName: "Matte",
          colour: "Matte",
          grade: "Premium",
          stock: 14,
          reorder: 10,
        },
      ],
    },
    {
      name: "SuperD Tempered Glass",
      brand: "Generic",
      model: "Redmi Note 13",
      category: "Tempered Glass",
      componentType: "Screen Guard",
      hsn: "70071900",
      gst: 18,
      cost: 18,
      retail: 100,
      wholesale: 36,
      bulk: 28,
      variants: [
        {
          vName: "Clear",
          colour: "Transparent",
          grade: "Standard",
          stock: 110,
          reorder: 25,
        },
        {
          vName: "Edge Black",
          colour: "Black",
          grade: "OG",
          stock: 42,
          reorder: 20,
        },
      ],
    },
    {
      name: "Liquid Silicone MagSafe Case",
      brand: "Apple",
      model: "iPhone 15",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 110,
      retail: 399,
      wholesale: 180,
      bulk: 150,
      variants: [
        {
          vName: "MagSafe Silicone",
          colour: "Midnight Black",
          grade: "OG",
          stock: 28,
          reorder: 8,
        },
        {
          vName: "MagSafe Silicone",
          colour: "Storm Blue",
          grade: "OG",
          stock: 19,
          reorder: 8,
        },
      ],
    },
    {
      name: "Ultra Hybrid Clear MagSafe Cover",
      brand: "Spigen",
      model: "iPhone 15",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 240,
      retail: 799,
      wholesale: 380,
      bulk: 320,
      variants: [
        {
          vName: "Crystal Clear",
          colour: "Clear",
          grade: "Original",
          stock: 16,
          reorder: 6,
        },
        {
          vName: "Frost Black",
          colour: "Black",
          grade: "Original",
          stock: 9,
          reorder: 6,
        },
      ],
    },
    {
      name: "Armor Shockproof Ring Case",
      brand: "Spigen",
      model: "iPhone 14",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 95,
      retail: 299,
      wholesale: 150,
      bulk: 125,
      variants: [
        {
          vName: "Rugged",
          colour: "Matte Black",
          grade: "AAA+",
          stock: 30,
          reorder: 10,
        },
        {
          vName: "Rugged",
          colour: "Navy Blue",
          grade: "AAA+",
          stock: 7,
          reorder: 10,
        },
      ],
    },
    {
      name: "Camera Guard Electroplated Cover",
      brand: "Generic",
      model: "iPhone 13",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 65,
      retail: 249,
      wholesale: 110,
      bulk: 90,
      variants: [
        {
          vName: "Gold Rim",
          colour: "Emerald Green",
          grade: "Premium",
          stock: 25,
          reorder: 8,
        },
        {
          vName: "Gold Rim",
          colour: "Wine Red",
          grade: "Premium",
          stock: 12,
          reorder: 8,
        },
      ],
    },
    {
      name: "Sandstone Grip Back Case",
      brand: "OnePlus",
      model: "OnePlus 12R",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 85,
      retail: 299,
      wholesale: 140,
      bulk: 115,
      variants: [
        {
          vName: "Sandstone",
          colour: "Black",
          grade: "OG",
          stock: 22,
          reorder: 8,
        },
        {
          vName: "Carbon Fiber",
          colour: "Charcoal",
          grade: "AAA+",
          stock: 11,
          reorder: 8,
        },
      ],
    },
    {
      name: "Transparent Anti-Yellow TPU Case",
      brand: "Samsung",
      model: "Galaxy S24",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 55,
      retail: 199,
      wholesale: 95,
      bulk: 78,
      variants: [
        {
          vName: "Air Cushion",
          colour: "Transparent",
          grade: "Premium",
          stock: 35,
          reorder: 10,
        },
        {
          vName: "Smoked",
          colour: "Smoke Grey",
          grade: "Premium",
          stock: 16,
          reorder: 10,
        },
      ],
    },
    {
      name: "Leather Flip Wallet Cover",
      brand: "Generic",
      model: "Galaxy A55",
      category: "Back Cover",
      componentType: "Flip Case",
      hsn: "39269099",
      gst: 18,
      cost: 90,
      retail: 349,
      wholesale: 155,
      bulk: 130,
      variants: [
        {
          vName: "PU Leather",
          colour: "Tan Brown",
          grade: "Standard",
          stock: 14,
          reorder: 6,
        },
        {
          vName: "PU Leather",
          colour: "Classic Black",
          grade: "Standard",
          stock: 5,
          reorder: 6,
        },
      ],
    },
    {
      name: "Slide Camera Shield Case",
      brand: "Generic",
      model: "Redmi Note 13",
      category: "Back Cover",
      componentType: "Protective Case",
      hsn: "39269099",
      gst: 18,
      cost: 60,
      retail: 220,
      wholesale: 98,
      bulk: 82,
      variants: [
        {
          vName: "Matte Shield",
          colour: "Olive Green",
          grade: "AAA+",
          stock: 32,
          reorder: 10,
        },
        {
          vName: "Matte Shield",
          colour: "Black",
          grade: "AAA+",
          stock: 28,
          reorder: 10,
        },
      ],
    },
    {
      name: "USB-C to USB-C 60W Braided Cable",
      brand: "Anker",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Data Cable",
      hsn: "85444299",
      gst: 18,
      cost: 210,
      retail: 599,
      wholesale: 320,
      bulk: 280,
      variants: [
        {
          vName: "1m Nylon",
          colour: "Black",
          grade: "Original",
          stock: 25,
          reorder: 8,
        },
        {
          vName: "2m Nylon",
          colour: "Silver",
          grade: "Original",
          stock: 14,
          reorder: 6,
        },
      ],
    },
    {
      name: "Type-C to Lightning 20W PD Cable",
      brand: "Apple",
      model: "iPhone 14",
      category: "Charging Cable",
      componentType: "Data Cable",
      hsn: "85444299",
      gst: 18,
      cost: 145,
      retail: 499,
      wholesale: 240,
      bulk: 205,
      variants: [
        {
          vName: "1m PD",
          colour: "White",
          grade: "OG",
          stock: 38,
          reorder: 12,
        },
        { vName: "2m PD", colour: "White", grade: "OG", stock: 12, reorder: 8 },
      ],
    },
    {
      name: "SuperVOOC 80W Type-C Red Cable",
      brand: "OnePlus",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Data Cable",
      hsn: "85444299",
      gst: 18,
      cost: 120,
      retail: 399,
      wholesale: 195,
      bulk: 165,
      variants: [
        {
          vName: "1m 8A",
          colour: "Red/White",
          grade: "OG",
          stock: 45,
          reorder: 15,
        },
        {
          vName: "1.5m 8A",
          colour: "Red/White",
          grade: "OG",
          stock: 6,
          reorder: 10,
        },
      ],
    },
    {
      name: "Devo 3A Unbreakable Type-C Cable",
      brand: "boAt",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Data Cable",
      hsn: "85444299",
      gst: 18,
      cost: 75,
      retail: 249,
      wholesale: 125,
      bulk: 105,
      variants: [
        {
          vName: "1.5m Rugged",
          colour: "Black",
          grade: "Original",
          stock: 55,
          reorder: 15,
        },
        {
          vName: "1.5m Rugged",
          colour: "Blue",
          grade: "Original",
          stock: 20,
          reorder: 10,
        },
      ],
    },
    {
      name: "Konnect L Micro-USB Fast Cable",
      brand: "Portronics",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Data Cable",
      hsn: "85444299",
      gst: 18,
      cost: 55,
      retail: 179,
      wholesale: 90,
      bulk: 75,
      variants: [
        {
          vName: "1m 2.4A",
          colour: "Black",
          grade: "Original",
          stock: 42,
          reorder: 12,
        },
        {
          vName: "1m 2.4A",
          colour: "White",
          grade: "Original",
          stock: 18,
          reorder: 10,
        },
      ],
    },
    {
      name: "3-in-1 Multi Charging Cable",
      brand: "Ambrane",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Data Cable",
      hsn: "85444299",
      gst: 18,
      cost: 95,
      retail: 299,
      wholesale: 150,
      bulk: 128,
      variants: [
        {
          vName: "1.2m Braided",
          colour: "Black",
          grade: "Original",
          stock: 30,
          reorder: 10,
        },
        {
          vName: "1.2m Braided",
          colour: "Grey",
          grade: "Original",
          stock: 10,
          reorder: 10,
        },
      ],
    },
    {
      name: "20W USB-C PD Fast Adapter",
      brand: "Apple",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 280,
      retail: 899,
      wholesale: 440,
      bulk: 390,
      variants: [
        {
          vName: "Indian Pin",
          colour: "White",
          grade: "OG",
          stock: 26,
          reorder: 10,
        },
        {
          vName: "Adapter + Cable Box",
          colour: "White",
          grade: "OG",
          stock: 9,
          reorder: 8,
        },
      ],
    },
    {
      name: "25W Super Fast PPS Charger",
      brand: "Samsung",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 260,
      retail: 849,
      wholesale: 410,
      bulk: 360,
      variants: [
        {
          vName: "25W Type-C",
          colour: "Black",
          grade: "OG",
          stock: 22,
          reorder: 8,
        },
        {
          vName: "25W Type-C",
          colour: "White",
          grade: "OG",
          stock: 15,
          reorder: 8,
        },
      ],
    },
    {
      name: "45W Dual-Port GaN Charger",
      brand: "Anker",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 720,
      retail: 1899,
      wholesale: 1120,
      bulk: 980,
      variants: [
        {
          vName: "Nano II 45W",
          colour: "Black",
          grade: "Original",
          stock: 8,
          reorder: 4,
        },
        {
          vName: "Nano II 45W",
          colour: "White",
          grade: "Original",
          stock: 3,
          reorder: 4,
        },
      ],
    },
    {
      name: "80W SuperVOOC Wall Charger",
      brand: "OnePlus",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 480,
      retail: 1499,
      wholesale: 780,
      bulk: 690,
      variants: [
        {
          vName: "With Red Cable",
          colour: "White",
          grade: "OG",
          stock: 15,
          reorder: 5,
        },
        {
          vName: "Adapter Only",
          colour: "White",
          grade: "OG",
          stock: 10,
          reorder: 5,
        },
      ],
    },
    {
      name: "33W SonicCharge Turbo Adapter",
      brand: "Xiaomi",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 240,
      retail: 799,
      wholesale: 390,
      bulk: 340,
      variants: [
        {
          vName: "33W USB-A",
          colour: "White",
          grade: "OG",
          stock: 28,
          reorder: 10,
        },
        {
          vName: "33W + Type-C",
          colour: "White",
          grade: "OG",
          stock: 16,
          reorder: 8,
        },
      ],
    },
    {
      name: "Adapto 20 Dual USB 12W Charger",
      brand: "Portronics",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 165,
      retail: 449,
      wholesale: 250,
      bulk: 215,
      variants: [
        {
          vName: "Dual 2.4A",
          colour: "White",
          grade: "Original",
          stock: 35,
          reorder: 10,
        },
        {
          vName: "Dual 2.4A",
          colour: "Black",
          grade: "Original",
          stock: 18,
          reorder: 10,
        },
      ],
    },
    {
      name: "Airdopes 141 ANC TWS Earbuds",
      brand: "boAt",
      model: "Universal",
      category: "TWS Earbuds",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 680,
      retail: 1399,
      wholesale: 890,
      bulk: 810,
      variants: [
        {
          vName: "42H Playback",
          colour: "Active Black",
          grade: "Original",
          stock: 18,
          reorder: 5,
        },
        {
          vName: "42H Playback",
          colour: "Cyan Cider",
          grade: "Original",
          stock: 7,
          reorder: 5,
        },
      ],
    },
    {
      name: "Airdopes 131 Pro TWS",
      brand: "boAt",
      model: "Universal",
      category: "TWS Earbuds",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 540,
      retail: 1099,
      wholesale: 710,
      bulk: 640,
      variants: [
        {
          vName: "Quad Mic ENx",
          colour: "Jet Black",
          grade: "Original",
          stock: 24,
          reorder: 6,
        },
        {
          vName: "Quad Mic ENx",
          colour: "Pearl White",
          grade: "Original",
          stock: 11,
          reorder: 6,
        },
      ],
    },
    {
      name: "Nord Buds 2r True Wireless",
      brand: "OnePlus",
      model: "Universal",
      category: "TWS Earbuds",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 1150,
      retail: 2199,
      wholesale: 1450,
      bulk: 1340,
      variants: [
        {
          vName: "12.4mm Driver",
          colour: "Deep Grey",
          grade: "Original",
          stock: 10,
          reorder: 4,
        },
        {
          vName: "12.4mm Driver",
          colour: "Triple Blue",
          grade: "Original",
          stock: 4,
          reorder: 4,
        },
      ],
    },
    {
      name: "Redmi Buds 5 ANC TWS",
      brand: "Xiaomi",
      model: "Universal",
      category: "TWS Earbuds",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 1350,
      retail: 2499,
      wholesale: 1690,
      bulk: 1550,
      variants: [
        {
          vName: "46dB ANC",
          colour: "Fusion Black",
          grade: "Original",
          stock: 8,
          reorder: 3,
        },
        {
          vName: "46dB ANC",
          colour: "White",
          grade: "Original",
          stock: 6,
          reorder: 3,
        },
      ],
    },
    {
      name: "Harmonics Twins S5 TWS",
      brand: "Portronics",
      model: "Universal",
      category: "TWS Earbuds",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 490,
      retail: 999,
      wholesale: 650,
      bulk: 590,
      variants: [
        {
          vName: "Gaming Mode",
          colour: "Black",
          grade: "Original",
          stock: 15,
          reorder: 5,
        },
        {
          vName: "Gaming Mode",
          colour: "Blue",
          grade: "Original",
          stock: 8,
          reorder: 5,
        },
      ],
    },
    {
      name: "Rockerz 255 Pro+ Neckband",
      brand: "boAt",
      model: "Universal",
      category: "Neckband",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 580,
      retail: 1199,
      wholesale: 760,
      bulk: 690,
      variants: [
        {
          vName: "60H ASAP Charge",
          colour: "Active Black",
          grade: "Original",
          stock: 22,
          reorder: 6,
        },
        {
          vName: "60H ASAP Charge",
          colour: "Teal Green",
          grade: "Original",
          stock: 9,
          reorder: 6,
        },
      ],
    },
    {
      name: "Bullets Wireless Z2 Neckband",
      brand: "OnePlus",
      model: "Universal",
      category: "Neckband",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 980,
      retail: 1799,
      wholesale: 1220,
      bulk: 1130,
      variants: [
        {
          vName: "30H Fast Charge",
          colour: "Magico Black",
          grade: "Original",
          stock: 14,
          reorder: 5,
        },
        {
          vName: "30H Fast Charge",
          colour: "Beam Blue",
          grade: "Original",
          stock: 5,
          reorder: 5,
        },
      ],
    },
    {
      name: "Harmonics Z7 Magnetic Neckband",
      brand: "Portronics",
      model: "Universal",
      category: "Neckband",
      componentType: "Audio",
      hsn: "85183000",
      gst: 18,
      cost: 390,
      retail: 899,
      wholesale: 540,
      bulk: 480,
      variants: [
        {
          vName: "40H Playtime",
          colour: "Black",
          grade: "Original",
          stock: 19,
          reorder: 6,
        },
        {
          vName: "40H Playtime",
          colour: "Red",
          grade: "Original",
          stock: 0,
          reorder: 5,
        },
      ],
    },
    {
      name: "Stylo 10K 10000mAh Power Bank",
      brand: "Ambrane",
      model: "Universal",
      category: "Power Bank",
      componentType: "Power Backup",
      hsn: "85076000",
      gst: 18,
      cost: 520,
      retail: 999,
      wholesale: 690,
      bulk: 620,
      variants: [
        {
          vName: "20W PD",
          colour: "Black",
          grade: "Original",
          stock: 18,
          reorder: 5,
        },
        {
          vName: "20W PD",
          colour: "Green",
          grade: "Original",
          stock: 7,
          reorder: 5,
        },
      ],
    },
    {
      name: "Stylo 20K 20000mAh Power Bank",
      brand: "Ambrane",
      model: "Universal",
      category: "Power Bank",
      componentType: "Power Backup",
      hsn: "85076000",
      gst: 18,
      cost: 880,
      retail: 1699,
      wholesale: 1140,
      bulk: 1040,
      variants: [
        {
          vName: "20W Triple Output",
          colour: "Black",
          grade: "Original",
          stock: 12,
          reorder: 4,
        },
        {
          vName: "20W Triple Output",
          colour: "Blue",
          grade: "Original",
          stock: 4,
          reorder: 4,
        },
      ],
    },
    {
      name: "Mi Power Bank 3i 20000mAh",
      brand: "Xiaomi",
      model: "Universal",
      category: "Power Bank",
      componentType: "Power Backup",
      hsn: "85076000",
      gst: 18,
      cost: 1120,
      retail: 2149,
      wholesale: 1420,
      bulk: 1320,
      variants: [
        {
          vName: "18W Fast",
          colour: "Sandstone Black",
          grade: "Original",
          stock: 10,
          reorder: 4,
        },
        {
          vName: "18W Fast",
          colour: "Midnight Blue",
          grade: "Original",
          stock: 3,
          reorder: 4,
        },
      ],
    },
    {
      name: "Luxcell MagSafe 10K Wireless PB",
      brand: "Portronics",
      model: "Universal",
      category: "Power Bank",
      componentType: "Power Backup",
      hsn: "85076000",
      gst: 18,
      cost: 790,
      retail: 1599,
      wholesale: 1050,
      bulk: 960,
      variants: [
        {
          vName: "15W Magnetic",
          colour: "White",
          grade: "Original",
          stock: 9,
          reorder: 3,
        },
        {
          vName: "15W Magnetic",
          colour: "Black",
          grade: "Original",
          stock: 6,
          reorder: 3,
        },
      ],
    },
    {
      name: "Car Power Pro 36W Dual Car Charger",
      brand: "Portronics",
      model: "Universal",
      category: "Car Charger",
      componentType: "Car Accessory",
      hsn: "85044090",
      gst: 18,
      cost: 210,
      retail: 549,
      wholesale: 320,
      bulk: 280,
      variants: [
        {
          vName: "PD + QC3.0",
          colour: "Metal Grey",
          grade: "Original",
          stock: 18,
          reorder: 6,
        },
        {
          vName: "PD + QC3.0",
          colour: "Black",
          grade: "Original",
          stock: 10,
          reorder: 6,
        },
      ],
    },
    {
      name: "Dual USB Car Charger 24W",
      brand: "Anker",
      model: "Universal",
      category: "Car Charger",
      componentType: "Car Accessory",
      hsn: "85044090",
      gst: 18,
      cost: 340,
      retail: 899,
      wholesale: 490,
      bulk: 430,
      variants: [
        {
          vName: "PowerDrive 2",
          colour: "Black",
          grade: "Original",
          stock: 12,
          reorder: 5,
        },
        {
          vName: "PowerDrive 2",
          colour: "White",
          grade: "Original",
          stock: 5,
          reorder: 5,
        },
      ],
    },
    {
      name: "Bluetooth FM Car Transmitter",
      brand: "Portronics",
      model: "Universal",
      category: "Car Charger",
      componentType: "Car Accessory",
      hsn: "85176290",
      gst: 18,
      cost: 320,
      retail: 799,
      wholesale: 460,
      bulk: 410,
      variants: [
        {
          vName: "Auto 12",
          colour: "Black",
          grade: "Original",
          stock: 9,
          reorder: 4,
        },
        {
          vName: "Auto 12",
          colour: "Silver",
          grade: "Original",
          stock: 4,
          reorder: 4,
        },
      ],
    },
    {
      name: "Dashboard Vacuum Suction Phone Mount",
      brand: "Generic",
      model: "Universal",
      category: "Mobile Holder",
      componentType: "Stand & Mount",
      hsn: "39269099",
      gst: 18,
      cost: 85,
      retail: 299,
      wholesale: 145,
      bulk: 120,
      variants: [
        {
          vName: "360 Long Arm",
          colour: "Black",
          grade: "Standard",
          stock: 26,
          reorder: 8,
        },
        {
          vName: "360 Long Arm",
          colour: "Red/Black",
          grade: "Standard",
          stock: 10,
          reorder: 8,
        },
      ],
    },
    {
      name: "Aluminum Foldable Desk Stand",
      brand: "Portronics",
      model: "Universal",
      category: "Mobile Holder",
      componentType: "Stand & Mount",
      hsn: "76169990",
      gst: 18,
      cost: 130,
      retail: 399,
      wholesale: 210,
      bulk: 180,
      variants: [
        {
          vName: "Modesk Metal",
          colour: "Space Grey",
          grade: "Original",
          stock: 20,
          reorder: 6,
        },
        {
          vName: "Modesk Metal",
          colour: "Silver",
          grade: "Original",
          stock: 11,
          reorder: 6,
        },
      ],
    },
    {
      name: "Bike Handlebar Waterproof Holder",
      brand: "Generic",
      model: "Universal",
      category: "Mobile Holder",
      componentType: "Stand & Mount",
      hsn: "39269099",
      gst: 18,
      cost: 110,
      retail: 349,
      wholesale: 175,
      bulk: 150,
      variants: [
        {
          vName: "Jaw Grip",
          colour: "Black",
          grade: "AAA+",
          stock: 22,
          reorder: 8,
        },
        {
          vName: "Metal Claw",
          colour: "Black",
          grade: "Premium",
          stock: 12,
          reorder: 6,
        },
      ],
    },
    {
      name: "Replacement Li-Ion Battery BM4X",
      brand: "Xiaomi",
      model: "Redmi Note 13",
      category: "Battery & Spares",
      componentType: "Internal Battery",
      hsn: "85076000",
      gst: 18,
      cost: 380,
      retail: 950,
      wholesale: 540,
      bulk: 480,
      variants: [
        {
          vName: "5000mAh Cell",
          colour: "Black",
          grade: "OG",
          stock: 14,
          reorder: 5,
        },
        {
          vName: "5000mAh Cell",
          colour: "Black",
          grade: "AAA+",
          stock: 6,
          reorder: 5,
        },
      ],
    },
    {
      name: "Charging Flex Sub-Board",
      brand: "Samsung",
      model: "Galaxy A55",
      category: "Battery & Spares",
      componentType: "Spare Flex",
      hsn: "85177990",
      gst: 18,
      cost: 190,
      retail: 550,
      wholesale: 290,
      bulk: 250,
      variants: [
        {
          vName: "IC Type-C Board",
          colour: "Green PCB",
          grade: "OG",
          stock: 16,
          reorder: 5,
        },
        {
          vName: "Copy Board",
          colour: "Blue PCB",
          grade: "Standard",
          stock: 10,
          reorder: 5,
        },
      ],
    },
    {
      name: "iPhone 13 Diagnostic Battery Pack",
      brand: "Apple",
      model: "iPhone 13",
      category: "Battery & Spares",
      componentType: "Internal Battery",
      hsn: "85076000",
      gst: 18,
      cost: 690,
      retail: 1650,
      wholesale: 960,
      bulk: 870,
      variants: [
        {
          vName: "3227mAh Zero Cycle",
          colour: "Black",
          grade: "OG",
          stock: 8,
          reorder: 4,
        },
        {
          vName: "High Cap 3600mAh",
          colour: "Black",
          grade: "Premium",
          stock: 4,
          reorder: 4,
        },
      ],
    },
    {
      name: "Type-C to 3.5mm DAC Audio Dongle",
      brand: "Apple",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Audio Adapter",
      hsn: "85176290",
      gst: 18,
      cost: 180,
      retail: 699,
      wholesale: 290,
      bulk: 250,
      variants: [
        {
          vName: "Hi-Res DAC",
          colour: "White",
          grade: "OG",
          stock: 24,
          reorder: 8,
        },
        {
          vName: "Braided DAC",
          colour: "Grey",
          grade: "AAA+",
          stock: 15,
          reorder: 6,
        },
      ],
    },
    {
      name: "Camera Lens Sapphire Protector Ring",
      brand: "Generic",
      model: "iPhone 15",
      category: "Tempered Glass",
      componentType: "Lens Guard",
      hsn: "70071900",
      gst: 18,
      cost: 35,
      retail: 199,
      wholesale: 75,
      bulk: 60,
      variants: [
        {
          vName: "Titanium Ring",
          colour: "Natural Titanium",
          grade: "Premium",
          stock: 36,
          reorder: 10,
        },
        {
          vName: "Black Ring",
          colour: "Black",
          grade: "Premium",
          stock: 20,
          reorder: 10,
        },
      ],
    },
    {
      name: "Magsafe Pop Grip Magnetic Ring",
      brand: "Generic",
      model: "Universal",
      category: "Mobile Holder",
      componentType: "Phone Grip",
      hsn: "39269099",
      gst: 18,
      cost: 65,
      retail: 249,
      wholesale: 115,
      bulk: 95,
      variants: [
        {
          vName: "Metal Ring",
          colour: "Matte Black",
          grade: "Premium",
          stock: 28,
          reorder: 10,
        },
        {
          vName: "Clear Acrylic",
          colour: "Transparent",
          grade: "Standard",
          stock: 16,
          reorder: 8,
        },
      ],
    },
    {
      name: "65W SuperDart GaN Adapter",
      brand: "OnePlus",
      model: "Universal",
      category: "Wall Adapter",
      componentType: "Charger",
      hsn: "85044090",
      gst: 18,
      cost: 430,
      retail: 1299,
      wholesale: 690,
      bulk: 610,
      variants: [
        {
          vName: "65W Type-C",
          colour: "White",
          grade: "OG",
          stock: 12,
          reorder: 5,
        },
        {
          vName: "65W + Cable",
          colour: "White",
          grade: "OG",
          stock: 7,
          reorder: 5,
        },
      ],
    },
    {
      name: "OTG Type-C USB 3.0 Micro Adapter",
      brand: "Portronics",
      model: "Universal",
      category: "Charging Cable",
      componentType: "OTG Adapter",
      hsn: "85366990",
      gst: 18,
      cost: 45,
      retail: 149,
      wholesale: 75,
      bulk: 62,
      variants: [
        {
          vName: "Metal Keychain",
          colour: "Grey",
          grade: "Original",
          stock: 48,
          reorder: 12,
        },
        {
          vName: "Compact Black",
          colour: "Black",
          grade: "Original",
          stock: 25,
          reorder: 10,
        },
      ],
    },
    {
      name: "MicroSD Card Reader Dual OTG",
      brand: "Generic",
      model: "Universal",
      category: "Charging Cable",
      componentType: "Card Reader",
      hsn: "84719000",
      gst: 18,
      cost: 52,
      retail: 179,
      wholesale: 88,
      bulk: 72,
      variants: [
        {
          vName: "Type-C + USB-A",
          colour: "Black",
          grade: "Standard",
          stock: 34,
          reorder: 10,
        },
        {
          vName: "Type-C + USB-A",
          colour: "Silver",
          grade: "Standard",
          stock: 12,
          reorder: 8,
        },
      ],
    },
  ];

  const createdVariants: Array<{
    id: string;
    sku: string;
    name: string;
    cost: bigint;
    retail: bigint;
    wholesale: bigint;
    bulk: bigint;
    gst: number;
    supplierId: string;
    stock: number;
  }> = [];

  let skuCounter = 1001;
  for (let pIdx = 0; pIdx < productTemplates.length; pIdx++) {
    const p = productTemplates[pIdx]!;
    const supplier = suppliers[pIdx % suppliers.length]!;
    const item = await client.item.create({
      data: {
        branchId: branch.id,
        name: p.name,
        brandId: brandMap.get(p.brand)!,
        modelId: modelMap.get(p.model)!,
        categoryId: categoryMap.get(p.category)!,
        componentType: p.componentType,
        hsnCode: p.hsn,
        gstPercent: p.gst,
        taxInclusive: false,
        unit: "PCS",
      },
    });

    for (let vIdx = 0; vIdx < p.variants.length; vIdx++) {
      const v = p.variants[vIdx]!;
      const sku = `KH-${skuCounter}`;
      const barcode = `8901000${skuCounter}`;
      skuCounter++;

      const variant = await client.itemVariant.create({
        data: {
          branchId: branch.id,
          itemId: item.id,
          supplierId: supplier.id,
          variantName: v.vName,
          colour: v.colour,
          qualityGrade: v.grade,
          sku,
          barcode,
          purchasePricePaise: BigInt(p.cost * 100),
          retailPricePaise: BigInt(p.retail * 100),
          wholesalePricePaise: BigInt(p.wholesale * 100),
          bulkPricePaise: BigInt(p.bulk * 100),
          bulkMinQty: 10,
          rackLocation: `R${(pIdx % 6) + 1}-S${vIdx + 1}`,
          reorderLevel: v.reorder,
          stockQty: v.stock,
        },
      });

      if (v.stock > 0) {
        await client.stockMovement.create({
          data: {
            branchId: branch.id,
            variantId: variant.id,
            movementType: MovementType.OPENING_STOCK,
            quantityDelta: v.stock,
            balanceAfter: v.stock,
            unitCostPaise: BigInt(p.cost * 100),
            referenceType: "SEED_OPENING",
            referenceId: variant.id,
            reason: "Initial shop opening stock",
            performedByUserId: ownerUser.id,
          },
        });
      }

      createdVariants.push({
        id: variant.id,
        sku,
        name: `${p.name} - ${v.vName} (${v.colour})`,
        cost: BigInt(p.cost * 100),
        retail: BigInt(p.retail * 100),
        wholesale: BigInt(p.wholesale * 100),
        bulk: BigInt(p.bulk * 100),
        gst: p.gst,
        supplierId: supplier.id,
        stock: v.stock,
      });
    }
  }

  // 8. Walk-In Customer + 10 Named Customers
  const walkIn = await client.customer.upsert({
    where: { branchId_phone: { branchId: branch.id, phone: "0000000000" } },
    update: {},
    create: {
      branchId: branch.id,
      name: "Walk-in Cash Customer",
      phone: "0000000000",
      pricingTier: PricingTier.RETAIL,
      isWalkIn: true,
      notifyOptIn: false,
    },
  });

  const customerDefs = [
    {
      name: "Suresh Telecom & Repairs",
      phone: "9839100001",
      tier: PricingTier.WHOLESALE,
      limit: 50000_00n,
      opening: 2500_00n,
      gstin: "09AAACS1001A1Z1",
    },
    {
      name: "Ankit Mobile Point",
      phone: "9839100002",
      tier: PricingTier.WHOLESALE,
      limit: 35000_00n,
      opening: 0n,
      gstin: null,
    },
    {
      name: "Mahalaxmi Communication",
      phone: "9839100003",
      tier: PricingTier.BULK,
      limit: 100000_00n,
      opening: 4000_00n,
      gstin: "09AAACM1003B1Z2",
    },
    {
      name: "Rohan Gadgets Hub",
      phone: "9839100004",
      tier: PricingTier.WHOLESALE,
      limit: 25000_00n,
      opening: 0n,
      gstin: null,
    },
    {
      name: "Pooja Mobile Care",
      phone: "9839100005",
      tier: PricingTier.RETAIL,
      limit: 10000_00n,
      opening: 0n,
      gstin: null,
    },
    {
      name: "Kishan Telecom Plaza",
      phone: "9839100006",
      tier: PricingTier.WHOLESALE,
      limit: 40000_00n,
      opening: 1200_00n,
      gstin: null,
    },
    {
      name: "Neha Accessories Corner",
      phone: "9839100007",
      tier: PricingTier.WHOLESALE,
      limit: 30000_00n,
      opening: 0n,
      gstin: null,
    },
    {
      name: "Deepak Cellular Zone",
      phone: "9839100008",
      tier: PricingTier.BULK,
      limit: 75000_00n,
      opening: 0n,
      gstin: "09AAACD1008C1Z3",
    },
    {
      name: "Alok Retail Buyer",
      phone: "9839100009",
      tier: PricingTier.RETAIL,
      limit: 5000_00n,
      opening: 0n,
      gstin: null,
    },
    {
      name: "Vikas Smart Shop",
      phone: "9839100010",
      tier: PricingTier.WHOLESALE,
      limit: 45000_00n,
      opening: 0n,
      gstin: null,
    },
  ];

  const customers: Array<{
    id: string;
    name: string;
    phone: string;
    tier: PricingTier;
    balance: bigint;
  }> = [];
  for (const c of customerDefs) {
    const cust = await client.customer.create({
      data: {
        branchId: branch.id,
        name: c.name,
        phone: c.phone,
        whatsappPhone: c.phone,
        pricingTier: c.tier,
        creditLimitPaise: c.limit,
        openingBalancePaise: c.opening,
        currentBalancePaise: c.opening,
        gstin: c.gstin,
        address: "Lucknow, UP",
      },
    });
    if (c.opening > 0n) {
      await client.ledgerEntry.create({
        data: {
          branchId: branch.id,
          customerId: cust.id,
          entryType: LedgerEntryType.OPENING_BALANCE,
          debitPaise: c.opening,
          creditPaise: 0n,
          balanceAfterPaise: c.opening,
          referenceType: "OPENING_BALANCE",
          referenceId: cust.id,
          description: "Carried-forward opening Udhaar balance",
          idempotencyKey: `seed-ob-${cust.id}`,
        },
      });
    }
    customers.push({
      id: cust.id,
      name: cust.name,
      phone: cust.phone,
      tier: cust.pricingTier,
      balance: c.opening,
    });
  }

  // Link Customer Portal User to Suresh Telecom
  await client.user.upsert({
    where: { email: "suresh.telecom@khusishop.local" },
    update: {},
    create: {
      branchId: branch.id,
      roleId: rolesMap.get("CUSTOMER")!,
      customerId: customers[0]!.id,
      name: "Suresh Telecom (Portal)",
      email: "suresh.telecom@khusishop.local",
      phone: customers[0]!.phone,
      passwordHash: custPass,
    },
  });

  // 9. Sample Purchase Entry (transactionally adds stock + PURCHASE_IN)
  const purVariant1 = createdVariants[0]!;
  const purVariant2 = createdVariants[16]!;
  const purQty1 = 20;
  const purQty2 = 10;
  const purSub =
    purVariant1.cost * BigInt(purQty1) + purVariant2.cost * BigInt(purQty2);
  const purGst = (purSub * 18n) / 100n;
  const purchase = await client.purchase.create({
    data: {
      branchId: branch.id,
      supplierId: suppliers[0]!.id,
      supplierInvNo: "GMH/26-27/8841",
      purchaseDate: new Date(Date.now() - 10 * 86_400_000),
      subtotalPaise: purSub,
      gstPaise: purGst,
      grandTotalPaise: purSub + purGst,
      notes: "Restock fast-moving tempered glass & USB-C cables",
      createdByUserId: ownerUser.id,
      items: {
        create: [
          {
            variantId: purVariant1.id,
            quantity: purQty1,
            unitCostPaise: purVariant1.cost,
            gstPercent: 18,
            gstPaise: (purVariant1.cost * BigInt(purQty1) * 18n) / 100n,
            lineTotalPaise:
              purVariant1.cost * BigInt(purQty1) +
              (purVariant1.cost * BigInt(purQty1) * 18n) / 100n,
          },
          {
            variantId: purVariant2.id,
            quantity: purQty2,
            unitCostPaise: purVariant2.cost,
            gstPercent: 18,
            gstPaise: (purVariant2.cost * BigInt(purQty2) * 18n) / 100n,
            lineTotalPaise:
              purVariant2.cost * BigInt(purQty2) +
              (purVariant2.cost * BigInt(purQty2) * 18n) / 100n,
          },
        ],
      },
    },
  });

  for (const [v, qty] of [
    [purVariant1, purQty1],
    [purVariant2, purQty2],
  ] as const) {
    const updated = await client.itemVariant.update({
      where: { id: v.id },
      data: { stockQty: { increment: qty } },
    });
    await client.stockMovement.create({
      data: {
        branchId: branch.id,
        variantId: v.id,
        movementType: MovementType.PURCHASE_IN,
        quantityDelta: qty,
        balanceAfter: updated.stockQty,
        unitCostPaise: v.cost,
        referenceType: "PURCHASE",
        referenceId: purchase.id,
        reason: `Purchase ${purchase.supplierInvNo}`,
        performedByUserId: ownerUser.id,
      },
    });
  }

  const supAfterPur = await client.supplier.update({
    where: { id: suppliers[0]!.id },
    data: { currentBalancePaise: { increment: purchase.grandTotalPaise } },
  });
  await client.supplierLedgerEntry.create({
    data: {
      branchId: branch.id,
      supplierId: suppliers[0]!.id,
      entryType: SupplierLedgerEntryType.PURCHASE,
      creditPaise: purchase.grandTotalPaise,
      debitPaise: 0n,
      balanceAfterPaise: supAfterPur.currentBalancePaise,
      referenceType: "PURCHASE",
      referenceId: purchase.id,
      description: `Purchase Invoice ${purchase.supplierInvNo}`,
      idempotencyKey: `pur-sle-${purchase.id}`,
      createdByUserId: ownerUser.id,
    },
  });

  // 10. Sample Sales (Full paid retail, Partial wholesale Udhaar, Overdue wholesale)
  const fy = getIndianFinancialYear();
  let seq = 0;

  async function createSampleSale(opts: {
    customer: { id: string; tier: PricingTier };
    isWalkIn?: boolean;
    variant: (typeof createdVariants)[number];
    qty: number;
    paidPaise: bigint;
    daysAgo: number;
    dueDaysOffset: number;
    paymentMode: PaymentMode;
  }) {
    seq += 1;
    const invNo = formatInvoiceNumber("INV", fy, seq);
    const unitPrice =
      opts.customer.tier === PricingTier.BULK
        ? opts.variant.bulk
        : opts.customer.tier === PricingTier.WHOLESALE
          ? opts.variant.wholesale
          : opts.variant.retail;

    const gst = computeLineGst({
      unitPricePaise: unitPrice,
      quantity: opts.qty,
      gstPercent: opts.variant.gst,
      taxInclusive: false,
      isInterState: false,
    });

    const createdAt = new Date(Date.now() - opts.daysAgo * 86_400_000);
    const dueDate = new Date(
      createdAt.getTime() + opts.dueDaysOffset * 86_400_000
    );
    const duePaise = gst.lineTotalPaise - opts.paidPaise;
    const status =
      duePaise === 0n
        ? SaleStatus.COMPLETED
        : opts.paidPaise > 0n
          ? SaleStatus.PARTIAL
          : SaleStatus.UNPAID;

    const sale = await client.sale.create({
      data: {
        branchId: branch.id,
        customerId: opts.customer.id,
        invoiceNumber: invNo,
        financialYear: fy,
        idempotencyKey: `seed-sale-${seq}`,
        pricingTier: opts.customer.tier,
        subtotalPaise: gst.grossPaise,
        discountPaise: gst.discountPaise,
        taxablePaise: gst.taxablePaise,
        cgstPaise: gst.cgstPaise,
        sgstPaise: gst.sgstPaise,
        igstPaise: 0n,
        grandTotalPaise: gst.lineTotalPaise,
        paidPaise: opts.paidPaise,
        duePaise,
        dueDate: duePaise > 0n ? dueDate : null,
        status,
        lateFeePolicyMsg:
          "Late fee: 0.05% per day (simple) after 7-day grace period, capped at 10.0% / ₹5,000.00.",
        createdByUserId: staffUser.id,
        createdAt,
        items: {
          create: [
            {
              variantId: opts.variant.id,
              itemNameSnapshot: opts.variant.name,
              skuSnapshot: opts.variant.sku,
              hsnSnapshot: "85177990",
              quantity: opts.qty,
              unitPricePaise: unitPrice,
              unitCostPaise: opts.variant.cost,
              taxablePaise: gst.taxablePaise,
              gstPercent: opts.variant.gst,
              cgstPaise: gst.cgstPaise,
              sgstPaise: gst.sgstPaise,
              igstPaise: 0n,
              lineTotalPaise: gst.lineTotalPaise,
            },
          ],
        },
      },
      include: { items: true },
    });

    const updatedVar = await client.itemVariant.update({
      where: { id: opts.variant.id },
      data: { stockQty: { decrement: opts.qty } },
    });
    await client.stockMovement.create({
      data: {
        branchId: branch.id,
        variantId: opts.variant.id,
        movementType: MovementType.SALE_OUT,
        quantityDelta: -opts.qty,
        balanceAfter: updatedVar.stockQty,
        unitCostPaise: opts.variant.cost,
        referenceType: "SALE",
        referenceId: sale.id,
        reason: `Invoice ${invNo}`,
        performedByUserId: staffUser.id,
        createdAt,
      },
    });

    if (!opts.isWalkIn) {
      const cust = await client.customer.update({
        where: { id: opts.customer.id },
        data: { currentBalancePaise: { increment: gst.lineTotalPaise } },
      });
      await client.ledgerEntry.create({
        data: {
          branchId: branch.id,
          customerId: opts.customer.id,
          entryType: LedgerEntryType.SALE_INVOICE,
          debitPaise: gst.lineTotalPaise,
          creditPaise: 0n,
          balanceAfterPaise: cust.currentBalancePaise,
          referenceType: "SALE",
          referenceId: sale.id,
          description: `Invoice ${invNo}`,
          idempotencyKey: `seed-le-sale-${sale.id}`,
          createdAt,
        },
      });
    }

    if (opts.paidPaise > 0n) {
      const payment = await client.payment.create({
        data: {
          branchId: branch.id,
          customerId: opts.customer.id,
          saleId: sale.id,
          amountPaise: opts.paidPaise,
          paymentMode: opts.paymentMode,
          status: PaymentStatus.VERIFIED,
          idempotencyKey: `seed-pay-${sale.id}`,
          submittedByUserId: staffUser.id,
          verifiedByUserId: ownerUser.id,
          verifiedAt: createdAt,
          createdAt,
        },
      });
      if (!opts.isWalkIn) {
        const custAfterPay = await client.customer.update({
          where: { id: opts.customer.id },
          data: { currentBalancePaise: { decrement: opts.paidPaise } },
        });
        await client.ledgerEntry.create({
          data: {
            branchId: branch.id,
            customerId: opts.customer.id,
            entryType: LedgerEntryType.PAYMENT_RECEIVED,
            debitPaise: 0n,
            creditPaise: opts.paidPaise,
            balanceAfterPaise: custAfterPay.currentBalancePaise,
            referenceType: "PAYMENT",
            referenceId: payment.id,
            description: `Payment (${opts.paymentMode}) against ${invNo}`,
            idempotencyKey: `seed-le-pay-${payment.id}`,
            createdAt,
          },
        });
      }
    }

    return sale;
  }

  // Sale 1: Walk-in retail cash sale
  await createSampleSale({
    customer: { id: walkIn.id, tier: PricingTier.RETAIL },
    isWalkIn: true,
    variant: createdVariants[8]!, // MagSafe case
    qty: 2,
    paidPaise: 941_64n,
    daysAgo: 2,
    dueDaysOffset: 0,
    paymentMode: PaymentMode.CASH,
  });

  // Sale 2: Suresh Telecom partial payment (overdue 20 days -> eligible for late fee demo!)
  const sureshSale = await createSampleSale({
    customer: { id: customers[0]!.id, tier: PricingTier.WHOLESALE },
    variant: createdVariants[0]!, // 11D glass
    qty: 10,
    paidPaise: 200_00n,
    daysAgo: 25,
    dueDaysOffset: 5, // due 20 days ago
    paymentMode: PaymentMode.UPI,
  });

  // Sale 3: Mahalaxmi Communication bulk unpaid (due in 5 days)
  await createSampleSale({
    customer: { id: customers[2]!.id, tier: PricingTier.BULK },
    variant: createdVariants[18]!, // OnePlus cable
    qty: 12,
    paidPaise: 0n,
    daysAgo: 5,
    dueDaysOffset: 10,
    paymentMode: PaymentMode.CASH,
  });

  // Sale 4: Ankit Mobile Point partial payment
  await createSampleSale({
    customer: { id: customers[1]!.id, tier: PricingTier.WHOLESALE },
    variant: createdVariants[22]!, // Apple 20W adapter
    qty: 5,
    paidPaise: 1500_00n,
    daysAgo: 12,
    dueDaysOffset: 4,
    paymentMode: PaymentMode.BANK_TRANSFER,
  });

  await client.invoiceSequence.upsert({
    where: {
      branchId_financialYear: { branchId: branch.id, financialYear: fy },
    },
    update: { lastSeq: seq },
    create: { branchId: branch.id, financialYear: fy, lastSeq: seq },
  });

  // 11. Sample Pending UPI Verification from Suresh Telecom
  await client.payment.create({
    data: {
      branchId: branch.id,
      customerId: customers[0]!.id,
      saleId: sureshSale.id,
      amountPaise: 250_00n,
      paymentMode: PaymentMode.UPI,
      utrReference: "UTR434982719201",
      status: PaymentStatus.PENDING_VERIFICATION,
      notes: "Paid via PhonePe, awaiting bank check",
      idempotencyKey: "seed-pending-utr-1",
      submittedByUserId: ownerUser.id,
    },
  });

  // 12. Sample Sales Return (1 unit returned & restocked as credit note)
  const retSaleItem = sureshSale.items[0]!;
  const returnQty = 1;
  const returnUnitGross =
    retSaleItem.lineTotalPaise / BigInt(retSaleItem.quantity);
  const retRecord = await client.return.create({
    data: {
      branchId: branch.id,
      returnType: ReturnType.SALES_RETURN,
      saleId: sureshSale.id,
      customerId: customers[0]!.id,
      settlement: ReturnSettlement.CREDIT_NOTE,
      totalPaise: returnUnitGross,
      notes: "1 pc outer box slightly dented, swapped back",
      createdByUserId: ownerUser.id,
      items: {
        create: [
          {
            variantId: retSaleItem.variantId,
            saleItemId: retSaleItem.id,
            quantity: returnQty,
            unitPricePaise: returnUnitGross,
            lineTotalPaise: returnUnitGross,
            disposition: ReturnDisposition.RESTOCK,
          },
        ],
      },
    },
  });

  const restockedVar = await client.itemVariant.update({
    where: { id: retSaleItem.variantId },
    data: { stockQty: { increment: returnQty } },
  });
  await client.stockMovement.create({
    data: {
      branchId: branch.id,
      variantId: retSaleItem.variantId,
      movementType: MovementType.SALE_RETURN_IN,
      quantityDelta: returnQty,
      balanceAfter: restockedVar.stockQty,
      unitCostPaise: retSaleItem.unitCostPaise,
      referenceType: "RETURN",
      referenceId: returnRecordId(retRecord.id),
      reason: `Sales Return against ${sureshSale.invoiceNumber}`,
      performedByUserId: ownerUser.id,
    },
  });

  const custAfterRet = await client.customer.update({
    where: { id: customers[0]!.id },
    data: { currentBalancePaise: { decrement: returnUnitGross } },
  });
  await client.ledgerEntry.create({
    data: {
      branchId: branch.id,
      customerId: customers[0]!.id,
      entryType: LedgerEntryType.CREDIT_NOTE,
      debitPaise: 0n,
      creditPaise: returnUnitGross,
      balanceAfterPaise: custAfterRet.currentBalancePaise,
      referenceType: "RETURN",
      referenceId: retRecord.id,
      description: `Credit Note for return against ${sureshSale.invoiceNumber}`,
      idempotencyKey: `seed-le-ret-${retRecord.id}`,
    },
  });

  // 13. Announcements & Initial Notification
  await client.announcement.create({
    data: {
      branchId: branch.id,
      title: "Festive Wholesale Offer: 5% Extra Off on Bulk Tempered Glass",
      message:
        "Order 25+ pcs of 11D or Privacy Tempered Glass this week for automatic bulk pricing!",
      isOffer: true,
      createdByUserId: ownerUser.id,
    },
  });

  await client.notification.create({
    data: {
      branchId: branch.id,
      userId: ownerUser.id,
      eventType: NotificationEventType.SHOP_ANNOUNCEMENT,
      channel: NotificationChannel.IN_APP,
      title: "Khusi ERP Seeded & Ready",
      message: `${productTemplates.length} mobile accessory products and ${createdVariants.length} variants loaded.`,
    },
  });

  // 14. Sample Daily Operating Expenses
  await client.shopExpense.createMany({
    data: [
      {
        branchId: branch.id,
        category: ExpenseCategory.ELECTRICITY,
        amountPaise: 185000n,
        paymentMode: PaymentMode.UPI,
        description: "Monthly Shop Electricity & AC Bill",
        referenceNo: "UPPCL-DEC-26",
        expenseDate: new Date(Date.now() - 3 * 86_400_000),
        idempotencyKey: "seed-exp-elec-1",
        createdByUserId: ownerUser.id,
      },
      {
        branchId: branch.id,
        category: ExpenseCategory.COURIER,
        amountPaise: 32000n,
        paymentMode: PaymentMode.CASH,
        description: "Delhi parcel transport & Porter auto",
        expenseDate: new Date(Date.now() - 1 * 86_400_000),
        idempotencyKey: "seed-exp-cour-1",
        createdByUserId: ownerUser.id,
      },
    ],
  });

  console.log(
    `Seed complete: ${productTemplates.length} products, ${createdVariants.length} variants, ${customers.length} customers.`
  );
  return { branchId: branch.id, skipped: false };
}

function returnRecordId(id: string) {
  return id;
}

if (require.main === module) {
  runSeed()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
