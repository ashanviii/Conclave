import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/template.js';

test('existing behavior is kept', () => {
  assert.equal(render('Hi {{ user.name }}!', { user: { name: '<Ann>' } }), 'Hi &lt;Ann&gt;!');
  assert.equal(render('[{{missing}}]', {}), '[]');
});
test('triple braces skip escaping', () => {
  assert.equal(render('{{{html}}} vs {{html}}', { html: '<b>x</b>' }), '<b>x</b> vs &lt;b&gt;x&lt;/b&gt;');
});
test('each with this and @index', () => {
  assert.equal(render('{{#each items}}{{@index}}:{{this}},{{/each}}', { items: ['a', '<b>'] }), '0:a,1:&lt;b&gt;,');
});
test('each looks up on the item, then outer scopes', () => {
  const data = { site: 'x.com', users: [{ name: 'ann' }, { name: 'bob', site: 'y.com' }] };
  assert.equal(render('{{#each users}}{{name}}@{{site}} {{/each}}', data), 'ann@x.com bob@y.com ');
});
test('nested each', () => {
  assert.equal(render('{{#each rows}}[{{#each this}}{{this}}{{/each}}]{{/each}}', { rows: [[1, 2], [3]] }), '[12][3]');
});
test('if and else', () => {
  const tpl = '{{#if user}}Hello {{user.name}}{{else}}Sign in{{/if}}';
  assert.equal(render(tpl, { user: { name: 'Ann' } }), 'Hello Ann');
  assert.equal(render(tpl, {}), 'Sign in');
  assert.equal(render('{{#if list}}yes{{else}}no{{/if}}', { list: [] }), 'no');
  assert.equal(render('{{#if ok}}yes{{/if}}', { ok: false }), '');
});
test('if inside each', () => {
  const tpl = '{{#each todos}}{{#if done}}✓{{else}}·{{/if}}{{title}};{{/each}}';
  assert.equal(render(tpl, { todos: [{ title: 'a', done: true }, { title: 'b', done: false }] }), '✓a;·b;');
});
test('unclosed blocks throw', () => {
  assert.throws(() => render('{{#each items}}x', { items: [] }), Error);
  assert.throws(() => render('{{#if a}}x', { a: true }), Error);
});
