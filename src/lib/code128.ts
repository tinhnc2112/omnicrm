// Ma vach Code 128-B -> SVG (thuan, khong can DOM, chay duoc phia server).
// Bang ma BARS lay tu jsbarcode 3.12.3 (src/barcodes/Code128/constants.js,
// MIT) — 107 mau, moi mau la chuoi nhi phan 11 module (rieng STOP 13
// module). Logic checksum theo dung CODE128.js cua jsbarcode:
//   checksum = (104 + Σ gia_tri_i × vi_tri_i) mod 103 (vi_tri bat dau tu 1)
// roi them Stop (106).
// Dung de ve ma vach cho ma van don SPX (vd SPXVN06394765410C) tren nhan
// van don. Da doi chieu voi jsbarcode render tren Chrome headless.

const BARS: string[] = [
  "11011001100", "11001101100", "11001100110", "10010011000", "10010001100",
  "10001001100", "10011001000", "10011000100", "10001100100", "11001001000",
  "11001000100", "11000100100", "10110011100", "10011011100", "10011001110",
  "10111001100", "10011101100", "10011100110", "11001110010", "11001011100",
  "11001001110", "11011100100", "11001110100", "11101101110", "11101001100",
  "11100101100", "11100100110", "11101100100", "11100110100", "11100110010",
  "11011011000", "11011000110", "11000110110", "10100011000", "10001011000",
  "10001000110", "10110001000", "10001101000", "10001100010", "11010001000",
  "11000101000", "11000100010", "10110111000", "10110001110", "10001101110",
  "10111011000", "10111000110", "10001110110", "11101110110", "11010001110",
  "11000101110", "11011101000", "11011100010", "11011101110", "11101011000",
  "11101000110", "11100010110", "11101101000", "11101100010", "11100011010",
  "11101111010", "11001000010", "11110001010", "10100110000", "10100001100",
  "10010110000", "10010000110", "10000101100", "10000100110", "10110010000",
  "10110000100", "10011010000", "10011000010", "10000110100", "10000110010",
  "11000010010", "11001010000", "11110111010", "11000010100", "10001111010",
  "10100111100", "10010111100", "10010011110", "10111100100", "10011110100",
  "10011110010", "11110100100", "11110010100", "11110010010", "11011011110",
  "11011110110", "11110110110", "10101111000", "10100011110", "10001011110",
  "10111101000", "10111100010", "11110101000", "11110100010", "10111011110",
  "10111101110", "11101011110", "11110101110", "11010000100", "11010010000",
  "11010011100", "1100011101011",
];

const START_B = 104;
const STOP = 106;
const MODULO = 103;
const QUIET_MODULES = 10;

/** Chuoi bit (1 = vach den, 0 = khoang trang) cua ma Code 128-B, gom vung lang. */
export function code128Bits(text: string): string {
  const chars = [...text];
  for (const ch of chars) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 127) {
      throw new Error(`Ky tu khong ma duoc bang Code 128-B: ${JSON.stringify(ch)}`);
    }
  }
  const values = chars.map((ch) => ch.charCodeAt(0) - 32);
  let checksum = START_B;
  values.forEach((v, i) => {
    checksum += v * (i + 1);
  });
  checksum = checksum % MODULO;
  const bits =
    BARS[START_B] +
    values.map((v) => BARS[v]).join("") +
    BARS[checksum] +
    BARS[STOP];
  return "0".repeat(QUIET_MODULES) + bits + "0".repeat(QUIET_MODULES);
}

/** Tong so module (do rong theo don vi module) cua ma. */
export function code128ModuleCount(text: string): number {
  return code128Bits(text).length;
}

/**
 * Ve ma vach Code 128-B thanh chuoi SVG.
 * moduleWidth: do rong 1 module (px). height: chieu cao vach (px).
 */
export function code128Svg(
  text: string,
  opts?: { moduleWidth?: number; height?: number }
): string {
  const moduleWidth = opts?.moduleWidth ?? 1;
  const height = opts?.height ?? 50;
  const bits = code128Bits(text);
  const width = bits.length * moduleWidth;
  let rects = "";
  let x = 0;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] === "1") {
      let j = i;
      while (j < bits.length && bits[j] === "1") j++;
      const w = (j - i) * moduleWidth;
      rects += `<rect x="${x}" y="0" width="${w}" height="${height}" fill="#000"/>`;
      x += w;
      i = j - 1;
    } else {
      x += moduleWidth;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">` +
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#fff"/>` +
    rects +
    `</svg>`
  );
}
