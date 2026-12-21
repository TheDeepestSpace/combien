import { describe, expect, it } from 'vitest';
import {
  evaluatePositiveAmount,
  formatCurrency,
  formatSignedCad,
  normalizeTime,
  splitTimestamp,
} from './format';

describe('format utilities', () => {
  it('formats CAD and foreign currencies cleanly', () => {
    expect(formatCurrency(1234.5, 'CAD')).toBe('$1,234.50');
    expect(formatCurrency(-72.79, 'CAD')).toBe('-$72.79');
    expect(formatCurrency(-50, 'USD')).toBe('-50.00 USD');
    expect(formatSignedCad(100)).toBe('+$100.00');
    expect(formatSignedCad(-45.5)).toBe('-$45.50');
  });

  it('evaluates positive amounts and simple inline arithmetic safely', () => {
    expect(evaluatePositiveAmount('42.50')).toBe(42.5);
    expect(evaluatePositiveAmount('12.50+4.99')).toBe(17.49);
    expect(evaluatePositiveAmount('=10*2.5')).toBe(25);
    expect(evaluatePositiveAmount('(5+3)*2')).toBe(16);
    expect(evaluatePositiveAmount('abc')).toBeNull();
    expect(evaluatePositiveAmount('10/0')).toBeNull();
    expect(evaluatePositiveAmount('0')).toBeNull();
  });

  it('splits and normalizes HH:MM:SS timestamps', () => {
    expect(splitTimestamp('2026-12-20 14:35:09')).toEqual({
      date: '2026-12-20',
      time: '14:35:09',
    });
    expect(normalizeTime('09:15')).toBe('09:15:00');
    expect(normalizeTime('09:15:42')).toBe('09:15:42');
    expect(normalizeTime('')).toBe('00:00:00');
  });
});
