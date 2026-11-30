import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slugify.js';

test('basic', () => assert.equal(slugify('Hello World'), 'hello-world'));
test('accents and punctuation', () => assert.equal(slugify('  Crème Brûlée!! '), 'creme-brulee'));
test('collapses separators', () => assert.equal(slugify('a--b__c  d'), 'a-b-c-d'));
test('digits kept', () => assert.equal(slugify('123 ABC'), '123-abc'));
test('empty', () => assert.equal(slugify('!!!'), ''));
test('maxLength', () => {
  assert.equal(slugify('Hello big world', { maxLength: 9 }), 'hello-big');
  assert.equal(slugify('Hello big world', { maxLength: 6 }), 'hello');
});
