"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const RESEND_COOLDOWN = 60;

export default function LoginForm({ defaultEmail }: { defaultEmail: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(defaultEmail);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  function startCooldown() {
    setCooldown(RESEND_COOLDOWN);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  }

  async function sendCode(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Không gửi được mã. Vui lòng thử lại sau.");
        return;
      }
      setStep("code");
      setMessage("Đã gửi mã về Gmail của bạn. Kiểm tra hộp thư (cả mục Spam).");
      startCooldown();
    } catch {
      setError("Không kết nối được tới máy chủ. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Mã chưa đúng. Vui lòng thử lại.");
        return;
      }
      router.push("/conversations");
      router.refresh();
    } catch {
      setError("Không kết nối được tới máy chủ. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex items-center justify-center bg-white px-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-[#0071E3] flex items-center justify-center text-white font-semibold text-xl">
            M
          </div>
          <h1 className="mt-4 text-xl font-semibold text-[#1D1D1F]">Đăng nhập OmniCRM</h1>
          <p className="mt-1 text-sm text-[#6E6E73] text-center">
            Nhập Gmail của bạn, mã 6 số sẽ gửi về Gmail đó.
          </p>
        </div>

        <div className="bg-[#F5F5F7] rounded-[18px] p-6">
          {step === "email" ? (
            <form onSubmit={sendCode} className="flex flex-col gap-3">
              <label className="text-sm text-[#1D1D1F]" htmlFor="login-email">
                Gmail
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vidu@gmail.com"
                autoComplete="email"
                required
                className="h-11 px-4 rounded-xl border border-[#D2D2D7] bg-white text-sm text-[#1D1D1F] outline-none focus:border-[#0071E3]"
              />
              <button
                type="submit"
                disabled={loading}
                className="h-11 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loading ? "Đang gửi..." : "Gửi mã"}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyCode} className="flex flex-col gap-3">
              <label className="text-sm text-[#1D1D1F]" htmlFor="login-code">
                Mã 6 số gửi về <span className="font-medium">{email}</span>
              </label>
              <input
                id="login-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••••"
                required
                className="h-14 px-4 rounded-xl border border-[#D2D2D7] bg-white text-2xl tracking-[0.5em] text-center text-[#1D1D1F] outline-none focus:border-[#0071E3]"
              />
              <button
                type="submit"
                disabled={loading || code.length !== 6}
                className="h-11 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loading ? "Đang kiểm tra..." : "Đăng nhập"}
              </button>
              <div className="flex items-center justify-between text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setStep("email");
                    setError("");
                    setMessage("");
                  }}
                  className="text-[#0071E3] hover:underline cursor-pointer"
                >
                  Đổi email
                </button>
                <button
                  type="button"
                  onClick={() => sendCode()}
                  disabled={loading || cooldown > 0}
                  className="text-[#0071E3] hover:underline disabled:text-[#6E6E73] disabled:no-underline cursor-pointer"
                >
                  {cooldown > 0 ? `Gửi lại sau ${cooldown}s` : "Gửi lại mã"}
                </button>
              </div>
            </form>
          )}

          {message && (
            <p className="mt-4 text-sm text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2">{message}</p>
          )}
          {error && (
            <p className="mt-4 text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{error}</p>
          )}
        </div>

        <p className="mt-4 text-xs text-[#6E6E73] text-center leading-relaxed">
          Mã chỉ dùng một lần và hết hạn sau 10 phút.
          <br />
          Tài khoản do quản trị viên cấp. Không hỗ trợ đăng ký công khai.
        </p>
      </div>
    </div>
  );
}
