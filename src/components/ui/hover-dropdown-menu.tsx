import * as React from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * Menu so xuong dung chung cho trang Don hang — hanh vi anh chot 02/12:
 * - DI CHUOT VAO trigger la tu mo (khong can bam).
 * - BAM trigger thi "ghim" lai: mo + giu, di chuot ra cho khac cung KHONG tu mat.
 * - Menu chi dong khi: bam ra ngoai, chon 1 muc, hoac bam Esc.
 * (shadcn DropdownMenu mac dinh chi mo bang click nen phai tu xu ly hover o day.)
 *
 * QUAN TRONG — vi sao phai dung modal={false} (sua loi nhay 02/12):
 * DropdownMenu mac dinh modal={true}. Khi menu mo, Radix (DismissableLayer)
 * dat document.body.style.pointerEvents = "none", chi noi dung menu duoc
 * "auto". Trigger khong nam trong layer nen mat pointer-events: chuot dang
 * dung yen tren trigger bi mat hover -> mouseleave -> hen dong 200ms -> dong
 * -> body tra lai pointer-events -> chuot lai hover trigger -> mo lai ->
 * lap vo han = NHAY LIEN TUC. modal={false} tat co che nay: trigger giu
 * duoc hover/click khi menu dang mo, het nhay. Bam ngoai / Esc / chon muc
 * van dong (DismissableLayer van xu ly), chi mat focus-trap va khoa cuon
 * (khong can cho menu hover).
 *
 * QUIRK GHIM — mot lan bam trigger co the goi onOpenChange(false) TOI 2 lan:
 * (1) toggle cua Radix Trigger, (2) DismissableLayer coi trigger la "ngoai"
 * (trigger khong phai branch) nen goi onDismiss. Ca hai chay trong cung mot
 * lan pointerdown. Vi vay khi lan goi thu nhat ghim (pinned=true) thi lan
 * goi thu hai phai duoc BO QUA (pinnedThisClickRef), neu khong menu se dong
 * ngay. Ref nay chi xoa khi pointerup (khong xoa sau 0ms) vi su kien
 * focus-outside (doi focus sang trigger khi bam) cung goi onOpenChange(false)
 * va chay sau pointerdown nhung truoc pointerup.
 *
 * Cach hoat dong:
 * - Hover trigger/content: mo / huy hen gio dong.
 * - Roi chuot khoi trigger + content khi CHUA ghim: hen dong sau 200ms (du de
 *   di chuot qua khe giua trigger va content); vao lai content thi huy hen gio.
 * - Click trigger khi menu dang dong: mo + ghim.
 * - Click trigger khi menu dang mo do hover (chua ghim): GHIM (giu mo).
 * - Click trigger khi menu da ghim: tat (dong + bo ghim).
 * - Bam ngoai / Esc / chon muc: dong + bo ghim.
 */
interface HoverDropdownMenuProps {
  /** Phan tu kich hoat menu (thuong la Button). */
  trigger: React.ReactNode;
  /** Noi dung menu (DropdownMenuItem, DropdownMenuLabel, ...). */
  children: React.ReactNode;
  align?: "start" | "center" | "end";
  sideOffset?: number;
  contentClassName?: string;
  /** Class them cho lop boc trigger (vd "w-full" khi trigger tran chieu rong). */
  triggerClassName?: string;
}

export function HoverDropdownMenu({
  trigger,
  children,
  align = "start",
  sideOffset = 4,
  contentClassName,
  triggerClassName,
}: HoverDropdownMenuProps) {
  const [open, setOpen] = React.useState(false);
  const pinnedRef = React.useRef(false);
  // true trong luc con de chuot tren trigger (tu pointerdown toi pointerup).
  const triggerPointerDownRef = React.useRef(false);
  // true neu lan bam hien tai vua ghim menu (de bo qua lan goi onOpenChange
  // thu hai cua cung lan bam do DismissableLayer / focus-outside gay ra).
  const pinnedThisClickRef = React.useRef(false);
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimer.current = setTimeout(() => {
      if (!pinnedRef.current) setOpen(false);
    }, 200);
  };

  // Xoa co pointerdown khi tha chuot (pointerup / pointercancel) o bat cu dau.
  // Khong xoa sau 0ms: su kien focus-outside chay sau pointerdown nhung
  // truoc pointerup, van can co nay de nhan ra cung mot lan bam.
  React.useEffect(() => {
    const clearPointerRefs = () => {
      triggerPointerDownRef.current = false;
      pinnedThisClickRef.current = false;
    };
    window.addEventListener("pointerup", clearPointerRefs);
    window.addEventListener("pointercancel", clearPointerRefs);
    return () => {
      window.removeEventListener("pointerup", clearPointerRefs);
      window.removeEventListener("pointercancel", clearPointerRefs);
      clearCloseTimer();
    };
  }, []);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      // Radix yeu cau mo = bam trigger khi dang dong -> mo + ghim.
      pinnedRef.current = true;
      clearCloseTimer();
      setOpen(true);
      return;
    }
    // Radix yeu cau dong.
    if (triggerPointerDownRef.current && open) {
      if (!pinnedRef.current) {
        // Bam trigger khi menu dang mo do hover (chua ghim) = GHIM.
        pinnedRef.current = true;
        pinnedThisClickRef.current = true;
        clearCloseTimer();
        setOpen(true);
        return;
      }
      if (pinnedThisClickRef.current) {
        // Lan goi thu hai cua cung mot lan bam vua ghim (DismissableLayer
        // hoac focus-outside) -> bo qua, giu menu mo + ghim.
        return;
      }
      // Bam trigger khi menu da ghim tu truoc -> tat (dong + bo ghim).
      pinnedRef.current = false;
      clearCloseTimer();
      setOpen(false);
      return;
    }
    // Bam ngoai / Esc / chon muc -> dong + bo ghim.
    pinnedRef.current = false;
    clearCloseTimer();
    setOpen(false);
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <span
          className={cn("inline-flex", triggerClassName)}
          onMouseEnter={() => {
            clearCloseTimer();
            setOpen(true);
          }}
          onMouseLeave={() => {
            if (!pinnedRef.current) scheduleClose();
          }}
          onPointerDown={() => {
            triggerPointerDownRef.current = true;
          }}
        >
          {trigger}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        sideOffset={sideOffset}
        className={contentClassName}
        onMouseEnter={() => clearCloseTimer()}
        onMouseLeave={() => {
          if (!pinnedRef.current) scheduleClose();
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
