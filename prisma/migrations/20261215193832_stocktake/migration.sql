-- AlterTable
ALTER TABLE `Booking` ADD COLUMN `stocktakeId` INTEGER NULL;

-- CreateTable
CREATE TABLE `Stocktake` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `warehouseId` INTEGER NOT NULL,
    `status` ENUM('OPEN', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    `comment` TEXT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closedAt` DATETIME(3) NULL,
    `closedById` INTEGER NULL,

    INDEX `Stocktake_warehouseId_status_idx`(`warehouseId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StocktakeItem` (
    `stocktakeId` INTEGER NOT NULL,
    `articleId` INTEGER NOT NULL,
    `counted` INTEGER NOT NULL,
    `stockAtCount` INTEGER NOT NULL,
    `countedById` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`stocktakeId`, `articleId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Booking_stocktakeId_idx` ON `Booking`(`stocktakeId`);

-- AddForeignKey
ALTER TABLE `Booking` ADD CONSTRAINT `Booking_stocktakeId_fkey` FOREIGN KEY (`stocktakeId`) REFERENCES `Stocktake`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Stocktake` ADD CONSTRAINT `Stocktake_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Stocktake` ADD CONSTRAINT `Stocktake_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Stocktake` ADD CONSTRAINT `Stocktake_closedById_fkey` FOREIGN KEY (`closedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StocktakeItem` ADD CONSTRAINT `StocktakeItem_stocktakeId_fkey` FOREIGN KEY (`stocktakeId`) REFERENCES `Stocktake`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StocktakeItem` ADD CONSTRAINT `StocktakeItem_articleId_fkey` FOREIGN KEY (`articleId`) REFERENCES `Article`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StocktakeItem` ADD CONSTRAINT `StocktakeItem_countedById_fkey` FOREIGN KEY (`countedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
