'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Yan = require('../src/yan.js');

const generate = source => Yan.toRattle(Yan.compile(source));

test('生成独立的 Rattle Rust 方言入口，主程序只调用一次', () => {
  const src = '函数 主程序()\n输出("你好，世界！")\n结束';
  const rt = generate(src);
  assert.equal(rt, generate(src));
  assert.match(rt, /^#!\[dialect\(Rust\)\]/);
  assert.match(rt, /fn (f\d+)\(\) \{[\s\S]+fn main\(\) \{\s*\1\(\);\s*\}/);
  assert.equal(rt.match(/println!/g).length, 1);
  assert.ok(rt.includes('println!("{}", "你好，世界！".to_string());'));
});

test('用户文本不会被当作格式模板，换行、双引号及方向控制符均转义', () => {
  const src = '输出("花括号 {} \\"; 输出(8) // \\n\u202e")';
  const rt = generate(src);
  assert.ok(rt.includes('println!("{}", "花括号 {} \\"; 输出(8) // \\n\\u{202e}".to_string());'));
  assert.ok(!rt.includes('\u202e'));
});

test('标识符用不同编号编码，文本可以传参后再次使用，布尔值显示为中文', () => {
  const rt = generate(`
    函数 回声(内容: 文本) -> 文本
        返回 内容
    结束
    定义 内容 = "作者"
    定义 标题 = 内容 + " = " + 转文本(假)
    输出(回声(内容), 内容, 标题, 真)
    输出()
  `);
  assert.match(rt, /fn f\d+\(v\d+: String\) -> String/);
  assert.match(rt, /f\d+\((v\d+)\.clone\(\)\), \1\.clone\(\)/);
  assert.match(rt, /format!\("\{\}\{\}"/);
  assert.match(rt, /if false \{ "真" \} else \{ "假" \}/);
  assert.ok(rt.includes('println!();'));
});

test('要求在函数体之前，保证统一检查所有提前返回的值', () => {
  const rt = generate(`
    函数 减免(数: 自然数) -> 自然数
        要求 数 >= 1
        保证 结果 <= 数
        如果 数 > 5
            返回 数 - 5
        否则
            返回 0
        结束
    结束
    输出(减免(9))
  `);
  assert.match(rt, /assert!\(.+要求.+\n\s*let v0: u64 = (f\d+_body)\(v\d+\);\s*assert!\(\(v0 <= v\d+\).+保证.+\s+v0\s+\}\s+fn \1\(/);
  assert.ok(rt.includes('9u64'));
  assert.equal(rt.match(/assert!/g).length, 2);
});

test('空返回值函数也在隐式返回之后检查保证', () => {
  const rt = generate('函数 展示(数: 整数)\n保证 数 > 0\n输出(数)\n结束\n展示(3)');
  assert.match(rt, /f\d+_body\(v\d+\);\s*assert!\(/);
  assert.doesNotMatch(rt, /let v0/);
});

test('循环上界只求值一次，先退出再自增，避免整数最大值溢出', () => {
  const rt = generate(`
    定义 上限 = 9223372036854775807
    循环 当前 从 上限 到 上限
        上限 = 0
        输出(当前)
    结束
  `);
  assert.match(rt, /let (end\d+): i64 = v\d+;\s*while (v\d+) <= \1 \{[\s\S]*if \2 == \1 \{ break; \}\s*\2 \+= 1i64;/);
  assert.ok(rt.includes('9223372036854775807i64'));
});

test('自然数不降精度，最小有符号整数对 -1 取余有单独处理', () => {
  const rt = generate('定义 大: 自然数 = 18446744073709551615\n输出(大)\n输出(-9223372036854775808 % -1)');
  assert.ok(rt.includes('18446744073709551615u64'));
  assert.ok(rt.includes('yan_rem(i64::MIN, -1i64)'));
  assert.ok(rt.includes('if b == -1i64 { 0i64 }'));
});

test('拒绝伪造的非数值标识符，不能注入 Rattle 代码', () => {
  const tree = Yan.compile('定义 名字 = 3');
  tree.body[0].id = '0; println!()';
  assert.throws(() => Yan.toRattle(tree), Yan.YanError);
});
