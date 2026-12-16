-- AlterTable
ALTER TABLE `Booking` ADD COLUMN `recipientName` VARCHAR(191) NULL,
    ADD COLUMN `recipientUserId` INTEGER NULL,
    ADD COLUMN `ticket` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `Stock` ADD COLUMN `targetQuantity` INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX `Booking_recipientUserId_createdAt_idx` ON `Booking`(`recipientUserId`, `createdAt`);

-- CreateIndex
CREATE INDEX `Booking_ticket_idx` ON `Booking`(`ticket`);

-- AddForeignKey
ALTER TABLE `Booking` ADD CONSTRAINT `Booking_recipientUserId_fkey` FOREIGN KEY (`recipientUserId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
