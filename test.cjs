// Tự kiểm tra: mọi bài mẫu được giải bằng javascript-lp-solver (bộ giải của trang web),
// so với đáp án sách, với GLPK (bộ giải độc lập) và với công thức đóng cho bài tài chính.
// Chạy: NODE_PATH=<thư mục node_modules có javascript-lp-solver@0.4.24 và glpk.js> node test.cjs
const assert = require('assert');
const LP = require('./lp.js');

async function glpkSolve(m) {
  let g = require('glpk.js/node'); g = g.default || g;
  let glpk = g(); if (glpk instanceof Promise) glpk = await glpk;
  const vars = [...new Set([...Object.keys(m.obj), ...m.cons.flatMap(c => Object.keys(c.coefs)), ...m.int, ...m.bin])];
  const bnd = c => c.op === '<=' ? { type: glpk.GLP_UP, ub: c.rhs, lb: 0 } : c.op === '>=' ? { type: glpk.GLP_LO, lb: c.rhs, ub: 0 } : { type: glpk.GLP_FX, lb: c.rhs, ub: c.rhs };
  const lp = {
    name: 'm', objective: { direction: m.sense === 'max' ? glpk.GLP_MAX : glpk.GLP_MIN, name: 'obj', vars: vars.map(v => ({ name: v, coef: m.obj[v] || 0 })) },
    subjectTo: m.cons.map((c, i) => ({ name: 'c' + i, vars: Object.entries(c.coefs).map(([name, coef]) => ({ name, coef })), bnds: bnd(c) })),
    generals: m.int, binaries: m.bin
  };
  let r = glpk.solve(lp, { msglev: glpk.GLP_MSG_OFF, mipgap: 0 }); if (r instanceof Promise) r = await r;
  return r.result.z + m.objK;
}

const near = (a, b, tol = 0.005) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b) * 1e-6) || Math.abs(a - b) < tol;
const pmt = (P, r, n, type = 0) => P * r / (1 - Math.pow(1 + r, -n)) / (type ? 1 + r : 1);

(async () => {
  const got = {};
  for (const p of LP.PRESETS) {
    const m = LP.build(p.tab, p.data);
    const s = LP.solve(m);
    assert.strictEqual(s.status, 'optimal', p.id + ': ' + s.msg);
    const z = await glpkSolve(m);
    assert.ok(Math.abs(s.obj - z) < 1e-4 * Math.max(1, Math.abs(z)), `${p.id}: web ${s.obj} khác GLPK ${z}`);
    if (p.book != null) assert.ok(Math.abs(s.obj - p.book) < 0.01, `${p.id}: web ${s.obj} khác sách ${p.book}`);
    // Mô hình xuất ra dạng chữ, đọc lại phải cho cùng kết quả
    const s2 = LP.solve(LP.parse(LP.toText(m)));
    assert.ok(Math.abs(s2.obj - s.obj) < 1e-6 * Math.max(1, Math.abs(s.obj)), p.id + ': toText/parse lệch');
    got[p.id] = s.obj;
    console.log(p.id.padEnd(11), String(+s.obj.toFixed(4)).padStart(12), p.book != null ? 'sách ' + p.book : '', ' GLPK ' + +z.toFixed(4));
  }
  // Đáp án tính tay / công thức đóng
  assert.ok(near(got.pmt, pmt(10000, 0.08 / 12, 10)));
  assert.ok(near(got.pmtBegin, pmt(10000, 0.08 / 12, 10, 1)));
  const r = 0.1 / 12, a30 = (1 - Math.pow(1 + r, -30)) / r;
  assert.ok(near(got.car, 15000 / (0.5 * a30 + a30 * Math.pow(1 + r, -30))));
  assert.strictEqual(got.houston, 2640); assert.strictEqual(got.pinevalley, 2940); assert.strictEqual(got.coins, 6);
  assert.strictEqual(got.bank24, 20); assert.strictEqual(got.cap20, 9293);

  // Lịch trả nợ với P tìm được phải về đúng số dư cuối
  const bal = LP.PRESETS.find(p => p.id === 'balloon').data;
  const sch = LP.loanSchedule(bal, got.balloon);
  assert.ok(Math.abs(sch[sch.length - 1].end - 40000) < 0.01 && Math.abs(sch[12].pay - got.balloon * 1.02) < 1e-9);
  const ret = LP.retireSchedule(LP.PRESETS.find(p => p.id === 'retire').data, got.retire);
  assert.ok(Math.abs(ret[59].end) < 0.01 && Math.abs(ret[0].end - 1526.65) < 0.01);

  // Trang web gộp trường của khoản vay và hưu trí vào một đối tượng: hai bộ trường không được đè nhau
  const pd = id => LP.PRESETS.find(p => p.id === id).data;
  assert.ok(near(LP.solve(LP.build('tai-chinh', { ...pd('retire'), ...pd('pmt') })).obj, got.pmt));
  assert.ok(near(LP.solve(LP.build('tai-chinh', { ...pd('pmt'), ...pd('retire') })).obj, got.retire));

  // Khoản vay bằng tiền đồng (số cỡ tỷ): trước đây bộ giải báo nhầm là vô nghiệm
  for (const [P, y, n] of [[2e9, 9.6, 240], [5e8, 9, 60], [3e10, 12, 360]]) for (const t of [0, 1]) {
    const s = LP.solve(LP.build('tai-chinh', { ...pd('pmt'), principal: P, rate: y, n, timing: t ? 'begin' : 'end' })), want = pmt(P, y / 1200, n, t);
    assert.ok(s.status === 'optimal' && Math.abs(s.obj - want) < 1e-6 * want, `vay ${P} ${y}% ${n} tháng: ${s.status} ${s.obj} khác ${want}`);
  }

  // Bộ đọc mô hình chữ và các trạng thái lỗi
  assert.strictEqual(LP.solve(LP.parse('max: 3x + 2y\nx + y <= 4\nx + 3y <= 6\nx <= 3')).obj, 11);
  assert.strictEqual(LP.solve(LP.parse('max: x + y\nc: x - y <= 1')).status, 'unbounded');
  assert.strictEqual(LP.solve(LP.parse('min: x\nx >= 5\nx <= 3')).status, 'infeasible');
  assert.strictEqual(LP.solve(LP.parse('min: -x + 2\nfree x\nx >= -4\nx <= 7')).obj, -5);
  assert.strictEqual(LP.solve(LP.parse('max: 2 a + 3 b; a + b <= 2.5; int a, b')).obj, 6);
  assert.strictEqual(LP.solve(LP.parse('max: result + feasible\nresult + feasible <= 3')).obj, 3);
  assert.throws(() => LP.parse('x + y <= 3'), /mục tiêu/);
  assert.throws(() => LP.parse('max: x\nx + y 3'), /so sánh/);
  assert.throws(() => LP.parse('max: x\nx y <= 3'), /thiếu dấu/);
  assert.strictEqual(LP.solve(LP.buildTransport({ supply: [{ name: 'A', cap: 5 }], demand: [{ name: 'B', need: 3 }], cost: [['']] })).status, 'infeasible');
  assert.strictEqual(LP.solve(LP.buildTransport({ supply: [{ name: 'A', cap: 5 }], demand: [{ name: 'B', need: 3 }], cost: [['abc']] })).status, 'error');

  // Đọc số kiểu Việt Nam
  const eq = (s, v) => assert.strictEqual(LP.num(s), v, s);
  eq('10.000', 10000); eq('10,000', 10000); eq('2,5', 2.5); eq('1.037,03', 1037.03); eq('$1,037.03', 1037.03); eq('15tr', 15e6); eq('8%', 8); eq('3.50', 3.5); eq(' 300 000 ', 300000);
  assert.ok(Number.isNaN(LP.num('')) && Number.isNaN(LP.num('abc')));
  assert.deepStrictEqual(LP.list('17, 13,15 17;9'), [17, 13, 15, 17, 9]);
  assert.deepStrictEqual(LP.parseSet('1-3, 7'), [1, 2, 3, 7]);
  // Góc nhìn kinh doanh: chạy được cho mọi bài mẫu, cách làm tay không bao giờ tốt hơn nghiệm tối ưu
  for (const p of LP.PRESETS) {
    const m = LP.build(p.tab, p.data), s = LP.solve(m), A = LP.analyze(p.tab, p.data, m, s, p.unit);
    assert.ok(A.recs.length && A.plan.length, p.id + ': thiếu khuyến nghị');
    if (A.baseline) assert.ok(m.sense === 'min' ? A.baseline.value >= s.obj - 1e-6 : A.baseline.value <= s.obj + 1e-6, p.id + ': cách làm tay tốt hơn tối ưu?');
    A.scen.forEach(sc => assert.ok(sc.status, p.id + ': kịch bản thiếu trạng thái'));
  }
  const drugA = LP.analyze('van-tai', pd('drug'), LP.build('van-tai', pd('drug')), LP.solve(LP.build('van-tai', pd('drug'))), '$');
  assert.ok(drugA.baseline.diff > 0 && drugA.scen.length >= 2);
  const mixM = LP.build('mix', LP.MIX_SAMPLE), mixS = LP.solve(mixM);
  assert.strictEqual(mixS.status, 'optimal');
  assert.ok(Math.abs(mixS.obj - await glpkSolve(mixM)) < 1e-6);
  const mixA = LP.analyze('mix', LP.MIX_SAMPLE, mixM, mixS, '');
  console.log('mix', mixS.obj, mixA.plan.join('; '), '| tay', mixA.baseline && mixA.baseline.value);
  console.log(' ', mixA.recs.join('\n  '));

  // Đọc đề bài viết bằng lời
  const U = s => LP.understand(s);
  let u = U('Tôi vay 500 triệu, lãi suất 9%/năm, trả trong 5 năm');
  assert.ok(u.type === 'loan' && u.data.principal === 5e8 && u.data.rate === 9 && u.data.n === 60, JSON.stringify(u));
  u = U('Vay 10.000 $ lãi 8% trong 10 tháng');
  assert.ok(near(LP.solve(LP.build('tai-chinh', u.data)).obj, 1037.03));
  u = U('Vay mua nhà 2 tỷ, lãi 0,8%/tháng, 20 năm, trả đầu tháng');
  assert.ok(u.data.principal === 2e9 && Math.abs(u.data.rate - 9.6) < 1e-9 && u.data.n === 240 && u.data.timing === 'begin', JSON.stringify(u.data));
  u = U('Tối đa lợi nhuận 3x + 2y với x + y không quá 4, x + 3y <= 6 và x <= 3');
  assert.ok(u.kind === 'lp' && LP.solve(u.model).obj === 11, JSON.stringify(u));
  u = U('maximize 2a + 3b subject to a + b <= 2,5 and a, b are integers');
  assert.ok(u.kind === 'lp' && LP.solve(u.model).obj === 6, JSON.stringify(u));
  u = U('Cần tìm chi phí nhỏ nhất 2x + 3y biết x + y ít nhất 10, x tối đa 6');
  assert.ok(u.kind === 'lp' && LP.solve(u.model).obj === 24, JSON.stringify(u));
  u = U('Ngân hàng cần nhân viên: thứ 2 cần 17, thứ 3 13, thứ 4 15, thứ 5 17, thứ 6 9, thứ 7 9, chủ nhật 12. Mỗi người làm 5 ngày liên tiếp.');
  assert.ok(u.type === 'nhan-su' && u.data.k === 5 && u.data.needs.join() === '17,13,15,17,9,9,12', JSON.stringify(u));
  u = U('Nghỉ hưu: để dành 40 năm, mỗi năm thêm 500, rút 100.000 mỗi năm trong 20 năm, lợi suất 10% trong 20 năm đầu, sau đó 5%');
  assert.ok(u.type === 'retire' && near(LP.solve(LP.build('tai-chinh', u.data)).obj, got.retire), JSON.stringify(u.data));
  assert.strictEqual(U('Công ty có 3 nhà kho giao hàng đến 4 cửa hàng, muốn giảm chi phí vận chuyển').type, 'van-tai');
  assert.strictEqual(U('Tôi muốn giảm chi phí cho công ty').goal, 'cost');
  assert.strictEqual(U('max: x + y\nx + y 3').kind, 'lperr');
  assert.strictEqual(U('xin chào').kind, 'unknown');

  // Bảng trong file
  const csv = ',East,Midwest,South,West,Công suất\nLos Angeles,5,3.5,4.2,2.2,10000\nAtlanta,3.2,2.6,1.8,4.8,12000\nNew York,2.5,3.1,3.3,5.4,14000\nNhu cầu,9000,6000,6000,13000,';
  assert.deepStrictEqual(LP.guessTable(LP.parseCSV(csv)).ranked[0], 'van-tai');
  assert.ok(near(LP.solve(LP.build('van-tai', LP.tableTo('van-tai', LP.parseCSV(csv)))).obj, 86800));
  const nineCsv = 'Dự án;NPV;Vốn năm 1;Vốn năm 2\n' + pd('nine').projects.map((p, i) => [p.name, p.value, ...pd('nine').use[i]].join(';')).join('\n') + '\nGiới hạn;;50;20';
  assert.ok(near(LP.solve(LP.build('du-an', LP.tableTo('du-an', LP.parseCSV(nineCsv)))).obj, got.nine));
  const mixCsv = 'Sản phẩm,Lợi nhuận,Bán tối đa,Giờ máy,Giờ công,Nguyên liệu\n' + LP.MIX_SAMPLE.products.map((p, i) => [p.name, p.value, p.max, ...LP.MIX_SAMPLE.use[i]].join(',')).join('\n') + '\nCó sẵn,,,120,100,150';
  assert.ok(near(LP.solve(LP.build('mix', LP.tableTo('mix', LP.parseCSV(mixCsv)))).obj, mixS.obj));
  assert.ok(near(LP.solve(LP.build('tai-chinh', LP.tableTo('loan', [['Số tiền vay', '$10,000'], ['Lãi suất năm', '8%'], ['Số tháng', '10 tháng']]))).obj, got.pmt));
  assert.deepStrictEqual(LP.parseCSV('"Tên";"Giá"\n"A ""x""";"1,5"'), [['Tên', 'Giá'], ['A "x"', '1,5']]);
  console.log('Tất cả kiểm tra đều đạt.');
})().catch(e => { console.error('LỖI:', e.message); process.exit(1); });
