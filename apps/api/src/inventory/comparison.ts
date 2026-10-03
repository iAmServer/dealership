import type { ComparedField, Vehicle, VehicleComparison } from '@dealership/types';

const FIELDS: ComparedField[] = [
  'year',
  'make',
  'model',
  'trim',
  'bodyStyle',
  'condition',
  'status',
  'price',
  'msrp',
  'mileage',
  'exteriorColor',
  'interiorColor',
];

/** Builds a side-by-side comparison. Facts come only from the vehicles passed in. */
export function compareVehicles(vehicles: Vehicle[]): VehicleComparison {
  const attributes = FIELDS.map((field) => {
    const values = vehicles.map((vehicle) => vehicle[field] ?? null);
    return { field, values, differs: new Set(values).size > 1 };
  });
  const allFeatures = [...new Set(vehicles.flatMap((vehicle) => vehicle.features))].sort((a, b) =>
    a.localeCompare(b),
  );
  const features = allFeatures.map((feature) => ({
    feature,
    present: vehicles.map((vehicle) => vehicle.features.includes(feature)),
  }));
  return { vehicles, attributes, features };
}
