-- A per-vehicle floor price (Stage 12.2): offers below it are refused by checkOffer.
ALTER TABLE "Vehicle" ADD COLUMN "floorPrice" DECIMAL(12,2);
