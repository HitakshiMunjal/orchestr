const crypto = require("crypto");
const { Readable } = require("stream");

function generateCertificateHash(registrationId, studentId, eventId) {
  const secret = process.env.CERT_SIGNING_SECRET || "campus_engine_certificate_hmac_secret";
  return crypto
    .createHmac("sha256", secret)
    .update(`${registrationId}|${studentId}|${eventId}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
}

function getCertificateCode(registrationId, studentId, eventId) {
  return `CERT-${generateCertificateHash(registrationId, studentId, eventId)}`;
}

function fmtCertDate(date) {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function fmtCertDateTime(date) {
  if (!date) return "-";
  return new Date(date).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

// Sanitize text to WinAnsi-safe ASCII for PDF Type1 standard fonts (Helvetica / Courier)
function sanitizePdfText(input) {
  return String(input ?? "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00B7/g, "\xB7")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E\xB7]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapePdfString(str) {
  return str.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

// Approximate character advance widths (in 1/1000 em) for accurate centering & right-alignment
function estimateTextWidth(text, fontKey, fontSize, charSpacing = 0) {
  if (!text) return 0;
  let units = 0;
  if (fontKey === "F3") {
    // Courier-Bold is fixed-width 600 units/char
    units = text.length * 600;
  } else {
    const boldBoost = fontKey === "F2" ? 1.05 : 1.0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      let w = 556;
      if (ch === " ") w = 278;
      else if ("ilI1.,:;'|!".includes(ch)) w = 278;
      else if ("fjrt()[]{}-/".includes(ch)) w = 340;
      else if ("MWmw@%".includes(ch)) w = 850;
      else if (ch >= "A" && ch <= "Z") w = 680;
      else if (ch >= "0" && ch <= "9") w = 556;
      else if (ch === "\xB7") w = 278;
      units += w * boldBoost;
    }
  }
  return (units / 1000) * fontSize + Math.max(0, text.length - 1) * charSpacing;
}

function truncateToWidth(text, fontKey, fontSize, maxWidth, charSpacing = 0) {
  const clean = sanitizePdfText(text);
  if (estimateTextWidth(clean, fontKey, fontSize, charSpacing) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && estimateTextWidth(out + "...", fontKey, fontSize, charSpacing) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.trimEnd() + "...";
}

function hexToRgbOps(hex) {
  const clean = hex.replace("#", "");
  const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(4);
  const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(4);
  const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(4);
  return `${r} ${g} ${b}`;
}

function roundedRectPath(x, y, w, h, r) {
  const k = 0.5522847498 * r;
  const x2 = x + w;
  const y2 = y + h;
  return [
    `${(x + r).toFixed(2)} ${y.toFixed(2)} m`,
    `${(x2 - r).toFixed(2)} ${y.toFixed(2)} l`,
    `${(x2 - r + k).toFixed(2)} ${y.toFixed(2)} ${x2.toFixed(2)} ${(y + r - k).toFixed(2)} ${x2.toFixed(2)} ${(y + r).toFixed(2)} c`,
    `${x2.toFixed(2)} ${(y2 - r).toFixed(2)} l`,
    `${x2.toFixed(2)} ${(y2 - r + k).toFixed(2)} ${(x2 - r + k).toFixed(2)} ${y2.toFixed(2)} ${(x2 - r).toFixed(2)} ${y2.toFixed(2)} c`,
    `${(x + r).toFixed(2)} ${y2.toFixed(2)} l`,
    `${(x + r - k).toFixed(2)} ${y2.toFixed(2)} ${x.toFixed(2)} ${(y2 - r + k).toFixed(2)} ${x.toFixed(2)} ${(y2 - r).toFixed(2)} c`,
    `${x.toFixed(2)} ${(y + r).toFixed(2)} l`,
    `${x.toFixed(2)} ${(y + r - k).toFixed(2)} ${(x + r - k).toFixed(2)} ${y.toFixed(2)} ${(x + r).toFixed(2)} ${y.toFixed(2)} c`,
    "h",
  ].join("\n");
}

/**
 * Pure-Node.js zero-dependency PDF 1.4 certificate generator.
 * Uses built-in PDF Type1 fonts (Helvetica, Helvetica-Bold, Courier-Bold) so no external
 * font files or ESM packages are required in serverless environments like Vercel.
 */
function buildCertificatePdfBuffer({ registration, student, event, venueName, verifyUrl }) {
  const certCode = getCertificateCode(registration._id, student._id, event._id);

  // Landscape A4 in PDF points (origin is bottom-left; helper topY converts top-down coords)
  const W = 841.89;
  const H = 595.28;
  const yFromTop = (top) => H - top;

  const ops = [];

  const drawText = ({
    text,
    font = "F1",
    size = 12,
    color = "#FFFFFF",
    topY,
    x = 0,
    width = W,
    align = "left",
    charSpacing = 0,
    maxWidth = null,
  }) => {
    const raw = maxWidth
      ? truncateToWidth(text, font, size, maxWidth, charSpacing)
      : sanitizePdfText(text);
    const textW = estimateTextWidth(raw, font, size, charSpacing);
    let drawX = x;
    if (align === "center") drawX = x + (width - textW) / 2;
    else if (align === "right") drawX = x + width - textW;
    const baselineY = yFromTop(topY + size * 0.78);

    ops.push("BT");
    ops.push(`/${font} ${size.toFixed(2)} Tf`);
    if (charSpacing) ops.push(`${charSpacing.toFixed(2)} Tc`);
    ops.push(`${hexToRgbOps(color)} rg`);
    ops.push(`1 0 0 1 ${drawX.toFixed(2)} ${baselineY.toFixed(2)} Tm`);
    ops.push(`(${escapePdfString(raw)}) Tj`);
    if (charSpacing) ops.push("0 Tc");
    ops.push("ET");
  };

  // Deep slate-navy background
  ops.push(`${hexToRgbOps("#090D16")} rg`);
  ops.push(`0 0 ${W.toFixed(2)} ${H.toFixed(2)} re f`);

  // Top & bottom teal accent bars
  ops.push(`${hexToRgbOps("#2DD4BF")} rg`);
  ops.push(`0 ${(H - 8).toFixed(2)} ${W.toFixed(2)} 8 re f`);
  ops.push(`0 0 ${W.toFixed(2)} 8 re f`);

  // Outer & inner decorative rounded frame borders
  ops.push("q");
  ops.push(`1.5 w ${hexToRgbOps("#1B5E5B")} RG`);
  ops.push(roundedRectPath(28, 28, W - 56, H - 56, 12));
  ops.push("S");
  ops.push(`0.75 w ${hexToRgbOps("#273244")} RG`);
  ops.push(roundedRectPath(38, 38, W - 76, H - 76, 8));
  ops.push("S");
  ops.push("Q");

  // Top brand eyebrow
  drawText({
    text: "ORCHESTR  \xB7  CAMPUS EVENT OPERATIONS",
    font: "F2",
    size: 10.5,
    color: "#5EEAD4",
    topY: 68,
    x: 60,
    width: W - 120,
    align: "center",
    charSpacing: 2.5,
  });

  // Main heading
  drawText({
    text: "CERTIFICATE OF ATTENDANCE",
    font: "F2",
    size: 33,
    color: "#FFFFFF",
    topY: 98,
    x: 60,
    width: W - 120,
    align: "center",
    charSpacing: 1.2,
  });

  // Teal divider line
  ops.push("q");
  ops.push(`2 w ${hexToRgbOps("#2DD4BF")} RG`);
  const divY = yFromTop(148);
  ops.push(`${(W / 2 - 90).toFixed(2)} ${divY.toFixed(2)} m ${(W / 2 + 90).toFixed(2)} ${divY.toFixed(2)} l S`);
  ops.push("Q");

  // Subtitle
  drawText({
    text: "This is proudly presented to",
    font: "F1",
    size: 13,
    color: "#94A3B8",
    topY: 168,
    x: 60,
    width: W - 120,
    align: "center",
  });

  // Student Name
  drawText({
    text: student.name || "Student",
    font: "F2",
    size: 31,
    color: "#5EEAD4",
    topY: 194,
    x: 60,
    width: W - 120,
    align: "center",
    maxWidth: W - 140,
  });

  // Student Department & Email
  drawText({
    text: `${student.department || "Campus"} Department  \xB7  ${student.email || ""}`,
    font: "F1",
    size: 11.5,
    color: "#CBD5E1",
    topY: 237,
    x: 60,
    width: W - 120,
    align: "center",
    maxWidth: W - 140,
  });

  // Event recognition line
  drawText({
    text: "for verified in-person attendance and active participation in",
    font: "F1",
    size: 13,
    color: "#94A3B8",
    topY: 272,
    x: 60,
    width: W - 120,
    align: "center",
  });

  // Event Title
  drawText({
    text: event.title || "Campus Event",
    font: "F2",
    size: 22,
    color: "#FFFFFF",
    topY: 298,
    x: 80,
    width: W - 160,
    align: "center",
    maxWidth: W - 160,
  });

  // Club & Venue metadata pill box
  const boxW = 600;
  const boxH = 68;
  const boxX = (W - boxW) / 2;
  const boxTopY = 348;
  const boxPdfY = yFromTop(boxTopY + boxH);

  ops.push("q");
  ops.push(`1 w ${hexToRgbOps("#111827")} rg ${hexToRgbOps("#1E293B")} RG`);
  ops.push(roundedRectPath(boxX, boxPdfY, boxW, boxH, 10));
  ops.push("B");
  ops.push("Q");

  const colW = boxW / 3;
  const cols = [
    { label: "ORGANIZED BY", value: event.clubName || "Campus Club" },
    { label: "VENUE", value: venueName || "Campus Venue" },
    { label: "EVENT DATE", value: fmtCertDate(event.startTime) },
  ];

  cols.forEach((col, i) => {
    const cx = boxX + i * colW;
    if (i > 0) {
      ops.push("q");
      ops.push(`0.75 w ${hexToRgbOps("#334155")} RG`);
      ops.push(
        `${cx.toFixed(2)} ${yFromTop(boxTopY + 14).toFixed(2)} m ${cx.toFixed(2)} ${yFromTop(boxTopY + 54).toFixed(2)} l S`
      );
      ops.push("Q");
    }
    drawText({
      text: col.label,
      font: "F2",
      size: 8.5,
      color: "#64748B",
      topY: boxTopY + 15,
      x: cx + 10,
      width: colW - 20,
      align: "center",
      charSpacing: 0.8,
    });
    drawText({
      text: col.value,
      font: "F2",
      size: 11.5,
      color: "#F8FAFC",
      topY: boxTopY + 34,
      x: cx + 10,
      width: colW - 20,
      align: "center",
      maxWidth: colW - 24,
    });
  });

  // Footer divider line
  const footerY = 456;
  ops.push("q");
  ops.push(`0.75 w ${hexToRgbOps("#1E293B")} RG`);
  const fLineY = yFromTop(footerY - 12);
  ops.push(`74 ${fLineY.toFixed(2)} m ${(W - 74).toFixed(2)} ${fLineY.toFixed(2)} l S`);
  ops.push("Q");

  // Left: Verified door check-in seal
  drawText({
    text: "DOOR QR CHECK-IN VERIFIED",
    font: "F2",
    size: 9,
    color: "#5EEAD4",
    topY: footerY,
    x: 74,
    charSpacing: 0.9,
  });
  drawText({
    text: fmtCertDateTime(registration.checkedInAt),
    font: "F1",
    size: 10.5,
    color: "#CBD5E1",
    topY: footerY + 16,
    x: 74,
  });
  drawText({
    text: `Registration Ref: ${registration._id}`,
    font: "F1",
    size: 9,
    color: "#64748B",
    topY: footerY + 33,
    x: 74,
  });

  // Right: Cryptographic HMAC Verification ID
  drawText({
    text: "HMAC-SHA256 VERIFICATION ID",
    font: "F2",
    size: 9,
    color: "#5EEAD4",
    topY: footerY,
    x: W - 364,
    width: 290,
    align: "right",
    charSpacing: 0.9,
  });
  drawText({
    text: certCode,
    font: "F3",
    size: 13,
    color: "#FFFFFF",
    topY: footerY + 16,
    x: W - 364,
    width: 290,
    align: "right",
  });

  const cleanVerifyUrl = verifyUrl ? sanitizePdfText(verifyUrl) : "";
  if (cleanVerifyUrl) {
    drawText({
      text: `Verify online: ${cleanVerifyUrl}`,
      font: "F1",
      size: 7.8,
      color: "#94A3B8",
      topY: footerY + 35,
      x: W - 514,
      width: 440,
      align: "right",
      maxWidth: 440,
    });
  }

  const contentStream = ops.join("\n") + "\n";
  const contentLen = Buffer.byteLength(contentStream, "latin1");

  const safeTitle = escapePdfString(sanitizePdfText(`Certificate of Attendance - ${event.title || "Campus Event"}`));
  const safeSubject = escapePdfString(sanitizePdfText(`Verified Attendance Certificate (${certCode})`));

  // Build PDF objects (1: Catalog, 2: Pages, 3: Page, 4: Content, 5..7: Fonts, 8: Info, optional 9: Link Annot)
  const hasLink = Boolean(cleanVerifyUrl);
  const annotsEntry = hasLink ? " /Annots [9 0 R]" : "";

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> /Contents 4 0 R${annotsEntry} >>\nendobj\n`,
    `4 0 obj\n<< /Length ${contentLen} >>\nstream\n${contentStream}endstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
    "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
    `8 0 obj\n<< /Title (${safeTitle}) /Author (Orchestr Campus Operations) /Subject (${safeSubject}) /Producer (Orchestr Certificate Engine) >>\nendobj\n`,
  ];

  if (hasLink) {
    const linkBottom = yFromTop(footerY + 48).toFixed(2);
    const linkTop = yFromTop(footerY + 32).toFixed(2);
    objects.push(
      `9 0 obj\n<< /Type /Annot /Subtype /Link /Rect [${(W - 514).toFixed(2)} ${linkBottom} ${(W - 74).toFixed(2)} ${linkTop}] /Border [0 0 0] /A << /S /URI /URI (${escapePdfString(cleanVerifyUrl)}) >> >>\nendobj\n`
    );
  }

  const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const parts = [header];
  const offsets = [0];
  let cursor = Buffer.byteLength(header, "latin1");

  for (const obj of objects) {
    offsets.push(cursor);
    parts.push(obj);
    cursor += Buffer.byteLength(obj, "latin1");
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(xrefLines.join(""), trailer);

  return Buffer.from(parts.join(""), "latin1");
}

/**
 * Creates a styled landscape A4 PDF certificate as a Node.js Readable stream.
 * Pipe directly to `res` with `stream.pipe(res)` — zero temporary files and zero external deps.
 */
function createCertificatePdfStream(payload) {
  const pdfBuffer = buildCertificatePdfBuffer(payload);
  return Readable.from([pdfBuffer]);
}

module.exports = {
  createCertificatePdfStream,
  buildCertificatePdfBuffer,
  generateCertificateHash,
  getCertificateCode,
};
