// Prescription PDF (pdfkit), laid out like the PrescriptionDoc on DocPdf / Prescription / RoomPdf.
import PDFDocument from 'pdfkit';
import { formatDate, formatTime, rxLine, medName } from '../web/src/ui/format.js';

const GREEN = '#0B9E3A';
const DARK = '#0B6B2B';
const TEXT = '#12261A';
const MUTED = '#4B5F52';
const BORDER = '#D5EBDC';

function drawLogo(doc, x, y, size) {
  const s = size / 40;
  doc.save();
  doc.translate(x, y).scale(s);
  doc.roundedRect(0, 0, 40, 40, 10).fill(GREEN);
  doc.path('M20 9c-7.2 0-13 4.5-13 10 0 3.1 1.8 5.8 4.7 7.7L10.5 32l5.6-3.3c1.2.3 2.5.4 3.9.4 7.2 0 13-4.5 13-10S27.2 9 20 9z').fill('#FFFFFF');
  doc.path('M12.5 19.5h3.5l2-4 3 8 2-4h4.5').lineWidth(2).lineCap('round').lineJoin('round').stroke(GREEN);
  doc.restore();
}

/**
 * buildPrescriptionPdf({ consult, doctor, patient, hospital }) → Promise<Buffer>
 */
export function buildPrescriptionPdf({ consult, doctor, patient, hospital }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: 'Prescription', Author: doctor?.name || 'Aarogya' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 56;
    const right = doc.page.width - 56;
    const width = right - left;

    // Header: doctor + logo, green rule
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(18).text(doctor?.name || 'Doctor', left, 56);
    doc.fillColor(MUTED).font('Helvetica').fontSize(11).text(doctor?.quals || '', left, doc.y + 2);
    doc.text(`Reg. No. ${doctor?.regNo || ''}${doctor?.council ? ` · ${doctor.council}` : ''}`, left, doc.y + 1);
    drawLogo(doc, right - 36, 56, 36);
    const ruleY = Math.max(doc.y + 10, 104);
    doc.moveTo(left, ruleY).lineTo(right, ruleY).lineWidth(2).stroke(GREEN);

    // Facts grid
    const when = consult.rx?.signedAt || consult.call?.endedAt || consult.createdAt;
    const mode = consult.type === 'visit' ? `visit at ${hospital?.name || 'hospital'}` : 'online consultation';
    const complaint = consult.intake ? `${consult.intake.concern} for ${consult.intake.since}` : '';
    let y = ruleY + 16;
    const rows = [
      ['Patient', `${patient?.name || ''}${patient?.age ? `, ${patient.age} years` : ''}${patient?.sex ? ` · ${patient.sex}` : ''}`],
      ['Date', `${formatDate(when)} · ${mode}`],
      ['Complaint', complaint],
    ];
    for (const [k, v] of rows) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(11).text(k, left, y, { width: 90 });
      doc.fillColor(TEXT).text(v, left + 100, y, { width: width - 100 });
      y = doc.y + 6;
    }

    // Rx
    y += 8;
    doc.fillColor(DARK).font('Helvetica-Bold').fontSize(26).text('Rx', left, y);
    y = doc.y + 8;
    const items = consult.rx?.items || [];
    if (consult.rx?.noMedicines || !items.length) {
      doc.fillColor(TEXT).font('Helvetica').fontSize(12).text('No medicines prescribed.', left, y);
      y = doc.y + 10;
    } else {
      items.forEach((it, i) => {
        doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(12).text(`${i + 1}. ${medName(it)}`, left, y);
        doc.font('Helvetica').fontSize(12).text(rxLine(it), left + 14, doc.y + 1);
        y = doc.y + 10;
      });
    }
    if (consult.rx?.advice) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(11).text('Advice: ', left, y, { continued: true });
      doc.fillColor(TEXT).text(consult.rx.advice);
      y = doc.y + 10;
    }

    // Signature block bottom right
    const sigY = Math.max(y + 40, doc.page.height - 170);
    doc.moveTo(right - 200, sigY).lineTo(right, sigY).lineWidth(1).stroke(BORDER);
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(13).text(doctor?.name || '', right - 200, sigY + 8, { width: 200, align: 'right' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(10)
      .text(`Signed digitally · ${formatTime(consult.rx?.signedAt || new Date())}`, right - 200, doc.y + 2, { width: 200, align: 'right' });

    doc.fillColor(MUTED).fontSize(9).text('Made with Aarogya. The store checks this prescription before giving medicines.', left, doc.page.height - 80, { width, align: 'center' });
    doc.end();
  });
}
