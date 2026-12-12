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

  // Đề viết bằng lời: 10 đề mỗi dạng, nhiều cách viết. null là đề thiếu số liệu: phải ra bảng điền dở, không đoán
  const MIX_WORDS = [
    ['Xưởng mộc làm bàn và ghế. Mỗi bàn lời 1,2 triệu, mỗi ghế lời 0,5 triệu. Bàn cần 4 giờ gỗ và 2 giờ sơn, ghế cần 1 giờ gỗ và 1 giờ sơn. Mỗi tuần có 160 giờ gỗ, 100 giờ sơn. Nên làm bao nhiêu cái mỗi loại?', 56e6],
    ['Một tiệm bánh làm bánh mì và bánh bao. Lợi nhuận bánh mì 7.000đ/cái, bánh bao 6.000đ/cái. Mỗi bánh mì dùng 0,1 kg bột, bánh bao dùng 0,08 kg bột. Mỗi ngày có 50 kg bột. Bán được tối đa 300 bánh bao.', 3.62e6],
    ['Công ty sản xuất 3 sản phẩm A, B, C với lợi nhuận lần lượt 45, 32, 20 nghìn. A cần 3 giờ máy, B cần 2 giờ máy, C cần 1 giờ máy. Tổng cộng có 240 giờ máy mỗi tháng. Sản phẩm C bán tối đa 100 cái.', 4.24e6],
    ['Một nông trại có 100 ha đất và 3000 ngày công lao động. Trồng lúa lãi 12 triệu/ha, cần 20 ngày công/ha; trồng ngô lãi 15 triệu/ha, cần 40 ngày công/ha. Nên trồng mỗi loại bao nhiêu ha?', 1.35e9],
    ['Một xưởng may sản xuất áo sơ mi và quần tây. Áo lời 80k, quần lời 130k. Thời gian cắt: áo 0,5 giờ, quần 1 giờ; tổng 400 giờ. Thời gian may: áo 1 giờ, quần 1,5 giờ; tổng 700 giờ.', 58e6],
    ['Cửa hàng nước làm trà sữa và cà phê. Mỗi ly trà sữa bán 35.000đ, chi phí 15.000đ; mỗi ly cà phê bán 25.000đ, chi phí 8.000đ. Mỗi ngày làm tối đa 200 ly. Trà sữa cần 3 phút pha, cà phê 2 phút; có 480 phút. Nên làm bao nhiêu ly mỗi loại?', 3.64e6],
    ['Nhà máy sản xuất sơn nội thất và sơn ngoại thất. Mỗi tấn sơn nội thất lời 5 triệu, sơn ngoại thất lời 4 triệu. Mỗi tấn sơn nội thất cần 6 tấn nguyên liệu M1 và 1 tấn M2, sơn ngoại thất cần 4 tấn M1 và 2 tấn M2. Mỗi ngày có 24 tấn M1 và 6 tấn M2. Theo hợp đồng phải làm ít nhất 1 tấn sơn ngoại thất.', 21e6],
    ['Tôi bán hai món: phở và bún bò. Phở lời 15 nghìn một tô, bún bò lời 12 nghìn một tô. Phở tốn 0,2 kg thịt, bún bò tốn 0,15 kg thịt. Mỗi ngày tôi có 30 kg thịt và bán tối đa 180 tô.', 2.34e6],
    ['Xí nghiệp làm 3 loại: X, Y, Z với lãi lần lượt 4, 6, 3 triệu một sản phẩm. Giờ lắp ráp mỗi loại lần lượt 2, 3, 1 giờ, tổng 120 giờ. Giờ kiểm tra lần lượt 1, 2, 2 giờ, tổng 80 giờ.', 253333333.33],
    ['Shop handmade làm vòng tay và móc khóa. Mỗi vòng tay lãi 50 nghìn, cần 30 phút làm và 20 gram hạt. Mỗi móc khóa lãi 30 nghìn, cần 15 phút làm và 10 gram hạt. Tuần này có 1200 phút làm và 1000 gram hạt. Móc khóa bán được tối đa 40 cái.', 2.2e6],
  ];
  const BLEND_WORDS = [
    ['Trại gà trộn thức ăn từ ngô và đậu nành. Ngô giá 7.000đ/kg, chứa 9% đạm; đậu nành giá 12.000đ/kg, chứa 45% đạm. Cần ít nhất 800 kg thức ăn mỗi ngày, đạm ít nhất 30%. Trộn sao cho rẻ nhất?', 7933333.33],
    ['Bữa ăn gồm cơm và trứng. Mỗi suất cơm giá 5.000đ, có 4 g đạm và 200 kcal; mỗi quả trứng giá 3.000đ, có 6 g đạm và 70 kcal. Cần ít nhất 50 g đạm và 2000 kcal. Chi phí thấp nhất là bao nhiêu?', 52717.39],
    ['Pha hợp kim từ quặng A và quặng B. Quặng A giá 30 triệu/tấn, chứa 20% đồng; quặng B giá 50 triệu/tấn, chứa 40% đồng. Cần sản xuất 100 tấn hợp kim với hàm lượng đồng ít nhất 25%.', 3.5e9],
    ['Pha nước giải khát từ nước cam và nước táo. Nước cam giá 40 nghìn/lít, có 50 mg vitamin C; nước táo giá 25 nghìn/lít, có 10 mg vitamin C. Cần 20 lít nước ép, vitamin C ít nhất 500 mg. Nước cam có sẵn tối đa 15 lít.', 612500],
    ['Công ty thức ăn chăn nuôi phối trộn 3 nguyên liệu: bắp, cám gạo, bột cá với giá lần lượt 6.000, 4.000, 20.000 đồng/kg. Hàm lượng đạm lần lượt 8%, 12%, 60%. Cần 1000 kg hỗn hợp có ít nhất 20% đạm. Tìm cách trộn rẻ nhất.', 6666666.67],
    ['Nông dân cần bón ít nhất 60 kg đạm và 40 kg lân cho ruộng. Phân A giá 10.000đ/kg, chứa 20% đạm và 10% lân. Phân B giá 8.000đ/kg, chứa 10% đạm và 20% lân. Mua bao nhiêu kg mỗi loại để chi phí thấp nhất?', 3.2e6],
    ['Một người ăn kiêng chọn giữa sữa và yến mạch. Mỗi hộp sữa giá 9.000đ, có 8 g đạm, 300 mg canxi. Mỗi gói yến mạch giá 5.000đ, có 5 g đạm, 50 mg canxi. Mỗi ngày cần ít nhất 40 g đạm, 1000 mg canxi. Ăn sao cho rẻ nhất?', 42727.27],
    ['Trộn bê tông từ xi măng, cát và đá. Xi măng giá 1.500đ/kg, cát giá 300đ/kg, đá giá 400đ/kg. Cần 1000 kg hỗn hợp. Xi măng chiếm ít nhất 15%, cát không quá 40%.', 525000],
    ['Pha thức ăn cho cá từ bột cá và bột đậu, mỗi kg bột cá giá 25.000đ có 0,6 kg đạm và 0,1 kg béo; mỗi kg bột đậu giá 10.000đ có 0,4 kg đạm và 0,02 kg béo. Cần 500 kg thức ăn, đạm ít nhất 45%, béo không quá 5%.', 6875000],
    ['Nhà hàng cần ít nhất 30 kg rau và 20 kg thịt mỗi ngày. Nhà cung cấp X bán gói gồm 3 kg rau, 1 kg thịt giá 200 nghìn; nhà cung cấp Y bán gói gồm 1 kg rau, 2 kg thịt giá 250 nghìn. Đặt bao nhiêu gói mỗi bên để chi phí ít nhất?', 3.1e6],
  ];
  const SHIP_WORDS = [
    ['Công ty có 2 kho: Hà Nội có 300 tấn, Đà Nẵng có 200 tấn. Cần giao cho 3 cửa hàng: Huế cần 150 tấn, Vinh cần 200 tấn, Quảng Ngãi cần 150 tấn. Cước vận chuyển mỗi tấn: từ Hà Nội đến Huế 50 nghìn, đến Vinh 30 nghìn, đến Quảng Ngãi 70 nghìn; từ Đà Nẵng đến Huế 20 nghìn, đến Vinh 60 nghìn, đến Quảng Ngãi 25 nghìn.', 15.75e6],
    ['Từ nhà máy A đến chợ X lãi 5 triệu một chuyến, đến chợ Y lãi 3 triệu; từ nhà máy B đến chợ X lãi 4 triệu, đến chợ Y lãi 6 triệu. Nhà máy A có 20 chuyến, nhà máy B có 15 chuyến. Chợ X nhận tối đa 18 chuyến, chợ Y nhận tối đa 25 chuyến.', 186e6],
    ['Ba kho K1, K2, K3 có lần lượt 100, 150, 250 tấn hàng. Hai đại lý D1, D2 cần lần lượt 200 và 300 tấn. Chi phí vận chuyển một tấn: từ K1 đến D1 là 10 nghìn, đến D2 là 12 nghìn; từ K2 đến D1 là 8 nghìn, đến D2 là 15 nghìn; từ K3 đến D1 là 14 nghìn, đến D2 là 9 nghìn.', 4.55e6],
    ['Vận chuyển hàng từ 2 nhà máy P và Q đến 2 thành phố M và N. Từ P đến M cước 4, đến N cước 6. Từ Q đến M cước 5, đến N cước 3. P sản xuất 60 đơn vị, Q sản xuất 40 đơn vị. M cần 50 đơn vị, N cần 50 đơn vị.', 380],
    ['Xe chở cát từ mỏ A đi công trình X mất 200 nghìn/chuyến, đi công trình Y mất 300 nghìn/chuyến; từ mỏ B đi công trình X mất 250 nghìn/chuyến, đi công trình Y mất 150 nghìn/chuyến. Mỏ A khai thác tối đa 40 chuyến, mỏ B tối đa 30 chuyến. Công trình X cần 35 chuyến, công trình Y cần 25 chuyến.', 10.75e6],
    ['Cước một thùng từ Hà Nội đến Huế, Vinh và Quảng Ngãi lần lượt 50, 30, 70 nghìn; từ Đà Nẵng đến Huế, Vinh và Quảng Ngãi lần lượt 20, 60, 25 nghìn. Hà Nội có 300 thùng, Đà Nẵng có 200 thùng. Huế cần 150 thùng, Vinh cần 200 thùng, Quảng Ngãi cần 150 thùng.', 15.75e6],
    ['Kho Bình Dương cung cấp 500 tấn, kho Long An cung cấp 400 tấn. Siêu thị Quận 1 cần 300 tấn, siêu thị Quận 7 cần 350 tấn, siêu thị Thủ Đức cần 250 tấn. Cước từ Bình Dương đến Quận 1 là 40 nghìn/tấn, đến Quận 7 là 55 nghìn/tấn, đến Thủ Đức là 30 nghìn/tấn; từ Long An đến Quận 1 là 45 nghìn/tấn, đến Quận 7 là 35 nghìn/tấn, đến Thủ Đức là 60 nghìn/tấn.', 32e6],
    ['Có 2 xưởng S1 và S2 với công suất 80 và 70 sản phẩm. Ba khách hàng C1, C2, C3 cần lần lượt 50, 60, 40 sản phẩm. Từ S1 tới C1 phí 3$, tới C2 phí 5$, tới C3 phí 4$; từ S2 tới C1 phí 6$, tới C2 phí 2$, tới C3 phí 5$.', 440],
    ['Hai nông trại F1, F2 có lần lượt 120 và 80 tấn rau, ba chợ đầu mối cần lần lượt 70, 80, 50 tấn. Cước từ F1 đến chợ Bắc 2 triệu, đến chợ Nam 3 triệu, đến chợ Trung 1 triệu; từ F2 đến chợ Bắc 4 triệu, đến chợ Nam 1 triệu, đến chợ Trung 2 triệu.', 270e6],
    ['Cước từ A đến X 5, đến Y 7; từ B đến X 6, đến Y 4.', null],
  ];
  const PROJ_WORDS = [
    ['Công ty có ngân sách 10 tỷ, xem xét 4 dự án. Dự án A cần 4 tỷ, NPV 6 tỷ. Dự án B cần 3 tỷ, NPV 4 tỷ. Dự án C cần 5 tỷ, NPV 7 tỷ. Dự án D cần 2 tỷ, NPV 3 tỷ. Chọn dự án nào để NPV lớn nhất?', 14e9],
    ['Có 5 dự án với vốn đầu tư lần lượt 2, 3, 4, 5, 6 tỷ và lợi nhuận lần lượt 3, 4, 6, 7, 9 tỷ. Tổng vốn tối đa 12 tỷ. Nếu chọn dự án 1 thì phải chọn dự án 2. Dự án 4 và dự án 5 không thể cùng thực hiện.', 17e9],
    ['Chọn giữa các dự án: mở chi nhánh, mua máy mới, làm marketing. Mở chi nhánh cần 800 triệu, lời 1,2 tỷ; mua máy mới cần 500 triệu, lời 700 triệu; làm marketing cần 300 triệu, lời 450 triệu. Ngân sách chỉ có 1 tỷ.', 1.2e9],
    ['Có 4 dự án A, B, C, D. Vốn cần lần lượt 3, 2, 4, 1 tỷ; nhân sự cần lần lượt 4, 3, 5, 2 người; lợi nhuận lần lượt 5, 3, 6, 2 tỷ. Ngân sách 6 tỷ và 9 người. Chọn tối đa 3 dự án.', 10e9],
    ['Doanh nghiệp xem xét các dự án X, Y, Z, W với chi phí lần lượt 200, 300, 250, 150 triệu và lợi ích lần lượt 350, 400, 380, 200 triệu. Tổng vốn 600 triệu. Bắt buộc chọn dự án W. Chọn ít nhất 2 dự án.', 930e6],
    ['Có 3 dự án A, B, C. Dự án A vốn 5 tỷ, lãi 8 tỷ; dự án B vốn 4 tỷ, lãi 6 tỷ; dự án C vốn 3 tỷ, lãi 4 tỷ. Công ty có 9 tỷ. Nếu làm A thì không được làm B.', 12e9],
    ['Ba dự án P1, P2, P3 cần vốn lần lượt 6, 5, 4 tỷ, NPV lần lượt 9, 8, 5 tỷ. Vốn có 10 tỷ. Chỉ được chọn một trong hai dự án P1 và P2.', 14e9],
    ['Có 4 dự án: A cần 3 tỷ lãi 4 tỷ, B cần 2 tỷ lãi 3 tỷ, C cần 4 tỷ lãi 7 tỷ, D cần 1 tỷ lãi 1 tỷ. Ngân sách 7 tỷ. Làm dự án C thì phải làm dự án A.', 11e9],
    ['Quỹ đầu tư có 50 tỷ để rót vào 5 startup. Startup 1 cần 15 tỷ, kỳ vọng thu về 30 tỷ; startup 2 cần 10 tỷ, thu về 18 tỷ; startup 3 cần 20 tỷ, thu về 45 tỷ; startup 4 cần 12 tỷ, thu về 20 tỷ; startup 5 cần 8 tỷ, thu về 15 tỷ.', 98e9],
    ['Có 3 dự án A, B, C với NPV lần lượt 5, 4, 3 tỷ.', null],
  ];
  const words = (list, kind) => list.forEach(([text, want]) => {
    const u = U(text), tag = kind + ': ' + text.slice(0, 50);
    if (want == null) return assert.ok(u.kind === 'type' && u.type === kind && !u.known.length && u.src === 'text', tag + ' phải ra bảng điền dở ' + JSON.stringify(u.known));
    assert.ok(kind === 'lp' ? u.kind === 'lp' && u.objName === 'Tổng chi phí' : u.kind === 'type' && u.type === kind && u.known.length, tag + ' đọc sai dạng: ' + u.kind + ' ' + u.type);
    const s = LP.solve(u.model || LP.build(kind, u.data));
    assert.ok(s.status === 'optimal' && Math.abs(s.obj - want) <= 1e-6 * Math.max(1, Math.abs(want)), tag + ': ' + s.status + ' ' + s.obj + ' khác ' + want);
  });
  words(MIX_WORDS, 'mix'); words(BLEND_WORDS, 'lp'); words(SHIP_WORDS, 'van-tai'); words(PROJ_WORDS, 'du-an');
  assert.strictEqual(U(SHIP_WORDS[7][0]).data.unit, '$');
  const partial = U('Shop bán áo và quần, áo lời 50k, quần lời 80k');
  assert.ok(partial.type === 'mix' && !partial.known.length && partial.data.products.map(p => p.value).join() === '50000,80000', JSON.stringify(partial));
  assert.strictEqual(U('Hôm nay tôi đi từ nhà đến trường 5 km rồi từ trường về nhà 5 km.').kind, 'unknown');
  // Lời khuyên độ nhạy: bàn giữ kế hoạch khi lời 1 đến 2 triệu, ghế 300 đến 600 nghìn
  const wu = U(MIX_WORDS[0][0]), wm = LP.build('mix', wu.data), wA = LP.analyze('mix', wu.data, wm, LP.solve(wm), 'đồng');
  assert.ok(wA.sens.length === 2 && /1\.000\.000 đồng đến 2\.000\.000 đồng/.test(wA.sens[0]) && /300\.000 đồng đến 600\.000 đồng/.test(wA.sens[1]), wA.sens.join(' | '));
  const pu = U(PROJ_WORDS[0][0]), pm = LP.build('du-an', pu.data), pA = LP.analyze('du-an', pu.data, pm, LP.solve(pm), 'đồng');
  assert.ok(pA.sens.some(x => /^Dự án A: chỉ đáng làm khi NPV tăng thêm 1\.000\.000\.000/.test(x)), pA.sens.join(' | '));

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
