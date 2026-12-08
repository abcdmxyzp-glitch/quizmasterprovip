# QUIZ MASTER V3 (Quản lý đa môn học, nhiều chuyên đề & nhiều file)

## Những nâng cấp chính
1. **Nạp nhiều file PDF/DOCX cùng lúc (`multiple`):**
   - Kéo thả hoặc chọn nhiều file từ máy tính cùng một lúc để gộp thành một chuyên đề.
   - Ở màn hình chỉnh sửa có thêm nút **＋ Nạp thêm file vào bộ này** để tiếp tục gộp thêm tài liệu vào chuyên đề đang làm.
2. **Phân loại & Lưu trữ nhiều chuyên đề theo Môn học (`IndexedDB`):**
   - Mỗi bộ đề được gắn nhãn **Môn học** (Toán, Vật lý, Hóa học, Sinh học, Lịch sử...) và **Tên chuyên đề**.
   - Lưu bằng **IndexedDB** của trình duyệt nên chứa được hàng chục chuyên đề kèm hình ảnh minh họa mà không bị giới hạn 5MB như `localStorage`.
3. **Tạo đề theo từng chuyên đề hoặc trộn tổng hợp:**
   - Chọn **1 chuyên đề lẻ**, **trộn toàn bộ câu của 1 môn học**, hoặc **trộn tổng hợp tất cả các môn** để sinh nhiều mã đề luyện tập.
4. **Sao lưu & Khôi phục ra file `.json`:**
   - Bấm **⬇ Xuất file sao lưu (.json)** để lưu toàn bộ kho câu hỏi + hình ảnh về máy tính hoặc Google Drive; dùng **⬆ Nhập file sao lưu** để nạp lại trên bất kỳ máy nào.
