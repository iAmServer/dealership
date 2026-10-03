import type { AuthPrincipal } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { assertMayAssign } from './lead-assignment.js';

const agent: AuthPrincipal = { userId: 'me', role: 'SALES_AGENT', dealershipId: 'd', locale: 'en' };
const manager: AuthPrincipal = { ...agent, userId: 'boss', role: 'SALES_MANAGER' };

describe('assertMayAssign', () => {
  it('lets agents take free leads and release their own', () => {
    expect(() => assertMayAssign(agent, null, 'me')).not.toThrow();
    expect(() => assertMayAssign(agent, 'me', null)).not.toThrow();
    expect(() => assertMayAssign(agent, 'me', 'me')).not.toThrow();
  });

  it('stops agents from taking or giving away other people’s leads', () => {
    expect(() => assertMayAssign(agent, 'colleague', 'me')).toThrow(/managers/);
    expect(() => assertMayAssign(agent, null, 'colleague')).toThrow(/managers/);
    expect(() => assertMayAssign(agent, 'colleague', null)).toThrow(/managers/);
  });

  it('lets managers assign anyone', () => {
    expect(() => assertMayAssign(manager, 'a', 'b')).not.toThrow();
  });
});
