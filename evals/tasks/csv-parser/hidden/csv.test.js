import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV } from '../src/csv.js';

test('simple rows', () => assert.deepEqual(parseCSV('a,b\nc,d'), [['a', 'b'], ['c', 'd']]));
test('trailing newline', () => assert.deepEqual(parseCSV('a,b\n'), [['a', 'b']]));
test('empty input', () => assert.deepEqual(parseCSV(''), []));
test('empty fields', () => assert.deepEqual(parseCSV('a,,c\n,,'), [['a', '', 'c'], ['', '', '']]));
test('quoted commas', () => assert.deepEqual(parseCSV('"x,y",z'), [['x,y', 'z']]));
test('escaped quotes', () => assert.deepEqual(parseCSV('"say ""hi""",ok'), [['say "hi"', 'ok']]));
test('newline inside quotes', () => assert.deepEqual(parseCSV('"line1\nline2",b\nc,d'), [['line1\nline2', 'b'], ['c', 'd']]));
test('CRLF', () => assert.deepEqual(parseCSV('a,b\r\nc,d\r\n'), [['a', 'b'], ['c', 'd']]));
