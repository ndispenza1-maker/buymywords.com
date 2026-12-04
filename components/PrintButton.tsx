"use client";

export default function PrintButton({ label = "🖨 Print" }: { label?: string }) {
  return (
    <button
      onClick={() => window.print()}
      data-no-print
      className="px-5 py-2.5 rounded-full text-sm font-semibold border-none cursor-pointer"
      style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
    >
      {label}
    </button>
  );
}
