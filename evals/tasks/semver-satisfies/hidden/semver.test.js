import test from 'node:test';
import assert from 'node:assert/strict';
import { satisfies } from '../src/semver.js';

const check = (cases) => {
  for (const [version, range, expected] of cases) {
    assert.equal(satisfies(version, range), expected, `satisfies(${JSON.stringify(version)}, ${JSON.stringify(range)})`);
  }
};

test('exact versions', () => check([
  ['1.2.3', '1.2.3', true], ['1.2.3', '=1.2.3', true], ['v1.2.3', '1.2.3', true], ['1.2.4', '1.2.3', false],
]));
test('comparators and spaces', () => check([
  ['1.2.8', '>=1.2.7 <1.3.0', true], ['1.3.0', '>=1.2.7 <1.3.0', false], ['1.2.6', '>=1.2.7 <1.3.0', false],
  ['1.2.4', '> 1.2.3', true], ['1.2.3', '> 1.2.3', false], ['1.2.3', '<= 1.2.3', true],
]));
test('partial comparators', () => check([
  ['1.1.9', '<1.2', true], ['1.2.0', '<1.2', false], ['1.3.0', '>1.2', true], ['1.2.9', '>1.2', false],
  ['1.2.9', '<=1.2', true], ['1.3.0', '<=1.2', false], ['1.0.0', '>=1', true], ['0.9.9', '>=1', false],
]));
test('caret ranges', () => check([
  ['1.9.9', '^1.2.3', true], ['2.0.0', '^1.2.3', false], ['1.2.2', '^1.2.3', false],
  ['0.2.9', '^0.2.3', true], ['0.3.0', '^0.2.3', false], ['0.0.3', '^0.0.3', true], ['0.0.4', '^0.0.3', false],
  ['1.5.0', '^1.2', true], ['0.0.9', '^0.0', true], ['0.1.0', '^0.0', false], ['0.9.0', '^0', true], ['1.0.0', '^0', false],
]));
test('tilde ranges', () => check([
  ['1.2.9', '~1.2.3', true], ['1.3.0', '~1.2.3', false], ['1.2.0', '~1.2', true], ['1.3.0', '~1.2', false], ['1.9.0', '~1', true], ['2.0.0', '~1', false],
]));
test('x-ranges', () => check([
  ['1.0.0', '1.x', true], ['2.0.0', '1.x', false], ['1.2.7', '1.2.*', true], ['1.3.0', '1.2.*', false],
  ['5.0.0', '*', true], ['5.0.0', '', true], ['1.4.0', '1', true],
]));
test('hyphen ranges', () => check([
  ['2.3.4', '1.2.3 - 2.3.4', true], ['2.3.5', '1.2.3 - 2.3.4', false], ['1.2.2', '1.2.3 - 2.3.4', false],
  ['2.3.9', '1.2 - 2.3', true], ['2.4.0', '1.2 - 2.3', false],
]));
test('or-ranges', () => check([
  ['1.2.7', '1.2.7 || >=1.2.9 <2.0.0', true], ['1.2.8', '1.2.7 || >=1.2.9 <2.0.0', false],
  ['1.4.6', '1.2.7 || >=1.2.9 <2.0.0', true], ['2.0.0', '1.2.7 || >=1.2.9 <2.0.0', false],
]));
test('prerelease precedence and rules', () => check([
  ['1.2.3-alpha.7', '>1.2.3-alpha.3', true], ['3.4.5-alpha.9', '>1.2.3-alpha.3', false], ['3.4.5', '>1.2.3-alpha.3', true],
  ['1.2.3-beta.4', '^1.2.3-beta.2', true], ['1.2.4-beta.2', '^1.2.3-beta.2', false], ['1.2.3', '^1.2.3-beta.2', true],
  ['1.0.0-alpha.1', '>1.0.0-alpha <1.0.0', true], ['1.0.0-beta', '>1.0.0-alpha <1.0.0', true], ['1.0.0-alpha', '>1.0.0-alpha <1.0.0', false],
  ['1.0.0-beta', '*', false], ['1.5.0-beta', '1.x', false], ['1.0.0-rc.10', '>1.0.0-rc.9 <1.0.0', true],
]));
test('invalid versions throw TypeError', () => {
  assert.throws(() => satisfies('1.2', '*'), TypeError);
  assert.throws(() => satisfies('abc', '1.x'), TypeError);
});
