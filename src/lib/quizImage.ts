/**
 * The picture of a result for stories (1080×1920), drawn in the browser:
 * the ram, «Я — Кочевник 🐎», the text, the places, the address of the quiz.
 * Same-origin pictures only, so the canvas stays exportable.
 */
const W = 1080;
const H = 1920;

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function drawQuizImage(r: {
  headline: string;
  text: string;
  places: string;
  footer: string;
  ramSrc: string;
}): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0F6E74");
  bg.addColorStop(1, "#0B4F53");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#FAFBF5";
  ctx.textAlign = "center";
  ctx.font = `700 64px ${font}`;
  ctx.fillText("Tourricon", W / 2, 150);

  // The ram on a light circle.
  ctx.fillStyle = "#FAFBF5";
  ctx.beginPath();
  ctx.arc(W / 2, 640, 380, 0, Math.PI * 2);
  ctx.fill();
  try {
    const ram = await loadImage(r.ramSrc);
    const h = 700;
    const w = (ram.width / ram.height) * h;
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, 640, 380, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(ram, W / 2 - w / 2, 640 - h / 2 + 40, w, h);
    ctx.restore();
  } catch {
    // No picture: the circle stays.
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 84px ${font}`;
  let y = 1160;
  for (const line of wrap(ctx, r.headline, W - 160)) {
    ctx.fillText(line, W / 2, y);
    y += 100;
  }
  ctx.font = `400 44px ${font}`;
  ctx.fillStyle = "#E6F3F1";
  y += 20;
  for (const line of wrap(ctx, r.text, W - 180)) {
    ctx.fillText(line, W / 2, y);
    y += 60;
  }
  ctx.font = `600 42px ${font}`;
  ctx.fillStyle = "#E0A526";
  y += 30;
  for (const line of wrap(ctx, `📍 ${r.places}`, W - 180)) {
    ctx.fillText(line, W / 2, y);
    y += 56;
  }
  ctx.font = `600 46px ${font}`;
  ctx.fillStyle = "#FAFBF5";
  ctx.fillText(r.footer, W / 2, H - 140);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
  );
}
