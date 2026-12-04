import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEDGER_PHONE_UPDATE_TYPE,
  normalizeLedgerPhone,
  buildLedgerPhoneUpdatePayload,
  matchesLedgerPhoneTx,
} from '../src/lib/ledgerPhone.mjs';

test('normalizeLedgerPhone accepts valid 10-digit, +91 formatted, and landline numbers', () => {
  assert.deepEqual(normalizeLedgerPhone('9876543210'), {
    valid: true,
    phone: '9876543210',
    dialable: '9876543210',
  });

  assert.deepEqual(normalizeLedgerPhone('  +91  98765-43210  '), {
    valid: true,
    phone: '+91 98765-43210',
    dialable: '+919876543210',
  });

  assert.deepEqual(normalizeLedgerPhone('(022) 2456-7890'), {
    valid: true,
    phone: '(022) 2456-7890',
    dialable: '02224567890',
  });
});

test('normalizeLedgerPhone rejects empty, short, non-numeric, and overlong inputs', () => {
  for (const bad of ['', '   ', null, undefined, '12345', '98765abcde', '+1234567890123456', '123+456789']) {
    const res = normalizeLedgerPhone(bad);
    assert.equal(res.valid, false, `Expected invalid for ${String(bad)}`);
    assert.match(res.error, /7–15 digit/);
  }
});

test('buildLedgerPhoneUpdatePayload builds expected ledger metadata and previous phone', () => {
  const payload = buildLedgerPhoneUpdatePayload({
    ledger: {
      id: 'ledger-1',
      guid: 'guid-1',
      master_id: '101',
      name: '  Satyam General Store  ',
      parent_group: 'Sundry Debtors',
    },
    phone: '+91 9876543210',
    previousPhone: '',
  });

  assert.deepEqual(payload, {
    ledger_id: 'ledger-1',
    ledger_guid: 'guid-1',
    master_id: '101',
    ledger_name: 'Satyam General Store',
    party_name: 'Satyam General Store',
    parent_group: 'Sundry Debtors',
    phone: '+91 9876543210',
    previous_phone: null,
  });
});

test('matchesLedgerPhoneTx matches by ledger_id and falls back to case-insensitive name', () => {
  const ledger = { id: 'ledger-1', name: 'Satyam General Store' };

  assert.equal(
    matchesLedgerPhoneTx(
      {
        transaction_type: LEDGER_PHONE_UPDATE_TYPE,
        voucher_data: { ledger_id: 'ledger-1', ledger_name: 'Different Name' },
      },
      ledger
    ),
    true
  );

  assert.equal(
    matchesLedgerPhoneTx(
      {
        transaction_type: LEDGER_PHONE_UPDATE_TYPE,
        voucher_data: { party_name: '  satyam general store ' },
      },
      ledger
    ),
    true
  );

  assert.equal(
    matchesLedgerPhoneTx(
      {
        transaction_type: 'Sales',
        voucher_data: { ledger_id: 'ledger-1' },
      },
      ledger
    ),
    false
  );

  assert.equal(
    matchesLedgerPhoneTx(
      {
        transaction_type: LEDGER_PHONE_UPDATE_TYPE,
        voucher_data: { ledger_id: 'other-id', ledger_name: 'Other Party' },
      },
      ledger
    ),
    false
  );
});

test('a same-name ledger cannot inherit a sync result for another persisted ledger', () => {
  assert.equal(matchesLedgerPhoneTx(
    {
      transaction_type: LEDGER_PHONE_UPDATE_TYPE,
      voucher_data: {
        ledger_id: '11111111-1111-4111-8111-111111111111',
        ledger_name: 'Same Party',
      },
    },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Same Party' },
  ), false);
});
