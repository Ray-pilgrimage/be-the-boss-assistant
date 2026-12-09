# Trợ lý tối ưu LP

Trợ lý giải bài toán tối ưu (quy hoạch tuyến tính) cho 4 dạng bài trong sách, chương 68–71: giảm chi phí, tăng lợi nhuận, phân bổ vốn, vay và tiết kiệm. Mọi phép tính chạy ngay trong trình duyệt, không gọi AI trả phí.

Bản chạy thật: https://be-the-boss-assistant.netlify.app/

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
