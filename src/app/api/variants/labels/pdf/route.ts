import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError } from "@/server/errors";
import { generateBarcodeLabelsPdf } from "@/server/pdf/generators";

const schema = z.object({
  variantIds: z.array(z.string()).min(1).max(60),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const { variantIds } = schema.parse(await req.json());
    const variants = await prisma.itemVariant.findMany({
      where: { branchId: user.branchId, id: { in: variantIds } },
      include: { item: true },
    });

    const pdfBytes = await generateBarcodeLabelsPdf(
      variants.map((v) => ({
        sku: v.sku,
        barcode: v.barcode || v.sku,
        title: `${v.item.name} (${v.variantName})`,
        retailPricePaise: v.retailPricePaise,
      }))
    );

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="khusi-barcode-labels.pdf"',
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
