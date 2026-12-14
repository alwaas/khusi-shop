export type OfflineBillStatus = "PENDING" | "SYNCED" | "CONFLICT" | "FAILED";

export interface OfflineQueuedBill {
  clientOperationId: string;
  createdAt: string;
  status: OfflineBillStatus;
  errorMessage?: string;
  customerName: string;
  estimatedTotalPaise: number;
  payload: {
    customerId: string;
    idempotencyKey: string;
    pricingTierOverride?: "RETAIL" | "WHOLESALE" | "BULK";
    isInterState?: boolean;
    invoiceDiscountRupees?: string;
    paidRupees?: string;
    paymentMode?: "CASH" | "UPI" | "BANK_TRANSFER" | "CARD" | "OTHER";
    utrReference?: string;
    dueDate?: string | null;
    notes?: string;
    syncedFromOffline: true;
    items: Array<{
      variantId: string;
      quantity: number;
      unitPriceRupeesOverride?: string | null;
      discountRupees?: string;
    }>;
  };
}

const DB_NAME = "khusi_erp_offline";
const DB_VERSION = 1;
const QUEUE_STORE = "billing_queue";
const SNAPSHOT_STORE = "catalog_snapshot";

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: "clientOperationId" });
      }
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineBill(
  bill: OfflineQueuedBill
): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).put(bill);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineBills(): Promise<OfflineQueuedBill[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openOfflineDb();
  const items = await new Promise<OfflineQueuedBill[]>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readonly");
    const req = tx.objectStore(QUEUE_STORE).getAll();
    req.onsuccess = () => resolve((req.result as OfflineQueuedBill[]) || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function updateOfflineBillStatus(
  clientOperationId: string,
  status: OfflineBillStatus,
  errorMessage?: string
): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const store = tx.objectStore(QUEUE_STORE);
    const getReq = store.get(clientOperationId);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineQueuedBill | undefined;
      if (existing) {
        store.put({ ...existing, status, errorMessage });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function removeOfflineBill(
  clientOperationId: string
): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).delete(clientOperationId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function saveCatalogSnapshot(
  key: string,
  data: unknown
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
    tx.objectStore(SNAPSHOT_STORE).put({
      key,
      data,
      updatedAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadCatalogSnapshot<T>(key: string): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openOfflineDb();
  const res = await new Promise<{ data: T } | undefined>((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readonly");
    const req = tx.objectStore(SNAPSHOT_STORE).get(key);
    req.onsuccess = () => resolve(req.result as { data: T } | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return res?.data ?? null;
}

let activeSyncPromise: Promise<{
  synced: number;
  conflicts: number;
  failed: number;
}> | null = null;

/**
 * Synchronizes PENDING offline bills against POST /api/sales with strict idempotency,
 * a single-flight lock to avoid concurrent duplicate triggers, and server-side stock revalidation.
 */
export async function syncOfflineBillingQueue(): Promise<{
  synced: number;
  conflicts: number;
  failed: number;
}> {
  if (activeSyncPromise) return activeSyncPromise;
  activeSyncPromise = runSyncInternal().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

async function runSyncInternal(): Promise<{
  synced: number;
  conflicts: number;
  failed: number;
}> {
  const bills = await listOfflineBills();
  const pending = bills.filter((b) => b.status === "PENDING");
  let synced = 0;
  let conflicts = 0;
  let failed = 0;

  for (const bill of pending) {
    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bill.payload),
      });

      if (res.ok) {
        await updateOfflineBillStatus(bill.clientOperationId, "SYNCED");
        synced++;
      } else {
        const errBody = await res.json().catch(() => ({}));
        const msg = errBody?.error?.message || `HTTP ${res.status}`;
        if (res.status === 409 || res.status === 400) {
          await updateOfflineBillStatus(
            bill.clientOperationId,
            "CONFLICT",
            msg
          );
          conflicts++;
        } else {
          await updateOfflineBillStatus(bill.clientOperationId, "FAILED", msg);
          failed++;
        }
      }
    } catch {
      failed++;
    }
  }

  return { synced, conflicts, failed };
}
