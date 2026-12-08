// Ma don dang so (0001, 0002, ...) cap bang bo dem AppConfig thay cho
// doc TOAN BO code roi lay max+1 (O(n) moi don + giu khoa tu van suot
// transaction). Bo dem tang bang 1 UPDATE atomic tren 1 dong AppConfig
// (khoa dong cua Postgres serial hoa cac transaction dong thoi), khoi
// tao 1 lan duy nhat tu max(code so) hien co bang INSERT ... ON
// CONFLICT DO NOTHING (idempotent, an toan khi nhieu tien trinh cung
// khoi tao). Neu bo dem bi tut hau so voi du lieu that (vd don tao boi
// ban cu trong luc deploy song song), vong kiem tra ton tai theo khoa
// duy nhat `code` se nhay qua cac ma da dung — moi buoc nhay la 1
// lookup theo index, khong quet bang.
//
// Backfill thu cong (idempotent, chay duoc nhieu lan):
//   scripts/backfill-order-code-counter.mjs
// SQL tuong duong:
//   INSERT INTO app_config (key, value, "updatedAt")
//   VALUES ('order_code_counter',
//           (SELECT COALESCE(MAX(code::bigint), 0) FROM orders
//             WHERE code ~ '^[0-9]+$')::text, now())
//   ON CONFLICT (key) DO UPDATE
//     SET value = GREATEST(app_config.value::bigint,
//                          EXCLUDED.value::bigint)::text,
//         "updatedAt" = now();

export const ORDER_CODE_COUNTER_KEY = "order_code_counter";

export function formatOrderCode(n: number): string {
  return String(n).padStart(4, "0");
}

/** Giao dien toi thieu cua transaction Prisma can cho cap ma don. */
export interface OrderCodeTx {
  $queryRaw<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  order: {
    findUnique(args: {
      where: { code: string };
      select: { id: true };
    }): Promise<{ id: string } | null>;
  };
}

interface CounterRow {
  value: string;
}

/**
 * Cap ma don tiep theo trong transaction hien tai. Chi 2 query khi bo
 * dem da khoi tao (UPDATE atomic + 1 lookup kiem tra trung), khong phu
 * thuoc tong so don. Goi trong cung transaction tao don de ma cap ra
 * va don duoc ghi nguyen tu: transaction hong thi bo dem cung rollback,
 * khong de lai lo hong ma (tru truong hop nhay qua ma da ton tai).
 */
export async function nextOrderCodeTx(tx: OrderCodeTx): Promise<string> {
  for (;;) {
    const rows = await tx.$queryRaw<CounterRow[]>`
      UPDATE app_config
      SET value = (value::bigint + 1)::text, "updatedAt" = now()
      WHERE key = ${ORDER_CODE_COUNTER_KEY}
      RETURNING value
    `;
    if (rows.length === 0) {
      // Chua co bo dem (lan dau / AppConfig bi xoa): khoi tao tu
      // max(code so) hien co. Chi nhanh nay quet bang don, va chi chay
      // 1 lan trong doi bo dem; ON CONFLICT giu idempotent khi 2
      // transaction cung khoi tao.
      await tx.$queryRaw`
        INSERT INTO app_config (key, value, "updatedAt")
        VALUES (
          ${ORDER_CODE_COUNTER_KEY},
          (SELECT COALESCE(MAX(code::bigint), 0) FROM orders WHERE code ~ '^[0-9]+$')::text,
          now()
        )
        ON CONFLICT (key) DO NOTHING
      `;
      continue;
    }
    const next = Number(rows[0]?.value);
    if (!Number.isSafeInteger(next) || next < 1) {
      throw new Error("Bo dem ma don (order_code_counter) khong hop le.");
    }
    const code = formatOrderCode(next);
    // Bo dem tut hau (du lieu tao ngoai bo dem): nhay qua ma da dung.
    const existing = await tx.order.findUnique({
      where: { code },
      select: { id: true },
    });
    if (!existing) return code;
  }
}
