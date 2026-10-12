import testInventory from './fixtures/inventory.json' with { type: 'json' };

/**
 * A vehicle as Merlin's inventory API returns it. The field names are our
 * placeholder until Merlin's documentation is available: only this file and the
 * mapper in `merlin.provider.ts` change when the real API is wired in.
 */
export interface MerlinVehicle {
  noStock: string;
  /** VIN. */
  niv: string;
  annee: number;
  marque: string;
  modele: string;
  version?: string | null;
  carrosserie?: string | null;
  couleurExterieure?: string | null;
  couleurInterieure?: string | null;
  kilometrage?: number | null;
  etat: 'NEUF' | 'USAGE' | 'CERTIFIE';
  prixVente?: number | null;
  pdsf?: number | null;
  statut: 'DISPONIBLE' | 'EN_TRANSIT' | 'RESERVE' | 'VENDU' | 'NON_DISPONIBLE';
  equipements: string[];
  carburant?: 'ESSENCE' | 'HYBRIDE' | 'ELECTRIQUE' | 'DIESEL' | null;
  places?: number | null;
  photos: string[];
}

/** Server-side filters of an inventory search. */
export interface MerlinQuery {
  marque?: string;
  modele?: string;
  version?: string;
  carrosserie?: string;
  anneeMin?: number;
  anneeMax?: number;
  prixMin?: number;
  prixMax?: number;
  kmMax?: number;
  etats?: MerlinVehicle['etat'][];
  statuts?: MerlinVehicle['statut'][];
  limite?: number;
}

/** What the inventory provider needs from Merlin. */
export interface MerlinClient {
  search(query: MerlinQuery): Promise<MerlinVehicle[]>;
  /** `null` for an unknown stock number. */
  get(noStock: string): Promise<MerlinVehicle | null>;
  /** A cheap authenticated call, for Test connection. */
  ping(): Promise<void>;
}

export const MERLIN_TEST_INVENTORY = testInventory as MerlinVehicle[];

const same = (a: string | null | undefined, b: string | undefined) =>
  b === undefined || (a ?? '').toLowerCase() === b.toLowerCase();
const within = (value: number | null | undefined, min?: number, max?: number) =>
  (min === undefined || (value ?? -Infinity) >= min) &&
  (max === undefined || (value ?? Infinity) <= max);

/**
 * Merlin simulated with test data (no network), filtering the way a server would.
 * Stands in for the real client until Merlin's API documentation and access exist.
 */
export class SimulatedMerlinClient implements MerlinClient {
  constructor(private readonly vehicles: MerlinVehicle[] = MERLIN_TEST_INVENTORY) {}

  async search(query: MerlinQuery): Promise<MerlinVehicle[]> {
    return this.vehicles
      .filter(
        (v) =>
          same(v.marque, query.marque) &&
          same(v.modele, query.modele) &&
          same(v.version, query.version) &&
          same(v.carrosserie, query.carrosserie) &&
          within(v.annee, query.anneeMin, query.anneeMax) &&
          within(v.prixVente, query.prixMin, query.prixMax) &&
          within(v.kilometrage, undefined, query.kmMax) &&
          (!query.etats || query.etats.includes(v.etat)) &&
          (!query.statuts || query.statuts.includes(v.statut)),
      )
      .slice(0, query.limite ?? 50);
  }

  async get(noStock: string): Promise<MerlinVehicle | null> {
    return this.vehicles.find((v) => v.noStock === noStock) ?? null;
  }

  async ping(): Promise<void> {}
}
