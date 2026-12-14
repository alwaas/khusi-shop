import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { writeAuditLog } from "@/server/audit";
import {
  buildNicEinvoiceJson,
  getEinvoiceAdapterStatus,
  submitToNicIrp,
} from "@/server/services/gst-filing.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_ALL_SALES);
    const { id } = await context.params;

    const [setting, sale] = await Promise.all([
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      prisma.sale.findFirst({
        where: { id, branchId: user.branchId },
        include: {
          customer: {
            select: {
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
              address: true,
            },
          },
          items: true,
        },
      }),
    ]);

    if (!sale) {
      throw new AppError(404, "SALE_NOT_FOUND", "Invoice not found");
    }

    const payload = buildNicEinvoiceJson(
      {
        shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
        shopGstin: setting?.shopGstin ?? null,
        shopAddress: setting?.shopAddress || "",
        shopPhone: setting?.shopPhone || "",
        stateCode: setting?.stateCode || "09",
      },
      {
        id: sale.id,
        invoiceNumber: sale.invoiceNumber,
        createdAt: sale.createdAt,
        isInterState: sale.isInterState,
        taxablePaise: sale.taxablePaise,
        cgstPaise: sale.cgstPaise,
        sgstPaise: sale.sgstPaise,
        igstPaise: sale.igstPaise,
        grandTotalPaise: sale.grandTotalPaise,
        discountPaise: sale.discountPaise,
        customerName: sale.customer.name,
        customerPhone: sale.customer.phone,
        customerGstin: sale.customer.gstin,
        customerStateCode: sale.customer.stateCode,
        customerAddress: sale.customer.address,
        items: sale.items,
      }
    );

    if (req.nextUrl.searchParams.get("download") === "1") {
      const safeName = sale.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="einvoice-${safeName}.json"`,
        },
      });
    }

    return jsonOk({
      adapter: getEinvoiceAdapterStatus(),
      irn: sale.irn,
      ackNo: sale.ackNo,
      ackDate: sale.ackDate,
      payload,
    });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_SALE);
    const { id } = await context.params;

    const status = getEinvoiceAdapterStatus();
    if (!status.enabled) {
      throw new AppError(
        501,
        "ADAPTER_DISABLED",
        "NIC IRP e-Invoicing adapter is disabled by default. Configure NIC_EINVOICE_CLIENT_ID and NIC_EINVOICE_CLIENT_SECRET to enable live IRN submission."
      );
    }

    const [setting, sale] = await Promise.all([
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      prisma.sale.findFirst({
        where: { id, branchId: user.branchId },
        include: {
          customer: {
            select: {
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
              address: true,
            },
          },
          items: true,
        },
      }),
    ]);

    if (!sale) {
      throw new AppError(404, "SALE_NOT_FOUND", "Invoice not found");
    }

    if (sale.irn) {
      return jsonOk({
        alreadyGenerated: true,
        irn: sale.irn,
        ackNo: sale.ackNo,
        ackDate: sale.ackDate,
      });
    }

    const payload = buildNicEinvoiceJson(
      {
        shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
        shopGstin: setting?.shopGstin ?? null,
        shopAddress: setting?.shopAddress || "",
        shopPhone: setting?.shopPhone || "",
        stateCode: setting?.stateCode || "09",
      },
      {
        id: sale.id,
        invoiceNumber: sale.invoiceNumber,
        createdAt: sale.createdAt,
        isInterState: sale.isInterState,
        taxablePaise: sale.taxablePaise,
        cgstPaise: sale.cgstPaise,
        sgstPaise: sale.sgstPaise,
        igstPaise: sale.igstPaise,
        grandTotalPaise: sale.grandTotalPaise,
        discountPaise: sale.discountPaise,
        customerName: sale.customer.name,
        customerPhone: sale.customer.phone,
        customerGstin: sale.customer.gstin,
        customerStateCode: sale.customer.stateCode,
        customerAddress: sale.customer.address,
        items: sale.items,
      }
    );

    const irpRes = await submitToNicIrp(payload);

    const updated = await prisma.sale.update({
      where: { id: sale.id },
      data: {
        irn: irpRes.irn,
        ackNo: irpRes.ackNo,
        ackDate: irpRes.ackDate,
        signedQrPayload: irpRes.signedQrPayload,
      },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "EINVOICE_IRN_GENERATED",
      entityType: "SALE",
      entityId: sale.id,
      metadata: { irn: irpRes.irn, ackNo: irpRes.ackNo },
      ipAddress: req.headers.get("x-forwarded-for"),
    });

    return jsonOk({
      irn: updated.irn,
      ackNo: updated.ackNo,
      ackDate: updated.ackDate,
    });
  } catch (err) {
    return jsonError(err);
  }
}
