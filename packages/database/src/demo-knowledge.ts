/**
 * Text of the demo dealership's knowledge documents (fictional), keyed by the
 * seed's document key (`<dealershipId>-doc-<key>`). `pnpm knowledge:seed` stores
 * and indexes it, so the demo assistant can answer policy questions in both
 * languages. Hours match the seeded scheduling settings.
 */
export const DEMO_KNOWLEDGE_CONTENT: Record<string, string> = {
  'hours-en': `Hours and location

Rallye Demo Nissan is at 100 Demo Drive, Moncton, NB E1A 0A0. Call us at 506-555-0100 or email info@rallye-demo.example.com.

Sales: Monday to Friday 9:00 am to 8:00 pm, Saturday 9:00 am to 5:00 pm, closed Sunday.
Service: Monday to Friday 7:30 am to 5:30 pm, Saturday 8:00 am to noon, closed Sunday.

We are closed on statutory holidays. Free customer parking is available in front of the showroom.`,

  'hours-fr': `Heures et emplacement

Rallye Demo Nissan est situé au 100, Demo Drive, Moncton (N.-B.) E1A 0A0. Appelez-nous au 506-555-0100 ou écrivez à info@rallye-demo.example.com.

Ventes : du lundi au vendredi de 9 h à 20 h, le samedi de 9 h à 17 h, fermé le dimanche.
Service : du lundi au vendredi de 7 h 30 à 17 h 30, le samedi de 8 h à midi, fermé le dimanche.

Nous sommes fermés les jours fériés. Un stationnement gratuit est offert devant la salle d'exposition.`,

  'warranty-en': `Warranty coverage

Every new Nissan sold by Rallye Demo Nissan includes:
- Basic coverage: 3 years or 60,000 km, whichever comes first.
- Powertrain coverage: 5 years or 100,000 km, whichever comes first.
- Roadside assistance: 3 years, unlimited kilometres.

Wear items such as brake pads, wiper blades and tires are not covered by the basic warranty. Damage from accidents, misuse or missed maintenance is not covered. Warranty work is done at no charge by our service department; please bring your ownership papers.`,

  'warranty-fr': `Couverture de garantie

Chaque Nissan neuve vendue par Rallye Demo Nissan comprend :
- Garantie de base : 3 ans ou 60 000 km, selon la première éventualité.
- Garantie du groupe motopropulseur : 5 ans ou 100 000 km, selon la première éventualité.
- Assistance routière : 3 ans, kilométrage illimité.

Les pièces d'usure comme les plaquettes de frein, les balais d'essuie-glace et les pneus ne sont pas couvertes par la garantie de base. Les dommages causés par un accident, une mauvaise utilisation ou un entretien manqué ne sont pas couverts. Les travaux sous garantie sont effectués sans frais par notre service; veuillez apporter votre certificat d'immatriculation.`,

  'financing-en': `Financing and leasing

We offer financing and leasing on new and used vehicles through several lenders. Rates, terms and approval depend on your credit and the vehicle, and are confirmed by our finance team, not online.

To start, fill in the credit application on our website or visit our finance office. Bring a driver's licence, proof of income and proof of address. Leases are available on new vehicles for 24 to 60 months. Ask our finance team about payment options and extended protection plans.`,

  'trade-in-en': `Trading in your vehicle

We appraise every trade-in for free, with no obligation. An appraisal takes about 30 minutes and is valid for 7 days.

Please bring the vehicle's ownership, all keys, and your loan payout details if the vehicle is financed. Your trade-in value can go toward the purchase of any new or used vehicle, and in New Brunswick it can reduce the tax you pay on your purchase.`,

  'service-policy-en': `Service department policy

Book service online or by phone. Most maintenance takes 1 to 2 hours, and you can wait in our lounge with free Wi-Fi.

We offer a free shuttle within Moncton. A loaner vehicle is available for repairs expected to take more than 4 hours, subject to availability; please ask when booking.

We always contact you for approval before doing work that wasn't on your appointment. A diagnostic inspection is required for warning lights and unusual noises; our advisor will explain the cost before any work starts.`,

  'service-policy-fr': `Politique du service après-vente

Prenez rendez-vous en ligne ou par téléphone. La plupart des entretiens prennent de 1 à 2 heures; vous pouvez attendre dans notre salon avec Wi-Fi gratuit.

Nous offrons une navette gratuite dans Moncton. Un véhicule de courtoisie est offert pour les réparations de plus de 4 heures, selon la disponibilité; demandez-le lors de la prise de rendez-vous.

Nous communiquons toujours avec vous pour approbation avant d'effectuer des travaux qui n'étaient pas prévus. Une inspection diagnostique est nécessaire pour les témoins lumineux et les bruits inhabituels; notre conseiller vous expliquera les coûts avant le début des travaux.`,

  'returns-en': `Return and exchange policy

Used vehicles can be exchanged within 7 days or 500 km of delivery, whichever comes first, for another vehicle of equal or greater value. The vehicle must be in the same condition as when it was delivered.

New vehicles cannot be returned once registered. Accessories in their original packaging can be returned within 30 days with a receipt. Exchanges are arranged with your sales consultant.`,

  'test-drive-fr': `Réserver un essai routier

Vous pouvez réserver un essai routier en ligne, par téléphone ou en clavardant avec nous. Un essai dure environ 30 minutes.

Apportez un permis de conduire valide. Les conducteurs de moins de 21 ans doivent être accompagnés d'un parent ou tuteur. Nous préparons le véhicule à l'avance; si le véhicule choisi est vendu avant votre visite, nous vous proposerons un modèle semblable.`,
};
