"use client";

const PrintButton = ({ label = "Tulosta tai tallenna PDF:ksi" }: { label?: string }) => (
  <button
    type="button"
    onClick={() => window.print()}
    className="min-h-11 px-5 rounded-lg bg-sblue text-white font-medium hover:bg-sblued"
  >
    {label}
  </button>
);

export default PrintButton;
