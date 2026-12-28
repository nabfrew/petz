import { expect, test } from 'vitest';
import { APP_FIXES, PORT_RULES, isOn } from '@/core/fixes';

test('the faithful version rules have every deviation off', () => {
  expect(Object.values(PORT_RULES).some(Boolean)).toBe(false);
});

test('isOn reads only explicit true', () => {
  expect(isOn({ 'OB-18': true }, 'OB-18')).toBe(true);
  expect(isOn({ 'OB-18': false }, 'OB-18')).toBe(false);
  expect(isOn(APP_FIXES, 'OB-99')).toBe(false);
});
