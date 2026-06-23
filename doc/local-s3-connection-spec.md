# Đặc tả Kỹ thuật: Giải quyết Lỗi 403 Kết nối S3 trên Môi trường Local

Tài liệu này phân tích nguyên nhân lỗi 403 Forbidden khi kết nối S3 từ môi trường phát triển local và đề xuất các phương án xử lý tối ưu.

---

## 1. Nguyên nhân Gây lỗi 403 trên Local

Lỗi `403 Forbidden` khi tải file lên S3 từ môi trường local thường xuất phát từ hai nguyên nhân chính:

1. **Thiếu cấu hình CORS (Cross-Origin Resource Sharing) trên AWS S3 Bucket**:
   - Khi chạy ở local, Frontend chạy tại địa chỉ `http://localhost:5173` (hoặc `http://127.0.0.1:5173`).
   - Khi client thực hiện yêu cầu `PUT` tải file lên qua Presigned URL trực tiếp đến S3, trình duyệt sẽ gửi request Preflight (`OPTIONS`).
   - Nếu bucket S3 `rulethesea-kaneo-uploads-dev` chưa cấu hình CORS để cho phép nguồn gốc (AllowedOrigins) là `http://localhost:5173`, S3 sẽ từ chối và trả về lỗi 403.
   
2. **Thông tin xác thực (IAM Credentials) trong file `.env` local không hợp lệ hoặc hết hạn**:
   - Các khóa `S3_ACCESS_KEY_ID` và `S3_SECRET_ACCESS_KEY` lưu trong `.env` có thể đã bị vô hiệu hóa hoặc không có quyền ghi (`s3:PutObject`) vào bucket `rulethesea-kaneo-uploads-dev`.
   - Trên môi trường production EC2, SDK có thể tự động sử dụng **IAM Instance Profile (Role của EC2)** được cấp quyền trực tiếp mà không cần đọc `.env`, do đó production chạy thành công trong khi local sử dụng key cũ bị lỗi.

---

## 2. Các Phương án Giải quyết

Chúng tôi đề xuất hai giải pháp dưới đây. **Phương án A** là giải pháp tối ưu và là tiêu chuẩn công nghiệp hiện nay cho phát triển local.

### Phương án A: Sử dụng MinIO (Giả lập S3 nội bộ qua Docker) - KHUYÊN DÙNG

#### Mô tả:
Thay vì kết nối môi trường phát triển local trực tiếp tới AWS S3 thật trên đám mây, chúng ta sẽ chạy một service giả lập S3 (MinIO) ngay trên máy local thông qua Docker Compose.

#### Các bước thực hiện:
1. **Cập nhật `compose.local.yml`**:
   Thêm service `minio` để tự động khởi tạo S3 local khi chạy docker:
   ```yaml
   services:
     # ... các dịch vụ khác (postgres, api, web) ...

     minio:
       image: minio/minio:latest
       ports:
         - "9000:9000"      # S3 API port
         - "9001:9001"      # Console UI port
       environment:
         MINIO_ROOT_USER: minioadmin
         MINIO_ROOT_PASSWORD: minioadmin
       command: server /data --console-address ":9001"
       volumes:
         - minio_data:/data
       restart: unless-stopped

   volumes:
     postgres_data:
     minio_data:            # Lưu trữ dữ liệu file local
   ```

2. **Cấu hình lại file `.env.local`**:
   Thay đổi các biến S3 trỏ về MinIO local:
   ```env
   S3_ENDPOINT=http://localhost:9000
   S3_BUCKET=kaneo-uploads
   S3_ACCESS_KEY_ID=minioadmin
   S3_SECRET_ACCESS_KEY=minioadmin
   S3_REGION=us-east-1
   S3_FORCE_PATH_STYLE=true
   ```

3. **Tự động khởi tạo Bucket**:
   Để lập trình viên không phải tạo bucket thủ công, API Backend sẽ tự động kiểm tra và tạo bucket `kaneo-uploads` (nếu chưa có) mỗi khi khởi tạo Presigned URL thông qua các lệnh `HeadBucketCommand` và `CreateBucketCommand` của AWS SDK. Mọi lỗi phân quyền (như 403 ở môi trường Production thực tế) sẽ được bắt và bỏ qua một cách an toàn.

#### Ưu điểm:
- **Tối ưu chi phí và bảo mật**: Không tốn chi phí băng thông/lưu trữ AWS cho quá trình test local. Không cần chia sẻ IAM Access Key thật cho các developer ở máy local, tránh lộ lọt key bảo mật.
- **Tốc độ nhanh**: Upload và download file trực tiếp qua mạng localhost nên tốc độ xử lý tức thì.
- **Hoạt động Offline**: Developer có thể code và chạy thử tính năng upload file ngay cả khi không có kết nối internet.

---

### Phương án B: Cấu hình AWS S3 thật để cho phép kết nối từ Local

Nếu muốn local vẫn kết nối trực tiếp đến bucket AWS S3 thật (`rulethesea-kaneo-uploads-dev`), chúng ta bắt buộc phải xử lý hai việc sau:

#### Các bước thực hiện:
1. **Cấu hình CORS Policy trên AWS S3 Console**:
   Truy cập vào dịch vụ AWS S3 > Chọn bucket `rulethesea-kaneo-uploads-dev` > Tab **Permissions** > Mục **Cross-origin resource sharing (CORS)** và cập nhật JSON policy:
   ```json
   [
       {
           "AllowedHeaders": [
               "*"
           ],
           "AllowedMethods": [
               "GET",
               "PUT",
               "POST",
               "DELETE",
               "HEAD"
           ],
           "AllowedOrigins": [
               "http://localhost:5173",
               "http://127.0.0.1:5173"
           ],
           "ExposeHeaders": [
               "ETag"
           ],
           "MaxAgeSeconds": 3000
       }
   }
   ```

2. **Cấp lại IAM Access Key hợp lệ cho môi trường Local**:
   - Quản trị viên AWS cần tạo một IAM User phụ (ví dụ: `kaneo-dev-developer`) chỉ có quyền thao tác trên bucket phát triển (`rulethesea-kaneo-uploads-dev`), tạo Access Key và gửi lại cho developer để thay thế vào `.env`.
   - Quyền tối thiểu cần cấp trong IAM Policy:
     ```json
     {
         "Version": "2012-10-17",
         "Statement": [
             {
                 "Effect": "Allow",
                 "Action": [
                     "s3:PutObject",
                     "s3:GetObject",
                     "s3:DeleteObject"
                 ],
                 "Resource": "arn:aws:s3:::rulethesea-kaneo-uploads-dev/*"
             }
         ]
     }
     ```

#### Ưu điểm:
- Không cần thay đổi file `compose.local.yml` và chạy thêm container giả lập local.
- Dữ liệu file upload thực tế lưu trực tiếp trên Cloud.

#### Nhược điểm:
- Nguy cơ lộ lọt AWS Access Key cao nếu lưu trong file `.env` local.
- Phụ thuộc mạng internet để test tính năng upload file.

---

## 3. Khuyến nghị

Chúng tôi khuyến nghị sử dụng **Phương án A (MinIO)** cho môi trường phát triển local của Kaneo. Đây là cách tiếp cận chuẩn mực nhất trong phát triển phần mềm hiện đại, giúp cô lập môi trường local hoàn toàn, bảo mật thông tin tài khoản Cloud và tăng tốc độ làm việc cho lập trình viên.
