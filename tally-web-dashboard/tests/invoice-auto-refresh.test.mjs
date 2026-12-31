import test from 'node:test';
import assert from 'node:assert/strict';
import { syncedEditChanged } from '../src/lib/syncedEditChanged.mjs';
const row = {id:'a',status:'synced',created_at:'2026-11-02',synced_at:'2026-11-03'};
test('no refresh on initial read or unchanged history', () => {
  assert.equal(syncedEditChanged(undefined,[row]),false);
  assert.equal(syncedEditChanged([row],[{...row}]),false);
});
test('one refresh on successful edit, including a fast sync', () => {
  for (const status of ['processing','failed','pending']) {
    assert.ok(syncedEditChanged([{...row,status}],[row]));
    assert.equal(syncedEditChanged([], [{...row,status}]),false);
  }
  assert.ok(syncedEditChanged([],[row]));
  assert.equal(syncedEditChanged([row],[row,{...row,id:'b',created_at:'2026-11-01'}]),false);
});
