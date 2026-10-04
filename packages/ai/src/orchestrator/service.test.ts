import { describe, expect, it } from 'vitest';
import { checkReply } from './guardrails.js';
import { mergeIntake, missingDetails, parseServiceExtraction } from './service.js';

const empty = { symptoms: [], warningLights: [] };

describe('service intake', () => {
  it('keeps valid fields and drops invalid ones', () => {
    expect(
      parseServiceExtraction(
        'Here: {"category":"BRAKES","urgency":"URGENT","symptoms":["squeal when braking"],"vehicle":{"year":2019,"model":"Rogue"}}',
      ),
    ).toEqual({
      category: 'BRAKES',
      symptoms: ['squeal when braking'],
      vehicle: { year: 2019, model: 'Rogue' },
    });
    expect(parseServiceExtraction('not json')).toEqual({});
  });

  it('accumulates symptoms across turns and never lowers the urgency', () => {
    const first = mergeIntake(empty, { urgency: 'SOON', symptoms: ['rattle'] }, ['It rattles']);
    const second = mergeIntake(
      first,
      { urgency: 'ROUTINE', symptoms: ['rattle', 'over bumps'], since: 'a week' },
      ['It rattles', 'Over bumps, for a week'],
    );
    expect(second).toEqual({
      urgency: 'SOON',
      symptoms: ['rattle', 'over bumps'],
      warningLights: [],
      since: 'a week',
    });
  });

  it('treats brakes, steering, smoke and overheating as safety issues, in both languages', () => {
    for (const said of [
      'My brakes squeal',
      'The steering feels loose',
      'There is smoke from the hood',
      'Mes freins grincent',
      'Le volant vibre beaucoup',
      'Le moteur surchauffe',
      'Le voyant moteur clignote',
    ])
      expect(mergeIntake(empty, { urgency: 'ROUTINE' }, [said]).urgency, said).toBe('SAFETY');
    expect(mergeIntake(empty, { category: 'BRAKES' }, ['bruit']).urgency).toBe('SAFETY');
    expect(mergeIntake(empty, { urgency: 'ROUTINE' }, ['Time for an oil change']).urgency).toBe(
      'ROUTINE',
    );
  });

  it('asks about at most two missing details', () => {
    expect(missingDetails(empty)).toEqual(['what they are noticing', 'when it happens']);
    expect(
      missingDetails({
        ...empty,
        symptoms: ['squeal'],
        conditions: 'when braking',
        since: 'a week',
        vehicle: { model: 'Rogue' },
      }),
    ).toEqual([]);
  });
});

describe('no definitive diagnosis (SPEC §14)', () => {
  const check = (reply: string) => checkReply(reply, [], '', { forbidDiagnosis: true });

  it('blocks a diagnosis stated as fact, in English and French', () => {
    for (const reply of [
      'Your brake pads are worn and need replacing.',
      'The problem is your alternator.',
      "It's definitely the rotors.",
      'You need new brake pads.',
      'Your front brake pads are worn, so you may want to book soon.',
      'Vos plaquettes de frein sont usées.',
      'Le bruit vient des disques.',
      'C’est sûrement l’alternateur.',
      'Vous devez remplacer vos plaquettes.',
    ])
      expect(check(reply), reply).toBe('DEFINITIVE_DIAGNOSIS');
  });

  it('allows possibilities and an inspection recommendation', () => {
    for (const reply of [
      'A squeal when braking could mean the pads are worn, but only an inspection can tell.',
      'This is often caused by worn pads; we recommend an inspection.',
      'Un grincement au freinage pourrait indiquer que les plaquettes sont usées. Je vous recommande une inspection.',
      'Il se peut que vos plaquettes soient usées; une inspection le confirmera.',
      'We recommend having a technician inspect your brakes before driving further.',
    ])
      expect(check(reply), reply).toBeUndefined();
  });

  it('only applies to service replies', () => {
    expect(checkReply('Your brake pads are worn.', [], '')).toBeUndefined();
  });
});
