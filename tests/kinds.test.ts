import { describe, expect, it } from 'vitest';
import { KINDS, kindByKey, roleFor } from '../src/core/kinds.ts';

describe('quick pick kinds', () => {
  it('uses the NetBox role name when the survey has none yet', () => expect(roleFor(kindByKey('server')!, [])).toBe('Server'));
  it('keeps the spelling the survey already uses', () => {
    expect(roleFor(kindByKey('server')!, ['Сървър', 'UPS'])).toBe('Сървър');
    expect(roleFor(kindByKey('patch')!, ['patch panel'])).toBe('patch panel');
  });
  it('has unique keys and the passive ones point at generic types', () => {
    expect(new Set(KINDS.map(k => k.key)).size).toBe(KINDS.length);
    for (const k of KINDS.filter(k => k.generic)) expect(k.generic).toMatch(/^generic-/);
  });
});
