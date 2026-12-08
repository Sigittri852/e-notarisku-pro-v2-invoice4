import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import { getInvoice } from "@/lib/invoice-store";
import { invoiceSubtotal, invoicePpn, invoiceTotal } from "@/lib/invoice";
import { rupiah } from "@/lib/constants";
import { OFFICE, displayDate, displayNotaris } from "@/lib/invoice-template";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const x = await getInvoice(id);
  if (!x) return new NextResponse("Invoice tidak ditemukan", { status: 404 });

  const subtotal = invoiceSubtotal(x);
  const ppnNominal = invoicePpn(x);
  const total = invoiceTotal(x);
  const namaPejabat = displayNotaris(x.namaNotaris);

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;
  const rightX = pageWidth - margin;
  let y = 36;

  // =========================================================
  // 1. HEADER & LOGO
  // =========================================================
  const logoSize = 48;
  const logoGap = 10;
  const leftLogoX = margin;
  const secondLogoX = leftLogoX + logoSize + logoGap;

  const getAssetPng = async (path: string) => {
    const assetUrl = new URL(path, _.url).toString();
    const res = await fetch(assetUrl);
    if (!res.ok) throw new Error(`Gagal memuat asset ${path}`);
    const svg = await res.text();
    const match = svg.match(/<image[^>]+href="data:image\/png;base64,([^"]+)"/);
    if (!match) throw new Error(`Format asset tidak didukung ${path}`);
    return `data:image/png;base64,${match[1]}`;
  };

  const addLogo = async (src: string, xPos: number, yPos: number, size: number) => {
    try {
      const pngData = await getAssetPng(src);
      doc.addImage(pngData, "PNG", xPos, yPos, size, size);
    } catch {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(xPos, yPos, size, size, 8, 8, "F");
      doc.setTextColor(19, 38, 75);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text(src.includes("ippat") ? "IPPAT" : "INI", xPos + size / 2, yPos + size / 2 + 2, { align: "center" });
    }
  };

  await addLogo("/logo-ini.svg", leftLogoX, y + 4, logoSize);
  await addLogo("/logo-ippat.svg", secondLogoX, y + 4, logoSize);

  const officeX = secondLogoX + logoSize + 22;
  const rightColWidth = 115;
  const maxOfficeWidth = rightX - rightColWidth - officeX;

  doc.setTextColor(19, 38, 75);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15.5);
  doc.text("KANTOR NOTARIS", officeX, y + 20);

  doc.setFontSize(13.5);
  const nameLines = doc.splitTextToSize(`PPAT ${namaPejabat}`, maxOfficeWidth);
  doc.text(nameLines, officeX, y + 38);

  let infoY = y + 39 + nameLines.length * 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(39, 55, 83);
  const addressLines = doc.splitTextToSize(OFFICE.address, maxOfficeWidth);
  doc.text(addressLines, officeX, infoY);
  let contactY = infoY + addressLines.length * 11;
  doc.text(`Telepon: ${OFFICE.phone}`, officeX, contactY);
  doc.text(`Email: ${OFFICE.email}`, officeX, contactY + 12);

  let ry = y + 10;
  const rightRow = (label: string, value: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(53, 82, 126);
    doc.text(label, rightX, ry, { align: "right" });
    ry += 12;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(19, 38, 75);
    doc.text(value || "-", rightX, ry, { align: "right" });
    ry += 17;
  };
  rightRow("NO. INVOICE", x.nomor);
  rightRow("TANGGAL", displayDate(x.tanggal));
  rightRow("JATUH TEMPO", displayDate(x.jatuhTempo));

  y = Math.max(contactY + 20, ry + 6);
  doc.setDrawColor(7, 93, 229);
  doc.setLineWidth(2.2);
  doc.line(margin, y, rightX, y);

  // =========================================================
  // 2. META KLIEN & REFERENSI AKTA
  // =========================================================
  y += 22;
  const half = contentWidth / 2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(53, 82, 126);
  doc.text("DITAGIHKAN KEPADA", margin, y);
  doc.text("REFERENSI AKTA", margin + half, y);

  y += 15;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(19, 38, 75);
  doc.text(x.pelanggan || "-", margin, y);
  doc.text(x.nomorAkta || "-", margin + half, y);

  y += 14;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(39, 55, 83);
  doc.text(x.nik || "-", margin, y);
  doc.text(x.jenisAkta || "-", margin + half, y);

  y += 14;
  const alamatLines = doc.splitTextToSize(x.alamat || "-", half - 14);
  doc.text(alamatLines, margin, y);
  doc.text(x.kategori || "NOTARIS / PPAT", margin + half, y);
  y += Math.max(14, alamatLines.length * 12);

  // =========================================================
  // 3. REFERENSI NILAI TRANSAKSI & PAJAK
  // =========================================================
  const adaDataPajak =
    (x.nilaiTransaksi || 0) > 0 ||
    (x.njop || 0) > 0 ||
    (x.sspPph || 0) > 0 ||
    (x.sspdBphtb || 0) > 0;

  if (adaDataPajak) {
    y += 10;
    doc.setFillColor(245, 248, 253);
    doc.roundedRect(margin, y, contentWidth, 46, 6, 6, "F");
    const w = contentWidth / 4;
    const refRow = (i: number, label: string, value: number) => {
      const cx = margin + 12 + i * w;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(53, 82, 126);
      doc.text(label, cx, y + 16);
      doc.setFontSize(9.5);
      doc.setTextColor(19, 38, 75);
      doc.text(rupiah(value), cx, y + 32);
    };
    refRow(0, "NILAI TRANSAKSI", x.nilaiTransaksi || 0);
    refRow(1, "NJOP PBB", x.njop || 0);
    refRow(2, "SSP PPh", x.sspPph || 0);
    refRow(3, "SSPD BPHTB", x.sspdBphtb || 0);
    y += 50;
  }

  // =========================================================
  // 4. TABEL RINCIAN TAGIHAN (KOLOM LEBAR & ANTI-TUMPUK)
  // =========================================================
  y += 14;
  const tableX = margin;
  const tableW = contentWidth;
  const headerH = 24;

  // Posisi X tiap kolom (rata kanan untuk angka)
  const colNoX = tableX + 10;
  const colDescX = tableX + 38;
  const colQtyX = tableX + tableW - 215;
  const colPriceX = tableX + tableW - 115;
  const colTotalX = tableX + tableW - 12;
  const descMaxWidth = colQtyX - colDescX - 24;

  doc.setFillColor(7, 93, 229);
  doc.rect(tableX, y, tableW, headerH, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("NO", colNoX, y + 16);
  doc.text("URAIAN", colDescX, y + 16);
  doc.text("QTY", colQtyX, y + 16, { align: "right" });
  doc.text("HARGA", colPriceX, y + 16, { align: "right" });
  doc.text("JUMLAH", colTotalX, y + 16, { align: "right" });
  y += headerH;

  const drawRow = (no: number, description: string, qty: number, price: number) => {
    const descLines = doc.splitTextToSize(description || "-", descMaxWidth);
    const currentRowH = Math.max(24, descLines.length * 12 + 12);

    if (y + currentRowH > pageHeight - 80) {
      doc.addPage();
      y = margin;
    }

    doc.setTextColor(19, 38, 75);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.text(String(no), colNoX, y + 15);
    doc.text(descLines, colDescX, y + 15);
    doc.text(String(qty), colQtyX, y + 15, { align: "right" });
    doc.text(rupiah(price), colPriceX, y + 15, { align: "right" });
    doc.text(rupiah((qty || 0) * (price || 0)), colTotalX, y + 15, { align: "right" });

    doc.setDrawColor(219, 229, 242);
    doc.setLineWidth(0.7);
    doc.line(tableX, y + currentRowH, tableX + tableW, y + currentRowH);
    y += currentRowH;
  };

  x.items.forEach((it, i) => drawRow(i + 1, it.description, it.qty, it.price));
  let no = x.items.length;
  if ((x.sspPph || 0) > 0) {
    no += 1;
    drawRow(no, "Pajak SSP (PPh)", 1, x.sspPph || 0);
  }
  if ((x.sspdBphtb || 0) > 0) {
    no += 1;
    drawRow(no, "Pajak SSPD (BPHTB)", 1, x.sspdBphtb || 0);
  }

  // =========================================================
  // 5. CATATAN & RINGKASAN TOTAL
  // =========================================================
  y += 18;
  if (y > pageHeight - 140) {
    doc.addPage();
    y = margin;
  }

  const totalsX = margin + 275;
  let ty = y;
  const totalLine = (label: string, value: string, big = false) => {
    doc.setFont("helvetica", big ? "bold" : "normal");
    doc.setFontSize(big ? 13.5 : 9.5);
    doc.setTextColor(19, 38, 75);
    doc.text(label, totalsX, ty);
    doc.text(value, rightX, ty, { align: "right" });
    ty += big ? 20 : 16;
  };

  totalLine("SUBTOTAL", rupiah(subtotal));
  totalLine("DISKON", "- " + rupiah(x.diskon));
  totalLine(`PPN (${x.ppnPersen || 0}%)`, rupiah(ppnNominal));
  doc.setDrawColor(7, 93, 229);
  doc.setLineWidth(1.3);
  doc.line(totalsX, ty - 4, rightX, ty - 4);
  ty += 14;
  totalLine("TOTAL", rupiah(total), true);

  // Bersihkan tanda ** dari teks catatan agar tidak tampil mentah
  const cleanCatatan = (x.catatan || "Terima kasih atas kepercayaan Anda.").replace(/\*\*/g, "");
  const noteMaxWidth = 245;
  const noteLines = doc.splitTextToSize(cleanCatatan, noteMaxWidth);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(7, 93, 229);
  doc.text("CATATAN", margin, y);

  let ny = y + 13;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(39, 55, 83);

  for (const line of noteLines) {
    if (ny > pageHeight - 95) {
      doc.addPage();
      ny = margin;
    }
    doc.text(line, margin, ny);
    ny += 10.5;
  }

  ny += 8;
  if (ny > pageHeight - 95) {
    doc.addPage();
    ny = margin;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(19, 38, 75);
  doc.text("METODE PEMBAYARAN", margin, ny);
  ny += 12;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(39, 55, 83);
  doc.text(x.metodePembayaran || "-", margin, ny);

  // =========================================================
  // 6. FOOTER & TANDA TANGAN (DINAMIS MENGHINDARI TUMPUKAN)
  // =========================================================
  const bottomContentY = Math.max(ny, ty);
  let footerY = bottomContentY + 45;

  if (footerY + 40 > pageHeight - 28) {
    doc.addPage();
    footerY = margin + 45;
  } else {
    footerY = Math.max(footerY, pageHeight - 75);
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(39, 55, 83);
  doc.text("Terima kasih atas kepercayaan Anda.", margin, footerY);

  doc.text("Hormat kami,", rightX, footerY - 34, { align: "right" });
  doc.setDrawColor(19, 38, 75);
  doc.setLineWidth(0.8);
  doc.line(rightX - 170, footerY + 2, rightX, footerY + 2);
  doc.setFont("helvetica", "bold");
  doc.text(namaPejabat, rightX, footerY + 16, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.text("Notaris & PPAT", rightX, footerY + 29, { align: "right" });

  const pdfBuffer = Buffer.from(doc.output("arraybuffer"));
  const filename = `Invoice_${(x.nomor || "invoice").replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

  return new NextResponse(pdfBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}