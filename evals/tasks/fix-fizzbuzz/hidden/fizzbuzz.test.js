import test from 'node:test';
import assert from 'node:assert/strict';
import { fizzbuzz } from '../src/fizzbuzz.js';

test('includes n itself', () => assert.equal(fizzbuzz(15).length, 15));
test('multiples of 15 are FizzBuzz', () => assert.equal(fizzbuzz(30)[14], 'FizzBuzz'));
test('multiples of 3 and 5', () => assert.deepEqual(fizzbuzz(5), ['1', '2', 'Fizz', '4', 'Buzz']));
test('edge cases', () => {
  assert.deepEqual(fizzbuzz(0), []);
  assert.deepEqual(fizzbuzz(1), ['1']);
});
