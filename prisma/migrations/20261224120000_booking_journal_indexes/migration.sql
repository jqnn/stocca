-- CreateIndex
CREATE INDEX `Booking_type_createdAt_idx` ON `Booking`(`type`, `createdAt`);

-- CreateIndex
CREATE INDEX `Booking_recipientName_idx` ON `Booking`(`recipientName`);
