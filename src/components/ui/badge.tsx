import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground hover:bg-primary/80",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80",
        outline: "text-foreground",
        // Trang thai don hang — dang NHAT kieu shadcn (nen nhat + chu mau + vien nhe).
        // Mau dinh nghia 1 lan o tailwind.config (colors.status: soft = nen, fg = chu).
        statusNew:
          "border-status-new-fg/20 bg-status-new-soft text-status-new-fg",
        statusWaitingStock:
          "border-status-waitingStock-fg/20 bg-status-waitingStock-soft text-status-waitingStock-fg",
        statusConfirmed:
          "border-status-confirmed-fg/20 bg-status-confirmed-soft text-status-confirmed-fg",
        statusPacking:
          "border-status-packing-fg/20 bg-status-packing-soft text-status-packing-fg",
        statusWaitingShipper:
          "border-status-waitingShipper-fg/20 bg-status-waitingShipper-soft text-status-waitingShipper-fg",
        statusShipped:
          "border-status-shipped-fg/20 bg-status-shipped-soft text-status-shipped-fg",
        statusReceived:
          "border-status-received-fg/20 bg-status-received-soft text-status-received-fg",
        statusPaid:
          "border-status-paid-fg/20 bg-status-paid-soft text-status-paid-fg",
        statusReturning:
          "border-status-returning-fg/20 bg-status-returning-soft text-status-returning-fg",
        statusExchanging:
          "border-status-exchanging-fg/20 bg-status-exchanging-soft text-status-exchanging-fg",
        statusPartialReturn:
          "border-status-partialReturn-fg/20 bg-status-partialReturn-soft text-status-partialReturn-fg",
        statusReturned:
          "border-status-returned-fg/20 bg-status-returned-soft text-status-returned-fg",
        statusCancelled:
          "border-status-cancelled-fg/20 bg-status-cancelled-soft text-status-cancelled-fg",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
