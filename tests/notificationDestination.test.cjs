const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const source = readFileSync(path.join(__dirname, '../src/state/notificationDestination.js'));
const routes = import(`data:text/javascript;base64,${source.toString('base64')}`);

test('server notification destinations use the expected screen parameters for both roles', async () => {
  const { notificationDestination: destination } = await routes;
  const pick = (role, relatedType) => destination(role, { relatedType, relatedId: 42, applicationId: 99 });
  for (const role of ['student', 'admin']) {
    assert.deepEqual(pick(role, 'RENTAL'), { screen: 'RentalDetail', params: { bookingId: 42 } });
    assert.equal(pick(role, 'NOTICE'), null);
    assert.equal(pick(role, undefined), null);
  }
  assert.deepEqual(pick('student', 'INQUIRY'), { screen: 'Inquiry' });
  assert.deepEqual(pick('student', 'PURCHASE_REQUEST'), { screen: 'Purchase' });
  assert.deepEqual(pick('student', 'WARNING'), { screen: 'Warnings' });
  assert.deepEqual(pick('student', 'USER'), { screen: 'Main', params: { screen: 'My' } });
  assert.deepEqual(pick('student', 'MODEL'), { screen: 'Detail', params: { modelId: 42 } });
  assert.deepEqual(pick('admin', 'INQUIRY'), { screen: 'AdminRequests', params: { type: 'inquiries' } });
  assert.deepEqual(pick('admin', 'PURCHASE_REQUEST'), { screen: 'AdminRequests', params: { type: 'purchases' } });
  assert.deepEqual(pick('admin', 'USER'), { screen: 'AdminStudentDetail', params: { userId: 42 } });
  assert.deepEqual(pick('admin', 'MODEL'), { screen: 'AdminModelEdit', params: { modelId: 42 } });
  assert.equal(pick('admin', 'WARNING'), null);
  assert.equal(destination('student', { relatedType: 'RENTAL', relatedId: null }), null);
  assert.equal(destination('admin', { relatedType: 'RENTAL', relatedId: '42' }), null);
});
