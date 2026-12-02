const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");

async function createParticipantPassPdf({ pass, template, qrPayload, logoPath, partnerLogoPath }) {
  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    errorCorrectionLevel: "Q",
    margin: 2,
    width: 220,
    type: "png",
  });

  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "A4",
      margin: 0,
      info: { Title: `${template.eventName} Participant Pass` },
    });
    const chunks = [];
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const pageWidth = pdf.page.width;
    const pageHeight = pdf.page.height;
    const cardX = 40;
    const cardWidth = pageWidth - cardX * 2;
    const cardHeight = 492;
    const cardY = (pageHeight - cardHeight) / 2 - 12;
    const purple = "#341345";
    const ink = "#30243a";
    const muted = "#817a87";
    const accent = template.accentColor;
    const bodyX = cardX + 24;
    const bodyWidth = cardWidth - 48;

    pdf.rect(0, 0, pageWidth, pageHeight).fill(template.backgroundColor || "#f7f5f8");
    pdf.roundedRect(cardX, cardY, cardWidth, cardHeight, 12).fillAndStroke("#ffffff", "#e8e2eb");
    pdf.roundedRect(cardX, cardY, cardWidth, 122, 12).fill(purple);
    pdf.rect(cardX, cardY + 104, cardWidth, 18).fill(purple);

    if (logoPath) {
      pdf.image(logoPath, cardX + 20, cardY + 18, {
        fit: [72, 58],
        align: "center",
        valign: "center",
      });
    }

    const eventNameX = logoPath ? cardX + 108 : cardX + 22;
    const eventNameWidth = cardWidth - (eventNameX - cardX) - 22;
    pdf.fillColor("#ffffff").font("Helvetica-Bold").fontSize(16)
      .text(template.eventName || "Hackathon", eventNameX, cardY + 22, {
        width: eventNameWidth,
        height: 22,
        ellipsis: true,
      });
    pdf.fillColor("#d7cadf").font("Helvetica").fontSize(9)
      .text(
        `${template.organizerName || "Event organiser"} | In association with ${template.partnerName || "Studlyf"}`,
        eventNameX,
        cardY + 47,
        { width: eventNameWidth, height: 22, ellipsis: true }
      );
    pdf.fillColor(accent).font("Helvetica-Bold").fontSize(9)
      .text(template.title || "PARTICIPANT PASS", cardX + 20, cardY + 90, {
        width: cardWidth - 170,
        height: 14,
        ellipsis: true,
      });
    if (partnerLogoPath) {
      const partnerWidth = 132;
      const partnerHeight = 36;
      const partnerX = cardX + cardWidth - partnerWidth - 18;
      const partnerY = cardY + 82;
      pdf.roundedRect(partnerX, partnerY, partnerWidth, partnerHeight, 5).fill("#ffffff");
      pdf.image(partnerLogoPath, partnerX + 7, partnerY + 5, {
        cover: [partnerWidth - 14, partnerHeight - 10],
        align: "center",
        valign: "center",
      });
    }

    const participantY = cardY + 143;
    pdf.fillColor(ink).font("Helvetica-Bold").fontSize(24)
      .text(pass.participantName || "Participant", bodyX, participantY, {
        width: bodyWidth,
        height: 30,
        ellipsis: true,
      });
    pdf.fillColor(muted).font("Helvetica").fontSize(10)
      .text([pass.teamName, pass.role].filter(Boolean).join(" | "), bodyX, participantY + 34, {
        width: bodyWidth,
        height: 18,
        ellipsis: true,
      });
    pdf.moveTo(bodyX, cardY + 207).lineTo(cardX + cardWidth - 24, cardY + 207)
      .strokeColor("#e9e5eb").stroke();

    const metaY = cardY + 224;
    const metaGap = 20;
    const metaWidth = (bodyWidth - metaGap) / 2;
    const eventDateTime = [template.eventDate, template.eventTime].filter(Boolean).join(" | ") || "To be announced";
    const eventDetails = [
      ["EVENT DATE", eventDateTime],
      ["VENUE", template.eventVenue || "To be announced"],
    ];
    eventDetails.forEach(([label, value], index) => {
      const x = bodyX + index * (metaWidth + metaGap);
      pdf.fillColor("#8e8792").font("Helvetica-Bold").fontSize(8).text(label, x, metaY);
      pdf.fillColor(ink).font("Helvetica").fontSize(10)
        .text(value, x, metaY + 12, { width: metaWidth, height: 28, ellipsis: true });
    });
    pdf.moveTo(cardX, cardY + 282).lineTo(cardX + cardWidth, cardY + 282)
      .dash(4, { space: 4 })
      .strokeColor("#d9d3dc")
      .stroke()
      .undash();

    const qrSize = 112;
    const qrX = cardX + 22;
    const qrY = cardY + 302;
    pdf.image(qrBuffer, qrX, qrY, { width: qrSize, height: qrSize });

    const infoX = qrX + qrSize + 22;
    const infoWidth = cardX + cardWidth - 22 - infoX;
    pdf.fillColor("#8e8792").font("Helvetica-Bold").fontSize(8).text("PASS ID", infoX, qrY + 2);
    pdf.fillColor(ink).font("Helvetica-Bold").fontSize(16)
      .text(pass.passId, infoX, qrY + 16, { width: infoWidth, height: 22, ellipsis: true });
    pdf.fillColor("#44364c").font("Helvetica-Bold").fontSize(9)
      .text(pass.checkedInAt ? "Checked in" : "Not yet checked in", infoX, qrY + 43, {
        width: infoWidth,
        height: 14,
      });
    pdf.fillColor(muted).font("Helvetica").fontSize(9)
      .text(template.entryInstructions || "Show this pass at the event entrance.", infoX, qrY + 64, {
        width: infoWidth,
        height: 46,
        ellipsis: true,
      });

    pdf.fillColor(muted).font("Helvetica").fontSize(9)
      .text("Keep a photo ID with this pass for event check-in.", cardX, cardY + cardHeight + 22, {
        width: cardWidth,
        align: "center",
      });
    pdf.end();
  });
}

module.exports = { createParticipantPassPdf };
