#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const Yan = require('./src/yan.js');

const version = '0.1.0';
const help = `言 Yan v${version} · 中文编程语言

  node yan.js 运行 示例.yan                 解释执行，可省略“运行”
  node yan.js 检查 示例.yan                 检查语法与类型，不执行
  node yan.js 编译 示例.yan [-o 输出.rt]    生成 Rattle 源码

命令也可写作 run、check、build。使用 -v 查看版本，-h 查看帮助。
默认在源文件旁生成同名 .rt 文件，已有文件不会被覆盖。
编译仅导出源码，未执行原生编译或形式化证明。`;

const commands = new Map([
  ['运行', 'run'], ['run', 'run'],
  ['检查', 'check'], ['check', 'check'],
  ['编译', 'build'], ['build', 'build'],
]);

function usage(message) {
  console.error(message + '\n\n' + help);
  process.exitCode = 2;
}

function main(args) {
  if (!args.length || ['-h', '--help', '帮助'].includes(args[0])) {
    return console.log(help);
  }
  if (['-v', '--version', '版本'].includes(args[0])) {
    return console.log(version);
  }

  const command = commands.has(args[0]) ? commands.get(args.shift()) : 'run';
  const [input, option, output] = args;
  if (!input || !/\.yan$/i.test(input)) return usage('请指定一个 .yan 源文件。');
  if (args.length !== 1 &&
      !(command === 'build' && args.length === 3 && option === '-o' && /\.rt$/i.test(output))) {
    return usage('参数有误。只有编译命令可以用 -o 指定 .rt 输出文件。');
  }

  let source;
  try {
    if (!fs.statSync(input).isFile()) throw new Error('请选择普通文件。');
    source = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(input));
  } catch (error) {
    const why = error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA'
      ? '请将文件保存为 UTF-8 编码。' : error.message;
    console.error(`无法读取「${input}」\n${why}`);
    process.exitCode = 1;
    return;
  }

  try {
    if (command === 'run') {
      const { output, lines } = Yan.run(source);
      if (lines > 0) process.stdout.write(output + '\n');
      return;
    }
    const program = Yan.compile(source);
    if (command === 'check') return console.log(`语法和类型检查通过 · ${input}`);

    const target = output || input.replace(/\.yan$/i, '.rt');
    const code = Yan.toRattle(program);
    try {
      // Exclusive creation also protects existing symlinks and hard links.
      fs.writeFileSync(target, code, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      const why = error.code === 'EEXIST'
        ? '文件已存在。请用 -o 选择新的 .rt 文件名。' : error.message;
      console.error(`无法写入「${target}」\n${why}`);
      process.exitCode = 1;
      return;
    }
    console.log(`已生成 Rattle 源码「${target}」。未执行原生编译或形式化证明。`);
  } catch (error) {
    if (!(error instanceof Yan.YanError)) throw error;
    console.error(input + '\n' + Yan.formatError(error, source));
    process.exitCode = 1;
  }
}

main(process.argv.slice(2));
