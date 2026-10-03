export interface CatalogModel {
  model: string;
  bodyStyle: string;
  trims: { name: string; msrp: number }[];
  features: string[];
}

/** Fictional pricing for a demo Nissan line-up (CAD). Not real dealer pricing. */
export const NISSAN_MODELS: CatalogModel[] = [
  {
    model: 'Rogue',
    bodyStyle: 'SUV',
    trims: [
      { name: 'S', msrp: 34_998 },
      { name: 'SV', msrp: 38_498 },
      { name: 'SL', msrp: 43_998 },
      { name: 'Platinum', msrp: 47_498 },
    ],
    features: [
      'AWD',
      'ProPILOT Assist',
      'Apple CarPlay',
      'Android Auto',
      'Heated seats',
      'Panoramic moonroof',
    ],
  },
  {
    model: 'Kicks',
    bodyStyle: 'SUV',
    trims: [
      { name: 'S', msrp: 25_498 },
      { name: 'SV', msrp: 28_298 },
      { name: 'SR', msrp: 30_998 },
    ],
    features: ['Apple CarPlay', 'Android Auto', 'Automatic emergency braking', 'Heated seats'],
  },
  {
    model: 'Murano',
    bodyStyle: 'SUV',
    trims: [
      { name: 'SV', msrp: 46_998 },
      { name: 'Platinum', msrp: 56_498 },
    ],
    features: ['AWD', 'Leather seats', 'Bose audio', 'ProPILOT Assist', 'Heated steering wheel'],
  },
  {
    model: 'Pathfinder',
    bodyStyle: 'SUV',
    trims: [
      { name: 'S', msrp: 45_998 },
      { name: 'SL', msrp: 54_998 },
      { name: 'Platinum', msrp: 60_498 },
    ],
    features: ['4WD', 'Third-row seating', 'Tow package', 'ProPILOT Assist', 'Heated seats'],
  },
  {
    model: 'Sentra',
    bodyStyle: 'Sedan',
    trims: [
      { name: 'S', msrp: 22_998 },
      { name: 'SV', msrp: 25_998 },
      { name: 'SR', msrp: 29_498 },
    ],
    features: [
      'Apple CarPlay',
      'Android Auto',
      'Automatic emergency braking',
      'Blind spot warning',
    ],
  },
  {
    model: 'Altima',
    bodyStyle: 'Sedan',
    trims: [
      { name: 'SV', msrp: 33_498 },
      { name: 'SR', msrp: 36_998 },
    ],
    features: ['AWD', 'ProPILOT Assist', 'Remote start', 'Heated seats'],
  },
  {
    model: 'Frontier',
    bodyStyle: 'Pickup',
    trims: [
      { name: 'SV', msrp: 44_998 },
      { name: 'PRO-4X', msrp: 52_498 },
    ],
    features: ['4WD', 'Tow package', 'Bed liner', 'Apple CarPlay'],
  },
  {
    model: 'Ariya',
    bodyStyle: 'SUV',
    trims: [
      { name: 'Engage', msrp: 52_998 },
      { name: 'Evolve+', msrp: 60_998 },
    ],
    features: ['Electric', 'e-4ORCE AWD', 'ProPILOT Assist 2.0', 'Heat pump', 'Fast charging'],
  },
];

export const COLOURS = [
  'Gun Metallic',
  'Pearl White',
  'Super Black',
  'Scarlet Ember',
  'Champagne Silver',
  'Deep Ocean Blue',
];
export const INTERIORS = ['Charcoal', 'Almond', 'Black leather', 'Grey cloth'];

/** Used vehicles of other makes, as a real dealership would carry from trade-ins. */
export const USED_OTHER_MAKES = [
  { make: 'Toyota', model: 'RAV4', bodyStyle: 'SUV', wmi: '2T3' },
  { make: 'Honda', model: 'Civic', bodyStyle: 'Sedan', wmi: '2HG' },
  { make: 'Ford', model: 'Escape', bodyStyle: 'SUV', wmi: '1FM' },
  { make: 'Hyundai', model: 'Tucson', bodyStyle: 'SUV', wmi: 'KM8' },
  { make: 'Mazda', model: 'CX-5', bodyStyle: 'SUV', wmi: 'JM3' },
];

export const NISSAN_WMI = '3N1';
