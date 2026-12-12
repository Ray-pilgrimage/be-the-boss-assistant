# Trợ lý tối ưu LP

Trợ lý giải bài toán tối ưu (quy hoạch tuyến tính) cho 4 dạng bài trong sách, chương 68–71: giảm chi phí, tăng lợi nhuận, phân bổ vốn, vay và tiết kiệm. Mọi phép tính chạy ngay trong trình duyệt, không gọi AI trả phí.

Bản chạy thật: https://be-the-boss-assistant.netlify.app/

## Gõ đề bằng lời

Ô chat đọc đề viết tự nhiên bằng luật (không dùng mô hình ngôn ngữ), dựng mô hình, giải ngay và đưa lời khuyên. Đọc được:

- Sản xuất: "Mỗi bàn lời 1,2 triệu, cần 4 giờ gỗ… Mỗi tuần có 160 giờ gỗ"
- Pha trộn, chi phí thấp nhất: "Ngô giá 7.000đ/kg, chứa 9% đạm… cần ít nhất 800 kg, đạm ít nhất 30%"
- Vận chuyển: "Kho A có 100 tấn… từ A đến X 5 triệu một tấn"
- Chọn dự án: "Dự án A vốn 5 tỷ, NPV 6 tỷ… nếu làm C thì phải làm D"
- Vay, tiết kiệm hưu trí, xếp ca, và mô hình viết sẵn (`max: 3x + 2y; …`)

Đề thiếu số thì trợ lý điền sẵn phần đọc được vào bảng để bạn điền nốt. Lời khuyên gồm: so với cách làm tay, nút thắt, kịch bản nếu… thì…, và khoảng lợi nhuận, giá, NPV mà kế hoạch còn đúng.

## Chạy trên máy

Trang tĩnh, không cần build:

```
python -m http.server 8765
```

rồi mở http://localhost:8765

## Test

Cần `javascript-lp-solver@0.4.24` và `glpk.js`:

```
npm install javascript-lp-solver@0.4.24 glpk.js
node test.cjs
```

## Thư viện kèm sẵn

- `solver.js`: javascript-lp-solver (bộ giải LP)
- `lib/pdf.min.js`, `lib/pdf.worker.min.js`: PDF.js (đọc file PDF)
- `lib/xlsx.mini.min.js`: SheetJS (đọc Excel/CSV)
