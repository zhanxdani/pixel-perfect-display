import { useMemo } from "react";
import { encode } from "uqr";

/**
 * The wa.me link as a QR code for the phone's camera (docs/whatsapp.md), drawn
 * here like the eSIM one (src/components/esim/EsimQr.tsx): black on white
 * with a quiet zone, whatever the theme. Loaded only when the desktop view
 * needs it.
 */
export function WhatsAppQr({
  value,
  label,
  size = 184,
}: {
  value: string;
  label: string;
  size?: number;
}) {
  const qr = useMemo(() => encode(value, { ecc: "M", border: 2 }), [value]);
  const path = useMemo(() => {
    let d = "";
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return d;
  }, [qr]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="shrink-0 rounded-[12px] border border-border"
      data-testid="whatsapp-qr"
    >
      <rect width={qr.size} height={qr.size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
