import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { paiseToRupeesString } from "@/lib/money";
import { buildUpiDeepLink } from "@/lib/upi";

function asciiSafe(text: string): string {
  // pdf-lib StandardFonts (WinAnsi) cannot render '₹', so format as "Rs." in PDFs cleanly
  return text.replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, " ");
}

function pdfMoney(paise: bigint): string {
  return `Rs.${paiseToRupeesString(paise)}`;
}

export async function generateInvoicePdf(params: {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopGstin: string | null;
  upiVpa: string;
  upiPayeeName: string;
  invoiceNumber: string;
  createdAt: Date;
  dueDate: Date | null;
  customerName: string;
  customerPhone: string;
  customerGstin: string | null;
  customerAddress: string | null;
  pricingTier: string;
  isInterState: boolean;
  items: Array<{
    itemNameSnapshot: string;
    skuSnapshot: string;
    hsnSnapshot: string;
    quantity: number;
    unitPricePaise: bigint;
    taxablePaise: bigint;
    gstPercent: number;
    cgstPaise: bigint;
    sgstPaise: bigint;
    igstPaise: bigint;
    lineTotalPaise: bigint;
  }>;
  subtotalPaise: bigint;
  discountPaise: bigint;
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  grandTotalPaise: bigint;
  paidPaise: bigint;
  duePaise: bigint;
  lateFeePolicyMsg: string | null;
  footerNote: string | null;
  irn?: string | null;
  ackNo?: string | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = 800;
  const left = 40;
  const right = 555;

  page.drawText(asciiSafe(params.shopName), {
    x: left,
    y,
    size: 16,
    font: bold,
    color: rgb(0.11, 0.25, 0.65),
  });
  page.drawText("TAX INVOICE", {
    x: 450,
    y,
    size: 14,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  y -= 16;
  page.drawText(asciiSafe(params.shopAddress), { x: left, y, size: 9, font });
  page.drawText(`Invoice #: ${params.invoiceNumber}`, {
    x: 390,
    y,
    size: 9,
    font: bold,
  });
  y -= 13;
  page.drawText(
    `Phone: ${params.shopPhone} | GSTIN: ${params.shopGstin || "N/A"}`,
    { x: left, y, size: 9, font }
  );
  page.drawText(`Date: ${params.createdAt.toISOString().slice(0, 10)}`, {
    x: 390,
    y,
    size: 9,
    font,
  });
  y -= 13;
  if (params.dueDate) {
    page.drawText(`Due Date: ${params.dueDate.toISOString().slice(0, 10)}`, {
      x: 390,
      y,
      size: 9,
      font: bold,
    });
  }

  y -= 12;
  page.drawLine({
    start: { x: left, y },
    end: { x: right, y },
    thickness: 1,
    color: rgb(0.8, 0.84, 0.9),
  });
  y -= 16;

  page.drawText("Billed To:", { x: left, y, size: 9, font: bold });
  y -= 13;
  page.drawText(asciiSafe(`${params.customerName} (${params.pricingTier})`), {
    x: left,
    y,
    size: 10,
    font: bold,
  });
  y -= 13;
  page.drawText(
    asciiSafe(
      `Phone: ${params.customerPhone}${params.customerGstin ? ` | GSTIN: ${params.customerGstin}` : ""}`
    ),
    { x: left, y, size: 9, font }
  );
  if (params.customerAddress) {
    y -= 12;
    page.drawText(asciiSafe(params.customerAddress), {
      x: left,
      y,
      size: 9,
      font,
    });
  }

  y -= 20;
  // Table header
  page.drawRectangle({
    x: left,
    y: y - 4,
    width: right - left,
    height: 18,
    color: rgb(0.94, 0.96, 0.99),
  });
  page.drawText("Item / SKU", { x: left + 4, y, size: 8, font: bold });
  page.drawText("HSN", { x: 245, y, size: 8, font: bold });
  page.drawText("Qty", { x: 295, y, size: 8, font: bold });
  page.drawText("Rate", { x: 330, y, size: 8, font: bold });
  page.drawText("GST%", { x: 395, y, size: 8, font: bold });
  page.drawText("Tax", { x: 435, y, size: 8, font: bold });
  page.drawText("Total", { x: 500, y, size: 8, font: bold });
  y -= 18;

  for (const item of params.items.slice(0, 24)) {
    const tax = item.cgstPaise + item.sgstPaise + item.igstPaise;
    page.drawText(asciiSafe(item.itemNameSnapshot.slice(0, 38)), {
      x: left + 4,
      y,
      size: 8,
      font,
    });
    page.drawText(item.hsnSnapshot.slice(0, 8), { x: 245, y, size: 8, font });
    page.drawText(String(item.quantity), { x: 298, y, size: 8, font });
    page.drawText(pdfMoney(item.unitPricePaise), { x: 330, y, size: 8, font });
    page.drawText(`${item.gstPercent}%`, { x: 398, y, size: 8, font });
    page.drawText(pdfMoney(tax), { x: 435, y, size: 8, font });
    page.drawText(pdfMoney(item.lineTotalPaise), {
      x: 495,
      y,
      size: 8,
      font: bold,
    });
    y -= 15;
  }

  y -= 8;
  page.drawLine({
    start: { x: left, y },
    end: { x: right, y },
    thickness: 0.8,
    color: rgb(0.8, 0.84, 0.9),
  });
  y -= 18;

  // Totals block on right + UPI QR on left
  const qrAmount =
    params.duePaise > 0n ? params.duePaise : params.grandTotalPaise;
  if (params.upiVpa) {
    const upiUri = buildUpiDeepLink({
      vpa: params.upiVpa,
      payeeName: params.upiPayeeName,
      amountPaise: qrAmount,
      transactionRef: params.invoiceNumber,
      transactionNote: `Bill ${params.invoiceNumber}`,
    });
    const qrDataUrl = await QRCode.toDataURL(upiUri, { margin: 1, width: 110 });
    const qrBase64 = qrDataUrl.split(",")[1]!;
    const qrImage = await doc.embedPng(Buffer.from(qrBase64, "base64"));
    page.drawImage(qrImage, { x: left, y: y - 75, width: 85, height: 85 });
    page.drawText(asciiSafe(`Scan to Pay via UPI (${params.upiVpa})`), {
      x: left,
      y: y - 88,
      size: 8,
      font: bold,
    });
  }

  const txX = 360;
  page.drawText(`Taxable Value: ${pdfMoney(params.taxablePaise)}`, {
    x: txX,
    y,
    size: 9,
    font,
  });
  y -= 13;
  if (params.discountPaise > 0n) {
    page.drawText(`Discount: -${pdfMoney(params.discountPaise)}`, {
      x: txX,
      y,
      size: 9,
      font,
    });
    y -= 13;
  }
  if (params.isInterState) {
    page.drawText(`IGST: ${pdfMoney(params.igstPaise)}`, {
      x: txX,
      y,
      size: 9,
      font,
    });
    y -= 13;
  } else {
    page.drawText(
      `CGST: ${pdfMoney(params.cgstPaise)} | SGST: ${pdfMoney(params.sgstPaise)}`,
      { x: txX, y, size: 9, font }
    );
    y -= 13;
  }
  page.drawText(`Grand Total: ${pdfMoney(params.grandTotalPaise)}`, {
    x: txX,
    y,
    size: 11,
    font: bold,
  });
  y -= 14;
  page.drawText(`Paid: ${pdfMoney(params.paidPaise)}`, {
    x: txX,
    y,
    size: 9,
    font,
  });
  y -= 13;
  page.drawText(`Balance Due: ${pdfMoney(params.duePaise)}`, {
    x: txX,
    y,
    size: 10,
    font: bold,
    color: params.duePaise > 0n ? rgb(0.72, 0.11, 0.11) : rgb(0.08, 0.5, 0.24),
  });

  // Late fee notice, optional IRN & footer
  let fy = 95;
  if (params.irn) {
    page.drawText(
      asciiSafe(
        `IRN: ${params.irn}${params.ackNo ? ` | Ack: ${params.ackNo}` : ""}`
      ),
      {
        x: left,
        y: fy + 14,
        size: 7.5,
        font: bold,
        color: rgb(0.11, 0.25, 0.65),
      }
    );
  }
  if (params.lateFeePolicyMsg) {
    page.drawText(asciiSafe(params.lateFeePolicyMsg), {
      x: left,
      y: fy,
      size: 8,
      font: bold,
      color: rgb(0.55, 0.25, 0.05),
    });
    fy -= 14;
  }
  if (params.footerNote) {
    page.drawText(asciiSafe(params.footerNote), {
      x: left,
      y: fy,
      size: 8,
      font,
      color: rgb(0.35, 0.4, 0.48),
    });
  }

  return doc.save();
}

export async function generateLedgerPdf(params: {
  shopName: string;
  customerName: string;
  customerPhone: string;
  openingBalancePaise: bigint;
  currentBalancePaise: bigint;
  entries: Array<{
    createdAt: Date;
    entryType: string;
    description: string;
    debitPaise: bigint;
    creditPaise: bigint;
    balanceAfterPaise: bigint;
  }>;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = 800;
  page.drawText(
    asciiSafe(`${params.shopName} - Customer Udhaar Khata Statement`),
    {
      x: 40,
      y,
      size: 14,
      font: bold,
      color: rgb(0.11, 0.25, 0.65),
    }
  );
  y -= 18;
  page.drawText(
    asciiSafe(`Customer: ${params.customerName} (${params.customerPhone})`),
    {
      x: 40,
      y,
      size: 10,
      font: bold,
    }
  );
  y -= 14;
  page.drawText(
    `Opening Balance: ${pdfMoney(params.openingBalancePaise)} | Current Balance Due: ${pdfMoney(params.currentBalancePaise)}`,
    { x: 40, y, size: 9, font }
  );
  y -= 22;

  page.drawRectangle({
    x: 40,
    y: y - 4,
    width: 515,
    height: 18,
    color: rgb(0.94, 0.96, 0.99),
  });
  page.drawText("Date", { x: 44, y, size: 8, font: bold });
  page.drawText("Type", { x: 105, y, size: 8, font: bold });
  page.drawText("Description", { x: 185, y, size: 8, font: bold });
  page.drawText("Debit (+)", { x: 355, y, size: 8, font: bold });
  page.drawText("Credit (-)", { x: 425, y, size: 8, font: bold });
  page.drawText("Balance", { x: 495, y, size: 8, font: bold });
  y -= 18;

  for (const e of params.entries) {
    if (y < 60) {
      page = doc.addPage([595.28, 841.89]);
      y = 800;
    }
    page.drawText(e.createdAt.toISOString().slice(0, 10), {
      x: 44,
      y,
      size: 8,
      font,
    });
    page.drawText(e.entryType.slice(0, 14), { x: 105, y, size: 7.5, font });
    page.drawText(asciiSafe(e.description.slice(0, 32)), {
      x: 185,
      y,
      size: 8,
      font,
    });
    page.drawText(e.debitPaise > 0n ? pdfMoney(e.debitPaise) : "-", {
      x: 355,
      y,
      size: 8,
      font,
    });
    page.drawText(e.creditPaise > 0n ? pdfMoney(e.creditPaise) : "-", {
      x: 425,
      y,
      size: 8,
      font,
    });
    page.drawText(pdfMoney(e.balanceAfterPaise), {
      x: 495,
      y,
      size: 8,
      font: bold,
    });
    y -= 14;
  }

  return doc.save();
}

export async function generatePurchaseListPdf(params: {
  shopName: string;
  items: Array<{
    sku: string;
    itemName: string;
    variantName: string;
    supplierName: string;
    stockQty: number;
    reorderLevel: number;
    suggestedOrderQty: number;
  }>;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = 800;
  page.drawText(
    asciiSafe(`${params.shopName} - Low Stock & Supplier Purchase List`),
    {
      x: 40,
      y,
      size: 13,
      font: bold,
    }
  );
  y -= 16;
  page.drawText(
    `Generated: ${new Date().toISOString().slice(0, 10)} | Items: ${params.items.length}`,
    {
      x: 40,
      y,
      size: 9,
      font,
    }
  );
  y -= 20;

  page.drawRectangle({
    x: 40,
    y: y - 4,
    width: 515,
    height: 18,
    color: rgb(0.94, 0.96, 0.99),
  });
  page.drawText("SKU", { x: 44, y, size: 8, font: bold });
  page.drawText("Product / Variant", { x: 110, y, size: 8, font: bold });
  page.drawText("Supplier", { x: 300, y, size: 8, font: bold });
  page.drawText("Stock", { x: 430, y, size: 8, font: bold });
  page.drawText("Order Qty", { x: 485, y, size: 8, font: bold });
  y -= 18;

  for (const item of params.items) {
    if (y < 60) {
      page = doc.addPage([595.28, 841.89]);
      y = 800;
    }
    page.drawText(item.sku, { x: 44, y, size: 8, font: bold });
    page.drawText(
      asciiSafe(`${item.itemName} - ${item.variantName}`.slice(0, 36)),
      { x: 110, y, size: 8, font }
    );
    page.drawText(asciiSafe(item.supplierName.slice(0, 24)), {
      x: 300,
      y,
      size: 8,
      font,
    });
    page.drawText(`${item.stockQty}/${item.reorderLevel}`, {
      x: 430,
      y,
      size: 8,
      font,
    });
    page.drawText(String(item.suggestedOrderQty), {
      x: 495,
      y,
      size: 8,
      font: bold,
    });
    y -= 14;
  }

  return doc.save();
}

export async function generateBarcodeLabelsPdf(
  labels: Array<{
    sku: string;
    barcode: string;
    title: string;
    retailPricePaise: bigint;
  }>
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const cols = 3;
  const labelW = 165;
  const labelH = 90;
  let idx = 0;

  for (const lbl of labels) {
    const posOnPage = idx % 21;
    if (idx > 0 && posOnPage === 0) {
      page = doc.addPage([595.28, 841.89]);
    }
    const col = posOnPage % cols;
    const row = Math.floor(posOnPage / cols);
    const x = 35 + col * (labelW + 15);
    const y = 730 - row * (labelH + 12);

    page.drawRectangle({
      x,
      y,
      width: labelW,
      height: labelH,
      borderColor: rgb(0.75, 0.8, 0.88),
      borderWidth: 0.8,
    });

    const qrDataUrl = await QRCode.toDataURL(lbl.barcode || lbl.sku, {
      margin: 0,
      width: 64,
    });
    const qrImg = await doc.embedPng(
      Buffer.from(qrDataUrl.split(",")[1]!, "base64")
    );
    page.drawImage(qrImg, { x: x + 6, y: y + 18, width: 48, height: 48 });

    page.drawText(asciiSafe(lbl.title.slice(0, 20)), {
      x: x + 60,
      y: y + 68,
      size: 7.5,
      font: bold,
    });
    page.drawText(`SKU: ${lbl.sku}`, { x: x + 60, y: y + 54, size: 7.5, font });
    page.drawText(`BC: ${lbl.barcode || lbl.sku}`, {
      x: x + 60,
      y: y + 42,
      size: 7,
      font,
    });
    page.drawText(`MRP: ${pdfMoney(lbl.retailPricePaise)}`, {
      x: x + 60,
      y: y + 24,
      size: 9,
      font: bold,
    });
    idx++;
  }

  return doc.save();
}

/**
 * Generates a compact 80mm (226.77pt wide) thermal POS receipt PDF for shop counters.
 */
export async function generateThermalReceiptPdf(params: {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopGstin: string | null;
  upiVpa: string;
  invoiceNumber: string;
  createdAt: Date;
  customerName: string;
  customerPhone: string;
  isInterState: boolean;
  items: Array<{
    itemNameSnapshot: string;
    quantity: number;
    unitPricePaise: bigint;
    lineTotalPaise: bigint;
  }>;
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  grandTotalPaise: bigint;
  paidPaise: bigint;
  duePaise: bigint;
  irn?: string | null;
  footerNote?: string | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const width = 226.77; // 80mm thermal roll width
  const height = Math.max(
    360,
    250 + params.items.length * 24 + (params.irn ? 24 : 0)
  );
  const page = doc.addPage([width, height]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = height - 20;
  const left = 10;

  page.drawText(asciiSafe(params.shopName.slice(0, 32)), {
    x: left,
    y,
    size: 10,
    font: bold,
  });
  y -= 11;
  page.drawText(asciiSafe(params.shopAddress.slice(0, 42)), {
    x: left,
    y,
    size: 7,
    font,
  });
  y -= 10;
  page.drawText(
    `Ph: ${params.shopPhone} | GSTIN: ${params.shopGstin || "N/A"}`.slice(
      0,
      44
    ),
    {
      x: left,
      y,
      size: 7,
      font,
    }
  );
  y -= 10;
  page.drawLine({
    start: { x: left, y },
    end: { x: width - 10, y },
    thickness: 0.6,
  });
  y -= 12;

  page.drawText(`Bill: ${params.invoiceNumber}`, {
    x: left,
    y,
    size: 8,
    font: bold,
  });
  page.drawText(params.createdAt.toISOString().slice(0, 10), {
    x: 162,
    y,
    size: 7.5,
    font,
  });
  y -= 11;
  page.drawText(
    asciiSafe(
      `To: ${params.customerName} (${params.customerPhone})`.slice(0, 40)
    ),
    {
      x: left,
      y,
      size: 7.5,
      font,
    }
  );
  y -= 10;
  page.drawLine({
    start: { x: left, y },
    end: { x: width - 10, y },
    thickness: 0.6,
  });
  y -= 12;

  page.drawText("Item", { x: left, y, size: 7.5, font: bold });
  page.drawText("Qty", { x: 122, y, size: 7.5, font: bold });
  page.drawText("Total", { x: 165, y, size: 7.5, font: bold });
  y -= 11;

  for (const item of params.items) {
    page.drawText(asciiSafe(item.itemNameSnapshot.slice(0, 22)), {
      x: left,
      y,
      size: 7.5,
      font,
    });
    page.drawText(String(item.quantity), { x: 125, y, size: 7.5, font });
    page.drawText(pdfMoney(item.lineTotalPaise), {
      x: 162,
      y,
      size: 7.5,
      font: bold,
    });
    y -= 10;
    page.drawText(`@ ${pdfMoney(item.unitPricePaise)}`, {
      x: left + 4,
      y,
      size: 6.5,
      font,
      color: rgb(0.35, 0.4, 0.48),
    });
    y -= 11;
  }

  page.drawLine({
    start: { x: left, y },
    end: { x: width - 10, y },
    thickness: 0.6,
  });
  y -= 12;

  page.drawText(`Taxable: ${pdfMoney(params.taxablePaise)}`, {
    x: left,
    y,
    size: 7.5,
    font,
  });
  y -= 10;
  if (params.isInterState) {
    page.drawText(`IGST: ${pdfMoney(params.igstPaise)}`, {
      x: left,
      y,
      size: 7.5,
      font,
    });
  } else {
    page.drawText(
      `CGST: ${pdfMoney(params.cgstPaise)} | SGST: ${pdfMoney(params.sgstPaise)}`,
      {
        x: left,
        y,
        size: 7.5,
        font,
      }
    );
  }
  y -= 12;
  page.drawText(`GRAND TOTAL: ${pdfMoney(params.grandTotalPaise)}`, {
    x: left,
    y,
    size: 9.5,
    font: bold,
  });
  y -= 12;
  page.drawText(
    `Paid: ${pdfMoney(params.paidPaise)} | Due: ${pdfMoney(params.duePaise)}`,
    {
      x: left,
      y,
      size: 8,
      font: bold,
    }
  );
  y -= 12;

  if (params.irn) {
    page.drawText(asciiSafe(`IRN: ${params.irn.slice(0, 38)}`), {
      x: left,
      y,
      size: 6.5,
      font,
    });
    y -= 10;
  }
  if (params.upiVpa) {
    page.drawText(asciiSafe(`UPI: ${params.upiVpa}`), {
      x: left,
      y,
      size: 7,
      font,
    });
    y -= 10;
  }
  if (params.footerNote) {
    page.drawText(asciiSafe(params.footerNote.slice(0, 42)), {
      x: left,
      y,
      size: 7,
      font,
    });
  }

  return doc.save();
}

/**
 * Generates an A4 Proforma Quotation / Estimate PDF (explicitly marked NOT a Tax Invoice).
 */
export async function generateQuotationPdf(params: {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopGstin: string | null;
  quoteNumber: string;
  createdAt: Date;
  validUntil: Date;
  customerName: string;
  customerPhone: string;
  pricingTier: string;
  isInterState: boolean;
  items: Array<{
    itemNameSnapshot: string;
    skuSnapshot: string;
    hsnSnapshot: string;
    quantity: number;
    unitPricePaise: bigint;
    taxablePaise: bigint;
    gstPercent: number;
    lineTotalPaise: bigint;
  }>;
  taxablePaise: bigint;
  discountPaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  grandTotalPaise: bigint;
  notes?: string | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = 800;
  const left = 40;
  const right = 555;

  page.drawText(asciiSafe(params.shopName), {
    x: left,
    y,
    size: 16,
    font: bold,
    color: rgb(0.11, 0.25, 0.65),
  });
  page.drawText("ESTIMATE / QUOTATION", {
    x: 390,
    y,
    size: 13,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  y -= 16;
  page.drawText(asciiSafe(params.shopAddress), { x: left, y, size: 9, font });
  page.drawText(`Quote #: ${params.quoteNumber}`, {
    x: 390,
    y,
    size: 9,
    font: bold,
  });
  y -= 13;
  page.drawText(
    `Phone: ${params.shopPhone} | GSTIN: ${params.shopGstin || "N/A"}`,
    {
      x: left,
      y,
      size: 9,
      font,
    }
  );
  page.drawText(
    `Date: ${params.createdAt.toISOString().slice(0, 10)} | Valid: ${params.validUntil.toISOString().slice(0, 10)}`,
    { x: 390, y, size: 8.5, font }
  );

  y -= 14;
  page.drawLine({
    start: { x: left, y },
    end: { x: right, y },
    thickness: 1,
    color: rgb(0.8, 0.84, 0.9),
  });
  y -= 16;

  page.drawText("Prepared For:", { x: left, y, size: 9, font: bold });
  y -= 13;
  page.drawText(
    asciiSafe(
      `${params.customerName} (${params.pricingTier}) - ${params.customerPhone}`
    ),
    {
      x: left,
      y,
      size: 9.5,
      font: bold,
    }
  );

  y -= 20;
  page.drawRectangle({
    x: left,
    y: y - 4,
    width: right - left,
    height: 18,
    color: rgb(0.94, 0.96, 0.99),
  });
  page.drawText("Item / SKU", { x: left + 4, y, size: 8, font: bold });
  page.drawText("HSN", { x: 260, y, size: 8, font: bold });
  page.drawText("Qty", { x: 310, y, size: 8, font: bold });
  page.drawText("Rate", { x: 350, y, size: 8, font: bold });
  page.drawText("GST%", { x: 420, y, size: 8, font: bold });
  page.drawText("Amount", { x: 485, y, size: 8, font: bold });
  y -= 18;

  for (const item of params.items) {
    if (y < 140) break;
    page.drawText(
      asciiSafe(`${item.itemNameSnapshot} (${item.skuSnapshot})`.slice(0, 40)),
      {
        x: left + 4,
        y,
        size: 8.5,
        font,
      }
    );
    page.drawText(item.hsnSnapshot || "-", { x: 260, y, size: 8, font });
    page.drawText(String(item.quantity), { x: 310, y, size: 8, font });
    page.drawText(pdfMoney(item.unitPricePaise), { x: 350, y, size: 8, font });
    page.drawText(`${item.gstPercent}%`, { x: 420, y, size: 8, font });
    page.drawText(pdfMoney(item.lineTotalPaise), {
      x: 485,
      y,
      size: 8.5,
      font: bold,
    });
    y -= 15;
  }

  y -= 8;
  page.drawLine({ start: { x: 340, y }, end: { x: right, y }, thickness: 0.8 });
  y -= 15;
  page.drawText(`Taxable: ${pdfMoney(params.taxablePaise)}`, {
    x: 360,
    y,
    size: 9,
    font,
  });
  y -= 13;
  if (params.discountPaise > 0n) {
    page.drawText(`Discount: -${pdfMoney(params.discountPaise)}`, {
      x: 360,
      y,
      size: 9,
      font,
    });
    y -= 13;
  }
  if (params.isInterState) {
    page.drawText(`IGST: ${pdfMoney(params.igstPaise)}`, {
      x: 360,
      y,
      size: 9,
      font,
    });
    y -= 13;
  } else {
    page.drawText(
      `CGST: ${pdfMoney(params.cgstPaise)} | SGST: ${pdfMoney(params.sgstPaise)}`,
      {
        x: 360,
        y,
        size: 9,
        font,
      }
    );
    y -= 13;
  }
  page.drawText(`Estimated Total: ${pdfMoney(params.grandTotalPaise)}`, {
    x: 360,
    y,
    size: 11,
    font: bold,
  });

  page.drawText(
    "NOTE: Proforma Estimate only — not a GST Tax Invoice. Prices subject to stock availability.",
    {
      x: left,
      y: 70,
      size: 8,
      font: bold,
      color: rgb(0.45, 0.25, 0.05),
    }
  );
  if (params.notes) {
    page.drawText(asciiSafe(params.notes), { x: left, y: 54, size: 8, font });
  }

  return doc.save();
}
