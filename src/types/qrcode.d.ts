declare module "qrcode" {
  export interface QRCodeToStringOptions {
    type?: "svg" | "terminal" | "utf8";
    margin?: number;
    width?: number;
    errorCorrectionLevel?: "L" | "M" | "Q" | "H";
  }
  const QRCode: {
    toString(text: string, options?: QRCodeToStringOptions): Promise<string>;
  };
  export default QRCode;
}
