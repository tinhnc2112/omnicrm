// Khung cho khi chuyen tab: hien ngay lap tuc trong luc Next tai
// route moi, thay vi giu nguyen man hinh cu khien cam giac bam tab
// khong an (anh bao chuyen tab do tre rat cao 25/12/2026).
export default function Loading() {
  return (
    <div
      className="w-full p-4 sm:p-6 animate-pulse"
      role="status"
      aria-label="Đang tải"
    >
      <div className="h-6 w-44 rounded-md bg-[#E8E8ED]" />
      <div className="mt-4 space-y-2.5">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-12 rounded-xl bg-[#F0F0F3]" />
        ))}
      </div>
    </div>
  );
}
