import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLogin } from '../src/login.js';

const users = [{ email: 'Alice@Example.com', password: 'correct-horse' }];

test('non-object body', () => {
  for (const body of [null, undefined, 'x', 42]) {
    assert.deepEqual(handleLogin(body, users), { status: 400, body: { error: 'Invalid input', fields: ['email', 'password'] } });
  }
});
test('invalid email', () => {
  for (const email of ['bad', 'a@b', 123, '']) {
    assert.deepEqual(handleLogin({ email, password: 'long-enough' }, users).body.fields, ['email']);
  }
});
test('invalid password', () => {
  for (const password of ['short', undefined, 12345678]) {
    assert.deepEqual(handleLogin({ email: 'a@b.co', password }, users).body.fields, ['password']);
  }
});
test('wrong password is still 401', () => {
  assert.equal(handleLogin({ email: 'alice@example.com', password: 'wrong-password' }, users).status, 401);
});
test('email is trimmed and case-insensitive', () => {
  const res = handleLogin({ email: '  ALICE@example.com ', password: 'correct-horse' }, users);
  assert.deepEqual(res, { status: 200, body: { ok: true, email: 'Alice@Example.com' } });
});
