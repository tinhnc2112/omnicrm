import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Ten goc cua san pham trong kho — bo hau to " (ten bien the)" ma code cu
 * gan vao khi tao don (vd "HANH (Hộp 100g)" -> "HANH", "Toi (T1)" -> "Toi").
 * Ten goc trong kho khong chua dau ngoac don; can nang bien the (100g/200g)
 * luu rieng o weightGrams, khong nhét vao ten. Dung khi hien thi/in ten
 * mon cua don cu (da luu kem bien the) va don moi.
 */
export function baseProductName(name: string): string {
  return (name || "").replace(/\s*\([^()]*\)\s*$/, "").trim();
}
