export type PendingSalePayload = {
  offlineId: string;
  createdAt: string;
  payload: any;
  receipt: any;
};

const KEY = 'sidibe_pending_sales_v1';

function readAll(): PendingSalePayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items: PendingSalePayload[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(KEY, JSON.stringify(items));
}

export function getPendingSales(): PendingSalePayload[] {
  return readAll();
}

export function getPendingSalesCount(): number {
  return readAll().length;
}

export function enqueuePendingSale(item: PendingSalePayload) {
  const items = readAll();
  if (!items.some((x) => x.offlineId === item.offlineId)) {
    items.push(item);
    writeAll(items);
  }
}

export function removePendingSale(offlineId: string) {
  writeAll(readAll().filter((x) => x.offlineId !== offlineId));
}

export function updatePendingSaleReceipt(offlineId: string, receiptPatch: any) {
  const items = readAll();
  const idx = items.findIndex((x) => x.offlineId === offlineId);
  if (idx >= 0) {
    items[idx] = { ...items[idx], receipt: { ...items[idx].receipt, ...receiptPatch } };
    writeAll(items);
  }
}

export function makeOfflineId() {
  return `off_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function syncPendingSales(
  onSynced?: (item: PendingSalePayload, result: any) => void
): Promise<{ synced: number; remaining: number; failed: number }> {
  const items = readAll();
  let synced = 0;
  let failed = 0;
  for (const item of items) {
    try {
      const res = await fetch('/api/pos/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...item.payload, offlineId: item.offlineId }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        removePendingSale(item.offlineId);
        synced++;
        onSynced?.(item, json);
      } else {
        // keep in queue for retry (server/business error may need manual review, but avoid data loss)
        failed++;
      }
    } catch {
      // still offline / network error
      failed++;
      break; // stop trying further
    }
  }
  return { synced, failed, remaining: getPendingSalesCount() };
}
