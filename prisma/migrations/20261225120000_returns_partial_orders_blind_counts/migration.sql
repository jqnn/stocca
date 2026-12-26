-- AlterTable
ALTER TABLE `Article` ADD COLUMN `compatibleWith` TEXT NULL;

-- AlterTable
ALTER TABLE `Booking` ADD COLUMN `orderedAt` DATETIME(3) NULL,
    ADD COLUMN `orderedById` INTEGER NULL,
    ADD COLUMN `orderedQuantity` INTEGER NULL,
    MODIFY `type` ENUM('WITHDRAWAL', 'RECEIPT', 'TRANSFER_OUT', 'TRANSFER_IN', 'INITIAL', 'ADJUSTMENT', 'REVERSAL', 'RETURN') NOT NULL;

-- AlterTable
ALTER TABLE `Reservation` ADD COLUMN `remindedAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `ReservationItem` ADD COLUMN `issued` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `Stocktake` ADD COLUMN `blind` BOOLEAN NOT NULL DEFAULT false;

-- Reservations closed as issued before this version were issued completely.
UPDATE `ReservationItem`
    INNER JOIN `Reservation` ON `Reservation`.`id` = `ReservationItem`.`reservationId`
    SET `ReservationItem`.`issued` = `ReservationItem`.`quantity`
    WHERE `Reservation`.`status` = 'FULFILLED';
