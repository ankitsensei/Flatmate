import { joinNames } from '@/lib/names';

describe('joinNames', () => {
  it('reads naturally for one, two and three people', () => {
    expect(joinNames([])).toBe('Unknown');
    expect(joinNames(['Adarsh'])).toBe('Adarsh');
    expect(joinNames(['Adarsh', 'Anmol'])).toBe('Adarsh & Anmol');
    expect(joinNames(['Adarsh', 'Anmol', 'Ankit'])).toBe('Adarsh, Anmol & Ankit');
  });
});
