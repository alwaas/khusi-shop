import { paiseToRupeesString } from "@/lib/money";

export interface GstSaleLineInput {
  hsnSnapshot: string;
  quantity: number;
  taxablePaise: bigint;
  gstPercent: number;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  lineTotalPaise: bigint;
  itemNameSnapshot: string;
  unitPricePaise: bigint;
  discountPaise: bigint;
}

export interface GstSaleInput {
  id: string;
  invoiceNumber: string;
  createdAt: Date;
  isInterState: boolean;
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  grandTotalPaise: bigint;
  discountPaise: bigint;
  customerName: string;
  customerPhone: string;
  customerGstin: string | null;
  customerStateCode: string;
  customerAddress: string | null;
  items: GstSaleLineInput[];
}

export interface SellerProfileInput {
  shopName: string;
  shopGstin: string | null;
  shopAddress: string;
  shopPhone: string;
  stateCode: string;
}

function rupeesNum(paise: bigint): number {
  return Number(paiseToRupeesString(paise));
}

function formatGstrDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function formatNicDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Generates official Indian GST Offline Tool compatible GSTR-1 JSON
 * containing B2B, B2CS, and HSN summary tables using exact BigInt paise aggregation.
 */
export function buildGstr1Json(params: {
  sellerGstin: string | null;
  sellerStateCode: string;
  periodTo: Date;
  sales: GstSaleInput[];
}) {
  const mm = String(params.periodTo.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = params.periodTo.getUTCFullYear();
  const fp = `${mm}${yyyy}`;

  const b2bByGstin = new Map<
    string,
    Array<{
      inum: string;
      idt: string;
      val: number;
      pos: string;
      rchrg: "N";
      inv_typ: "R";
      itms: Array<{
        num: number;
        itm_det: {
          rt: number;
          txval: number;
          camt: number;
          samt: number;
          iamt: number;
        };
      }>;
    }>
  >();

  const b2csAgg = new Map<
    string,
    {
      sply_ty: "INTRA" | "INTER";
      pos: string;
      rt: number;
      txvalPaise: bigint;
      camtPaise: bigint;
      samtPaise: bigint;
      iamtPaise: bigint;
    }
  >();

  const hsnAgg = new Map<
    string,
    {
      hsn_sc: string;
      rt: number;
      qty: number;
      valPaise: bigint;
      txvalPaise: bigint;
      camtPaise: bigint;
      samtPaise: bigint;
      iamtPaise: bigint;
    }
  >();

  for (const sale of params.sales) {
    const pos = sale.customerStateCode || params.sellerStateCode || "09";
    const gstin = sale.customerGstin?.trim().toUpperCase() || "";
    const isB2B = gstin.length === 15;

    // Group sale line items by GST rate for B2B itm_det
    const rateMap = new Map<
      number,
      {
        txvalPaise: bigint;
        camtPaise: bigint;
        samtPaise: bigint;
        iamtPaise: bigint;
      }
    >();

    for (const item of sale.items) {
      const rEntry = rateMap.get(item.gstPercent) ?? {
        txvalPaise: 0n,
        camtPaise: 0n,
        samtPaise: 0n,
        iamtPaise: 0n,
      };
      rEntry.txvalPaise += item.taxablePaise;
      rEntry.camtPaise += item.cgstPaise;
      rEntry.samtPaise += item.sgstPaise;
      rEntry.iamtPaise += item.igstPaise;
      rateMap.set(item.gstPercent, rEntry);

      // HSN Summary accumulation
      const hKey = `${item.hsnSnapshot || "8517"}|${item.gstPercent}`;
      const hEntry = hsnAgg.get(hKey) ?? {
        hsn_sc: item.hsnSnapshot || "8517",
        rt: item.gstPercent,
        qty: 0,
        valPaise: 0n,
        txvalPaise: 0n,
        camtPaise: 0n,
        samtPaise: 0n,
        iamtPaise: 0n,
      };
      hEntry.qty += item.quantity;
      hEntry.valPaise += item.lineTotalPaise;
      hEntry.txvalPaise += item.taxablePaise;
      hEntry.camtPaise += item.cgstPaise;
      hEntry.samtPaise += item.sgstPaise;
      hEntry.iamtPaise += item.igstPaise;
      hsnAgg.set(hKey, hEntry);

      if (!isB2B) {
        const splyTy = sale.isInterState ? "INTER" : "INTRA";
        const b2csKey = `${splyTy}|${pos}|${item.gstPercent}`;
        const b2csEntry = b2csAgg.get(b2csKey) ?? {
          sply_ty: splyTy,
          pos,
          rt: item.gstPercent,
          txvalPaise: 0n,
          camtPaise: 0n,
          samtPaise: 0n,
          iamtPaise: 0n,
        };
        b2csEntry.txvalPaise += item.taxablePaise;
        b2csEntry.camtPaise += item.cgstPaise;
        b2csEntry.samtPaise += item.sgstPaise;
        b2csEntry.iamtPaise += item.igstPaise;
        b2csAgg.set(b2csKey, b2csEntry);
      }
    }

    if (isB2B) {
      const invList = b2bByGstin.get(gstin) ?? [];
      const itms = Array.from(rateMap.entries()).map(([rt, v], index) => ({
        num: index + 1,
        itm_det: {
          rt,
          txval: rupeesNum(v.txvalPaise),
          camt: rupeesNum(v.camtPaise),
          samt: rupeesNum(v.samtPaise),
          iamt: rupeesNum(v.iamtPaise),
        },
      }));
      invList.push({
        inum: sale.invoiceNumber,
        idt: formatGstrDate(sale.createdAt),
        val: rupeesNum(sale.grandTotalPaise),
        pos,
        rchrg: "N",
        inv_typ: "R",
        itms,
      });
      b2bByGstin.set(gstin, invList);
    }
  }

  return {
    gstin: params.sellerGstin || "09AABCK0000A1Z5",
    fp,
    version: "GST3.1.6",
    b2b: Array.from(b2bByGstin.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cs: Array.from(b2csAgg.values()).map((entry) => ({
      sply_ty: entry.sply_ty,
      typ: "OE",
      pos: entry.pos,
      rt: entry.rt,
      txval: rupeesNum(entry.txvalPaise),
      camt: rupeesNum(entry.camtPaise),
      samt: rupeesNum(entry.samtPaise),
      iamt: rupeesNum(entry.iamtPaise),
      csamt: 0,
    })),
    hsn: {
      data: Array.from(hsnAgg.values()).map((h, idx) => ({
        num: idx + 1,
        hsn_sc: h.hsn_sc,
        uqc: "PCS",
        qty: h.qty,
        rt: h.rt,
        val: rupeesNum(h.valPaise),
        txval: rupeesNum(h.txvalPaise),
        camt: rupeesNum(h.camtPaise),
        samt: rupeesNum(h.samtPaise),
        iamt: rupeesNum(h.iamtPaise),
        csamt: 0,
      })),
    },
  };
}

/**
 * Builds NIC/IRP Statutory e-Invoice JSON schema v1.1 for a Sale record.
 */
export function buildNicEinvoiceJson(
  seller: SellerProfileInput,
  sale: GstSaleInput
) {
  const buyerGstin = sale.customerGstin?.trim().toUpperCase() || "URP";
  const supTyp = buyerGstin === "URP" ? "B2C" : "B2B";

  return {
    Version: "1.1",
    TranDtls: {
      TaxSch: "GST",
      SupTyp: supTyp,
      RegRev: "N",
      IgstOnIntra: "N",
    },
    DocDtls: {
      Typ: "INV",
      No: sale.invoiceNumber,
      Dt: formatNicDate(sale.createdAt),
    },
    SellerDtls: {
      Gstin: seller.shopGstin || "09AABCK0000A1Z5",
      LglNm: seller.shopName,
      Addr1: seller.shopAddress || "Main Market",
      Loc: "India",
      Pin: 201001,
      Stcd: seller.stateCode || "09",
      Ph: seller.shopPhone,
    },
    BuyerDtls: {
      Gstin: buyerGstin,
      LglNm: sale.customerName,
      Pos: sale.customerStateCode || seller.stateCode || "09",
      Addr1: sale.customerAddress || "Counter / Local",
      Loc: "India",
      Pin: 201001,
      Stcd: sale.customerStateCode || seller.stateCode || "09",
      Ph: sale.customerPhone,
    },
    ItemList: sale.items.map((item, idx) => ({
      SlNo: String(idx + 1),
      PrdDesc: item.itemNameSnapshot,
      IsServc: "N",
      HsnCd: item.hsnSnapshot || "8517",
      Qty: item.quantity,
      Unit: "PCS",
      UnitPrice: rupeesNum(item.unitPricePaise),
      TotAmt: rupeesNum(item.taxablePaise + item.discountPaise),
      Discount: rupeesNum(item.discountPaise),
      AssAmt: rupeesNum(item.taxablePaise),
      GstRt: item.gstPercent,
      CgstAmt: rupeesNum(item.cgstPaise),
      SgstAmt: rupeesNum(item.sgstPaise),
      IgstAmt: rupeesNum(item.igstPaise),
      TotItemVal: rupeesNum(item.lineTotalPaise),
    })),
    ValDtls: {
      AssVal: rupeesNum(sale.taxablePaise),
      CgstVal: rupeesNum(sale.cgstPaise),
      SgstVal: rupeesNum(sale.sgstPaise),
      IgstVal: rupeesNum(sale.igstPaise),
      Discount: rupeesNum(sale.discountPaise),
      TotInvVal: rupeesNum(sale.grandTotalPaise),
    },
  };
}

export function getEinvoiceAdapterStatus() {
  const configured = Boolean(
    process.env.NIC_EINVOICE_CLIENT_ID && process.env.NIC_EINVOICE_CLIENT_SECRET
  );
  return {
    id: "nic-einvoice",
    name: "GST IRP e-Invoice (NIC / GSP)",
    enabled: configured,
  };
}

/**
 * Submits e-Invoice v1.1 payload to NIC/GSP API only when explicitly configured via env vars.
 * Never fabricates IRNs when disabled.
 */
export async function submitToNicIrp(
  payload: ReturnType<typeof buildNicEinvoiceJson>
): Promise<{
  irn: string;
  ackNo: string;
  ackDate: Date;
  signedQrPayload: string;
}> {
  const clientId = process.env.NIC_EINVOICE_CLIENT_ID;
  const clientSecret = process.env.NIC_EINVOICE_CLIENT_SECRET;
  const baseUrl =
    process.env.NIC_EINVOICE_API_URL || "https://einv-apisandbox.nic.in";

  if (!clientId || !clientSecret) {
    throw new Error(
      "NIC IRP e-Invoicing adapter is disabled. Set NIC_EINVOICE_CLIENT_ID and NIC_EINVOICE_CLIENT_SECRET to enable live IRN generation."
    );
  }

  const res = await fetch(
    `${baseUrl.replace(/\/$/, "")}/eicore/v1.03/Invoice`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        client_id: clientId,
        client_secret: clientSecret,
      },
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    throw new Error(`NIC IRP API failed (${res.status})`);
  }

  const data = (await res.json()) as {
    Irn?: string;
    AckNo?: string | number;
    AckDt?: string;
    SignedQRCode?: string;
  };
  if (!data.Irn || !data.AckNo) {
    throw new Error("NIC IRP API response did not include IRN and AckNo");
  }
  return {
    irn: data.Irn,
    ackNo: String(data.AckNo),
    ackDate: data.AckDt ? new Date(data.AckDt) : new Date(),
    signedQrPayload: data.SignedQRCode ?? "",
  };
}

/**
 * Generates NIC GST E-Way Bill Portal JSON (version 1.0.0823) for wholesale/inter-state dispatches.
 */
export function buildEwayBillJson(params: {
  seller: SellerProfileInput;
  sale: GstSaleInput;
  vehicleNo?: string;
  transMode?: "1" | "2" | "3" | "4";
  distanceKm?: number;
}) {
  const fromState = Number.parseInt(params.seller.stateCode || "09", 10) || 9;
  const toState =
    Number.parseInt(params.sale.customerStateCode || "09", 10) || 9;

  return {
    version: "1.0.0823",
    billLists: [
      {
        userGstin: params.seller.shopGstin || "09AABCK0000A1Z5",
        supplyType: "O",
        subSupplyType: "1",
        docType: "INV",
        docNo: params.sale.invoiceNumber,
        docDate: formatNicDate(params.sale.createdAt),
        fromGstin: params.seller.shopGstin || "09AABCK0000A1Z5",
        fromTrdName: params.seller.shopName,
        fromAddr1: params.seller.shopAddress || "Main Market",
        fromPlace: "Lucknow",
        fromPincode: 226001,
        fromStateCode: fromState,
        actualFromStateCode: fromState,
        toGstin: params.sale.customerGstin?.trim().toUpperCase() || "URP",
        toTrdName: params.sale.customerName,
        toAddr1: params.sale.customerAddress || "Local Counter",
        toPlace: "India",
        toPincode: 226001,
        toStateCode: toState,
        actualToStateCode: toState,
        totalValue: rupeesNum(params.sale.taxablePaise),
        cgstValue: rupeesNum(params.sale.cgstPaise),
        sgstValue: rupeesNum(params.sale.sgstPaise),
        igstValue: rupeesNum(params.sale.igstPaise),
        cessValue: 0,
        totInvValue: rupeesNum(params.sale.grandTotalPaise),
        transMode: params.transMode || "1",
        transDistance: String(Math.max(1, params.distanceKm ?? 15)),
        vehicleNo: (params.vehicleNo || "").toUpperCase(),
        vehicleType: "R",
        itemList: params.sale.items.map((item, idx) => ({
          itemNo: idx + 1,
          productName: item.itemNameSnapshot,
          productDesc: item.itemNameSnapshot,
          hsnCode: Number.parseInt(item.hsnSnapshot || "8517", 10) || 8517,
          quantity: item.quantity,
          qtyUnit: "PCS",
          taxableAmount: rupeesNum(item.taxablePaise),
          cgstRate: params.sale.isInterState ? 0 : item.gstPercent / 2,
          sgstRate: params.sale.isInterState ? 0 : item.gstPercent / 2,
          igstRate: params.sale.isInterState ? item.gstPercent : 0,
          cessRate: 0,
        })),
      },
    ],
  };
}
