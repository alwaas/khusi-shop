-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "ackDate" TIMESTAMP(3),
ADD COLUMN     "ackNo" TEXT,
ADD COLUMN     "irn" TEXT,
ADD COLUMN     "signedQrPayload" TEXT;
