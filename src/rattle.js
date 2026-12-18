// Rattle's checked-arithmetic Rust dialect. The input is a typed Yan AST.
// No source fragment from the user is ever used as a format string or identifier.
(function (Yan) {
  'use strict';

  const types = new Map([['i64', 'i64'], ['u64', 'u64'], ['bool', 'bool'], ['str', 'String'], ['void', '()']]);
  const operators = new Set(['+', '-', '*', '/', '%', '<', '<=', '>', '>=', '==', '!=', '&&', '||']);
  const escapes = new Map([['\n', '\\n'], ['\r', '\\r'], ['\t', '\\t'], ['"', '\\"'], ['\\', '\\\\']]);

  function unsupported(node) {
    throw new Yan.YanError('无法生成 Rattle 源码，请先完成「言」的类型检查。', node);
  }

  function type(node) {
    return types.get(node.type) || unsupported(node);
  }

  function id(node) {
    if (!Number.isSafeInteger(node.id) || node.id < 0) unsupported(node);
    return node.id;
  }

  function stringLiteral(node) {
    // Rattle forbids some invisible characters even inside a literal.
    const safe = node.value.replace(/["\\\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, c => {
      if (/\p{Cs}/u.test(c)) throw new Yan.YanError('文本中有不完整的 Unicode 字符。', node);
      return escapes.get(c) || '\\u{' + c.codePointAt(0).toString(16) + '}';
    });
    return '"' + safe + '".to_string()';
  }

  // Human-readable labels live only in comments. Numeric symbol IDs distinguish
  // scopes, including different variables with the same original spelling.
  function label(node) {
    return node.name.replace(/[^\p{L}\p{N}\p{M}_]/gu, '_');
  }

  function toRattle(program) {
    const lines = [];
    let depth = 0;
    let needsRem = false;
    const line = text => lines.push('    '.repeat(depth) + text);
    const block = (header, body) => {
      line(header + ' {');
      depth++;
      body();
      depth--;
      line('}');
    };

    // Strings in Yan have value semantics. Keep each binding alive for later reads.
    function read(node) {
      return 'v' + id(node) + (node.type === 'str' ? '.clone()' : '');
    }

    function display(node) {
      const code = expr(node);
      return node.type === 'bool' ? `(if ${code} { "真" } else { "假" })` : code;
    }

    function expr(node) {
      switch (node.kind) {
        case 'int':
          if (typeof node.value !== 'bigint') unsupported(node);
          if (node.value === -9223372036854775808n) return 'i64::MIN';
          return `${node.value}${type(node)}`;
        case 'str': return stringLiteral(node);
        case 'bool': return node.value ? 'true' : 'false';
        case 'var': return read(node);
        case 'unary': {
          const value = expr(node.value);
          if (node.op === '+') return value;
          if (node.op === '-') return `(0${type(node)} - ${value})`;
          if (node.op === '!') return `(!${value})`;
          return unsupported(node);
        }
        case 'binary': {
          if (!operators.has(node.op)) unsupported(node);
          const a = expr(node.left);
          const b = expr(node.right);
          if (node.type === 'str' && node.op === '+') return `format!("{}{}", ${a}, ${b})`;
          if (node.type === 'i64' && node.op === '%') {
            needsRem = true;
            return `yan_rem(${a}, ${b})`;
          }
          return `(${a} ${node.op} ${b})`;
        }
        case 'call':
          if (node.name === '输出') {
            if (!node.args.length) return 'println!()';
            return `println!("${'{}'.repeat(node.args.length)}", ${node.args.map(display).join(', ')})`;
          }
          if (node.name === '转文本') {
            const arg = node.args[0];
            return arg.type === 'str' ? expr(arg) : `(${display(arg)}).to_string()`;
          }
          return `f${id(node)}(${node.args.map(expr).join(', ')})`;
        default: return unsupported(node);
      }
    }

    function statement(node) {
      switch (node.kind) {
        case 'let':
          line(`let mut v${id(node)}: ${type(node)} = ${expr(node.value)}; // ${label(node)}`);
          break;
        case 'set':
          line(`v${id(node)} = ${expr(node.value)};`);
          break;
        case 'expr':
          line(expr(node.value) + ';');
          break;
        case 'return':
          line(node.value ? `return ${expr(node.value)};` : 'return;');
          break;
        case 'if':
          block('if ' + expr(node.test), () => node.then.forEach(statement));
          if (node.else.length) block('else', () => node.else.forEach(statement));
          break;
        case 'while':
          block('while ' + expr(node.test), () => node.body.forEach(statement));
          break;
        case 'for': {
          // Both bounds are evaluated exactly once. Stop before incrementing MAX.
          const counter = 'v' + id(node), end = 'end' + id(node);
          line(`let mut ${counter}: ${type(node)} = ${expr(node.from)}; // ${label(node)}`);
          line(`let ${end}: ${type(node)} = ${expr(node.to)};`);
          block(`while ${counter} <= ${end}`, () => {
            node.body.forEach(statement);
            line(`if ${counter} == ${end} { break; }`);
            line(`${counter} += 1${type(node)};`);
          });
          break;
        }
        default: unsupported(node);
      }
    }

    function contracts(kind, checks) {
      for (const check of checks) {
        const at = Number.isSafeInteger(check.line) ? '第 ' + check.line + ' 行' : '';
        line(`assert!(${expr(check)}, "言 ${at}${kind}未满足");`);
      }
    }

    function emitFunction(fn) {
      const name = 'f' + id(fn);
      const params = fn.params.map(p => `v${id(p)}: ${type(p)}`).join(', ');
      const returns = fn.type === 'void' ? '' : ' -> ' + type(fn);
      const signature = suffix => `fn ${name}${suffix}(${params})${returns}`;
      const labels = fn.params.map(p => `v${id(p)}=${label(p)}`);
      line('// ' + [label(fn), ...labels].join(' · '));
      block(signature(''), () => {
        contracts('要求', fn.requires);
        if (!fn.ensures.length) return fn.body.forEach(statement);
        // A wrapper checks every return path, including early and implicit returns.
        const invoke = `${name}_body(${fn.params.map(read).join(', ')})`;
        line(fn.type === 'void' ? invoke + ';' : `let v0: ${type(fn)} = ${invoke};`);
        contracts('保证', fn.ensures);
        if (fn.type !== 'void') line('v0');
      });
      if (fn.ensures.length) {
        line('');
        block(signature('_body'), () => fn.body.forEach(statement));
      }
      line('');
    }

    line('#![dialect(Rust)]');
    line('// 言 → Rattle  ·  要求和保证仅作运行时断言，未进行形式化证明。');
    line('');
    program.functions.forEach(emitFunction);
    block('fn main()', () => {
      const main = program.functions.find(fn => fn.name === '主程序');
      if (main) line(`f${id(main)}();`);
      else program.body.forEach(statement);
    });
    if (needsRem) {
      // Rust's signed remainder would panic at MIN % -1. Yan returns zero.
      line('');
      block('fn yan_rem(a: i64, b: i64) -> i64', () => {
        line('if b == -1i64 { 0i64 } else { a % b }');
      });
    }
    return lines.join('\n') + '\n';
  }

  Yan.toRattle = toRattle;
})(globalThis.Yan);
