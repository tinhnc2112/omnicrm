// Safe request timing: stage names + durations only, never message
// content, phone numbers or tokens. Exposed as a Server-Timing header
// and optionally logged when OMNICRM_TIMING_LOG=1 (or in development).

export class RequestTiming {
  private start = performance.now();
  private last = this.start;
  private stages: Array<{ name: string; ms: number }> = [];

  mark(name: string): void {
    const now = performance.now();
    this.stages.push({ name, ms: Math.max(0, now - this.last) });
    this.last = now;
  }

  totalMs(): number {
    return Math.max(0, performance.now() - this.start);
  }

  header(): string {
    const parts = this.stages.map(
      (s) => `${s.name};dur=${s.ms.toFixed(1)}`
    );
    parts.push(`total;dur=${this.totalMs().toFixed(1)}`);
    return parts.join(", ");
  }

  log(label: string): void {
    if (process.env.OMNICRM_TIMING_LOG !== "1" && process.env.NODE_ENV === "production") {
      return;
    }
    const detail = this.stages.map((s) => `${s.name}=${s.ms.toFixed(1)}ms`).join(" ");
    console.info(`[timing] ${label} ${detail} total=${this.totalMs().toFixed(1)}ms`);
  }
}
