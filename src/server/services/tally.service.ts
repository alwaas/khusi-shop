import { paiseToRupeesString } from "@/lib/money";

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toTallyDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

export interface TallySaleInput {
  invoiceNumber: string;
  createdAt: Date;
  customerName: string;
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  grandTotalPaise: bigint;
}

export interface TallyPurchaseInput {
  supplierInvNo: string;
  purchaseDate: Date;
  supplierName: string;
  subtotalPaise: bigint;
  gstPaise: bigint;
  grandTotalPaise: bigint;
}

/**
 * Generates a Tally Prime compatible XML ENVELOPE containing Sales and Purchase vouchers.
 */
export function buildTallyVouchersXml(params: {
  companyName: string;
  sales: TallySaleInput[];
  purchases: TallyPurchaseInput[];
}): string {
  const messages: string[] = [];

  for (const s of params.sales) {
    const dt = toTallyDate(s.createdAt);
    const party = escapeXml(s.customerName);
    const inv = escapeXml(s.invoiceNumber);
    const total = paiseToRupeesString(s.grandTotalPaise);
    const taxable = paiseToRupeesString(s.taxablePaise);

    const taxLedgers: string[] = [];
    if (s.cgstPaise > 0n) {
      taxLedgers.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output CGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${paiseToRupeesString(s.cgstPaise)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
    }
    if (s.sgstPaise > 0n) {
      taxLedgers.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output SGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${paiseToRupeesString(s.sgstPaise)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
    }
    if (s.igstPaise > 0n) {
      taxLedgers.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output IGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${paiseToRupeesString(s.igstPaise)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
    }

    messages.push(`
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Sales" ACTION="Create">
          <DATE>${dt}</DATE>
          <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${inv}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${party}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${total}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Sales Account</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${taxable}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>${taxLedgers.join("")}
        </VOUCHER>
      </TALLYMESSAGE>`);
  }

  for (const p of params.purchases) {
    const dt = toTallyDate(p.purchaseDate);
    const party = escapeXml(p.supplierName);
    const inv = escapeXml(p.supplierInvNo);
    const total = paiseToRupeesString(p.grandTotalPaise);
    const sub = paiseToRupeesString(p.subtotalPaise);
    const gst = paiseToRupeesString(p.gstPaise);

    messages.push(`
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Purchase" ACTION="Create">
          <DATE>${dt}</DATE>
          <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${inv}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${party}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${total}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Purchase Account</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${sub}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>${
            p.gstPaise > 0n
              ? `
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Input GST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${gst}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`
              : ""
          }
        </VOUCHER>
      </TALLYMESSAGE>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(params.companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>${messages.join("\n")}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
}
