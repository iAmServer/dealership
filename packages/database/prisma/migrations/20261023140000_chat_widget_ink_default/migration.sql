-- The widget follows the dashboard design (docs/DESIGN.md): Ink controls by default.
ALTER TABLE "ChatWidget" ALTER COLUMN "color" SET DEFAULT '#151515';

-- Widgets still on the old default red were never given a colour: they take the new default.
UPDATE "ChatWidget" SET "color" = '#151515' WHERE lower("color") = '#b4142d';
