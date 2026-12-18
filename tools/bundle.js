// 只合并受版本控制的前端与内置示例，不依赖 npm 包。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file),'utf8').replace(/\r\n/g, '\n');
const examples = ['你好','条件判断','斐波那契','递归阶乘','倒计时','契约检查'].map(
  name => ({ name: name + '.yan', text: read('examples/' + name + '.yan') })
);
const js = ['src/syntax.js','src/check.js','src/runtime.js','src/rattle.js'].map(read).join('\n')
  + '\nconst examples = ' + JSON.stringify(examples).replace(/</g, '\\u003c') + ';\n' + read('web/editor.js');
const html = read('web/template.html').replace('/* THEME */', () => read('web/style.css'))
  .replace('/* YAN */', () => js);
if (process.argv.includes('--check')) {
  if (html !== read('index.html')) throw new Error('请先执行 node tools/bundle.js 以更新 index.html。');
} else {
  fs.writeFileSync(path.join(root, 'index.html'), html);
}
