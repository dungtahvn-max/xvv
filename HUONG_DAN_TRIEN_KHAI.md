# Hướng dẫn triển khai ứng dụng "Quản lý xoay vòng vốn"

Ứng dụng hiện tại của bạn được xây dựng trên nền tảng **Node.js (Express + Vite + SQLite)**. Đây là một công nghệ hiện đại, nhanh chóng nhưng có một lưu ý nhỏ về việc triển khai:

> **Lưu ý quan trọng:** PythonAnywhere là dịch vụ chuyên biệt cho Python (Flask/Django). Việc chạy Node.js trên PythonAnywhere rất phức tạp và không được hỗ trợ chính thức cho các ứng dụng Web. 
> 
> **Khuyên dùng:** Bạn nên triển khai lên **Render.com** hoặc **Railway.app**. Đây là các dịch vụ hỗ trợ Node.js cực tốt, miễn phí và tự động hóa hoàn toàn.

---

## PHẦN 1: KIỂM TRA CÁC BIẾN BÍ MẬT (SECRETS)

Trước khi triển khai, hãy đảm bảo bạn đã nhập đầy đủ các biến sau trong phần **Secrets** (biểu tượng chìa khóa) của AI Studio:

| Tên Biến | Trạng thái | Mô tả |
|----------|------------|-------|
| `JWT_SECRET` | 🔑 Cần thiết | Chuỗi ký tự bất kỳ (ví dụ: `my_super_secret_123`) để mã hóa phiên đăng nhập. |
| `SMTP_HOST` | 📧 Cần thiết | Thường là `smtp.gmail.com`. |
| `SMTP_PORT` | 📧 Cần thiết | `587`. |
| `SMTP_USER` | 📧 Cần thiết | Địa chỉ Gmail của bạn dùng để gửi mã OTP. |
| `SMTP_PASS` | 📧 Cần thiết | **Mật khẩu ứng dụng** (App Password) của Google. |
| `SMTP_FROM` | 📧 Cần thiết | Tên hiển thị khi gửi mail (ví dụ: `Hệ thống Quản lý Vốn <noreply@yourdomain.com>`). |

**Cách lấy `SMTP_PASS` (Gmail):**
1. Vào [Tài khoản Google](https://myaccount.google.com/).
2. Bật **Xác minh 2 bước**.
3. Tìm kiếm "Mật khẩu ứng dụng" (App Passwords).
4. Tạo một mật khẩu mới cho "Thư" và "Thiết bị khác". Copy mã 16 ký tự đó vào `SMTP_PASS`.

---

## PHẦN 2: TRIỂN KHAI LÊN RENDER.COM (KHUYÊN DÙNG CHO NODE.JS)

Đây là cách nhanh nhất để đưa ứng dụng của bạn lên mạng:

1. **Đưa code lên GitHub:**
   - Tạo một kho lưu trữ (Repository) mới trên GitHub.
   - Tải toàn bộ mã nguồn của bạn lên đó (trừ thư mục `node_modules`).

2. **Kết nối với Render:**
   - Truy cập [Render.com](https://render.com/) và đăng nhập bằng GitHub.
   - Nhấn **New** -> **Web Service**.
   - Chọn Repository bạn vừa tạo.

3. **Cấu hình Web Service:**
   - **Name:** `quan-ly-xoay-vong-von`
   - **Runtime:** `Node`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `node server.ts` (Hệ thống sẽ tự động chạy file server).

4. **Thiết lập Biến môi trường (Environment Variables):**
   - Vào tab **Environment**.
   - Thêm tất cả các biến đã liệt kê ở Phần 1 (`JWT_SECRET`, `SMTP_HOST`, ...).
   - Nhấn **Save Changes**.

5. **Hoàn tất:** Render sẽ tự động build và cấp cho bạn một đường dẫn `https://your-app-name.onrender.com`.

---

## PHẦN 3: NẾU BẠN VẪN MUỐN DÙNG PYTHONANYWHERE (CHỈ DÀNH CHO BẢN PYTHON)

Nếu bạn bắt buộc phải dùng PythonAnywhere, bạn cần chuyển đổi backend sang **Flask**. Dưới đây là các bước chi tiết cho bản Python:

1. **Chuẩn bị file `app.py`:** Viết lại logic từ `server.ts` sang Flask.
2. **Tạo Web App:** Trên PythonAnywhere, chọn **Add a new web app** -> **Flask** -> **Python 3.10**.
3. **Cài đặt thư viện:** Mở Bash Console và chạy:
   ```bash
   pip install flask flask-sqlalchemy flask-login flask-jwt-extended flask-mail bcrypt
   ```
4. **Khai báo biến trong file WSGI:**
   - Vào tab **Web** -> **WSGI configuration file**.
   - Thêm các dòng `os.environ['JWT_SECRET'] = '...'` tương tự như hướng dẫn cũ.
5. **Upload file SQLite:** Đảm bảo file `quanlyvon.db` nằm đúng thư mục gốc của dự án.

---

## PHẦN 4: HƯỚNG DẪN ADMIN ĐĂNG NHẬP LẦN ĐẦU

Sau khi triển khai thành công:
1. Truy cập trang `/login`.
2. Nhập Username: `admin`.
3. Nhập Mật khẩu: `Anhdung1@`.
4. Sau khi vào được, hãy vào phần **Quản trị** để bắt đầu thêm các thành viên khác bằng Email của họ.

---
**Chúc bạn triển khai thành công! Nếu gặp lỗi "Permission Denied" hoặc "SMTP Error", hãy kiểm tra lại các biến Secrets đã nhập.**
