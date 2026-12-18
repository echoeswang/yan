// 「言」的词法和语法分析。所有坐标均指向原始 .yan 文件，行列从 1 开始。
(function (Yan) {
  'use strict';

  class YanError extends Error {
    constructor(message, at = {}) {
      super(message);
      this.name = 'YanError';
      this.line = at.line || 1;
      this.col = at.col || 1;
    }
  }
  const fail = (message, at) => { throw new YanError(message, at); };
  function formatError(error, source) {
    const row = source.split(/\r\n?|\n/)[error.line - 1] || '';
    return '第 ' + error.line + ' 行，第 ' + error.col + ' 列 · ' + error.message +
      (row ? '\n' + row.trim().slice(0, 140) : '');
  }
  const types = new Map([['整数', 'i64'], ['自然数', 'u64'], ['文本', 'str'], ['布尔', 'bool'], ['空', 'void']]);
  const aliases = new Map(Object.entries({
    '（': '(', '）': ')', '，': ',', '：': ':', '；': ';', '＝': '=',
    '＊': '*', '／': '/', '％': '%', '＜': '<', '＞': '>', '！': '!', '＋': '+', '－': '-', '×': '*', '÷': '/', '→': '->', '≥': '>=', '≤': '<=', '≠': '!=',
    '且': '&&', '或': '||', '非': '!'
  }));
  const reserved = new Set(['定义', '函数', '返回', '循环', '从', '到', '如果', '否则', '当', '结束',
    '要求', '保证', '真', '假', '结果', '输出', '转文本', ...types.keys()]);
  const precedence = new Map([
    ['||', 1], ['&&', 2], ['==', 3], ['!=', 3], ['<', 4], ['>', 4], ['<=', 4], ['>=', 4],
    ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6]
  ]);

  function tokenize(source) {
    if (source.length > 131072) fail('单个源文件不能超过 128 K 个 UTF-16 代码单元。');
    const chars = Array.from(source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'));
    const tokens = [];
    let i = 0, line = 1, start = 0;
    const quotes = new Map([['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']]);
    const escapes = new Map([['n', '\n'], ['t', '\t'], ['r', '\r'], ['\\', '\\'], ...[...quotes.values()].map(x => [x, x])]);
    while (i < chars.length) {
      const pos = { line, col: i - start + 1 };
      const emit = (tag, value) => tokens.push({ ...pos, tag, value });
      const c = chars[i++];
      if (c === '\n') {
        emit('sep', ';');
        line++;
        start = i;
      } else if (/\s/u.test(c)) {
        continue;
      } else if (c === '#' || (c === '/' && chars[i] === '/') || (c === '／' && chars[i] === '／')) {
        while (i < chars.length && chars[i] !== '\n') i++;
      } else if (quotes.has(c)) {
        let value = '';
        while (i < chars.length && chars[i] !== quotes.get(c) && chars[i] !== '\n') {
          const ch = chars[i++];
          if (ch !== '\\') value += ch;
          else {
            if (!escapes.has(chars[i])) fail('无法识别文本中的转义符，请检查反斜杠。', pos);
            value += escapes.get(chars[i++]);
          }
        }
        if (chars[i] !== quotes.get(c)) fail('文本缺少右引号「' + quotes.get(c) + '」。', pos);
        i++;
        emit('str', value);
      } else if (/[0-9０-９]/.test(c)) {
        const begin = i - 1;
        while (i < chars.length && /[0-9０-９]/.test(chars[i])) i++;
        if (i - begin > 20) fail('数字太长，最多 20 位。', pos);
        emit('int', BigInt(chars.slice(begin, i).join('').normalize('NFKC')));
      } else if (/[_\p{ID_Start}]/u.test(c)) {
        const begin = i - 1;
        while (i < chars.length && /[_\p{ID_Continue}]/u.test(chars[i])) i++;
        const word = chars.slice(begin, i).join('').normalize('NFC');
        if (word.length > 128) fail('名称太长，请缩短到 128 字以内。', pos);
        if (aliases.has(word)) emit('op', aliases.get(word));
        else emit(reserved.has(word) ? 'kw' : 'id', word);
      } else {
        let sym = aliases.get(c) || c;
        const pair = sym + (aliases.get(chars[i]) || chars[i] || '');
        if (i < chars.length && ['==', '!=', '<=', '>=', '->', '&&', '||'].includes(pair)) {
          sym = pair;
          i++;
        }
        if (sym === ';') emit('sep', ';');
        else if ('(),:=+-*/%<>!'.includes(sym) || precedence.has(sym) || sym === '->') emit('op', sym);
        else fail('无法识别字符「' + c + '」。', pos);
      }
    }
    tokens.push({ tag: 'eof', value: '', line, col: i - start + 1 });
    return tokens;
  }

  function parse(source) {
    const tokens = tokenize(source);
    let index = 0, depth = 0;
    const peek = () => tokens[index];
    const next = () => tokens[index++];
    const at = (word) => !['str', 'int', 'eof'].includes(peek().tag) && peek().value === word;
    const take = (word) => at(word) && next();
    const expect = (word) => take(word) || fail('这里需要「' + word + '」。', peek());
    const mark = ({ line, col }, kind, fields) => ({ line, col, kind, ...fields });
    const skip = () => { while (peek().tag === 'sep') next(); };
    function endLine() {
      if (peek().tag !== 'eof' && peek().tag !== 'sep') fail('请换行或用分号分隔语句。', peek());
      skip();
    }
    function ident() {
      if (peek().tag !== 'id') fail('这里需要名称，不能使用关键字或数字开头。', peek());
      return next();
    }
    function typeName() {
      if (peek().tag !== 'kw' || !types.has(peek().value)) fail('类型应为整数、自然数、文本、布尔或空。', peek());
      return types.get(next().value);
    }
    function list(read) {
      const result = [];
      if (!take(')')) {
        do { result.push(read()); } while (take(','));
        expect(')');
      }
      return result;
    }
    function primary() {
      const token = peek();
      if (take('(')) {
        const inner = expression();
        expect(')');
        return inner;
      }
      if (take('-') || take('!')) {
        const value = expression(7);
        if (token.value === '-' && value.kind === 'int' && value.value >= 0n) {
          return mark(token, 'int', { value: -value.value });
        }
        return mark(token, 'unary', { op: token.value, value });
      }
      if (take('真') || take('假')) return mark(token, 'bool', { value: token.value === '真' });
      if (token.tag === 'str' || token.tag === 'int') return mark(token, token.tag, { value: next().value });
      if (token.tag === 'id' || at('结果') || at('输出') || at('转文本')) {
        const name = next().value;
        if (take('(')) return mark(token, 'call', { name, args: list(() => expression()) });
        return mark(token, 'var', { name });
      }
      fail('这里需要一个值、变量或函数调用。', token);
    }
    function expression(min = 1) {
      if (++depth > 100) fail('表达式或语句嵌套过深。', peek());
      let left = primary(), chain = 0;
      while (peek().tag === 'op' && precedence.get(peek().value) >= min) {
        const op = next();
        if (++chain > 100) fail('表达式过长，请分成多行计算。', op);
        left = mark(op, 'binary', { op: op.value, left, right: expression(precedence.get(op.value) + 1) });
      }
      depth--;
      return left;
    }
    function block() {
      if (++depth > 100) fail('语句嵌套过深。', peek());
      const body = [];
      while (!at('结束') && !at('否则') && peek().tag !== 'eof') {
        body.push(statement());
        endLine();
      }
      depth--;
      return body;
    }
    function statement() {
      const t = peek();
      if (take('定义')) {
        const name = ident().value;
        const type = take(':') ? typeName() : null;
        expect('=');
        return mark(t, 'let', { name, type, value: expression() });
      }
      if (take('返回')) return mark(t, 'return', { value: ['eof', 'sep'].includes(peek().tag) ? null : expression() });
      if (take('如果')) {
        const test = expression();
        endLine();
        const yes = block();
        let no = [];
        if (take('否则')) {
          endLine();
          no = block();
        }
        expect('结束');
        return mark(t, 'if', { test, then: yes, else: no });
      }
      if (take('循环')) {
        const name = ident().value;
        expect('从');
        const from = expression();
        expect('到');
        const to = expression();
        endLine();
        const body = block();
        expect('结束');
        return mark(t, 'for', { name, from, to, body });
      }
      if (take('当')) {
        const test = expression();
        endLine();
        const body = block();
        expect('结束');
        return mark(t, 'while', { test, body });
      }
      if (t.tag === 'id' && tokens[index + 1].tag === 'op' && tokens[index + 1].value === '=') {
        const name = next().value;
        next();
        return mark(t, 'set', { name, value: expression() });
      }
      if (at('要求') || at('保证')) fail('请把契约写在函数声明之后、函数体之前。', t);
      if (at('函数')) fail('函数只能定义在最外层。', t);
      if (at('结束') || at('否则')) fail('这里多了一个「' + t.value + '」。', t);
      const value = expression();
      if (value.kind !== 'call') fail('请用「输出(…)」显示值，或用「定义」保存它。', t);
      return mark(t, 'expr', { value });
    }
    function declaration() {
      const t = expect('函数');
      const name = ident().value;
      expect('(');
      const params = list(() => {
        const p = ident();
        expect(':');
        return mark(p, 'param', { name: p.value, type: typeName() });
      });
      const type = take('->') ? typeName() : 'void';
      endLine();
      const requires = [], ensures = [];
      while (at('要求') || at('保证')) {
        (next().value === '要求' ? requires : ensures).push(expression());
        endLine();
      }
      const body = block();
      expect('结束');
      return mark(t, 'fn', { name, params, type, requires, ensures, body });
    }
    const program = mark(peek(), 'program', { functions: [], body: [] });
    skip();
    while (peek().tag !== 'eof') {
      if (at('函数')) program.functions.push(declaration());
      else program.body.push(statement());
      endLine();
    }
    return program;
  }
  Object.assign(Yan, { YanError, formatError, parse });
})(globalThis.Yan = {});
