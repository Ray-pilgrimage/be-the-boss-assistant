/* lp.js: dựng mô hình cho 4 dạng bài (Chương 68–71), đọc mô hình LP dạng chữ, gọi bộ giải javascript-lp-solver.
   Dùng chung cho trang web (window.LP) và cho test Node (module.exports). */
(function (root) {
  'use strict';
  const solver = root.solver || (typeof require === 'function' ? require('javascript-lp-solver') : null);

  /* ---------- số và danh sách ---------- */
  // Nhận "10.000" (kiểu VN), "10,000" (kiểu Mỹ), "2,5", "15tr", "8%", "$1,037.03"
  function num(s) {
    if (typeof s === 'number') return s;
    let t = String(s == null ? '' : s).trim().toLowerCase().replace(/[\s$_]|usd|vnd|đồng|đ/g, '');
    let mul = 1;
    const suf = t.match(/(k|nghìn|ngàn|triệu|tr|tỷ|tỉ|%)$/);
    if (suf) { t = t.slice(0, -suf[1].length); mul = { k: 1e3, 'nghìn': 1e3, 'ngàn': 1e3, 'triệu': 1e6, tr: 1e6, 'tỷ': 1e9, 'tỉ': 1e9, '%': 1 }[suf[1]]; }
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else t = t.replace(',', '.');
    const v = Number(t) * mul;
    return t === '' || !isFinite(v) ? NaN : v;
  }
  // Danh sách: ngăn bằng dấu phẩy, chấm phẩy hoặc khoảng trắng (số thập phân dùng dấu chấm)
  const list = s => String(s || '').split(/[,;\s]+/).filter(Boolean).map(num);
  const matrix = s => String(s || '').split(/\n|;|\|/).map(r => r.trim()).filter(Boolean).map(list);
  // "1-10, 12" -> [1..10, 12]
  function parseSet(s) {
    const out = new Set();
    for (const part of String(s || '').split(/[,;\s]+/).filter(Boolean)) {
      const r = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (r) { for (let i = +r[1]; i <= +r[2]; i++) out.add(i); }
      else if (/^\d+$/.test(part)) out.add(+part);
      else throw new Error('Không hiểu "' + part + '" trong danh sách số thứ tự');
    }
    return [...out].sort((a, b) => a - b);
  }

  /* ---------- mô hình trung gian ---------- */
  const newModel = sense => ({ sense, obj: {}, objK: 0, cons: [], int: [], bin: [], free: [], names: {} });
  const holds = (l, op, r, tol) => op === '<=' ? l <= r + tol : op === '>=' ? l >= r - tol : Math.abs(l - r) <= tol;
  const dot = (coefs, x) => Object.entries(coefs).reduce((s, [v, a]) => s + a * (x[v] || 0), 0);

  function solve(m) {
    const label = v => m.names[v] ? v + ' (' + m.names[v] + ')' : v;
    const bad = [];
    for (const [v, c] of Object.entries(m.obj)) if (!isFinite(c)) bad.push('hệ số mục tiêu của ' + label(v));
    for (const c of m.cons) {
      if (!isFinite(c.rhs)) bad.push('vế phải của "' + (c.label || c.name) + '"');
      for (const [v, a] of Object.entries(c.coefs)) if (!isFinite(a)) bad.push('hệ số của ' + label(v) + ' trong "' + (c.label || c.name) + '"');
    }
    if (bad.length) return { status: 'error', msg: 'Có ô trống hoặc không phải số: ' + bad.slice(0, 3).join('; ') + (bad.length > 3 ? '…' : '') };
    for (const c of m.cons) {
      if (!Object.values(c.coefs).some(a => a) && !holds(0, c.op, c.rhs, 1e-9))
        return { status: 'infeasible', msg: 'Ràng buộc "' + (c.label || c.name) + '" không thể thỏa vì không có biến nào đóng góp.' };
    }
    // Đổi tên biến thành v0, v1… để không đụng các khóa kết quả của thư viện (feasible, result…)
    const vars = [...new Set([...Object.keys(m.obj), ...m.cons.flatMap(c => Object.keys(c.coefs)), ...m.int, ...m.bin, ...m.free])];
    if (!vars.length) return { status: 'error', msg: 'Mô hình chưa có biến nào.' };
    const id = new Map(vars.map((v, i) => [v, 'v' + i]));
    const variables = {}, constraints = {}, ints = {}, binaries = {}, unrestricted = {};
    vars.forEach(v => { variables[id.get(v)] = { '§obj': m.obj[v] || 0 }; });
    m.cons.forEach((c, k) => {
      const key = '§c' + k;
      // Chia ràng buộc cho hệ số lớn nhất: bộ giải so sai số tuyệt đối, nên số tiền cỡ tỷ đồng làm nó báo nhầm là vô nghiệm
      const sc = Math.max(0, ...Object.values(c.coefs).map(Math.abs)) || 1;
      constraints[key] = c.op === '<=' ? { max: c.rhs / sc } : c.op === '>=' ? { min: c.rhs / sc } : { equal: c.rhs / sc };
      for (const [v, a] of Object.entries(c.coefs)) if (a) variables[id.get(v)][key] = (variables[id.get(v)][key] || 0) + a / sc;
    });
    m.int.forEach(v => { ints[id.get(v)] = 1; });
    m.bin.forEach(v => { binaries[id.get(v)] = 1; });
    m.free.forEach(v => { unrestricted[id.get(v)] = 1; });
    let r;
    try {
      r = solver.Solve({ optimize: '§obj', opType: m.sense, constraints, variables, ints, binaries, unrestricted, options: { tolerance: 0, timeout: 20000 } });
    } catch (e) { return { status: 'error', msg: 'Bộ giải gặp lỗi: ' + e.message }; }
    if (!r || !r.feasible) return { status: 'infeasible', msg: 'Không có nghiệm thỏa mọi ràng buộc.' };
    if (r.bounded === false || !isFinite(r.result)) return { status: 'unbounded', msg: 'Hàm mục tiêu không bị chặn: thiếu ràng buộc giới hạn.' };
    const isInt = new Set([...m.int, ...m.bin]);
    const x = {};
    vars.forEach(v => {
      let val = r[id.get(v)] || 0;
      if (isInt.has(v) && Math.abs(val - Math.round(val)) < 1e-6) val = Math.round(val);
      if (Math.abs(val) < 1e-9) val = 0;
      x[v] = val;
    });
    const rows = m.cons.map(c => ({ name: c.name, label: c.label, op: c.op, rhs: c.rhs, lhs: dot(c.coefs, x) }));
    // Tự kiểm tra nghiệm trước khi báo kết quả
    const tol = c => 1e-6 * (1 + Math.abs(c.rhs) + Math.abs(c.lhs));
    const viol = rows.find(c => !holds(c.lhs, c.op, c.rhs, tol(c)));
    const neg = vars.find(v => !m.free.includes(v) && x[v] < -1e-6);
    const frac = [...isInt].find(v => Math.abs(x[v] - Math.round(x[v])) > 1e-6);
    if (viol || neg || frac) return { status: 'error', msg: 'Nghiệm bộ giải trả về không qua bước tự kiểm tra' + (viol ? ' (vi phạm "' + (viol.label || viol.name) + '")' : '') + '. Thử đơn giản hóa mô hình.' };
    return { status: 'optimal', obj: m.objK + dot(m.obj, x), x, rows };
  }

  /* ---------- mô hình dạng chữ ---------- */
  const fmt = c => String(+(+c).toPrecision(12));
  function expr(coefs, k) {
    const parts = [];
    for (const [v, a] of Object.entries(coefs)) {
      if (!a) continue;
      const mag = Math.abs(a) === 1 ? '' : fmt(Math.abs(a)) + ' ';
      parts.push((a < 0 ? '- ' : parts.length ? '+ ' : '') + mag + v);
    }
    if (k) parts.push((k < 0 ? '- ' : parts.length ? '+ ' : '') + fmt(Math.abs(k)));
    return parts.join(' ') || '0';
  }
  function toText(m) {
    const out = [];
    const legend = Object.entries(m.names);
    if (legend.length) legend.forEach(([v, n]) => out.push('// ' + v + ' = ' + n));
    out.push(m.sense + ': ' + expr(m.obj, m.objK));
    m.cons.forEach(c => out.push((c.label ? '// ' + c.label + '\n' : '') + c.name + ': ' + expr(c.coefs) + ' ' + c.op + ' ' + fmt(c.rhs)));
    const chunk = (kw, a) => { for (let i = 0; i < a.length; i += 12) out.push(kw + ' ' + a.slice(i, i + 12).join(', ')); };
    chunk('int', m.int); chunk('bin', m.bin); chunk('free', m.free);
    return out.join('\n');
  }

  const IDENT = /^[\p{L}_][\p{L}\p{N}_]*$/u;
  function side(str, err) {
    const s = str.trim(), coefs = {};
    let k = 0, pos = 0, first = true;
    if (!s) err('thiếu biểu thức ở một vế');
    const re = /\s*([+-]?)\s*(\d+\.?\d*|\.\d+)?\s*(\*)?\s*([\p{L}_][\p{L}\p{N}_]*)?\s*/uy;
    while (pos < s.length) {
      re.lastIndex = pos;
      const t = re.exec(s);
      if (!t || !t[0].length || (!t[2] && !t[4])) err('không hiểu "' + s.slice(pos, pos + 14).trim() + '"');
      if (!first && !t[1]) err('thiếu dấu + hoặc - trước "' + t[0].trim() + '"');
      if (t[3] && (!t[2] || !t[4])) err('dấu * phải nằm giữa hệ số và tên biến');
      const c = (t[1] === '-' ? -1 : 1) * (t[2] ? parseFloat(t[2]) : 1);
      if (t[4]) coefs[t[4]] = (coefs[t[4]] || 0) + c; else k += c;
      pos = re.lastIndex; first = false;
    }
    return { coefs, k };
  }
  function parse(text) {
    const m = newModel(null);
    let auto = 0;
    // Bỏ chú thích trước, rồi mới tách các câu viết chung dòng bằng dấu ;
    const stmts = String(text || '').split('\n').flatMap((raw, i) => raw.replace(/(\/\/|#).*$/, '').split(';').map(L => [L.trim(), i]));
    stmts.forEach(([L, i]) => {
      if (!L) return;
      const err = msg => { throw new Error('Dòng ' + (i + 1) + ': ' + msg + '.'); };
      let mm;
      if ((mm = L.match(/^(maximi[sz]e|minimi[sz]e|max|min)\b\s*:?\s*(.*)$/i))) {
        if (m.sense) err('chỉ được có một hàm mục tiêu');
        m.sense = mm[1].toLowerCase().startsWith('max') ? 'max' : 'min';
        const s = side(mm[2], err); m.obj = s.coefs; m.objK = s.k;
      } else if ((mm = L.match(/^(integer|int|binary|bin|free|unrestricted)\b\s*:?\s*(.*)$/i))) {
        const names = mm[2].split(/[\s,]+/).filter(Boolean);
        if (!names.length) err('thiếu tên biến sau "' + mm[1] + '"');
        names.forEach(n => { if (!IDENT.test(n)) err('"' + n + '" không phải tên biến hợp lệ'); });
        const kw = mm[1].toLowerCase();
        (kw.startsWith('int') ? m.int : kw.startsWith('bin') ? m.bin : m.free).push(...names);
      } else {
        let name = null, body = L;
        const nm = L.match(/^([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(.*)$/u);
        if (nm) { name = nm[1]; body = nm[2]; }
        const parts = body.split(/(<=|>=|=<|=>|≤|≥|==|=|<|>)/);
        if (parts.length < 3) err('thiếu dấu so sánh (<=, >= hoặc =)');
        if (parts.length > 3) err('mỗi dòng chỉ được một dấu so sánh');
        const op = { '<=': '<=', '=<': '<=', '≤': '<=', '<': '<=', '>=': '>=', '=>': '>=', '≥': '>=', '>': '>=', '=': '=', '==': '=' }[parts[1]];
        const a = side(parts[0], err), b = side(parts[2], err);
        const coefs = { ...a.coefs };
        for (const [v, c] of Object.entries(b.coefs)) coefs[v] = (coefs[v] || 0) - c;
        m.cons.push({ name: name || 'R' + (++auto), coefs, op, rhs: b.k - a.k });
      }
    });
    if (!m.sense) throw new Error('Thiếu hàm mục tiêu: thêm một dòng bắt đầu bằng max: hoặc min:.');
    return m;
  }

  /* ---------- Chương 68: lập lịch nhân sự (bài toán phủ nhu cầu) ---------- */
  function buildWorkforce(d) {
    const m = newModel('min');
    d.shifts.forEach((s, i) => {
      const v = 'x' + (i + 1);
      m.names[v] = s.name; m.obj[v] = num(s.cost);
      if (d.integer) m.int.push(v);
      if (String(s.max == null ? '' : s.max).trim() !== '') m.cons.push({ name: 'toida_' + v, label: 'Tối đa ' + s.name, coefs: { [v]: 1 }, op: '<=', rhs: num(s.max) });
    });
    d.periods.forEach((p, j) => {
      const coefs = {};
      d.shifts.forEach((s, i) => { const a = num(s.cover[j]); if (a) coefs['x' + (i + 1)] = a; });
      m.cons.push({ name: 'can_' + (j + 1), label: 'Nhu cầu ' + p.name, coefs, op: '>=', rhs: num(p.need) });
    });
    return m;
  }
  // n khoảng thời gian, mỗi người làm k khoảng liên tiếp (quay vòng nếu cyclic)
  function consecutiveShifts(periods, k, cyclic) {
    const n = periods.length, out = [];
    for (let i = 0; i < n; i++) {
      if (!cyclic && i + k > n) break;
      const cover = Array(n).fill(0);
      for (let t = 0; t < k; t++) cover[(i + t) % n] = 1;
      out.push({ name: 'Bắt đầu ' + periods[i], cost: 1, max: '', cover });
    }
    return out;
  }

  /* ---------- Chương 69: vận tải ---------- */
  function buildTransport(d) {
    const m = newModel(d.sense || 'min');
    const sup = d.supply.map(() => ({})), dem = d.demand.map(() => ({}));
    d.supply.forEach((s, i) => d.demand.forEach((t, j) => {
      const raw = d.cost[i] ? d.cost[i][j] : '';
      if (raw === '' || raw == null) return; // ô trống = không có tuyến
      const v = 'x' + (i + 1) + '_' + (j + 1);
      m.names[v] = s.name + ' đến ' + t.name; m.obj[v] = num(raw);
      sup[i][v] = 1; dem[j][v] = 1;
      if (d.integer) m.int.push(v);
    }));
    d.supply.forEach((s, i) => m.cons.push({ name: 'cung_' + (i + 1), label: 'Năng lực ' + s.name, coefs: sup[i], op: '<=', rhs: num(s.cap) }));
    d.demand.forEach((t, j) => m.cons.push({ name: 'cau_' + (j + 1), label: 'Nhu cầu ' + t.name, coefs: dem[j], op: d.dop || '>=', rhs: num(t.need) }));
    return m;
  }

  /* ---------- Chương 70: chọn dự án (biến nhị phân) ---------- */
  function buildCapital(d) {
    const m = newModel('max'), n = d.projects.length;
    const pick = i => { if (!(i >= 1 && i <= n)) throw new Error('Không có dự án số ' + i); return 'x' + i; };
    d.projects.forEach((p, i) => { const v = 'x' + (i + 1); m.names[v] = p.name; m.obj[v] = num(p.value); m.bin.push(v); });
    d.res.forEach((r, k) => {
      const coefs = {};
      d.projects.forEach((p, i) => { const a = num(d.use[i][k]); if (a) coefs['x' + (i + 1)] = a; });
      m.cons.push({ name: 'nguonluc_' + (k + 1), label: r.name, coefs, op: '<=', rhs: num(r.limit) });
    });
    (d.logic || []).forEach((g, q) => {
      if (g.type === 'if') {
        const a = pick(+g.a), b = pick(+g.b);
        if (a === b) throw new Error('Điều kiện "nếu… thì…" cần hai dự án khác nhau');
        m.cons.push({ name: 'dieukien_' + (q + 1), label: 'Chọn dự án ' + g.a + ' thì phải chọn dự án ' + g.b, coefs: { [a]: 1, [b]: -1 }, op: '<=', rhs: 0 });
      } else {
        const idx = parseSet(g.set);
        if (!idx.length) throw new Error('Nhóm dự án của điều kiện ' + (q + 1) + ' đang trống');
        const coefs = {}; idx.forEach(i => { coefs[pick(i)] = 1; });
        m.cons.push({ name: 'dieukien_' + (q + 1), label: (g.type === 'max' ? 'Tối đa ' : 'Tối thiểu ') + g.k + ' dự án trong nhóm ' + g.set, coefs, op: g.type === 'max' ? '<=' : '>=', rhs: num(g.k) });
      }
    });
    return m;
  }

  /* ---------- phối hợp sản phẩm: chọn sản lượng để lợi nhuận lớn nhất (dùng trong trợ lý) ---------- */
  function buildMix(d) {
    const m = newModel('max');
    d.products.forEach((p, i) => {
      const v = 'x' + (i + 1);
      m.names[v] = p.name; m.obj[v] = num(p.value);
      if (d.integer) m.int.push(v);
      if (String(p.max == null ? '' : p.max).trim() !== '') m.cons.push({ name: 'toida_' + v, label: 'Bán tối đa ' + p.name, coefs: { [v]: 1 }, op: '<=', rhs: num(p.max) });
    });
    d.res.forEach((r, k) => {
      const coefs = {};
      d.products.forEach((p, i) => { const a = num(d.use[i][k]); if (a) coefs['x' + (i + 1)] = a; });
      m.cons.push({ name: 'nguonluc_' + (k + 1), label: r.name, coefs, op: '<=', rhs: num(r.limit) });
    });
    return m;
  }

  /* ---------- Chương 71: hoạch định tài chính ---------- */
  // Mỗi khoản trả tháng t = P × nhân + cộng (P là biến quyết định)
  function loanTerms(d) {
    const n = Math.round(num(d.n)), g = (num(d.growth) || 0) / 100, step = num(d.step) || 0;
    const bumpAmt = num(d.bumpAmt) || 0, k = Math.round(num(d.firstK) || 0), ratio = isFinite(num(d.firstRatio)) ? num(d.firstRatio) : 1;
    const bumps = parseSet(d.bumps);
    if (!(n >= 1 && n <= 1200)) throw new Error('Số tháng phải từ 1 đến 1200');
    return Array.from({ length: n }, (_, i) => {
      const t = i + 1;
      return { p: (t <= k ? ratio : 1) * Math.pow(1 + g, Math.floor((t - 1) / 12)), k: step * (t - 1) + bumpAmt * bumps.filter(b => b <= t).length };
    });
  }
  function buildLoan(d) {
    const r = num(d.rate) / 100 / 12, balloon = num(d.balloon) || 0, begin = d.timing === 'begin';
    let B = { k: num(d.principal), p: 0 };
    for (const tm of loanTerms(d)) {
      B = begin ? { k: (B.k - tm.k) * (1 + r), p: (B.p - tm.p) * (1 + r) } : { k: B.k * (1 + r) - tm.k, p: B.p * (1 + r) - tm.p };
    }
    const m = newModel('min');
    m.obj.P = 1; m.names.P = 'khoản trả cơ sở mỗi tháng';
    // Số dư cuối kỳ là hàm tuyến tính của P, giống các ô công thức trong Excel
    m.cons.push({ name: 'so_du_cuoi', label: 'Số dư sau tháng ' + Math.round(num(d.n)) + ' bằng ' + balloon, coefs: { P: B.p }, op: '=', rhs: balloon - B.k });
    return m;
  }
  function loanSchedule(d, P) {
    const r = num(d.rate) / 100 / 12, begin = d.timing === 'begin';
    let bal = num(d.principal);
    return loanTerms(d).map((tm, i) => {
      const pay = P * tm.p + tm.k, beg = bal;
      const interest = begin ? (beg - pay) * r : beg * r;
      bal = beg - pay + interest;
      return { t: i + 1, beg, pay, interest, end: bal };
    });
  }
  function retireTerms(d) {
    const Nc = Math.round(num(d.ys)), Nw = Math.round(num(d.yw)), y1 = Math.round(num(d.y1) || 0);
    if (!(Nc >= 1 && Nw >= 1 && Nc + Nw <= 150)) throw new Error('Số năm đóng góp và số năm rút tiền phải từ 1 năm trở lên');
    const pct = d.mode === 'pct', sal = num(d.salary), sg = (num(d.sg) || 0) / 100, step = num(d.inc) || 0;
    return Array.from({ length: Nc + Nw }, (_, i) => {
      const t = i + 1;
      return {
        t,
        // Biến ở dạng phần trăm (8,64 thay vì 0,0864): thư viện làm tròn nghiệm tới 1e-8 nên biến quá nhỏ sẽ mất độ chính xác
        c: t > Nc ? { k: 0, p: 0 } : pct ? { k: 0, p: sal * Math.pow(1 + sg, t - 1) / 100 } : { k: step * (t - 1), p: 1 },
        w: t > Nc ? num(d.draw) : 0,
        r: (t <= y1 ? num(d.r1) : num(d.r2)) / 100,
        draw: t > Nc
      };
    });
  }
  function buildRetire(d) {
    const v = d.mode === 'pct' ? 'p' : 'C', end = d.wt === 'end';
    const m = newModel('min');
    m.obj[v] = 1; m.names[v] = v === 'p' ? 'phần trăm lương để dành mỗi năm' : 'tiền đóng góp năm 1';
    let B = { k: 0, p: 0 };
    for (const y of retireTerms(d)) {
      B = end ? { k: (B.k + y.c.k) * (1 + y.r) - y.w, p: (B.p + y.c.p) * (1 + y.r) }
        : { k: (B.k + y.c.k - y.w) * (1 + y.r), p: (B.p + y.c.p) * (1 + y.r) };
      if (y.draw) m.cons.push({ name: 'nam_' + y.t, label: 'Số dư cuối năm ' + y.t + ' không âm', coefs: { [v]: B.p }, op: '>=', rhs: -B.k });
    }
    return m;
  }
  function retireSchedule(d, val) {
    const end = d.wt === 'end';
    let bal = 0;
    return retireTerms(d).map(y => {
      const beg = bal, c = val * y.c.p + y.c.k;
      bal = end ? (beg + c) * (1 + y.r) - y.w : (beg + c - y.w) * (1 + y.r);
      return { t: y.t, beg, c, r: y.r, w: y.w, end: bal };
    });
  }

  /* ---------- dữ liệu mẫu trong sách ---------- */
  const DAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
  const cov = (n, idx) => Array.from({ length: n }, (_, j) => idx.includes(j) ? 1 : 0);
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const plantsProfit = (() => {
    const price = [45, 40, 38, 36, 39, 34], tax = [0.31, 0.40, 0.20, 0.40, 0.35, 0.18], vc = [8, 7, 6, 9, 7, 7];
    const ship = [[3, 4, 5, 6, 7, 8], [5, 2, 6, 9, 10, 11], [4, 3, 1, 6, 8, 6], [5, 5, 7, 2, 5, 5], [6, 9, 6, 5, 3, 7], [7, 7, 8, 9, 10, 4]];
    return ship.map((row, i) => row.map((s, j) => +((price[j] - vc[i] - s) * (1 - tax[i])).toFixed(4)));
  })();
  const CB = {
    names: range(1, 20).map(i => 'Dự án ' + i),
    npv: [928, 908, 801, 543, 944, 848, 545, 808, 638, 841, 664, 546, 699, 599, 903, 859, 748, 668, 888, 655],
    use: [[398, 180, 368, 111, 108, 123], [151, 269, 248, 139, 86, 83], [129, 189, 308, 56, 61, 23], [275, 218, 220, 54, 70, 59], [291, 252, 228, 123, 141, 70],
      [80, 283, 285, 119, 84, 37], [203, 220, 77, 54, 44, 42], [150, 113, 143, 67, 101, 43], [282, 141, 160, 37, 55, 64], [214, 254, 355, 130, 72, 62],
      [224, 271, 130, 51, 79, 58], [225, 150, 33, 35, 107, 63], [101, 218, 272, 43, 90, 71], [255, 202, 70, 3, 75, 83], [228, 351, 240, 60, 93, 80],
      [303, 173, 431, 60, 90, 41], [133, 427, 220, 59, 40, 39], [197, 98, 214, 95, 96, 74], [313, 278, 291, 66, 75, 74], [152, 211, 134, 85, 59, 70]],
    res: [['Vốn năm 1', 2500], ['Vốn năm 2', 2800], ['Vốn năm 3', 2900], ['Lập trình viên năm 1', 900], ['Lập trình viên năm 2', 900], ['Lập trình viên năm 3', 900]]
  };
  const capital20 = logic => ({ projects: CB.names.map((name, i) => ({ name, value: CB.npv[i] })), res: CB.res.map(([name, limit]) => ({ name, limit })), use: CB.use.map(r => r.slice()), logic });
  const nine = logic => ({
    projects: [14, 17, 17, 15, 40, 12, 14, 10, 12].map((value, i) => ({ name: 'Dự án ' + (i + 1), value })),
    res: [{ name: 'Vốn năm 1', limit: 50 }, { name: 'Vốn năm 2', limit: 20 }],
    use: [[12, 3], [54, 7], [6, 6], [6, 2], [32, 35], [6, 6], [48, 4], [36, 3], [18, 3]], logic
  });
  const LOAN = { principal: 10000, rate: 8, n: 10, timing: 'end', balloon: 0, step: 0, growth: 0, bumps: '', bumpAmt: 0, firstK: 0, firstRatio: 1 };
  const RET = { ys: 40, yw: 20, draw: 100000, mode: 'step', inc: 500, salary: 40000, sg: 5, r1: 10, y1: 20, r2: 5, wt: 'begin' };

  const PRESETS = [
    { id: 'bank24', tab: 'nhan-su', title: 'Bank 24: số nhân viên tối thiểu', src: 'Ví dụ chương 68', book: 20, unit: 'người', objName: 'Tổng số nhân viên',
      note: 'Mỗi nhân viên làm 5 ngày liên tiếp. Sách cho kết quả 20 người, có nhiều phương án cùng tối ưu.',
      data: { integer: true, periods: DAYS.map((name, j) => ({ name, need: [17, 13, 15, 17, 9, 9, 12][j] })), shifts: consecutiveShifts(DAYS, 5, true) } },
    { id: 'pinevalley', tab: 'nhan-su', title: 'Pine Valley: giao dịch viên theo giờ', src: 'Bài 5 chương 68', book: null, unit: '$', objName: 'Chi phí lương mỗi ngày',
      note: 'Toàn thời gian 8–17 (nghỉ 12–13) hoặc 9–18 (nghỉ 13–14), $300/ngày. Bán thời gian 10–14, $60/ngày, tối đa 4 người.',
      data: { integer: true, periods: ['8–9', '9–10', '10–11', '11–12', '12–13', '13–14', '14–15', '15–16', '16–17', '17–18'].map((name, j) => ({ name, need: [4, 8, 6, 4, 9, 8, 5, 4, 4, 5][j] })),
        shifts: [{ name: 'Toàn thời gian 8–17', cost: 300, max: '', cover: cov(10, [0, 1, 2, 3, 5, 6, 7, 8]) }, { name: 'Toàn thời gian 9–18', cost: 300, max: '', cover: cov(10, [1, 2, 3, 4, 6, 7, 8, 9]) }, { name: 'Bán thời gian 10–14', cost: 60, max: 4, cover: cov(10, [2, 3, 4, 5]) }] } },
    { id: 'houston', tab: 'nhan-su', title: 'Houston Credit Union: chi phí lao động', src: 'Bài 6 chương 68', book: null, unit: '$', objName: 'Chi phí lao động mỗi ngày',
      note: 'Toàn thời gian 9–17 không nghỉ trưa, $200/ngày. Bán thời gian 11–13, $80/ngày.',
      data: { integer: true, periods: ['9–10', '10–11', '11–12', '12–13', '13–14', '14–15', '15–16', '16–17'].map((name, j) => ({ name, need: [12, 7, 13, 15, 11, 10, 6, 7][j] })),
        shifts: [{ name: 'Toàn thời gian 9–17', cost: 200, max: '', cover: cov(8, range(0, 7)) }, { name: 'Bán thời gian 11–13', cost: 80, max: '', cover: cov(8, [2, 3]) }] } },
    { id: 'tvads', tab: 'nhan-su', title: 'Quảng cáo truyền hình rẻ nhất', src: 'Bài 4 chương 68', book: null, unit: 'nghìn $', objName: 'Tổng chi phí quảng cáo',
      note: 'Mỗi dòng là một chương trình, mỗi cột là một nhóm khán giả (triệu người xem mỗi quảng cáo). Giá Modern Family lấy theo Hình 68-4 (180), lời văn ghi 160.',
      data: { integer: true, periods: ['Nam 18–35', 'Nam 36–55', 'Nam >55', 'Nữ 18–35', 'Nữ 36–55', 'Nữ >55'].map((name, j) => ({ name, need: [60, 60, 28, 60, 60, 28][j] })),
        shifts: [['Modern Family', 180, [6, 3, 1, 9, 4, 2]], ['MNF', 100, [6, 5, 3, 1, 1, 1]], ['Simpsons', 80, [5, 2, 0, 4, 2, 0]], ['Sports Center', 9, [0.5, 0.5, 0.3, 0.1, 0.1, 0]],
          ['MTV', 13, [0.7, 0.2, 0, 0.9, 0.1, 0]], ['GLOW', 16, [0.1, 0.1, 0, 0.6, 1.3, 0.4]], ['CNN', 8, [0.1, 0.2, 0.3, 0.1, 0.2, 0.3]], ['Suits', 85, [1, 2, 4, 1, 3, 4]]].map(([name, cost, cover]) => ({ name, cost, max: '', cover })) } },

    { id: 'drug', tab: 'van-tai', title: 'Phân phối thuốc từ 3 nhà máy', src: 'Ví dụ chương 69', book: 86800, unit: '$', objName: 'Tổng chi phí sản xuất và vận chuyển',
      note: 'Chi phí sản xuất và vận chuyển mỗi pound, Hình 69-1.',
      data: { sense: 'min', dop: '>=', integer: false, supply: [{ name: 'Los Angeles', cap: 10000 }, { name: 'Atlanta', cap: 12000 }, { name: 'New York', cap: 14000 }],
        demand: [{ name: 'East', need: 9000 }, { name: 'Midwest', need: 6000 }, { name: 'South', need: 6000 }, { name: 'West', need: 13000 }],
        cost: [[5, 3.5, 4.2, 2.2], [3.2, 2.6, 1.8, 4.8], [2.5, 3.1, 3.3, 5.4]] } },
    { id: 'power', tab: 'van-tai', title: 'Truyền tải điện giữa 5 thành phố', src: 'Bài 1 chương 69', book: null, unit: '$', objName: 'Tổng chi phí truyền tải',
      note: 'Đơn vị: nghìn kWh. Chi phí = $4 cho 1.000 kWh mỗi 100 dặm, tức 0,04 × khoảng cách.',
      data: { sense: 'min', dop: '>=', integer: false, supply: ['Chicago', 'Dallas', 'Miami'].map(name => ({ name, cap: 70 })),
        demand: ['Boston', 'Chicago', 'Dallas', 'Los Angeles', 'Miami'].map(name => ({ name, need: 40 })),
        cost: [[983, 0, 1205, 2112, 1390], [1815, 1205, 0, 801, 1332], [1539, 1390, 1369, 2757, 0]].map(r => r.map(km => +(km * 0.04).toFixed(2))) } },
    { id: 'plants', tab: 'van-tai', title: 'Sáu nhà máy: tối đa lợi nhuận sau thuế', src: 'Bài 3 chương 69', book: null, unit: 'triệu $', objName: 'Lợi nhuận sau thuế',
      note: 'Ô = (giá bán nơi bán − chi phí sản xuất − cước) × (1 − thuế nơi sản xuất). Bán không quá nhu cầu nên ràng buộc cầu là ≤.',
      data: { sense: 'max', dop: '<=', integer: false, supply: range(1, 6).map(i => ({ name: 'Nhà máy ' + i, cap: 6 })), demand: range(1, 6).map(j => ({ name: 'Nơi bán ' + j, need: j })), cost: plantsProfit } },
    { id: 'water', tab: 'van-tai', title: 'Nước California có chi phí thiếu hụt', src: 'Bài 4 chương 69', book: null, unit: '$', objName: 'Chi phí vận chuyển và thiếu hụt',
      note: 'Dòng "Thiếu hụt" là nguồn ảo: mỗi tỷ gallon nó "giao" là lượng nhu cầu không đáp ứng, tính theo chi phí thiếu hụt.',
      data: { sense: 'min', dop: '>=', integer: false, supply: [{ name: 'Bắc', cap: 120 }, { name: 'Trung', cap: 120 }, { name: 'Nam', cap: 40 }, { name: 'Thiếu hụt', cap: 300 }],
        demand: [{ name: 'Bắc', need: 100 }, { name: 'Trung', need: 100 }, { name: 'Nam', need: 100 }],
        cost: [[5000, 7000, 10000], [7000, 5000, 6000], [10000, 6000, 5000], [6000, 5500, 9000]] } },
    { id: 'mowers', tab: 'van-tai', title: 'Máy cắt cỏ từ 3 kho', src: 'Bài 5 chương 69', book: null, unit: '$', objName: 'Tổng cước vận chuyển',
      note: 'Mỗi kho có 50 máy, mỗi thành phố cần 35 máy. Số máy phải là số nguyên.',
      data: { sense: 'min', dop: '>=', integer: true, supply: ['Houston', 'Dallas', 'San Antonio'].map(name => ({ name, cap: 50 })), demand: ['Houston', 'Dallas', 'San Antonio', 'Austin'].map(name => ({ name, need: 35 })),
        cost: [[1, 7, 5, 6], [7, 1.5, 10, 9], [8, 10, 2, 4]] } },

    { id: 'cap20', tab: 'du-an', title: 'Chọn 20 dự án phần mềm', src: 'Ví dụ chương 70', book: 9293, unit: 'triệu $', objName: 'Tổng NPV', note: 'Hình 70-1: vốn (triệu $) và lập trình viên cần trong 3 năm.', data: capital20([]) },
    { id: 'cap3then4', tab: 'du-an', title: 'Chọn dự án 3 thì phải chọn dự án 4', src: 'Ví dụ chương 70', book: 9157, unit: 'triệu $', objName: 'Tổng NPV', note: 'Thêm ràng buộc x3 ≤ x4, Hình 70-4.', data: capital20([{ type: 'if', a: 3, b: 4 }]) },
    { id: 'capmax4', tab: 'du-an', title: 'Tối đa 4 dự án trong số dự án 1–10', src: 'Ví dụ chương 70', book: 9014, unit: 'triệu $', objName: 'Tổng NPV', note: 'Thêm ràng buộc x1 + … + x10 ≤ 4, Hình 70-5.', data: capital20([{ type: 'max', set: '1-10', k: 4 }]) },
    { id: 'nine', tab: 'du-an', title: 'Chín dự án, ngân sách 2 năm', src: 'Bài 1 chương 70', book: null, unit: 'triệu $', objName: 'Tổng NPV', note: 'Năm 1 có 50 triệu, năm 2 có 20 triệu.', data: nine([]) },
    { id: 'nine45', tab: 'du-an', title: 'Chín dự án, chọn 4 thì phải chọn 5', src: 'Bài 1 chương 70', book: null, unit: 'triệu $', objName: 'Tổng NPV', note: 'Câu hỏi thứ hai của bài 1.', data: nine([{ type: 'if', a: 4, b: 5 }]) },

    { id: 'pmt', tab: 'tai-chinh', title: 'Khoản trả hằng tháng của khoản vay', src: 'Ví dụ chương 71', book: 1037.03, unit: '$', objName: 'Khoản trả mỗi tháng',
      note: 'Hình 71-1: vay 10.000 $, lãi 8%/năm, 10 tháng, trả cuối tháng (lời văn ghi 8.000 $ và 10%, nhưng hình và đáp án dùng 10.000 $ và 8%).', data: { kind: 'loan', ...LOAN } },
    { id: 'retire', tab: 'tai-chinh', title: 'Tiết kiệm để nghỉ hưu', src: 'Ví dụ chương 71', book: 1387.87, unit: '$', objName: 'Đóng góp năm 1',
      note: 'Đóng 40 năm, mỗi năm thêm 500 $; rút 100.000 $/năm trong 20 năm; lãi 10% trong 20 năm đầu, sau đó 5%.', data: { kind: 'retire', ...RET } },
    { id: 'car', tab: 'tai-chinh', title: 'Vay mua xe, 30 tháng đầu trả một nửa', src: 'Bài 1 chương 71', book: null, unit: '$', objName: 'Khoản trả tháng 31–60',
      note: 'Vay 15.000 $, 60 tháng, lãi 10%/năm. Tháng 1–30 trả bằng một nửa tháng 31–60.', data: { kind: 'loan', ...LOAN, principal: 15000, rate: 10, n: 60, firstK: 30, firstRatio: 0.5 } },
    { id: 'retireEnd', tab: 'tai-chinh', title: 'Nghỉ hưu, rút tiền cuối năm', src: 'Bài 2 chương 71', book: null, unit: '$', objName: 'Đóng góp năm 1', note: 'Như ví dụ nhưng rút tiền vào cuối mỗi năm.', data: { kind: 'retire', ...RET, wt: 'end' } },
    { id: 'pmtBegin', tab: 'tai-chinh', title: 'Khoản vay trả đầu tháng', src: 'Bài 3 chương 71', book: null, unit: '$', objName: 'Khoản trả mỗi tháng', note: 'Như ví dụ nhưng trả vào đầu mỗi tháng.', data: { kind: 'loan', ...LOAN, timing: 'begin' } },
    { id: 'retirePct', tab: 'tai-chinh', title: 'Nghỉ hưu, tiết kiệm theo % lương', src: 'Bài 4 chương 71', book: null, unit: '%', objName: 'Tỷ lệ tiết kiệm trên lương', note: 'Lương năm 1 là 40.000 $, tăng 5%/năm; mỗi năm để dành cùng một tỷ lệ lương.', data: { kind: 'retire', ...RET, mode: 'pct' } },
    { id: 'pmtStep', tab: 'tai-chinh', title: 'Khoản trả tăng 50 $ mỗi tháng', src: 'Bài 5 chương 71', book: null, unit: '$', objName: 'Khoản trả tháng 1', note: 'Như ví dụ nhưng mỗi tháng trả nhiều hơn tháng trước 50 $.', data: { kind: 'loan', ...LOAN, step: 50 } },
    { id: 'balloon', tab: 'tai-chinh', title: 'Thế chấp 300.000 $ có khoản trả cuối', src: 'Bài 6 chương 71', book: null, unit: '$', objName: 'Khoản trả tháng của năm 1',
      note: '20 năm, lãi 6%/năm, trả cuối tháng, cuối kỳ trả thêm 40.000 $. Đầu mỗi năm khoản trả tăng 2%.', data: { kind: 'loan', ...LOAN, principal: 300000, rate: 6, n: 240, balloon: 40000, growth: 2 } },
    { id: 'bumps', tab: 'tai-chinh', title: 'Vay 50.000 $, tăng 500 $ ở tháng 7, 13, 19', src: 'Bài 9 chương 71', book: null, unit: '$', objName: 'Khoản trả tháng 1–6', note: '24 tháng, lãi 10%/năm, trả cuối tháng.', data: { kind: 'loan', ...LOAN, principal: 50000, rate: 10, n: 24, bumps: '7, 13, 19', bumpAmt: 500 } },

    { id: 'weekend', tab: 'lp', title: 'Bank 24: tối đa ngày nghỉ cuối tuần', src: 'Bài 1 chương 68', book: null, unit: 'ngày', objName: 'Số ngày nghỉ cuối tuần',
      note: 'Người bắt đầu Thứ 2 nghỉ cả Thứ 7 và Chủ nhật; bắt đầu Thứ 3 hoặc Chủ nhật nghỉ được 1 ngày cuối tuần.',
      data: { text: '// x1..x7: số người bắt đầu ca 5 ngày vào Thứ 2 … Chủ nhật\nmax: 2 x1 + x2 + x7\nthu2: x1 + x4 + x5 + x6 + x7 >= 17\nthu3: x1 + x2 + x5 + x6 + x7 >= 13\nthu4: x1 + x2 + x3 + x6 + x7 >= 15\nthu5: x1 + x2 + x3 + x4 + x7 >= 17\nthu6: x1 + x2 + x3 + x4 + x5 >= 9\nthu7: x2 + x3 + x4 + x5 + x6 >= 9\ncn: x3 + x4 + x5 + x6 + x7 >= 12\ntong: x1 + x2 + x3 + x4 + x5 + x6 + x7 = 22\nint x1, x2, x3, x4, x5, x6, x7' } },
    { id: 'college', tab: 'lp', title: 'Quỹ học đại học cho Blair', src: 'Bài 7 chương 71', book: null, unit: '$', objName: 'Số tiền cần bỏ ra hôm nay',
      note: 'A: gửi 1 năm (6%), B: gửi 2 năm (14%), C3: gửi 3 năm từ năm 3 (18%), D0: gửi 7 năm (65%), S: tiền mặt giữ lại.',
      data: { text: '// A_t: gửi 1 năm từ năm t; B_t: gửi 2 năm; C3: gửi 3 năm từ năm 3; D0: gửi 7 năm; S_t: tiền mặt giữ lại\nmin: A0 + B0 + D0\nnam1: 1.06 A0 - A1 >= 0\nnam2: 1.06 A1 + 1.14 B0 - A2 - B2 >= 0\nnam3: 1.06 A2 - A3 - C3 >= 0\nnam4: 1.06 A3 + 1.14 B2 - A4 - B4 >= 24000\nnam5: 1.06 A4 - S5 >= 26000\nnam6: 1.14 B4 + 1.18 C3 + S5 - S6 >= 28000\nnam7: 1.65 D0 + S6 >= 30000' } },
    { id: 'coins', tab: 'lp', title: 'Ít đồng xu nhất để đổi 92 cent', src: 'Bài 6 chương 70', book: null, unit: 'đồng', objName: 'Số đồng xu',
      note: 'Dùng các mệnh giá 1, 5, 10, 25 và 50 cent.', data: { text: 'min: xu1 + xu5 + xu10 + xu25 + xu50\ndoi_tien: xu1 + 5 xu5 + 10 xu10 + 25 xu25 + 50 xu50 = 92\nint xu1, xu5, xu10, xu25, xu50' } }
  ];

  /* ---------- góc nhìn kinh doanh: so với cách làm tay, nút thắt, kịch bản nếu–thì, khuyến nghị ---------- */
  const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const fmtv = v => { const r = Math.round(v * 100) / 100; return NF.format(r === 0 ? 0 : r); };
  const clone = o => JSON.parse(JSON.stringify(o));
  const isTight = r => Math.abs(r.lhs - r.rhs) <= 1e-6 * (1 + Math.abs(r.rhs));
  const lc = s => s.charAt(0).toLowerCase() + s.slice(1);

  // Cách làm tay phổ biến: lần lượt chọn tuyến rẻ nhất (hoặc lời nhất) còn hàng
  function greedyTransport(d) {
    const max = d.sense === 'max', caps = d.supply.map(s => num(s.cap)), needs = d.demand.map(t => num(t.need)), cells = [];
    d.supply.forEach((s, i) => d.demand.forEach((t, j) => { const raw = d.cost[i] && d.cost[i][j]; if (raw !== '' && raw != null) cells.push([i, j, num(raw)]); }));
    cells.sort((a, b) => max ? b[2] - a[2] : a[2] - b[2]);
    let total = 0;
    for (const [i, j, c] of cells) {
      if (max && c <= 0) continue;
      const q = Math.min(caps[i], needs[j]);
      if (q > 0) { caps[i] -= q; needs[j] -= q; total += q * c; }
    }
    return d.dop !== '<=' && needs.some(n => n > 1e-9) ? null : total;
  }
  // Cách làm tay khi chọn dự án: lấy dự án NPV cao nhất trước, bỏ qua dự án làm vượt nguồn lực
  function greedyBinary(model) {
    const x = {}, ok = ops => model.cons.every(c => !ops.includes(c.op) || holds(dot(c.coefs, x), c.op, c.rhs, 1e-9));
    for (const v of model.bin.slice().sort((a, b) => (model.obj[b] || 0) - (model.obj[a] || 0))) {
      if ((model.obj[v] || 0) <= 0) continue;
      x[v] = 1; if (!ok(['<='])) delete x[v];
    }
    return ok(['<=', '>=', '=']) ? dot(model.obj, x) : null;
  }
  // Cách làm tay khi chọn sản lượng: dồn nguồn lực cho sản phẩm lời nhất mỗi đơn vị, còn dư mới làm sản phẩm kế tiếp
  function greedyFill(model) {
    const x = {};
    for (const v of Object.keys(model.obj).filter(v => model.obj[v] > 0).sort((a, b) => model.obj[b] - model.obj[a])) {
      let q = Infinity;
      for (const c of model.cons) { const a = c.coefs[v] || 0; if (c.op !== '>=' && a > 0) q = Math.min(q, (c.rhs - dot(c.coefs, x)) / a); }
      if (!isFinite(q)) return null;
      if (model.int.includes(v)) q = Math.floor(q + 1e-9);
      if (q > 0) x[v] = q;
    }
    return model.cons.every(c => holds(dot(c.coefs, x), c.op, c.rhs, 1e-6)) ? dot(model.obj, x) : null;
  }

  function analyze(tab, d, model, sol, unit) {
    const U = v => fmtv(v) + (unit ? ' ' + unit : '');
    const min = model.sense === 'min', x = sol.x, rows = sol.rows;
    const A = { plan: [], metrics: [], baseline: null, tight: [], slack: [], scen: [], recs: [] };
    const good = delta => min ? delta < -1e-9 : delta > 1e-9;
    const run = (label, d2, m2, extra) => {
      let s2;
      try { s2 = solve(m2 || build(tab, d2)); } catch (e) { return null; }
      const sc = { label, status: s2.status, obj: s2.status === 'optimal' ? s2.obj : null, delta: s2.status === 'optimal' ? s2.obj - sol.obj : null };
      if (extra && s2.status === 'optimal') Object.assign(sc, extra(s2, d2));
      A.scen.push(sc);
      return sc;
    };
    const best = () => A.scen.filter(s => s.delta != null && good(s.delta)).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];

    if (tab === 'nhan-su') {
      d.shifts.forEach((s, i) => { const v = x['x' + (i + 1)] || 0; if (v) A.plan.push(s.name + ': ' + fmtv(v)); });
      const need = rows.filter(r => r.name.startsWith('can_')).map(r => ({ j: +r.name.slice(4) - 1, r }));
      const pname = o => d.periods[o.j].name;
      const have = need.reduce((s, o) => s + o.r.lhs, 0), want = need.reduce((s, o) => s + o.r.rhs, 0);
      if (have > 0) A.metrics.push(['Tỷ lệ sử dụng nhân sự', fmtv(want / have * 100) + '%']);
      const tightP = need.filter(o => isTight(o.r) && o.r.rhs > 0), sur = need.filter(o => o.r.lhs - o.r.rhs > 1e-6);
      if (tightP.length) A.tight.push('Vừa đủ người, không có dư: ' + tightP.map(pname).join(', '));
      rows.filter(r => r.name.startsWith('toida_') && isTight(r)).forEach(r => A.tight.push(r.label + ' đã chạm giới hạn ' + fmtv(r.rhs)));
      if (sur.length) A.slack.push('Dư người: ' + sur.map(o => pname(o) + ' (+' + fmtv(o.r.lhs - o.r.rhs) + ')').join(', '));
      tightP.slice().sort((a, b) => b.r.rhs - a.r.rhs).slice(0, 2).forEach(o => {
        const d2 = clone(d); d2.periods[o.j].need = num(d2.periods[o.j].need) - 1;
        run('Giảm 1 người ở ' + pname(o) + ' (dời việc sang khung khác)', d2);
      });
      const peak = Math.max(...d.periods.map(p => num(p.need))), up = Math.ceil(peak * 1.1);
      if (peak > 0 && up > peak) { const d2 = clone(d); d2.periods.forEach(p => { if (num(p.need) === peak) p.need = up; }); run('Cao điểm tăng 10% (' + fmtv(peak) + ' lên ' + fmtv(up) + ' người)', d2); }
      d.shifts.forEach((s, i) => {
        const r = rows.find(c => c.name === 'toida_x' + (i + 1));
        if (r && isTight(r)) { const d2 = clone(d); d2.shifts[i].max = num(s.max) + 1; run('Cho phép thêm 1 suất ' + s.name, d2); }
      });
      A.recs.push('Áp dụng lịch trên: ' + U(sol.obj) + ' là mức thấp nhất mà khung nào cũng đủ người.');
      if (sur.length) A.recs.push('Khung dư người (' + sur.slice(0, 3).map(pname).join(', ') + ') nên dùng cho đào tạo, nghỉ phép hoặc nhận thêm việc. Cắt người ở đây sẽ làm thiếu người ở khung khác, vì mỗi người làm liền nhiều khung.');
      const b = best();
      if (b) A.recs.push('Đòn bẩy lớn nhất: ' + lc(b.label) + ' giúp giảm ' + U(Math.abs(b.delta)) + '.');
      const hike = A.scen.find(s => s.label.startsWith('Cao điểm'));
      if (hike && hike.delta != null) A.recs.push('Nếu cao điểm tăng 10%, cần thêm ' + U(hike.delta) + ': nên lên kế hoạch tuyển hoặc thuê thời vụ trước mùa cao điểm.');
    }

    if (tab === 'van-tai') {
      d.supply.forEach((s, i) => d.demand.forEach((t, j) => { const v = x['x' + (i + 1) + '_' + (j + 1)]; if (v) A.plan.push(s.name + ' đến ' + t.name + ': ' + fmtv(v)); }));
      const g = greedyTransport(d);
      if (g != null) A.baseline = { label: min ? 'Cách làm tay: ưu tiên tuyến rẻ nhất trước' : 'Cách làm tay: ưu tiên tuyến lời nhất trước', value: g, diff: Math.abs(g - sol.obj) };
      // Bỏ dòng nguồn ảo "Thiếu hụt": nó không phải công suất thật để mở rộng
      const sup = rows.filter(r => r.name.startsWith('cung_')).map(r => ({ i: +r.name.slice(5) - 1, r })).filter(o => !d.supply[o.i].short && !/^thiếu/i.test(String(d.supply[o.i].name).trim()));
      const sname = o => d.supply[o.i].name;
      const full = sup.filter(o => isTight(o.r) && o.r.rhs > 0), left = sup.filter(o => o.r.rhs - o.r.lhs > 1e-6);
      if (full.length) A.tight.push('Chạy hết công suất: ' + full.map(sname).join(', '));
      if (left.length) A.slack.push('Còn dư công suất: ' + left.map(o => sname(o) + ' (' + fmtv(o.r.rhs - o.r.lhs) + ')').join(', '));
      const step = v => d.integer ? Math.max(1, Math.round(v * 0.1)) : v * 0.1;
      full.slice(0, 3).forEach(o => {
        const cap = num(d.supply[o.i].cap), dl = step(cap), d2 = clone(d); d2.supply[o.i].cap = cap + dl;
        const sc = run('Mở rộng ' + sname(o) + ' thêm 10% (' + fmtv(dl) + ')', d2);
        if (sc) sc.per = sc.delta != null ? sc.delta / dl : null;
      });
      const big = d.demand.map((t, j) => [num(t.need), j]).sort((a, b) => b[0] - a[0])[0];
      let dm = null;
      if (big && big[0] > 0) {
        const dl = step(big[0]), d2 = clone(d); d2.demand[big[1]].need = big[0] + dl;
        dm = run('Nhu cầu ' + d.demand[big[1]].name + ' tăng 10% (' + fmtv(dl) + ')', d2);
        if (dm) dm.per = dm.delta != null ? dm.delta / dl : null;
      }
      if (A.baseline) A.recs.push(A.baseline.diff > 1e-6 ? 'Chạy theo phương án tối ưu ' + (min ? 'tiết kiệm ' : 'lời thêm ') + U(A.baseline.diff) + ' so với cách làm tay.' : 'Cách làm tay tình cờ cũng tối ưu ở bài này, nhưng không có gì bảo đảm khi số liệu thay đổi.');
      const ex = A.scen.filter(s => s.label.startsWith('Mở rộng') && s.per != null && good(s.delta)).sort((a, b) => Math.abs(b.per) - Math.abs(a.per))[0];
      if (ex) A.recs.push(ex.label.replace(/ thêm 10%.*/, '') + ' là chỗ đáng đầu tư nhất: mỗi đơn vị công suất thêm ' + (min ? 'giảm ' : 'tăng ') + U(Math.abs(ex.per)) + '. Chỉ nên mở rộng nếu chi phí cho mỗi đơn vị thấp hơn mức này.');
      if (left.length) A.recs.push(left.map(sname).join(', ') + ' còn dư công suất: có thể nhận thêm đơn hàng, hoặc giảm sản lượng để bớt chi phí cố định.');
      if (dm && dm.per != null && min) A.recs.push('Mỗi đơn vị bán thêm ở ' + d.demand[big[1]].name + ' tốn thêm khoảng ' + U(dm.per) + ' chi phí: giá bán phải cao hơn mức này mới có lãi.');
      else if (dm && dm.status === 'infeasible') A.recs.push('Không đủ công suất nếu nhu cầu ' + d.demand[big[1]].name + ' tăng 10%: cần kế hoạch mở rộng trước khi nhận thêm đơn.');
    }

    if (tab === 'du-an') {
      const chosen = d.projects.map((p, i) => [p, i]).filter(([, i]) => x['x' + (i + 1)] === 1);
      A.plan.push('Chọn ' + chosen.length + '/' + d.projects.length + ' dự án: ' + (chosen.map(([p]) => p.name).join(', ') || 'không dự án nào'));
      const g = greedyBinary(model);
      if (g != null) A.baseline = { label: 'Cách làm tay: chọn dự án NPV cao nhất trước', value: g, diff: Math.abs(sol.obj - g) };
      const res = rows.filter(r => r.name.startsWith('nguonluc_')).map(r => ({ k: +r.name.slice(9) - 1, r, use: r.rhs > 0 ? r.lhs / r.rhs : 0 }));
      const hot = res.filter(o => o.use >= 0.9).sort((a, b) => b.use - a.use), cold = res.filter(o => o.use < 0.8);
      if (hot.length) A.tight.push('Gần cạn: ' + hot.map(o => o.r.label + ' (dùng ' + fmtv(o.use * 100) + '%)').join(', '));
      if (cold.length) A.slack.push('Còn dư nhiều: ' + cold.map(o => o.r.label + ' (dùng ' + fmtv(o.use * 100) + '%)').join(', '));
      res.slice().sort((a, b) => b.use - a.use).slice(0, 2).forEach(o => {
        const lim = num(d.res[o.k].limit), dl = lim * 0.1, d2 = clone(d); d2.res[o.k].limit = lim + dl;
        run('Thêm 10% ' + d.res[o.k].name + ' (' + fmtv(dl) + ')', d2);
      });
      const miss = d.projects.map((p, i) => [num(p.value), i]).filter(([, i]) => x['x' + (i + 1)] !== 1).sort((a, b) => b[0] - a[0])[0];
      let forced = null;
      if (miss) { const d2 = clone(d); (d2.logic = d2.logic || []).push({ type: 'min', set: String(miss[1] + 1), k: 1 }); forced = run('Bắt buộc làm ' + d.projects[miss[1]].name + ' (NPV ' + fmtv(miss[0]) + ')', d2); }
      A.recs.push('Đầu tư vào ' + chosen.length + ' dự án đã chọn, tổng NPV ' + U(sol.obj) + (A.baseline && A.baseline.diff > 1e-6 ? ', cao hơn ' + U(A.baseline.diff) + ' so với cách chọn dự án NPV cao nhất trước.' : '.'));
      const b = A.scen.filter(s => s.label.startsWith('Thêm 10%') && s.delta != null && s.delta > 1e-9).sort((p, q) => q.delta - p.delta)[0];
      if (b) A.recs.push('Nguồn lực đáng bổ sung nhất: ' + b.label.replace('Thêm 10% ', '').replace(/ \(.*/, '') + '. Thêm 10% mang về thêm ' + U(b.delta) + ' NPV; nếu huy động được với chi phí thấp hơn thì nên làm.');
      else if (res.length) A.recs.push('Thêm 10% nguồn lực khan hiếm nhất cũng không làm NPV tăng: chưa cần huy động thêm vốn hay nhân lực.');
      if (forced && forced.delta != null) A.recs.push(d.projects[miss[1]].name + ' bị loại dù NPV cao: nếu vẫn làm vì lý do chiến lược, công ty mất ' + U(Math.abs(forced.delta)) + ' NPV.');
      else if (forced) A.recs.push(d.projects[miss[1]].name + ' không thể làm cùng các điều kiện hiện tại.');
    }

    if (tab === 'tai-chinh' && d.kind !== 'retire') {
      const interest = (dd, P) => loanSchedule(dd, P).reduce((s, y) => s + y.interest, 0);
      const rowsL = loanSchedule(d, sol.obj), I = interest(d, sol.obj), P0 = num(d.principal);
      const paid = rowsL.reduce((s, y) => s + y.pay, 0) + (num(d.balloon) || 0);
      A.plan.push('Tháng 1 trả ' + U(rowsL[0].pay) + (rowsL.length > 1 ? ', tháng ' + rowsL.length + ' trả ' + U(rowsL[rowsL.length - 1].pay) : ''));
      A.metrics.push(['Tổng tiền trả', U(paid)], ['Tổng tiền lãi', U(I)], ['Lãi so với tiền vay', fmtv(I / P0 * 100) + '%']);
      const ex = (s2, d2) => { const i2 = interest(d2, s2.obj); return { note: 'Tổng lãi ' + U(i2), interest: i2 }; };
      const r = num(d.rate);
      const sR = run('Lãi suất tăng 1 điểm % (' + fmtv(r) + '% lên ' + fmtv(r + 1) + '%)', { ...d, rate: r + 1 }, null, ex);
      const sN = run('Kéo dài thêm 12 tháng', { ...d, n: Math.round(num(d.n)) + 12 }, null, ex);
      run(d.timing === 'begin' ? 'Trả cuối tháng thay vì đầu tháng' : 'Trả đầu tháng thay vì cuối tháng', { ...d, timing: d.timing === 'begin' ? 'end' : 'begin' }, null, ex);
      A.recs.push('Mỗi tháng cần dành ra ' + U(sol.obj) + ' cho khoản vay. Tổng lãi ' + U(I) + ', bằng ' + fmtv(I / P0 * 100) + '% số tiền vay.');
      if (sR && sR.delta != null) A.recs.push('Nếu lãi suất thả nổi tăng 1 điểm %, mỗi tháng phải trả thêm ' + U(sR.delta) + ': nên giữ quỹ dự phòng khoảng ' + U(sR.delta * 12) + ' cho một năm.');
      if (sN && sN.delta != null) A.recs.push('Kéo dài 12 tháng giảm ' + U(Math.abs(sN.delta)) + ' mỗi tháng nhưng tốn thêm ' + U(sN.interest - I) + ' tiền lãi: chỉ nên làm khi dòng tiền thật sự căng.');
    }

    if (tab === 'tai-chinh' && d.kind === 'retire') {
      const pct = d.mode === 'pct', Ud = pct ? v => fmtv(v) + ' điểm %' : U;
      const sch = retireSchedule(d, sol.obj), Nc = Math.round(num(d.ys)), peak = sch.reduce((a, b) => b.end > a.end ? b : a);
      A.plan.push(pct ? 'Mỗi năm để dành ' + fmtv(sol.obj) + '% lương' : 'Năm đầu để dành ' + U(sol.obj) + ', năm thứ ' + Nc + ' để dành ' + U(sch[Nc - 1].c));
      A.metrics.push(['Số dư cao nhất', fmtv(peak.end) + ' (năm ' + peak.t + ')'], ['Tổng tiền đã để dành', fmtv(sch.reduce((s, y) => s + y.c, 0))]);
      const sR = run('Lợi suất mọi năm giảm 1 điểm %', { ...d, r1: num(d.r1) - 1, r2: num(d.r2) - 1 });
      const sY = run('Đi làm thêm 5 năm rồi mới nghỉ hưu', { ...d, ys: Nc + 5 });
      run('Chi tiêu khi nghỉ hưu giảm 10%', { ...d, draw: num(d.draw) * 0.9 });
      A.recs.push(pct ? 'Để dành đều ' + fmtv(sol.obj) + '% lương mỗi năm là vừa đủ chi tiêu ' + fmtv(num(d.draw)) + ' mỗi năm khi nghỉ hưu.' : 'Bắt đầu để dành ' + U(sol.obj) + ' ngay năm nay. Kế hoạch này hết tiền đúng vào năm cuối, không có vùng đệm.');
      if (sR && sR.delta != null) A.recs.push('Rủi ro lớn nhất là lợi suất: giảm 1 điểm % thì phải để dành thêm ' + Ud(sR.delta) + ' ngay từ năm đầu. Nên lập kế hoạch với lợi suất thận trọng.');
      if (sY && sY.obj != null) A.recs.push('Nghỉ hưu muộn 5 năm giảm mức phải để dành năm đầu xuống ' + U(sY.obj) + '.');
    }

    if (tab === 'lp') {
      Object.entries(x).filter(e => e[1]).forEach(([v, val]) => A.plan.push(v + ' = ' + fmtv(val)));
      const t = rows.map((r, k) => ({ r, k })).filter(o => isTight(o.r)), s = rows.filter(r => !isTight(r));
      if (t.length) A.tight.push('Ràng buộc chặt: ' + t.map(o => o.r.name).join(', '));
      if (s.length) A.slack.push('Còn dư: ' + s.slice(0, 6).map(r => r.name + ' (' + fmtv(Math.abs(r.rhs - r.lhs)) + ')').join(', '));
      t.slice(0, 4).forEach(({ r, k }) => {
        const m2 = clone(model); m2.cons[k].rhs += 1;
        run((r.op === '>=' ? 'Tăng yêu cầu ' : r.op === '<=' ? 'Nới giới hạn ' : 'Tăng vế phải ') + r.name + ' thêm 1', null, m2);
      });
      const b = best();
      if (b) A.recs.push('Kết quả do các ràng buộc chặt quyết định. ' + b.label + ' làm mục tiêu ' + (b.delta > 0 ? 'tăng ' : 'giảm ') + U(Math.abs(b.delta)) + ': đó là giá trị của thêm 1 đơn vị nguồn lực này.');
      else if (t.length) A.recs.push('Các ràng buộc chặt (' + t.slice(0, 4).map(o => o.r.name).join(', ') + ') quyết định kết quả; nới các ràng buộc còn dư không làm mục tiêu tốt hơn.');
    }

    if (tab === 'mix') {
      d.products.forEach((p, i) => { const v = x['x' + (i + 1)] || 0; if (v) A.plan.push(p.name + ': ' + fmtv(v)); });
      if (!A.plan.length) A.plan.push('Không sản xuất sản phẩm nào');
      const g = greedyFill(model);
      if (g != null) A.baseline = { label: 'Cách làm tay: dồn nguồn lực cho sản phẩm lời nhất trước', value: g, diff: Math.abs(sol.obj - g) };
      const res = rows.filter(r => r.name.startsWith('nguonluc_')).map(r => ({ k: +r.name.slice(9) - 1, r }));
      const full = res.filter(o => isTight(o.r) && o.r.rhs > 0), left = res.filter(o => o.r.rhs - o.r.lhs > 1e-6);
      const idle = d.products.filter((p, i) => !x['x' + (i + 1)]);
      if (full.length) A.tight.push('Dùng hết: ' + full.map(o => o.r.label).join(', '));
      rows.filter(r => r.name.startsWith('toida_') && isTight(r)).forEach(r => A.tight.push(r.label + ': đã bán hết nhu cầu ' + fmtv(r.rhs)));
      if (left.length) A.slack.push('Còn dư: ' + left.map(o => o.r.label + ' (' + fmtv(o.r.rhs - o.r.lhs) + ')').join(', '));
      if (idle.length) A.slack.push('Không nên sản xuất: ' + idle.map(p => p.name).join(', '));
      full.forEach(o => {
        const lim = num(d.res[o.k].limit), dl = d.integer ? Math.max(1, Math.round(lim * 0.1)) : lim * 0.1, d2 = clone(d); d2.res[o.k].limit = lim + dl;
        const sc = run('Thêm 10% ' + d.res[o.k].name + ' (' + fmtv(dl) + ')', d2);
        if (sc) sc.per = sc.delta != null ? sc.delta / dl : null;
      });
      d.products.forEach((p, i) => {
        const r = rows.find(c => c.name === 'toida_x' + (i + 1));
        if (r && isTight(r)) { const mx = num(p.max), dl = Math.max(1, Math.round(mx * 0.1)), d2 = clone(d); d2.products[i].max = mx + dl; run('Bán được thêm ' + fmtv(dl) + ' ' + p.name, d2); }
      });
      A.recs.push('Sản xuất theo kế hoạch trên, lợi nhuận ' + U(sol.obj) + (A.baseline && A.baseline.diff > 1e-6 ? ', hơn ' + U(A.baseline.diff) + ' so với dồn hết cho sản phẩm lời nhất.' : '.'));
      const ex = A.scen.filter(s => s.per != null && s.per > 1e-9).sort((a, b) => b.per - a.per)[0];
      if (ex) A.recs.push(ex.label.replace('Thêm 10% ', '').replace(/ \(.*/, '') + ' là nút thắt đáng giá nhất: mỗi đơn vị thêm mang về ' + U(ex.per) + ' lợi nhuận. Thuê thêm hoặc tăng ca nếu chi phí mỗi đơn vị thấp hơn mức này.');
      if (left.length) A.recs.push(left.map(o => o.r.label).join(', ') + ' đang dư: có thể mua ít lại, hoặc dùng phần dư cho sản phẩm mới.');
      if (idle.length) A.recs.push(idle.map(p => p.name).join(', ') + ' chiếm nhiều nguồn lực so với lợi nhuận mang lại: chỉ nên làm nếu tăng được giá hoặc giảm định mức.');
    }

    A.scen.forEach(s => { s.good = s.delta != null && good(s.delta); s.bad = s.delta != null && Math.abs(s.delta) > 1e-9 && !s.good; });
    return A;
  }

  /* ---------- đọc đề bài viết bằng lời, hoặc bảng trong file (theo luật, không gọi AI) ---------- */
  // Bỏ dấu từng ký tự, nên vị trí trong chuỗi gốc và chuỗi đã bỏ dấu trùng nhau
  const fold = s => String(s == null ? '' : s).normalize('NFC').replace(/[^\x00-\x7f]/g, ch => {
    if (ch === 'đ' || ch === 'Đ') return 'd';
    const b = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return b.length === 1 ? b : ch;
  }).toLowerCase();
  const MUL = { ty: 1e9, ti: 1e9, billion: 1e9, trieu: 1e6, tr: 1e6, million: 1e6, nghin: 1e3, ngan: 1e3, k: 1e3, thousand: 1e3 };
  // Mọi con số trong câu đã bỏ dấu, kèm vị trí và chữ đứng sau
  function numbers(t) {
    const out = [], re = /(?<![a-z0-9.,])(\d+(?:[.,]\d+)*)(?:\s*(ty|ti|billion|trieu|tr|million|nghin|ngan|thousand|k|%))?(?![a-z0-9])/g;
    let m;
    while ((m = re.exec(t))) {
      let v = num(m[1]);
      if (!isFinite(v)) continue;
      if (m[2] && m[2] !== '%') v *= MUL[m[2]];
      const after = t.slice(re.lastIndex, re.lastIndex + 30);
      out.push({ v, pct: m[2] === '%' || /^\s*(phan tram|percent)/.test(after), unit: (after.match(/^\s*([a-z]+)/) || [])[1] || '', i: m.index, end: re.lastIndex, after });
    }
    return out;
  }
  const isYears = n => /^(nam|year|years)$/.test(n.unit);
  const isDur = n => !n.pct && (isYears(n) || /^(thang|month|months|ky|ki)$/.test(n.unit));
  const before = (t, n, len) => t.slice(Math.max(0, n.i - (len || 40)), n.i);

  function readLoan(t, ns) {
    const d = {}, got = [], used = new Set();
    const pcts = ns.filter(n => n.pct);
    const growth = pcts.find(n => /(tang|increase|grow)\D{0,12}$/.test(before(t, n, 24)) && /^\s*(\/|moi|mot|hang|each|per|a)?\s*(nam|year)/.test(n.after));
    const rate = pcts.find(n => n !== growth);
    if (rate) { d.rate = /^\s*(\/|mot|moi|per|a)?\s*(thang|month)/.test(rate.after) ? rate.v * 12 : rate.v; got.push('lãi suất ' + fmtv(d.rate) + '% mỗi năm'); }
    if (growth) { d.growth = growth.v; got.push('đầu mỗi năm khoản trả tăng ' + fmtv(growth.v) + '%'); }
    const dn = ns.find(isDur);
    if (dn) { d.n = Math.round(isYears(dn) ? dn.v * 12 : dn.v); got.push('trả trong ' + d.n + ' tháng'); }
    const money = ns.filter(n => !n.pct && !isDur(n) && n.v > 0);
    const near = (re, test) => { const m = re.exec(t); return m ? money.find(n => !used.has(n) && n.i > m.index && n.i - m.index < 45 && (!test || test(n))) : null; };
    const bal = near(/(cuoi ky|ky cuoi|balloon|lump sum|final payment|khoan cuoi|tra them)/);
    if (bal) { used.add(bal); d.balloon = bal.v; got.push('cuối kỳ trả thêm ' + fmtv(bal.v)); }
    const step = money.find(n => !used.has(n) && /(tang|nhieu hon|increase|more than)/.test(before(t, n, 30) + n.after.slice(0, 10)) && /(moi thang|hang thang|thang truoc|each month|every month|per month|previous month)/.test(t.slice(Math.max(0, n.i - 40), n.end + 25)));
    if (step) { used.add(step); d.step = step.v; got.push('mỗi tháng trả hơn tháng trước ' + fmtv(step.v)); }
    const P = near(/(vay|borrow|loan|khoan vay|the chap|mortgage|tien vay)/) || money.filter(n => !used.has(n)).sort((a, b) => b.v - a.v)[0];
    if (P) { d.principal = P.v; got.unshift('vay ' + fmtv(P.v)); }
    if (/(dau (moi )?(thang|ky)|beginning of (each|the|every) month|start of (each|the|every) month|in advance)/.test(t)) { d.timing = 'begin'; got.push('trả đầu tháng'); }
    return { type: 'loan', data: { kind: 'loan', ...LOAN, ...d }, got, known: ['principal', 'rate', 'n', 'timing'].filter(k => k === 'timing' ? got.length > 0 : d[k] != null) };
  }

  function readRetire(t, ns) {
    const d = {}, got = [], used = new Set();
    const pcts = ns.filter(n => n.pct), yrs = ns.filter(n => !n.pct && isYears(n));
    if (pcts.length >= 2 && /(sau do|roi|then|after|thereafter|con lai)/.test(t.slice(pcts[0].end, pcts[1].i))) {
      d.r1 = pcts[0].v; d.r2 = pcts[1].v;
      const y1 = yrs.find(n => n.i > pcts[0].i && n.i < pcts[1].i);
      if (y1) { used.add(y1); d.y1 = y1.v; }
      got.push('lợi suất ' + fmtv(d.r1) + '%' + (y1 ? ' trong ' + y1.v + ' năm đầu' : '') + ', sau đó ' + fmtv(d.r2) + '%');
    } else if (pcts.length) { d.r1 = d.r2 = pcts[0].v; d.y1 = 0; got.push('lợi suất ' + fmtv(d.r1) + '% mỗi năm'); }
    const rest = yrs.filter(n => !used.has(n));
    const ys = rest.find(n => /(dong|gop|de danh|tiet kiem|lam viec|di lam|contribut|sav|work)/.test(before(t, n, 30))) || rest[0];
    const yw = rest.find(n => n !== ys && /(rut|nghi huu|huu|withdraw|retire)/.test(before(t, n, 30))) || rest.find(n => n !== ys);
    if (ys) { d.ys = ys.v; got.push('để dành ' + ys.v + ' năm'); }
    if (yw) { d.yw = yw.v; got.push('rút tiền ' + yw.v + ' năm'); }
    const money = ns.filter(n => !n.pct && !isDur(n) && n.v > 0);
    const inc = money.find(n => /(them|tang|nhieu hon|increase|more)\D{0,15}$/.test(before(t, n, 25)) && /(moi nam|hang nam|nam truoc|each year|every year|per year|previous year)/.test(t.slice(Math.max(0, n.i - 40), n.end + 25)));
    if (inc) { used.add(inc); d.inc = inc.v; got.push('mỗi năm để dành thêm ' + fmtv(inc.v)); }
    const draw = money.find(n => !used.has(n) && /(rut|chi tieu|chi|can|song|withdraw|spend|income|need)/.test(before(t, n, 40))) || money.filter(n => !used.has(n)).sort((a, b) => b.v - a.v)[0];
    if (draw) { d.draw = draw.v; got.unshift('chi tiêu ' + fmtv(draw.v) + ' mỗi năm khi nghỉ hưu'); }
    if (inc == null && got.length) d.inc = 0;
    return { type: 'retire', data: { kind: 'retire', ...RET, ...d }, got, known: ['draw', 'yw', 'ys', 'rate', 'inc'].filter(k => k === 'rate' ? d.r1 != null : d[k] != null) };
  }

  function readWork(t) {
    const d = {}, got = [];
    const km = t.match(/(\d+)\s*(ngay|day)s?\s*(lien tiep|lien tuc|lien|consecutive|in a row|straight)/);
    if (km) { d.k = +km[1]; got.push('mỗi người làm ' + d.k + ' ngày liên tiếp'); }
    // Bỏ số thứ tự của ngày (thứ 2, T3…) để không lẫn với số người cần
    const t2 = t.replace(/(?<![a-z0-9])(thu|t)\s*[2-7](?![0-9])/g, m => ' '.repeat(m.length));
    const ns = numbers(t2).filter(n => !(km && n.i === km.index));
    const cost = ns.find(n => !n.pct && /(luong|chi phi|cost|wage|salary|tra)\D{0,20}$/.test(before(t2, n, 30)));
    if (cost) { d.cost = cost.v; got.push('chi phí ' + fmtv(cost.v) + ' mỗi người'); }
    const cand = ns.filter(n => n !== cost && !n.pct && Number.isInteger(n.v) && n.v < 1e5 && !isDur(n));
    for (let s = 0; s + 7 <= cand.length; s++) {
      const run = cand.slice(s, s + 7);
      if (run.every((n, q) => !q || n.i - run[q - 1].end < 30)) { d.needs = run.map(n => n.v); got.push('nhu cầu 7 ngày: ' + d.needs.join(', ')); break; }
    }
    return { type: 'nhan-su', data: d, got, known: ['k', 'needs', 'cost'].filter(k => d[k] != null) };
  }

  // Mô hình LP viết lẫn trong câu: "Tối đa 3x + 2y với x + y không quá 4, x + 3y <= 6"
  const VAR = String.raw`(?<![\p{L}_])(?!(?:va|la|de|cho|hay|thi|voi|max|min|and|or|to|st|is|the|of|int|bin|free)(?![\p{L}\p{N}_]))[A-Za-z_][A-Za-z0-9_]*(?![\p{L}\p{N}_])`;
  const NUMR = String.raw`(?<![\p{L}\p{N}_.,])\d+(?:[.,]\d+)*`;
  const TERMN = `(?:(?:${NUMR}\\s*\\*?\\s*)?${VAR}|${NUMR})`;
  const EXPRN = `[-+]?\\s*${TERMN}(?:\\s*[-+]\\s*${TERMN})*`;
  const CONS_RE = new RegExp(`(${EXPRN})\\s*(<=|>=|=<|=>|==|≤|≥|<|>|=)\\s*(${EXPRN})`, 'u');
  const EXPR_G = new RegExp(EXPRN, 'gu');
  const LAST_TOKEN = /(?:^|[^\p{L}\p{N}_])(?:[A-Za-z_][A-Za-z0-9_]*|\d+(?:[.,]\d+)*|\))\s*$/u;
  const NEXT_TOKEN = /^\s*[-+]?\s*(?:\d|[A-Za-z_][A-Za-z0-9_]*(?![\p{L}\p{N}_]))/u;
  const OPW = [
    [/(?:không|ko)\s+(?:được\s+)?(?:vượt\s+quá|quá|lớn\s+hơn|hơn)|nhiều\s+nhất(?:\s+là)?|tối\s+đa(?:\s+là)?|at\s+most|no\s+more\s+than|(?:cannot|can\s+not|must\s+not|may\s+not)\s+exceed/giu, '<='],
    [/(?:không|ko)\s+(?:được\s+)?(?:dưới|ít\s+hơn|nhỏ\s+hơn|thấp\s+hơn)|ít\s+nhất(?:\s+là)?|tối\s+thiểu(?:\s+là)?|at\s+least|no\s+less\s+than|no\s+fewer\s+than/giu, '>='],
    [/bằng\s+đúng|đúng\s+bằng|bằng|exactly|equals?/giu, '=']
  ];
  const mathy = e => /[A-Za-z_]/.test(e) && (/\d\s*\*?\s*[A-Za-z_]/.test(e) || /[\w)]\s*[-+]\s*[\w(]/.test(e));
  const normNums = e => e.replace(new RegExp(NUMR, 'gu'), tok => String(num(tok)));
  function extractLP(raw) {
    let s = raw;
    // Chỉ đổi chữ thành dấu so sánh khi nó đứng giữa một biểu thức và một số hay biến
    for (const [re, op] of OPW) s = s.replace(re, (m, off, str) => LAST_TOKEN.test(str.slice(Math.max(0, off - 30), off)) && NEXT_TOKEN.test(str.slice(off + m.length, off + m.length + 30)) ? ' ' + op + ' ' : m);
    const clauses = s.split(/\n|;|\.(?=\s|$)|,(?=\s)|:(?=\s)|\s(?:và|với|sao\s+cho|biết\s+rằng|biết|trong\s+đó|thỏa\s+mãn|subject\s+to|such\s+that|s\.t\.|where|and|with)\s/iu);
    let obj = null;
    const cons = [];
    for (const c of clauses) {
      if (!c || !c.trim()) continue;
      const fc = fold(c), cm = c.match(CONS_RE);
      const kw = fc.match(/(?<![a-z])(toi da hoa|toi thieu hoa|cuc dai hoa|cuc tieu hoa|toi da|toi thieu|cuc dai|cuc tieu|lon nhat|nho nhat|cao nhat|thap nhat|it nhat|nhieu nhat|maximi[sz]e|minimi[sz]e|maximum|minimum|max|min)(?![a-z])/);
      if (kw && !obj) {
        const sense = /(da|dai|lon|cao|nhieu|max)/.test(kw[1]) ? 'max' : 'min';
        if (cm && new RegExp(`^\\s*${VAR}\\s*$`, 'u').test(cm[1]) && cm[2] === '=') { obj = { sense, e: cm[3] }; continue; }
        if (!cm) { const e = (c.match(EXPR_G) || []).find(mathy); if (e) { obj = { sense, e }; continue; } }
      }
      if (cm && /[A-Za-z_]/.test(cm[1] + cm[3])) {
        if (/^\s*[A-Za-z_]\w*\s*$/.test(cm[1]) && /^(>=|=>|≥|>)$/.test(cm[2]) && num(cm[3]) === 0) continue; // biến không âm: mặc định đã có
        cons.push(normNums(cm[1]).trim() + ' ' + cm[2] + ' ' + normNums(cm[3]).trim());
      }
    }
    if (!obj || !cons.length) return null;
    const t = fold(raw), lines = [obj.sense + ': ' + normNums(obj.e).trim(), ...cons.map((c, k) => 'R' + (k + 1) + ': ' + c)];
    try {
      const m0 = parse(lines.join('\n'));
      const vars = [...new Set([...Object.keys(m0.obj), ...m0.cons.flatMap(c => Object.keys(c.coefs))])];
      if (/(nhi phan|0 hoac 1|binary)/.test(t)) lines.push('bin ' + vars.join(', '));
      else if (/(so nguyen|nguyen duong|integer|whole number)/.test(t)) lines.push('int ' + vars.join(', '));
      const text = lines.join('\n');
      return { kind: 'lp', model: parse(text), text, prose: true };
    } catch (e) { return null; }
  }

  const TYPES = [
    ['loan', /(vay|tra gop|khoan vay|the chap|tra no|loan|borrow|mortgage|installment)/g],
    ['retire', /(nghi huu|huu tri|luong huu|retire)/g],
    ['nhan-su', /(nhan vien|nhan su|xep ca|ca lam|lich lam|lich truc|y ta|tai xe|giao dich vien|staff|employee|worker|shift|nurse|schedul|teller)/g],
    ['van-tai', /(van chuyen|van tai|phan phoi|giao hang|kho hang|nha kho|cuoc|tuyen duong|transport|shipping|warehouse|distribution|supply|cong suat)/g],
    ['du-an', /(du an|npv|phan bo von|ngan sach dau tu|project|capital budget|invest)/g],
    ['mix', /(san pham|san xuat|loi nhuan moi|gio may|gio cong|nguyen lieu|product|produce|manufactur|profit per|machine|raw material)/g]
  ];
  const typeScores = t => TYPES.map(([k, re]) => [k, (t.match(re) || []).length]).filter(s => s[1]).sort((a, b) => b[1] - a[1]);

  function understand(text) {
    const raw = String(text == null ? '' : text).normalize('NFC'), t = fold(raw);
    if (!t.trim()) return { kind: 'empty' };
    if (/^\s*(max|min|maximi[sz]e|minimi[sz]e)\s*:/im.test(raw)) {
      try { return { kind: 'lp', model: parse(raw), text: raw }; } catch (e) { return { kind: 'lperr', msg: e.message }; }
    }
    const lp = extractLP(raw);
    if (lp) return lp;
    const scores = typeScores(t), ranked = scores.map(s => s[0]), top = ranked[0];
    const base = { kind: 'type', ranked, close: scores.length > 1 && scores[1][1] === scores[0][1] };
    if (top === 'loan') return { ...base, ...readLoan(t, numbers(t)) };
    if (top === 'retire') return { ...base, ...readRetire(t, numbers(t)) };
    if (top === 'nhan-su') return { ...base, ...readWork(t) };
    if (top) return { ...base, type: top, data: top === 'van-tai' && /(loi nhuan|profit)/.test(t) ? { sense: 'max' } : {}, got: [], known: [] };
    const goal = /(chi phi|re nhat|tiet kiem chi|cost)/.test(t) ? 'cost' : /(loi nhuan|doanh thu|lai nhieu|profit|revenue)/.test(t) ? 'profit'
      : /(von|dau tu|capital)/.test(t) ? 'capital' : /(tiet kiem|tai chinh|finance)/.test(t) ? 'finance' : null;
    return goal ? { kind: 'goal', goal } : { kind: 'unknown' };
  }

  /* ---------- bảng từ file Excel hoặc CSV ---------- */
  const isNumCell = c => c !== '' && isFinite(num(c));
  function cleanTable(rows) {
    let R = (rows || []).map(r => (r || []).map(c => c == null ? '' : String(c).trim())).filter(r => r.some(c => c !== ''));
    const w = Math.max(0, ...R.map(r => r.length));
    R = R.map(r => Array.from({ length: w }, (_, j) => r[j] == null ? '' : r[j]));
    const keep = [...Array(w).keys()].filter(j => R.some(r => r[j] !== ''));
    return R.map(r => keep.map(j => r[j]));
  }
  function parseCSV(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
    const first = lines[0] || '', sep = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    return lines.map(l => {
      const out = []; let cur = '', q = false;
      for (let i = 0; i < l.length; i++) {
        const ch = l[i];
        if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
      }
      out.push(cur);
      return out;
    });
  }
  // Tách bảng thành tiêu đề cột, nhãn dòng và phần số
  function frame(R) {
    const hasHead = R.length > 1 && R[0].slice(1).some(c => c && !isNumCell(c));
    const body = R.slice(hasHead ? 1 : 0), hasLab = body.some(r => r[0] && !isNumCell(r[0]));
    const off = hasLab ? 1 : 0;
    return { head: hasHead ? R[0].slice(off) : null, labels: body.map(r => hasLab ? r[0] : ''), grid: body.map(r => r.slice(off)) };
  }
  const LIMIT_RE = /(gioi han|limit|ngan sach|budget|co san|san co|available|kha dung|tong|toi da|cong suat|capacity|ton kho)/;
  function tableTo(type, rows) {
    const R = cleanTable(rows);
    if (!R.length) throw new Error('Bảng trống.');
    const { head, labels, grid } = frame(R), H = j => head && head[j] ? head[j] : '';
    const w = grid[0] ? grid[0].length : 0;
    if (type === 'van-tai') {
      if (grid.length < 3 || w < 3) throw new Error('Bảng vận tải cần ít nhất 2 nơi gửi, 2 nơi nhận, thêm một cột công suất và một dòng nhu cầu.');
      let di = labels.findIndex(l => /(nhu cau|demand|^cau|can nhan|required|need)/.test(fold(l))); if (di < 0) di = grid.length - 1;
      let ci = head ? head.findIndex(h => /(cong suat|capacity|supply|^cung|nang luc|kha nang|available|co san|san xuat)/.test(fold(h))) : -1; if (ci < 0) ci = w - 1;
      const src = grid.map((r, i) => i).filter(i => i !== di), dst = [...Array(w).keys()].filter(j => j !== ci);
      return { sense: 'min', dop: '>=', integer: false, supply: src.map((i, q) => ({ name: labels[i] || 'Nơi gửi ' + (q + 1), cap: grid[i][ci] })),
        demand: dst.map((j, q) => ({ name: H(j) || 'Nơi nhận ' + (q + 1), need: grid[di][j] })), cost: src.map(i => dst.map(j => grid[i][j])) };
    }
    if (type === 'du-an' || type === 'mix') {
      if (grid.length < 2 || w < 2) throw new Error('Bảng cần ít nhất một dòng cho mỗi ' + (type === 'mix' ? 'sản phẩm' : 'dự án') + ', một cột giá trị và một dòng giới hạn.');
      let li = labels.findIndex(l => LIMIT_RE.test(fold(l))); if (li < 0) li = grid.length - 1;
      let vi = head ? head.findIndex(h => /(npv|gia tri|value|loi nhuan|profit|lai|return|margin)/.test(fold(h))) : -1; if (vi < 0) vi = 0;
      const mi = type === 'mix' && head ? head.findIndex((h, j) => j !== vi && /(nhu cau|demand|ban toi da|max|toi da)/.test(fold(h))) : -1;
      const rc = [...Array(w).keys()].filter(j => j !== vi && j !== mi && grid.some((r, i) => i !== li && r[j] !== ''));
      const items = grid.map((r, i) => i).filter(i => i !== li);
      const res = rc.map((j, q) => ({ name: H(j) || 'Nguồn lực ' + (q + 1), limit: grid[li][j] }));
      const use = items.map(i => rc.map(j => grid[i][j] === '' ? 0 : grid[i][j]));
      if (type === 'mix') return { integer: false, products: items.map((i, q) => ({ name: labels[i] || 'Sản phẩm ' + (q + 1), value: grid[i][vi], max: mi >= 0 ? grid[i][mi] : '' })), res, use };
      return { projects: items.map((i, q) => ({ name: labels[i] || 'Dự án ' + (q + 1), value: grid[i][vi] })), res, use, logic: [] };
    }
    if (type === 'nhan-su') {
      const ri = grid.findIndex(r => r.filter(isNumCell).length >= 2);
      if (ri < 0) throw new Error('Không thấy dòng số người cần cho từng khoảng thời gian.');
      const cols = [...Array(w).keys()].filter(j => isNumCell(grid[ri][j]));
      const names = cols.length === 7 && !head ? DAYS.slice() : cols.map((j, q) => H(j) || 'Khoảng ' + (q + 1));
      return { periods: cols.map((j, q) => ({ name: names[q], need: num(grid[ri][j]) })) };
    }
    if (type === 'loan' || type === 'retire') {
      // Bảng hai cột "nhãn | giá trị": ghép lại thành câu rồi đọc như lời mô tả
      const text = R.map(r => r.filter(Boolean).join(' ')).join('. ');
      const t = fold(text), out = type === 'loan' ? readLoan(t, numbers(t)) : readRetire(t, numbers(t));
      if (type === 'loan') R.forEach(r => { const l = fold(r[0]), v = num(r[1]); if (/(lai|rate|interest)/.test(l) && v > 0 && v < 1) out.data.rate = v * 100; });
      return out.data;
    }
    throw new Error('Chưa hỗ trợ dạng bảng này.');
  }
  function guessTable(rows) {
    const R = cleanTable(rows), t = fold(R.map(r => r.join(' ')).join('\n'));
    if (/^\s*(max|min)\s*:/m.test(R.map(r => r.join(' ')).join('\n'))) return { R, ranked: ['lp'] };
    const ranked = typeScores(t).map(s => s[0]);
    if (/(thu 2|thu hai|monday|chu nhat|sunday)/.test(t) && !ranked.includes('nhan-su')) ranked.push('nhan-su');
    return { R, ranked };
  }

  function build(tab, d) {
    if (tab === 'nhan-su') return buildWorkforce(d);
    if (tab === 'van-tai') return buildTransport(d);
    if (tab === 'du-an') return buildCapital(d);
    if (tab === 'mix') return buildMix(d);
    if (tab === 'tai-chinh') return d.kind === 'retire' ? buildRetire(d) : buildLoan(d);
    return parse(d.text);
  }

  const MIX_SAMPLE = { integer: false, products: [{ name: 'Sản phẩm A', value: 45, max: 30 }, { name: 'Sản phẩm B', value: 32, max: '' }, { name: 'Sản phẩm C', value: 20, max: '' }],
    res: [{ name: 'Giờ máy', limit: 120 }, { name: 'Giờ công', limit: 100 }, { name: 'Nguyên liệu', limit: 170 }], use: [[3, 2, 4], [2, 2, 2], [1, 2, 1]] };

  const API = { num, list, matrix, parseSet, solve, toText, parse, build, buildWorkforce, consecutiveShifts, buildTransport, buildCapital, buildMix, buildLoan, loanSchedule, buildRetire, retireSchedule,
    analyze, understand, extractLP, fold, parseCSV, cleanTable, tableTo, guessTable, PRESETS, DAYS, MIX_SAMPLE };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.LP = API;
})(typeof window !== 'undefined' ? window : globalThis);
