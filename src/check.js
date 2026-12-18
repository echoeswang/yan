// 名称绑定与类型检查。每个绑定分配一个编号，供解释器和 Rattle 生成器共用。
(function (Yan) {
  'use strict';
  const typeNames = { i64: '整数', u64: '自然数', str: '文本', bool: '布尔', void: '空' };
  const numeric = type => type === 'i64' || type === 'u64';
  const fail = (message, node) => { throw new Yan.YanError(message, node); };
  function inRange(n, type, at) {
    const unsigned = type === 'u64';
    if (n < (unsigned ? 0n : -(1n << 63n)) || n > (unsigned ? (1n << 64n) - 1n : (1n << 63n) - 1n)) {
      fail(typeNames[type] + '超出了 64 位取值范围。', at);
    }
    return n;
  }

  function check(program) {
    const functions = new Map();
    let current = null, serial = 0, contract = false;
    const scopes = [];
    const invalid = (name, node) => fail('「' + name + '」已在这里定义。', node);
    const define = (node, writable) => {
      const scope = scopes.at(-1);
      if (scope.has(node.name)) invalid(node.name, node);
      if (node.type === 'void') fail('变量和参数不能是空类型。', node);
      node.id = ++serial;
      scope.set(node.name, { type: node.type, writable, id: node.id });
    };
    function lookup(name) {
      for (let i = scopes.length - 1; i >= 0; i--) {
        if (scopes[i].has(name)) return scopes[i].get(name);
      }
    }
    for (const fn of program.functions) {
      if (functions.has(fn.name)) invalid(fn.name, fn);
      fn.id = ++serial;
      functions.set(fn.name, fn);
    }
    const main = functions.get('主程序');
    if (main && (main.params.length || main.type !== 'void')) fail('主程序应当没有参数，也没有返回值。', main);
    if (main && program.body.length) fail('已有主程序，请把最外层的语句移到主程序中。', program.body[0]);

    // 只让无类型数字常量适配上下文。例如 0 < 余额 中的 0 可以是自然数。
    function hint(node) {
      switch (node.kind) {
        case 'var': return lookup(node.name)?.type;
        case 'call': return node.name === '转文本' ? 'str' : functions.get(node.name)?.type;
        case 'binary': return hint(node.left) || hint(node.right);
        case 'unary': return node.op === '-' ? 'i64' : 'bool';
        case 'str': return 'str';
        case 'bool': return 'bool';
      }
    }
    function value(node, expected) {
      const actual = infer(node, expected);
      node.type = actual;
      if (actual === 'void') fail('这个调用没有返回值，不能用在表达式里。', node);
      if (expected && actual !== expected) {
        fail('这里需要' + typeNames[expected] + '，实际得到' + typeNames[actual] + '。', node);
      }
      return actual;
    }
    function infer(n, expected) {
      if (n.kind === 'int') {
        const type = expected === 'u64' ? 'u64' : 'i64';
        inRange(n.value, type, n);
        return type;
      }
      if (n.kind === 'str' || n.kind === 'bool') return n.kind;
      if (n.kind === 'var') {
        const binding = lookup(n.name);
        if (!binding) {
          if (n.name === '结果') fail('只有返回值非空的函数才可以在「保证」中引用「结果」。', n);
          fail('找不到变量「' + n.name + '」，请先定义。', n);
        }
        n.id = binding.id;
        return binding.type;
      }
      if (n.kind === 'call') {
        if (contract) fail('契约中只允许参数、常量、运算和后置条件中的结果。', n);
        if (n.name === '输出' || n.name === '转文本') {
          if (n.name === '转文本' && n.args.length !== 1) fail('转文本需要一个参数。', n);
          n.args.forEach(a => value(a));
          return n.name === '输出' ? 'void' : 'str';
        }
        const fn = functions.get(n.name);
        if (!fn) fail('找不到函数「' + n.name + '」。', n);
        n.id = fn.id;
        if (fn.params.length !== n.args.length) fail('「' + n.name + '」需要 ' + fn.params.length + ' 个参数。', n);
        fn.params.forEach((p, i) => value(n.args[i], p.type));
        return fn.type;
      }
      if (n.kind === 'unary') return value(n.value, n.op === '!' ? 'bool' : 'i64');
      if (n.op === '&&' || n.op === '||') {
        value(n.left, 'bool');
        value(n.right, 'bool');
        return 'bool';
      }
      const comparison = ['==', '!=', '<', '>', '<=', '>='].includes(n.op);
      const context = comparison ? null : expected;
      const maybe = context || hint(n.left) || hint(n.right);
      const t = value(n.left, numeric(maybe) ? maybe : null);
      value(n.right, t);
      if (n.op === '==' || n.op === '!=') return 'bool';
      if (t === 'str' && n.op === '+') return 'str';
      if (!numeric(t)) fail('运算「' + n.op + '」需要两个同类型的数字。', n);
      return comparison ? 'bool' : t;
    }
    function body(stmts, scoped = true) {
      if (scoped) scopes.push(new Map());
      let returns = false;
      for (const n of stmts) {
        if (returns) fail('这条语句在返回之后，无法执行。', n);
        switch (n.kind) {
          case 'let':
            n.type = value(n.value, n.type);
            define(n, true);
            break;
          case 'set': {
            const binding = lookup(n.name);
            if (!binding) fail('请先用「定义」声明「' + n.name + '」。', n);
            if (!binding.writable) fail('参数和循环变量不能重新赋值。', n);
            n.id = binding.id;
            n.type = value(n.value, binding.type);
            break;
          }
          case 'expr':
            n.value.type = infer(n.value);
            break;
          case 'return':
            if (!current) fail('「返回」只能出现在函数中。', n);
            if (n.value && current.type === 'void') fail('这个函数没有声明返回类型。', n);
            if (!n.value && current.type !== 'void') fail('此处应返回' + typeNames[current.type] + '。', n);
            if (n.value) value(n.value, current.type);
            returns = true;
            break;
          case 'if': {
            value(n.test, 'bool');
            const a = body(n.then), b = body(n.else);
            returns = a && b;
            break;
          }
          case 'while':
            value(n.test, 'bool');
            body(n.body);
            break;
          case 'for': {
            const t = hint(n.from) || hint(n.to);
            n.type = value(n.from, numeric(t) ? t : 'i64');
            value(n.to, n.type);
            scopes.push(new Map());
            define(n, false);
            body(n.body, false);
            scopes.pop();
            break;
          }
        }
      }
      if (scoped) scopes.pop();
      return returns;
    }
    body(program.body);
    for (const fn of program.functions) {
      current = fn;
      scopes.push(new Map());
      fn.params.forEach(p => define(p, false));
      contract = true;
      for (const req of fn.requires) value(req, 'bool');
      if (fn.type !== 'void') scopes.at(-1).set('结果', { type: fn.type, id: 0, writable: false });
      for (const ens of fn.ensures) value(ens, 'bool');
      scopes.at(-1).delete('结果');
      contract = false;
      const returns = body(fn.body, false);
      if (!returns && fn.type !== 'void') fail('函数「' + fn.name + '」中有路径没有返回' + typeNames[fn.type] + '。', fn);
      scopes.pop();
    }
    return program;
  }

  function compile(source) {
    try { return check(Yan.parse(source)); }
    catch (error) {
      if (error instanceof RangeError) fail('表达式嵌套太深，请拆成几条语句。');
      throw error;
    }
  }
  Object.assign(Yan, { check, compile, inRange });
})(globalThis.Yan);
