import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eff6ff",
          100: "#dbeafe",
          500: "#3b82f6",
          600: "#2563eb",
          700: "#1d4ed8",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // Trang thai don hang — mau ngu nghia, dinh nghia 1 lan duy nhat tai day.
        // Mau dam (DEFAULT) do tu anh Poscake that (02/12). Dang NHAT dung cho badge:
        // soft = nen nhat, fg = chu dam (kieu badge nhat cua shadcn: nen nhat + chu mau + vien nhe).
        // Dung: bg-status-<ten>-soft, text-status-<ten>-fg, border-status-<ten>-fg/20.
        status: {
          new: { DEFAULT: "#08979C", soft: "#E6F7F8", fg: "#0F766E" },
          waitingStock: { DEFAULT: "#FAAD14", soft: "#FFFBEB", fg: "#B45309" },
          confirmed: { DEFAULT: "#1677FF", soft: "#EFF6FF", fg: "#1D4ED8" },
          packing: { DEFAULT: "#F97316", soft: "#FFF7ED", fg: "#C2410C" },
          waitingShipper: { DEFAULT: "#EB2F96", soft: "#FDF2F8", fg: "#BE185D" },
          shipped: { DEFAULT: "#FA8C16", soft: "#FFF7ED", fg: "#9A3412" },
          received: { DEFAULT: "#52C41A", soft: "#F0FDF4", fg: "#15803D" },
          paid: { DEFAULT: "#16A34A", soft: "#F0FDF4", fg: "#166534" },
          returning: { DEFAULT: "#EA580C", soft: "#FFF7ED", fg: "#9A3412" },
          exchanging: { DEFAULT: "#7C3AED", soft: "#F5F3FF", fg: "#6D28D9" },
          partialReturn: { DEFAULT: "#D97706", soft: "#FFFBEB", fg: "#92400E" },
          returned: { DEFAULT: "#71717A", soft: "#F4F4F5", fg: "#3F3F46" },
          cancelled: { DEFAULT: "#F5222D", soft: "#FEF2F2", fg: "#B91C1C" },
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [],
};
export default config;
