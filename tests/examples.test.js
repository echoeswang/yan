'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const Yan = require('../src/yan.js');
const load = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const samples = {
  '你好': '加上 5，总和是 15', '条件判断': '较大值是 45', '斐波那契': '第 12 项    89',
  '递归阶乘': '8! = 40320', '倒计时': '出发！', '契约检查': '剩余火力值    70'
};
for (const [name, last] of Object.entries(samples)) {
  test('示例 · ' + name, () => {
    const src = load('examples/' + name + '.yan');
    assert.equal(Yan.run(src).output.split('\n').at(-1), last);
    assert.match(Yan.toRattle(Yan.compile(src)), /fn main\(\)/);
  });
}

test('解释器模式与浏览器包使用同一份代码和示例', () => {
  const html = load('index.html');
  const src = html.match(/<script>([\s\S]+?)<\/script>/)[1];
  const ui = load('web/editor.js');
  assert.ok(src.endsWith(ui));
  new vm.Script(src);
  const ctx = vm.createContext({});
  vm.runInContext(src.slice(0, -ui.length), ctx);
  const examples = vm.runInContext('examples', ctx);
  assert.equal(examples.length, Object.keys(samples).length);
  for (const sample of examples) {
    assert.equal(sample.text, load('examples/' + sample.name));
    assert.equal(ctx.Yan.run(sample.text).output, Yan.run(sample.text).output);
    assert.equal(ctx.Yan.toRattle(ctx.Yan.compile(sample.text)), Yan.toRattle(Yan.compile(sample.text)));
  }
});

test('解析器 · 全角运算符和字符串中的关键字', () => {
  assert.equal(Yan.run('输出（２＋１２）').output,'14');
  assert.equal(Yan.run('输出（“结束”，“；”，3 ＊ 7 ≥ 20 且 4 ！＝ 7）').output, '结束；真');
});
test('函数 · 不会因局部同名变量覆盖外层值', () => {
  assert.equal(Yan.run('定义 甲 = 1；如果 真；定义 甲 = 甲+9；输出(甲)；结束；输出(甲)').output,'10\n1');
});
test('边界 · 递归、空循环、文本增长都会被终止', () => {
  for (const source of ['函数 甲()；甲()；结束；甲()', '当 真；结束', '定义 文 = "x"；当 真；文 = 文 + 文；结束']) {
    assert.throws(() => Yan.run(source), Yan.YanError);
  }
});
