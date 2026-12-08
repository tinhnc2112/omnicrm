// Xem truoc + in nhan van don SPX theo mau Pancake.
// Nhan duoc dien du lieu that tu GET /api/orders/[id]/spx-label (ma vach +
// QR sinh tu ma van don, SORT_CODE tra cuu tu SPX, dia chi nguoi gui/nhan,
// COD). In qua iframe an (kho giay 75x80mm dung giay that cua anh, tranh
// xung dot CSS @page voi phieu 80mm) roi ghi lai so lan in.
// In 1 don hay nhieu don deu duoc: nhieu don thi ghep cac nhan lai, moi
// nhan 1 trang (page-break-after), in 1 lan duy nhat.
"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Printer, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Order } from "@/types";

interface LabelMeta {
  orderId: string;
  code: string;
  trackingCode: string;
  sortCode: string;
  printCount: number;
}

interface SpxLabelPrintModalProps {
  order?: Order | null; // 1 don (tuong thich cu, vd mo tu POS)
  orders?: Order[] | null; // nhieu don (tu thanh cong cu tab Don hang)
  onClose: () => void;
}

// Lay phan <body> cua 1 tai lieu nhan day du de ghep nhieu nhan vao chung
// 1 tai lieu in (moi nhan 1 trang).
function bodyHtmlOf(fullHtml: string): string {
  try {
    const doc = new DOMParser().parseFromString(fullHtml, "text/html");
    return doc.body ? doc.body.innerHTML : "";
  } catch {
    return "";
  }
}

export function SpxLabelPrintModal({ order, orders, onClose }: SpxLabelPrintModalProps) {
  const list = useMemo<Order[]>(
    () => (orders && orders.length > 0 ? orders : order ? [order] : []),
    [orders, order]
  );
  // Chốt chặn phòng thủ sâu: đơn đã hủy/trả thì mã vận đơn đã hủy ở SPX,
  // loại khỏi danh sách in (các đường in khác đã chặn trước, đây là lưới cuối).
  const printableList = useMemo(
    () => list.filter((o) => o.status !== "CANCELLED" && o.status !== "RETURNED"),
    [list]
  );
  const [html, setHtml] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [metas, setMetas] = useState<LabelMeta[]>([]);
  const [iframeReady, setIframeReady] = useState(false);
  const [printing, setPrinting] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (list.length === 0) return;
    if (printableList.length === 0) {
      setLoading(false);
      setError("Đơn đã hủy, mã vận đơn đã hủy ở SPX nên không in được nhãn.");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setWarning("");
    setHtml("");
    setMetas([]);
    setIframeReady(false);
    Promise.all(
      printableList.map((o) =>
        fetch(`/api/orders/${o.id}/spx-label`)
          .then((r) => r.json())
          .then((j) => ({ order: o, json: j }))
          .catch((e) => ({ order: o, json: { success: false, error: e?.message || "Lỗi mạng." } }))
      )
    )
      .then((results) => {
        if (cancelled) return;
        const ok = results.filter((r) => r.json?.success && r.json?.html);
        const failed = results.filter((r) => !(r.json?.success && r.json?.html));
        if (ok.length === 0) {
          throw new Error(
            failed[0]?.json?.error || "Không tạo được nhãn vận đơn."
          );
        }
        const bodies = ok.map((r) => bodyHtmlOf(r.json.html)).filter(Boolean);
        // Moi nhan boc trong 1 div rieng (de do chieu cao tung nhan khi in
        // va ngat trang dung cho nhieu don).
        const joined = bodies
          .map(
            (b, i) =>
              `<div class="spx-label-page"${i < bodies.length - 1 ? ' style="page-break-after:always"' : ""}>${b}</div>`
          )
          .join("");
        setHtml(
          `<!DOCTYPE html><html><head><meta charset="utf-8">` +
            `<style>@page{size:75mm 80mm;margin:0}html,body{margin:0;padding:0;background:#fff}body{width:75mm}.spx-label-page{break-inside:avoid;page-break-inside:avoid}</style>` +
            `</head><body>${joined}</body></html>`
        );
        setMetas(
          ok.map((r) => ({
            orderId: r.order.id,
            code: r.order.code || (r.order as any).orderCode || r.order.id,
            trackingCode: r.json.trackingCode || "",
            sortCode: r.json.sortCode || "",
            printCount: r.json.printCount || 1,
          }))
        );
        if (failed.length > 0) {
          setWarning(
            `Không tạo được nhãn cho ${failed.length} đơn: ` +
              failed
                .map(
                  (r) =>
                    `${r.order.code || (r.order as any).orderCode || r.order.id} (${r.json?.error || "lỗi"})`
                )
                .join(", ") +
              `.`
          );
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message || "Không tạo được nhãn vận đơn.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [printableList]);

  const recordPrint = () => {
    metas.forEach((m) => {
      fetch(`/api/orders/${m.orderId}/spx-label`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "record-print" }),
      }).catch(() => {});
    });
  };

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !iframeReady) return;
    setPrinting(true);
    // Kho giay CO DINH 75mm rong x 80mm cao (dung giay that cua anh):
    // khong do chieu cao dong nhu ban cu nua — do cao dong cho ra
    // @page 100mm x Hmm nen may in xoay 90 do de nhet vua giay 75mm.
    // Kho co dinh 75x80 dam bao moi nhan dung 1 tem, khong xoay,
    // khong tran sang tem sau (noi dung nhan ~55mm, vua trong 80mm).
    try {
      const doc = win.document;
      let st = doc.getElementById(
        "spx-label-page-style"
      ) as HTMLStyleElement | null;
      if (!st) {
        st = doc.createElement("style");
        st.id = "spx-label-page-style";
        doc.head.appendChild(st);
      }
      st.textContent = `@page{size:75mm 80mm;margin:0}`;
    } catch {
      // Chen @page that bai thi giu @page mac dinh trong iframe.
    }
    const handler = () => {
      win.removeEventListener("afterprint", handler);
      recordPrint();
      setPrinting(false);
      setMetas((ms) => ms.map((m) => ({ ...m, printCount: m.printCount + 1 })));
    };
    win.addEventListener("afterprint", handler);
    win.focus();
    win.print();
    // Phong truong hop afterprint khong ban (mot so trinh duyet): van
    // ghi lai sau 5s neu cua so in da dong. Khong ghi 2 lan nho co handler.
    window.setTimeout(() => {
      win.removeEventListener("afterprint", handler);
      setPrinting(false);
    }, 5000);
  };

  const title =
    list.length > 1
      ? `In nhãn vận đơn SPX — ${list.length} đơn`
      : `In nhãn vận đơn SPX${
          list[0] ? ` — đơn ${list[0].code || (list[0] as any).orderCode || list[0].id}` : ""
        }`;

  return (
    <Dialog open={list.length > 0} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[560px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-medium">{title}</DialogTitle>
        </DialogHeader>

        {loading && (
          <p className="text-sm text-muted-foreground py-8 text-center">
            Đang tạo nhãn vận đơn...
          </p>
        )}
        {error && <p className="text-sm text-red-600 py-4">{error}</p>}
        {!loading && !error && html && (
          <div className="space-y-3">
            {metas.length > 0 && (
              <div className="text-xs text-muted-foreground space-y-0.5">
                {metas.map((m) => (
                  <p key={m.orderId}>
                    Đơn {m.code} — Mã vận đơn:{" "}
                    <span className="font-mono font-medium text-foreground">
                      {m.trackingCode}
                    </span>
                    {m.sortCode ? (
                      <>
                        {" "}
                        — Mã phân loại:{" "}
                        <span className="font-mono font-medium text-foreground">
                          {m.sortCode}
                        </span>
                      </>
                    ) : null}
                    {". "}
                    Đây sẽ là lần in thứ {m.printCount} của đơn này.
                  </p>
                ))}
              </div>
            )}
            {warning && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5">
                {warning}
              </p>
            )}
            <iframe
              ref={iframeRef}
              sandbox="allow-same-origin allow-modals"
              title="Xem trước nhãn vận đơn SPX"
              srcDoc={html}
              onLoad={() => setIframeReady(true)}
              className="border border-border rounded-lg bg-white block mx-auto"
              style={{ height: 480, width: 300 }}
            />
            <p className="text-xs text-muted-foreground">
              Nhãn in khổ 75×80mm (máy in nhiệt)
              {metas.length > 1 ? ` — ${metas.length} nhãn, mỗi nhãn 1 trang` : ""}.
              Bấm “In nhãn” để mở hộp thoại in của trình duyệt.
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <X className="h-4 w-4" /> Đóng
          </Button>
          <Button
            onClick={handlePrint}
            disabled={loading || !html || !iframeReady || printing}
          >
            <Printer className="h-4 w-4" />
            {printing ? "Đang in..." : "In nhãn"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
