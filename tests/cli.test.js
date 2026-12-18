'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cli = path.resolve(__dirname, '../yan.js');

function fixture(t, source = '输出("你好，言！")') {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'yan-cli-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const file = name => path.join(cwd, name);
  fs.writeFileSync(file('示 例.yan'), source);
  const exec = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 5000 });
    if (result.error) throw result.error;
    return result;
  };
  return { file, exec };
}

test('CLI · 帮助与版本', t => {
  const { exec } = fixture(t);
  assert.match(exec('-h').stdout, /编译/);
  assert.match(exec('--version').stdout, /^0\.1\.0\n$/);
});

test('CLI · 默认运行和中英文别名，兼容 BOM 与空格路径', t => {
  const { exec } = fixture(t, '\uFEFF输出("你好，言！")\r\n输出()');
  for (const args of [[], ['运行'], ['run']]) {
    const { status, stdout, stderr } = exec(...args, '示 例.yan');
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '');
    assert.equal(stdout, '你好，言！\n\n');
  }
});

test('CLI · 检查不运行代码，无输出的程序不额外换行', t => {
  const { exec, file } = fixture(t, '定义 商 = 1 / 0');
  assert.equal(exec('检查', '示 例.yan').status, 0);
  assert.equal(exec('run', '示 例.yan').status, 1);
  fs.writeFileSync(file('示 例.yan'), '定义 总数 = 100');
  assert.equal(exec('示 例.yan').stdout, '');
});

test('CLI · 支持显式和默认输出路径，拒绝覆盖文件', t => {
  const { exec, file } = fixture(t);
  const result = exec('编译', '示 例.yan', '-o', 'hello.rt');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /未执行原生编译或形式化证明/);
  const source = fs.readFileSync(file('hello.rt'), 'utf8');
  assert.match(source, /fn main\(/);
  assert.equal(exec('build', '示 例.yan').status, 0);
  assert.equal(fs.readFileSync(file('示 例.rt'), 'utf8'), source);
  fs.writeFileSync(file('示 例.rt'), '保留');
  assert.equal(exec('build', '示 例.yan').status, 1);
  assert.equal(fs.readFileSync(file('示 例.rt'), 'utf8'), '保留');
  assert.equal(exec('build', '示 例.yan', '-o', '示 例.yan').status, 2);
  assert.equal(fs.readFileSync(file('示 例.yan'), 'utf8'), '输出("你好，言！")');
});

test('CLI · 错误通过 stderr 报告，失败时不创建目标文件', t => {
  const { exec, file } = fixture(t, '输出(不存在)');
  for (const command of ['check', 'run', 'build']) {
    const result = exec(command, '示 例.yan');
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /示 例\.yan/);
    assert.doesNotMatch(result.stderr, /at Object\./);
  }
  assert.equal(fs.existsSync(file('示 例.rt')), false);
  assert.equal(exec('run', '不存在.yan').status, 1);
  assert.equal(exec('run', '示 例.yan', '-o', '非法.rt').status, 2);
  fs.writeFileSync(file('坏编码.yan'), Buffer.from([0xFF]));
  assert.match(exec('坏编码.yan').stderr, /UTF-8/);
});
