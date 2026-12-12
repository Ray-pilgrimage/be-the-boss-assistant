# Trợ lý tối ưu LP

Trợ lý giải bài toán tối ưu (quy hoạch tuyến tính) cho 4 dạng bài trong sách, chương 68–71: giảm chi phí, tăng lợi nhuận, phân bổ vốn, vay và tiết kiệm. Mọi phép tính chạy ngay trong trình duyệt. Chế độ AI là tùy chọn.

Bản chạy thật: https://be-the-boss-assistant.netlify.app/

## Chế độ AI (tùy chọn)

Bấm nút **AI** trên cùng, dán API key của Anthropic (lấy ở https://platform.claude.com, mục API keys). Khi bật:

- Đọc được đề viết tự do, ảnh chụp, bản scan PDF và bảng có cột lạ, rồi tự lập mô hình.
- Sau mỗi lời giải, AI chạy thêm vài kịch bản "nếu… thì sao" và viết nhận xét, lời khuyên.
- Hỏi tiếp được trong cùng cuộc trò chuyện.

AI dùng Claude Opus 5.5 và chỉ gọi bộ giải trên máy để tính, không tự nhẩm số. Key chỉ lưu trong trình duyệt (localStorage) và chỉ gửi tới api.anthropic.com. Phí tính vào tài khoản API của người dùng. Không bật trên máy dùng chung.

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
- `lib/anthropic-sdk.min.js`: @anthropic-ai/sdk 1.20.0 đóng gói cho trình duyệt bằng esbuild (Apache-2.0, xem `lib/anthropic-sdk.LICENSE`), chỉ tải khi bật chế độ AI
