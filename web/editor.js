(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const editor = $('editor'), paint = $('paint'), nums = $('nums');
  const files = examples.map(ex => ({ ...ex, original: ex.text, saved: ex.text }));
  const narrow = matchMedia('(max-width:1050px)');
  let active, mode = 'run', errorAt, timer, creating = false;
  const dirty = f => f.saved !== f.text;
  const tell = msg => {
    clearTimeout(timer);
    $('toast').textContent = msg;
    $('toast').hidden = false;
    timer = setTimeout(() => { $('toast').hidden = true; }, 2500);
  };
  const setNav = () => document.body.classList.toggle('folded', narrow.matches);
  setNav();
  narrow.addEventListener('change', setNav);
  $('menu').onclick = () => document.body.classList.toggle('folded');
  $('theme').onclick = () => document.documentElement.classList.toggle('dark');
  $('guide').onclick = () => $('manual').showModal();
  $('close').onclick = () => $('manual').close();
  document.querySelector('.workspace').addEventListener('pointerdown', () => {
    if (narrow.matches) document.body.classList.add('folded');
  });

  // 高亮只处理显示文本。文件名、用户源代码、诊断、运行输出都按纯文本插入。
  const token = /(?:\/\/|／／|#)[^\n]*|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|“(?:[^”\\\n]|\\.)*”?|‘(?:[^’\\\n]|\\.)*’?|[_\p{ID_Start}][_\p{ID_Continue}]*|[0-9０-９]+/gu;
  const keywords = new Set('函数 定义 返回 结束 循环 从 到 如果 否则 当 要求 保证 且 或 非'.split(' '));
  const types = new Set('整数 自然数 文本 布尔 真 假 空 结果'.split(' '));
  function highlight(s) {
    const fragment = document.createDocumentFragment();
    let prev = 0;
    if (s.length < 45000) {
      for (const m of s.matchAll(token)) {
        const v = m[0], next = m.index + v.length;
        const cls = /^[#\/／]/.test(v) ? 'cm' : /^["'“‘]/.test(v) ? 'lit'
          : keywords.has(v) ? 'kw' : types.has(v) || /^[0-9０-９]/.test(v) ? 'num'
          : /^[ \t]*[（(]/.test(s.slice(next, next + 25)) ? 'fn' : '';
        if (!cls) continue;
        fragment.append(s.slice(prev, m.index));
        const span = document.createElement('span');
        span.textContent = v;
        span.className = cls;
        fragment.append(span);
        prev = next;
      }
    }
    fragment.append(s.slice(prev) + '\n');
    paint.replaceChildren(fragment);
  }
  function syncScroll() {
    paint.scrollTop = nums.scrollTop = editor.scrollTop;
    paint.scrollLeft = editor.scrollLeft;
  }
  function cursor() {
    const before = editor.value.slice(0, editor.selectionStart);
    const line = before.split('\n').length;
    const col = Array.from(before.slice(before.lastIndexOf('\n') + 1)).length + 1;
    $('pos').textContent = '第 ' + line + ' 行，第 ' + col + ' 列';
    nums.querySelector('.current')?.classList.remove('current');
    nums.children[line - 1]?.classList.add('current');
  }
  function redraw() {
    highlight(editor.value);
    const count = editor.value.split('\n').length;
    if (count > 5000) {
      nums.replaceChildren();
    } else {
      while (nums.childElementCount > count) nums.lastElementChild.remove();
      while (nums.childElementCount < count) {
        const n = document.createElement('div');
        n.textContent = nums.childElementCount + 1;
        nums.append(n);
      }
    }
    cursor();
    syncScroll();
  }
  editor.onscroll = syncScroll;
  document.addEventListener('selectionchange', () => { if (document.activeElement === editor) cursor(); });
  editor.oninput = () => {
    const before = dirty(active);
    active.text = editor.value;
    if (before !== dirty(active)) refreshList();
    redraw();
    status('run', '内容已修改，运行后查看结果', '', 'dim');
  };
  function refreshList() {
    $('name').textContent = active.name;
    $('dirty').textContent = dirty(active) ? '未保存' : '';
    $('reset').disabled = active.original === active.text;
    $('files').replaceChildren(...files.map(f => {
      const b = document.createElement('button');
      b.setAttribute('aria-current', String(active === f));
      b.append(document.querySelector('.file-icon').cloneNode(true));
      const label = document.createElement('span');
      label.textContent = f.name;
      b.append(label);
      if (dirty(f)) b.append(document.createElement('em'));
      b.title = f.name;
      b.onclick = () => { if (f !== active) select(f); if (narrow.matches) setNav(); };
      return b;
    }));
  }
  function select(f) {
    active = f;
    refreshList();
    editor.value = f.text;
    editor.setSelectionRange(0, 0);
    editor.scrollTop = editor.scrollLeft = 0;
    redraw();
    if (narrow.matches) setNav();
    if (f.result && f.result.text === f.text) status('run', ...f.result.view);
    else status('run', '就绪，点击「运行」开始', '', 'dim');
  }
  function status(view, msg, content, tone = '', error = null) {
    mode = view;
    const rt = view === 'rt';
    $('rtTab').setAttribute('aria-pressed', String(rt));
    $('resultTab').setAttribute('aria-pressed', String(!rt));
    $('export').hidden = !rt || !!error;
    $('copy').disabled = !content;
    $('out').className = rt && !error ? 'rt' : '';
    $('out').textContent = content;
    $('out').scrollTop = $('out').scrollLeft = 0;
    $('state').className = tone;
    $('state').textContent = msg;
    errorAt = error;
    $('locate').hidden = !error;
    nums.querySelector('.bad')?.classList.remove('bad');
    if (error) nums.children[error.line - 1]?.classList.add('bad');
    $('reset').disabled = active.original === active.text;
  }
  function perform(action) {
    const source = editor.value, rt = action === 'rt';
    let result;
    try {
      const ast = Yan.compile(source);
      if (rt) result = ['实验性源码 · 未经原生编译或证明', Yan.toRattle(ast), 'dim'];
      else if (action === 'check') result = ['检查通过', '语法和类型检查通过。运行后将检查本次调用的契约。'];
      else {
        const r = Yan.execute(ast);
        result = ['运行成功  ·  ' + r.steps + ' 步', r.lines ? r.output : '程序执行完毕，没有输出。'];
      }
    } catch (err) {
      if (!(err instanceof Yan.YanError)) throw err;
      const msg = rt ? '未能生成源码' : action === 'check' ? '检查未通过' : '运行出错';
      result = [msg, Yan.formatError(err, source), 'error', err];
    }
    if (!rt) active.result = { text: source, view: result };
    status(rt ? 'rt' : 'run', ...result);
  }
  $('run').onclick = () => perform('run');
  $('check').onclick = () => perform('check');
  $('rtTab').onclick = () => perform('rt');
  $('resultTab').onclick = () => {
    const r = active.result;
    if (r && r.text === editor.value) status('run', ...r.view);
    else status('run', '就绪，点击「运行」开始', '', 'dim');
  };
  $('locate').onclick = () => {
    if (!errorAt) return;
    const lines = editor.value.split('\n'), row = errorAt.line - 1;
    const start = lines.slice(0, row).reduce((a, s) => a + s.length + 1, 0);
    editor.focus();
    editor.setSelectionRange(start, start + (lines[row] || '').length);
    editor.scrollTop = Math.max(0, row * parseFloat(getComputedStyle(editor).lineHeight) - 60);
    cursor();
  };
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('out').textContent);
      tell('已复制');
    } catch {
      const range = document.createRange();
      range.selectNodeContents($('out'));
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      tell('已选中，请按 Ctrl / ⌘ + C 复制');
    }
  };
  function download(name, text) {
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  $('save').onclick = () => {
    download(active.name, editor.value);
    active.saved = editor.value;
    refreshList();
  };
  $('export').onclick = () => {
    if (mode === 'rt' && !errorAt) download(active.name.replace(/\.yan$/i, '.rt'), $('out').textContent);
  };
  $('reset').onclick = () => {
    if (confirm('恢复此文件的初始内容？当前编辑会丢失。')) {
      active.text = active.original;
      select(active);
      perform('run');
    }
  };
  function unique(name) {
    let copy = name, index = 2;
    while (files.some(f => f.name === copy)) copy = name.replace(/\.yan$/i, '-' + index++ + '.yan');
    return copy;
  }
  function naming(create) {
    creating = create;
    $('promptTitle').textContent = create ? '新建文件' : '重命名文件';
    $('filename').value = create ? unique('未命名.yan') : active.name;
    $('formError').textContent = '';
    $('naming').showModal();
    $('filename').setSelectionRange(0, $('filename').value.length - 4);
  }
  $('new').onclick = () => naming(true);
  $('name').onclick = () => naming(false);
  $('cancel').onclick = () => $('naming').close();
  $('fileForm').onsubmit = e => {
    e.preventDefault();
    const base = $('filename').value.trim().replace(/\.yan$/i,'');
    if (!base || /[\\/:*?"<>|\u0000-\u001f]/.test(base) || /^\.+$/.test(base)) {
      $('formError').textContent = '请换一个有效的文件名。';
      return;
    }
    const name = base + '.yan';
    if (files.some(f => (creating || f !== active) && f.name === name)) {
      $('formError').textContent = '已经有同名文件，请换个名字。';
      return;
    }
    $('naming').close();
    if (creating) {
      const f = { name, text: '', original: '', saved: '' };
      files.unshift(f);
      select(f);
    } else {
      active.name = name;
      refreshList();
    }
    editor.focus();
  };
  $('open').onclick = () => $('picker').click();
  $('picker').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 524288) return tell('文件超过 512 KB，请选择较小的源码。');
    try {
      const text = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n');
      if (text.length > 131072) return tell('源码过长，请拆分后打开。');
      const name = unique(file.name.replace(/\.(?:yan|txt)$/i, '') + '.yan');
      const f = { name, text, original:text, saved:text };
      files.unshift(f);
      select(f);
    } catch { tell('无法打开，请检查文件是否为 UTF-8 文本。'); }
  };
  window.addEventListener('beforeunload', e => {
    if (files.some(dirty)) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener('keydown', e => {
    if (e.isComposing || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
      e.preventDefault();
      $(e.key === 'Enter' ? 'run' : 'save').click();
    } else if (e.target === editor && e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end');
      editor.dispatchEvent(new Event('input'));
    }
  });
  select(files[0]);
  perform('run');
})();
