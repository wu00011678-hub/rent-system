import { describe, expect, it } from 'vitest';
import { bankForRoom, floorOf } from './bank';

const main = { bank_name: 'A銀行', bank_code: '812', bank_account: '111', bank_account_holder: '甲' };
const second = { floors: [3, 4], bank_name: 'B銀行', bank_code: '007', bank_account: '222', bank_account_holder: '乙' };

describe('floorOf', () => {
  it('parses room numbers', () => {
    expect(floorOf('2A')).toBe(2);
    expect(floorOf('3F')).toBe(3);
    expect(floorOf('店面')).toBe(1);
    expect(floorOf('10B')).toBe(10);
    expect(floorOf('X')).toBeNull();
  });
});

describe('bankForRoom', () => {
  it('uses floor account for listed floors, building account otherwise', () => {
    const b = { ...main, floor_bank_accounts: [second] };
    expect(bankForRoom(b, '3A').bank_account).toBe('222');
    expect(bankForRoom(b, '4D').bank_account).toBe('222');
    expect(bankForRoom(b, '2B').bank_account).toBe('111');
    expect(bankForRoom(b, '店面').bank_account).toBe('111');
  });
  it('accepts a single embedded object or none', () => {
    expect(bankForRoom({ ...main, floor_bank_accounts: second }, '3A').bank_account).toBe('222');
    expect(bankForRoom({ ...main, floor_bank_accounts: null }, '3A').bank_account).toBe('111');
    expect(bankForRoom(main, '3A')).toEqual(main);
  });
  it('floor account works even when building has none', () => {
    const b = { bank_name: null, bank_code: null, bank_account: null, bank_account_holder: null, floor_bank_accounts: [second] };
    expect(bankForRoom(b, '3A').bank_account).toBe('222');
    expect(bankForRoom(b, '2A').bank_account).toBeNull();
  });
});
