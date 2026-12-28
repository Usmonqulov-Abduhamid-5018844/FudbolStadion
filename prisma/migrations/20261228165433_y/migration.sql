-- CreateEnum
CREATE TYPE "AdvertisementMessageStatus" AS ENUM ('SENT', 'DELETED', 'DELETE_FAILED');

-- CreateTable
CREATE TABLE "AdvertisementMessage" (
    "id" SERIAL NOT NULL,
    "advertisementId" INTEGER NOT NULL,
    "chatId" TEXT NOT NULL,
    "messageId" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "status" "AdvertisementMessageStatus" NOT NULL DEFAULT 'SENT',

    CONSTRAINT "AdvertisementMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdvertisementMessage_advertisementId_idx" ON "AdvertisementMessage"("advertisementId");

-- CreateIndex
CREATE INDEX "AdvertisementMessage_status_idx" ON "AdvertisementMessage"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AdvertisementMessage_chatId_messageId_key" ON "AdvertisementMessage"("chatId", "messageId");

-- AddForeignKey
ALTER TABLE "AdvertisementMessage" ADD CONSTRAINT "AdvertisementMessage_advertisementId_fkey" FOREIGN KEY ("advertisementId") REFERENCES "Advertisement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
