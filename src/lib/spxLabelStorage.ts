// Durable SPX label state in Neon: template in AppConfig, print count
// on the Order row. Legacy files under data/ are read once as fallback
// (and migrated into the DB) but never written again — Vercel's
// filesystem is read-only/ephemeral, which is why template edits and
// print counts used to vanish online.
import { promises as fs } from "fs";
import path from "path";
import { getPrisma } from "./prisma";
import { SPX_LABEL_TEMPLATE_DEFAULT } from "./spxLabelTemplate";
import { sanitizeLabelHtml } from "./labelSanitize";

export const SPX_LABEL_TEMPLATE_KEY = "spx_label_template_html";
export const SPX_LABEL_SENDER_ADDRESS_KEY = "spx_label_sender_address";
export const DEFAULT_SPX_LABEL_SENDER_ADDRESS = "Thất Hùng, Kinh Môn, Hải Dương";
const LEGACY_TEMPLATE_FILE = path.join(process.cwd(), "data", "spx_label_template.json");
const LEGACY_COUNTS_FILE = path.join(process.cwd(), "data", "spx_label_print_counts.json");

async function readLegacyTemplate(): Promise<string | null> {
  try {
    const j = JSON.parse(await fs.readFile(LEGACY_TEMPLATE_FILE, "utf8"));
    return typeof j?.html === "string" && j.html.trim() ? j.html : null;
  } catch {
    return null;
  }
}

async function readLegacyPrintCounts(): Promise<Record<string, number>> {
  try {
    const counts = JSON.parse(await fs.readFile(LEGACY_COUNTS_FILE, "utf8"));
    if (!counts || typeof counts !== "object") return {};
    return Object.fromEntries(
      Object.entries(counts).flatMap(([id, value]) => {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? [[id, Math.floor(n)]] : [];
      })
    );
  } catch {
    return {};
  }
}

async function readLegacyPrintCount(orderId: string): Promise<number> {
  return (await readLegacyPrintCounts())[orderId] || 0;
}

export async function loadSpxLabelTemplate(): Promise<{ html: string; isDefault: boolean }> {
  const prisma = getPrisma();
  const row = await prisma.appConfig.findUnique({ where: { key: SPX_LABEL_TEMPLATE_KEY } });
  if (row?.value?.trim()) {
    return { html: sanitizeLabelHtml(row.value), isDefault: false };
  }
  const legacy = await readLegacyTemplate();
  if (legacy) {
    const clean = sanitizeLabelHtml(legacy);
    // One-time migration; failure only means we retry next read.
    await prisma.appConfig
      .upsert({
        where: { key: SPX_LABEL_TEMPLATE_KEY },
        create: { key: SPX_LABEL_TEMPLATE_KEY, value: clean },
        update: { value: clean },
      })
      .catch(() => {});
    return { html: clean, isDefault: false };
  }
  return { html: SPX_LABEL_TEMPLATE_DEFAULT, isDefault: true };
}

export async function loadSpxLabelSenderAddress(): Promise<string> {
  const row = await getPrisma().appConfig.findUnique({
    where: { key: SPX_LABEL_SENDER_ADDRESS_KEY },
  });
  return row?.value?.trim() || DEFAULT_SPX_LABEL_SENDER_ADDRESS;
}

export async function saveSpxLabelSenderAddress(address: string): Promise<string> {
  const clean = address.trim().replace(/\s+/g, " ");
  await getPrisma().appConfig.upsert({
    where: { key: SPX_LABEL_SENDER_ADDRESS_KEY },
    create: { key: SPX_LABEL_SENDER_ADDRESS_KEY, value: clean },
    update: { value: clean },
  });
  return clean;
}

export async function saveSpxLabelTemplate(html: string): Promise<string> {
  const clean = sanitizeLabelHtml(html);
  await getPrisma().appConfig.upsert({
    where: { key: SPX_LABEL_TEMPLATE_KEY },
    create: { key: SPX_LABEL_TEMPLATE_KEY, value: clean },
    update: { value: clean },
  });
  return clean;
}

export async function resetSpxLabelTemplate(): Promise<void> {
  await getPrisma().appConfig.deleteMany({ where: { key: SPX_LABEL_TEMPLATE_KEY } });
}

/** Print count the next label should show (already-printed + 1 is the
 * caller's concern; this returns prints recorded so far). */
export async function getLabelPrintCount(orderId: string): Promise<number> {
  const order = await getPrisma().order.findUnique({
    where: { id: orderId },
    select: { labelPrintCount: true },
  });
  if (!order) return readLegacyPrintCount(orderId);
  if (order.labelPrintCount > 0) return order.labelPrintCount;
  const legacy = await readLegacyPrintCount(orderId);
  if (legacy > 0) {
    // Seed the DB counter from the legacy file exactly once.
    await getPrisma().order.updateMany({
      where: { id: orderId, labelPrintCount: 0 },
      data: { labelPrintCount: legacy },
    });
    return legacy;
  }
  return 0;
}

/** Atomically record one print; returns the new total. */
export async function recordLabelPrint(orderId: string): Promise<number> {
  const prisma = getPrisma();
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    select: { labelPrintCount: true },
  });
  if (!existing) {
    // Sample/unknown order: nothing durable to increment.
    return (await readLegacyPrintCount(orderId)) + 1;
  }
  if (existing.labelPrintCount === 0) {
    const legacy = await readLegacyPrintCount(orderId);
    if (legacy > 0) {
      await prisma.order.updateMany({
        where: { id: orderId, labelPrintCount: 0 },
        data: { labelPrintCount: legacy },
      });
    }
  }
  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { labelPrintCount: { increment: 1 }, labelPrintedAt: new Date() },
    select: { labelPrintCount: true },
  });
  return updated.labelPrintCount;
}


/** Bulk print counts for label batches; legacy file is read at most once. */
export async function getLabelPrintCounts(
  orderIds: string[]
): Promise<Record<string, number>> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  if (ids.length === 0) return {};
  const rows = await getPrisma().order.findMany({
    where: { id: { in: ids } },
    select: { id: true, labelPrintCount: true },
  });
  const result: Record<string, number> = Object.fromEntries(
    rows.map((row) => [row.id, row.labelPrintCount])
  );
  const needsLegacy = ids.some((id) => !result[id]);
  if (!needsLegacy) return result;
  const legacy = await readLegacyPrintCounts();
  const seeds = ids.filter((id) => !result[id] && legacy[id] > 0);
  if (seeds.length > 0) {
    await getPrisma().$transaction(
      seeds.map((id) =>
        getPrisma().order.updateMany({
          where: { id, labelPrintCount: 0 },
          data: { labelPrintCount: legacy[id] },
        })
      )
    );
    for (const id of seeds) result[id] = legacy[id];
  }
  for (const id of ids) {
    if (result[id] === undefined) result[id] = legacy[id] || 0;
  }
  return result;
}

/** Atomically record one print for each existing order in a batch. */
export async function recordLabelPrints(
  orderIds: string[]
): Promise<Record<string, number>> {
  const ids = [...new Set(orderIds.filter((id) => id && id !== "sample"))];
  if (ids.length === 0) return {};
  await getLabelPrintCounts(ids);
  const prisma = getPrisma();
  const rows = await prisma.order.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  });
  const existing = new Set(rows.map((row) => row.id));
  const legacy = existing.size < ids.length ? await readLegacyPrintCounts() : {};
  const updated = await prisma.$transaction(
    ids
      .filter((id) => existing.has(id))
      .map((id) =>
        prisma.order.update({
          where: { id },
          data: { labelPrintCount: { increment: 1 }, labelPrintedAt: new Date() },
          select: { id: true, labelPrintCount: true },
        })
      )
  );
  return {
    ...Object.fromEntries(
      ids.filter((id) => !existing.has(id)).map((id) => [id, (legacy[id] || 0) + 1])
    ),
    ...Object.fromEntries(updated.map((row) => [row.id, row.labelPrintCount])),
  };
}
