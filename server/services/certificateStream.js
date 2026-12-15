const pdfkitMod = require("pdfkit");
const PDFDocument = typeof pdfkitMod === "function" ? pdfkitMod : pdfkitMod.default;
const crypto = require("crypto");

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
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function fmtCertDateTime(date) {
  if (!date) return "—";
  return new Date(date).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Creates a styled landscape A4 PDF certificate as a Node.js Readable stream (PDFDocument).
 * Pipe directly to `res` with `stream.pipe(res)` — zero temporary files on disk.
 */
function createCertificatePdfStream({ registration, student, event, venueName, verifyUrl }) {
  const certCode = getCertificateCode(registration._id, student._id, event._id);

  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 0,
    info: {
      Title: `Certificate of Attendance - ${event.title}`,
      Author: "Orchestr Campus Operations",
      Subject: `Verified Attendance Certificate (${certCode})`,
    },
  });

  const W = doc.page.width; // 841.89
  const H = doc.page.height; // 595.28

  // Deep slate-navy background
  doc.rect(0, 0, W, H).fill("#090D16");

  // Subtle top & bottom gradient accent bars
  doc.rect(0, 0, W, 8).fill("#2DD4BF");
  doc.rect(0, H - 8, W, 8).fill("#2DD4BF");

  // Decorative outer & inner frame borders
  doc.save();
  doc.lineWidth(1.5).strokeColor("#2DD4BF").strokeOpacity(0.45);
  doc.roundedRect(28, 28, W - 56, H - 56, 12).stroke();
  doc.lineWidth(0.75).strokeColor("#94A3B8").strokeOpacity(0.25);
  doc.roundedRect(38, 38, W - 76, H - 76, 8).stroke();
  doc.restore();

  // Subtle corner accents
  doc.save();
  doc.fillColor("#2DD4BF").fillOpacity(0.08);
  doc.circle(90, 90, 70).fill();
  doc.circle(W - 90, H - 90, 85).fill();
  doc.restore();

  // Top brand eyebrow
  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor("#5EEAD4")
    .text("ORCHESTR  ·  CAMPUS EVENT OPERATIONS", 60, 68, {
      width: W - 120,
      align: "center",
      characterSpacing: 3,
    });

  // Main certificate heading
  doc
    .font("Helvetica-Bold")
    .fontSize(34)
    .fillColor("#FFFFFF")
    .text("CERTIFICATE OF ATTENDANCE", 60, 98, {
      width: W - 120,
      align: "center",
      characterSpacing: 1.5,
    });

  // Teal divider line
  doc
    .moveTo(W / 2 - 90, 146)
    .lineTo(W / 2 + 90, 146)
    .lineWidth(2)
    .strokeColor("#2DD4BF")
    .stroke();

  // Subtitle
  doc
    .font("Helvetica")
    .fontSize(13)
    .fillColor("#94A3B8")
    .text("This is proudly presented to", 60, 168, {
      width: W - 120,
      align: "center",
    });

  // Student Name
  doc
    .font("Helvetica-Bold")
    .fontSize(32)
    .fillColor("#5EEAD4")
    .text(student.name || "Student", 60, 194, {
      width: W - 120,
      align: "center",
    });

  // Student Department & Email
  doc
    .font("Helvetica")
    .fontSize(11.5)
    .fillColor("#CBD5E1")
    .text(
      `${student.department || "Campus"} Department  ·  ${student.email || ""}`,
      60,
      236,
      { width: W - 120, align: "center" }
    );

  // Event recognition line
  doc
    .font("Helvetica")
    .fontSize(13)
    .fillColor("#94A3B8")
    .text("for verified in-person attendance and active participation in", 60, 272, {
      width: W - 120,
      align: "center",
    });

  // Event Title
  doc
    .font("Helvetica-Bold")
    .fontSize(22)
    .fillColor("#FFFFFF")
    .text(event.title || "Campus Event", 80, 298, {
      width: W - 160,
      align: "center",
    });

  // Club & Venue metadata pill box
  const boxW = 580;
  const boxX = (W - boxW) / 2;
  const boxY = 348;
  doc.save();
  doc.roundedRect(boxX, boxY, boxW, 68, 10).fillAndStroke("#111827", "#1E293B");
  doc.restore();

  const colW = boxW / 3;
  const cols = [
    { label: "ORGANIZED BY", value: event.clubName || "Campus Club" },
    { label: "VENUE", value: venueName || "Campus Venue" },
    { label: "EVENT DATE", value: fmtCertDate(event.startTime) },
  ];

  cols.forEach((col, i) => {
    const cx = boxX + i * colW;
    if (i > 0) {
      doc
        .moveTo(cx, boxY + 14)
        .lineTo(cx, boxY + 54)
        .lineWidth(0.75)
        .strokeColor("#334155")
        .stroke();
    }
    doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor("#64748B")
      .text(col.label, cx + 10, boxY + 15, {
        width: colW - 20,
        align: "center",
        characterSpacing: 1,
      });
    doc
      .font("Helvetica-Bold")
      .fontSize(11.5)
      .fillColor("#F8FAFC")
      .text(col.value, cx + 10, boxY + 32, {
        width: colW - 20,
        align: "center",
        ellipsis: true,
      });
  });

  // Footer verification block (left: verified check-in, right: HMAC verification ID)
  const footerY = 456;

  doc
    .moveTo(74, footerY - 12)
    .lineTo(W - 74, footerY - 12)
    .lineWidth(0.75)
    .strokeColor("#1E293B")
    .stroke();

  // Left: Verified door check-in seal
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#5EEAD4")
    .text("DOOR QR CHECK-IN VERIFIED", 74, footerY, { characterSpacing: 1 });
  doc
    .font("Helvetica")
    .fontSize(10.5)
    .fillColor("#CBD5E1")
    .text(fmtCertDateTime(registration.checkedInAt), 74, footerY + 15);
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor("#64748B")
    .text(`Registration Ref: ${registration._id}`, 74, footerY + 32);

  // Right: Cryptographic HMAC Verification ID
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#5EEAD4")
    .text("HMAC-SHA256 VERIFICATION ID", W - 344, footerY, {
      width: 270,
      align: "right",
      characterSpacing: 1,
    });
  doc
    .font("Courier-Bold")
    .fontSize(13)
    .fillColor("#FFFFFF")
    .text(certCode, W - 344, footerY + 15, {
      width: 270,
      align: "right",
    });

  if (verifyUrl) {
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#94A3B8")
      .text(`Verify online: ${verifyUrl}`, W - 404, footerY + 34, {
        width: 330,
        align: "right",
        link: verifyUrl,
      });
  }

  doc.end();
  return doc;
}

module.exports = {
  createCertificatePdfStream,
  generateCertificateHash,
  getCertificateCode,
};
