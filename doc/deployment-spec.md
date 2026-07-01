# Đặc tả Quy trình Triển khai Tự động hóa Tối ưu (CI/CD Pipeline Spec) — Kaneo

Tài liệu này đặc tả luồng chạy triển khai tối ưu theo phương án **Code -> GitHub -> EC2** (phân tách hai nhánh `dev-demo` và `prd-demo`) và cung cấp hướng dẫn chi tiết từng bước theo thứ tự cụ thể để thiết lập hệ thống chạy thành công 100% tự động.

---

## 1. Mô hình Triển khai Tối ưu (Code -> GitHub -> EC2)

Mô hình này chia quá trình chuyển giao phần mềm làm 3 giai đoạn độc lập:

```mermaid
graph TD
    subgraph 1. Môi trường Local (Code)
        A[Lập trình viên viết code] --> B[Có sẵn Dockerfile trong repo]
        B --> C[git push code + Dockerfile lên GitHub]
    end

    subgraph 2. Nền tảng GitHub (Build & Push)
        C --> D[GitHub nhận code mới trên dev-demo/prd-demo]
        D --> E[GitHub Actions tự động chạy]
        E --> F[Build Docker Image từ Dockerfile.kaneo]
        F --> G[Push Docker Image lên GHCR Registry]
        G --> H[GitHub Actions SSH sang EC2 phát tín hiệu]
    end

    subgraph 3. AWS EC2 Server (Run Container)
        H --> I[EC2 nhận tín hiệu deploy]
        I --> J[Chạy lệnh docker compose pull để kéo Image mới từ GHCR]
        J --> K[Chạy docker compose up -d để cập nhật Container]
        K --> L[Ứng dụng mới hoạt động trên EC2]
    end

    style A fill:#f9f,stroke:#333,stroke-width:2px
    style G fill:#bbf,stroke:#333,stroke-width:2px
    style L fill:#bfb,stroke:#333,stroke-width:2px
```

### Đánh giá tính đúng đắn trong phương án:
- **Bảo mật tối đa (High Security)**: Máy chủ EC2 chỉ chạy ứng dụng thông qua Docker Image đã compile. Mã nguồn gốc (Source Code) và cấu hình phát triển hoàn toàn không nằm trên ổ đĩa EC2. Nếu server EC2 bị xâm nhập, kẻ tấn công cũng không thể trực tiếp lấy được mã nguồn gốc.
- **Máy chủ nhẹ & Sạch (Clean Server)**: EC2 không cần cài đặt Node.js, `pnpm`, `typescript`, hay Git. Chỉ cần cài duy nhất công cụ **Docker** & **Docker Compose**.
- **Tốc độ khởi động siêu nhanh (Fast Deployment)**: Vì Docker Image đã được đóng gói sẵn hoàn chỉnh, EC2 chỉ cần kéo về và chạy ngay (mất dưới 5 giây), không mất thời gian build/compile phức tạp.

---

## 2. Giải Thích Chi Tiết Các Cơ Chế Cốt Lõi (Build, Push, Pull, Run)

Để dễ hình dung về 4 hành động này trong Docker và CI/CD, chúng ta hãy so sánh quy trình này với việc **"Đóng hộp và Vận chuyển Bánh ngọt"**:

```
[Mã nguồn thô] ──(BUILD: Nướng & đóng hộp)──> [Docker Image] ──(PUSH: Đẩy lên kho tổng)──> [GHCR Registry]
                                                                                              │
                                                                                              │ (PULL: Kéo về đại lý)
                                                                                              ▼
[Người dùng sử dụng] <──(RUN: Mở hộp phục vụ) <── [Docker Container] <──────────────────────── [AWS EC2 Server]
```

### 2.1. Build (Đóng gói / Xây dựng)
* **Khái niệm**: Là hành động lấy mã nguồn gốc (Source Code) thô của dự án, cài đặt các thư viện cần thiết, biên dịch ra mã chạy được và đóng gói tất cả vào một file ảnh duy nhất (gọi là **Docker Image**).
* **Ví dụ thực tế**: Giống như việc bạn có **nguyên liệu thô** (bột, đường, trứng - tương ứng với *Source Code*) và một **công thức** (tương ứng với *Dockerfile*). Bạn tiến hành **nướng bánh** và đóng gói chiếc bánh hoàn chỉnh vào một chiếc hộp kín. Chiếc bánh đóng hộp này chính là **Docker Image** — nó chứa tất cả những gì cần thiết để có thể ăn được ngay mà không cần phải nướng lại nữa.

### 2.2. Push (Đẩy lên kho chứa)
* **Khái niệm**: Là hành động upload file Docker Image vừa build xong từ máy build lên một kho lưu trữ tập trung trên Internet (gọi là **Container Registry**). Kho chứa trong dự án Kaneo là **GHCR** (GitHub Container Registry).
* **Ví dụ thực tế**: Giống như việc bạn mang chiếc bánh đã được đóng hộp ở trên gửi vào **kho tổng của siêu thị** (GHCR Registry). Lúc này chiếc bánh nằm cố định tại một nơi an toàn trên đám mây, bất kỳ ai có quyền truy cập đều có thể nhìn thấy và lấy về.

### 2.3. Pull (Kéo về máy chủ)
* **Khái niệm**: Là hành động máy chủ EC2 kết nối với kho lưu trữ tập trung (GHCR) để tải (download) file Docker Image mới nhất về ổ cứng cục bộ của nó.
* **Ví dụ thực tế**: Giống như việc một **cửa hàng đại lý** (máy chủ EC2) đến kho tổng siêu thị (GHCR) để nhận chiếc bánh đóng hộp về cửa hàng của mình. Đại lý **không tự nướng bánh** (không cần bột, trứng, lò nướng — tức là EC2 không cần source code, git, compiler), họ chỉ cần mang chiếc bánh đã làm sẵn về.

### 2.4. Run (Chạy / Vận hành ứng dụng)
* **Khái niệm**: Là hành động khởi chạy Docker Image đã tải về thành một tiến trình chạy thực tế trên RAM/CPU của máy chủ (tiến trình đang chạy này gọi là **Docker Container**).
* **Ví dụ thực tế**: Giống như việc bạn **mở hộp chiếc bánh** ra, bày lên đĩa và phục vụ cho khách hàng ăn. Khách hàng (người dùng cuối) lúc này có thể thưởng thức chiếc bánh trực tiếp.

---

## 3. Hướng Dẫn Chi Tiết Từng Bước Thiết Lập CI/CD Phân Tách Môi Trường

Dưới đây là các bước chi tiết xếp theo đúng thứ tự để triển khai thành công 100%.

### Bước 3.1: Tạo cặp khóa SSH (SSH Key Pair) kết nối an toàn
Để GitHub Actions có quyền kết nối SSH vào máy chủ EC2 mà không cần nhập mật khẩu:
1. **Sinh cặp khóa SSH**:
   Dưới máy cá nhân (Local), mở terminal và chạy lệnh:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/kaneo_deploy -C "github-actions-deploy"
   ```
   Lệnh này sinh ra 2 file:
   - `~/.ssh/kaneo_deploy.pub`: Khóa **Public Key** (dùng để cài trên máy chủ EC2).
   - `~/.ssh/kaneo_deploy`: Khóa **Private Key** (dùng để đưa vào GitHub Secrets).

---

### Bước 3.2: Cấu hình trên máy chủ AWS EC2 (Môi trường Dev và Production)
Thực hiện các cấu hình sau trên máy chủ (nếu dùng 2 máy chủ EC2 thì cấu hình mỗi máy tương ứng, nếu dùng chung 1 máy thì cấu hình song song):

1. **Cài đặt Docker & Docker Compose**:
   Đăng nhập SSH vào EC2 và chạy:
   ```bash
   sudo apt update
   sudo apt install docker.io docker-compose-v2 -y
   sudo usermod -aG docker $USER
   # Khởi động lại session SSH để áp dụng quyền chạy docker không cần sudo
   ```
2. **Cấu hình Public Key để nhận diện GitHub**:
   Mở tệp authorized_keys trên EC2:
   ```bash
   nano ~/.ssh/authorized_keys
   ```
   Copy nội dung file khóa công khai `~/.ssh/kaneo_deploy.pub` đã sinh ở **Bước 3.1** và dán vào cuối tệp này, sau đó lưu lại.
3. **Chuẩn bị thư mục ứng dụng trên EC2 (Quan trọng)**:
   Việc tạo thư mục phụ thuộc vào số lượng máy chủ EC2 bạn sử dụng:
   - **Trường hợp 1: Dùng 2 máy chủ EC2 riêng biệt (Khuyên dùng)**:
     - Trên máy chủ **Dev**: Tạo thư mục `/opt/kaneo-dev`.
     - Trên máy chủ **Production**: Tạo thư mục `/opt/kaneo-prd`.
   - **Trường hợp 2: Dùng chung 1 máy chủ EC2 cho cả Dev và Prd**:
     - Bạn **BẮT BUỘC** phải tạo 2 thư mục riêng biệt là `/opt/kaneo-dev` và `/opt/kaneo-prd` để tránh xung đột tên container, tách biệt tệp biến môi trường `.env`, dữ liệu DB và cổng mạng (port mapping).

   *Lệnh thực thi tạo thư mục và phân quyền (ví dụ trên server chạy Dev):*
   ```bash
   sudo mkdir -p /opt/kaneo-dev
   sudo chown -R backend:backend /opt/kaneo-dev
   cd /opt/kaneo-dev
   ```
4. **Tạo tệp `compose.yml` hoàn chỉnh**:
   Để chạy được dự án, container ứng dụng cần kết nối cơ sở dữ liệu Postgres. Hãy tạo file `compose.yml` ở mỗi thư mục tương ứng.
   - Tại thư mục **`/opt/kaneo-dev/compose.yml`**:
     ```yaml
     services:
       postgres:
         image: postgres:16-alpine
         env_file: .env
         volumes:
           - postgres_dev_data:/var/lib/postgresql/data
         restart: unless-stopped
         healthcheck:
           test: ["CMD-SHELL", "pg_isready -U kaneo -d kaneo"]
           interval: 10s
           timeout: 5s
           retries: 5

       kaneo:
         image: ghcr.io/usekaneo/kaneo:dev-demo
         ports:
           - "5173:5173"
         env_file: .env
         depends_on:
           postgres:
             condition: service_healthy
         restart: unless-stopped
         healthcheck:
           test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://127.0.0.1:5173/api/health"]
           interval: 30s
           timeout: 5s
           start_period: 60s
           retries: 3

       slack-integration:
         image: ghcr.io/rulethesea/slack-integration:latest
         env_file: .env
         depends_on:
           postgres:
             condition: service_healthy
         restart: unless-stopped

     volumes:
       postgres_dev_data:
     ```
   - Tại thư mục **`/opt/kaneo-prd/compose.yml`**:
     *Thay đổi cổng port nếu chạy chung 1 server EC2 (ví dụ: đổi ports thành `"5174:5173"`) và đổi tag image thành `:prd-demo`.*
     ```yaml
     services:
       postgres:
         image: postgres:16-alpine
         env_file: .env
         volumes:
           - postgres_prd_data:/var/lib/postgresql/data
         restart: unless-stopped
         healthcheck:
           test: ["CMD-SHELL", "pg_isready -U kaneo -d kaneo"]
           interval: 10s
           timeout: 5s
           retries: 5

       kaneo:
         image: ghcr.io/usekaneo/kaneo:prd-demo
         ports:
           - "5174:5173" # Ví dụ cổng 5174 cho Production
         env_file: .env
         depends_on:
           postgres:
             condition: service_healthy
         restart: unless-stopped
         healthcheck:
           test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://127.0.0.1:5173/api/health"]
           interval: 30s
           timeout: 5s
           start_period: 60s
           retries: 3

       slack-integration:
         image: ghcr.io/rulethesea/slack-integration:latest
         env_file: .env
         depends_on:
           postgres:
             condition: service_healthy
         restart: unless-stopped

     volumes:
       postgres_prd_data:
     ```
5. **Tạo tệp biến môi trường `.env`**:
   Tạo file `.env` tại thư mục tương ứng (`/opt/kaneo-dev/.env` và `/opt/kaneo-prd/.env`):
   ```bash
   POSTGRES_DB=kaneo
   POSTGRES_USER=kaneo
   POSTGRES_PASSWORD=your_secure_password
   DATABASE_URL=postgresql://kaneo:your_secure_password@postgres:5432/kaneo
   KANEO_CLIENT_URL=http://<IP_EC2>:<PORT>
   KANEO_API_URL=http://<IP_EC2>:<PORT>/api
   # Cấu hình các API token bảo mật khác tại đây
   ```

---

### Bước 3.3: Tạo Environment `production` và cấu hình GitHub Secrets
1. **Thiết lập người phê duyệt (Approve) trên GitHub**:
   - Truy cập GitHub repository -> vào mục **Settings** -> **Environments**.
   - Bấm **New environment** -> Đặt tên chính xác là `production` -> **Configure environment**.
   - Tích chọn **Required reviewers** -> Nhập tên tài khoản được cấp quyền phê duyệt deploy -> Bấm **Save protection rules**.
2. **Cấu hình biến bí mật (Secrets)**:
   - **Environment Secrets (Dành riêng cho Production)**:
     - Tại trang cấu hình Environment `production` vừa tạo, tìm mục **Environment secrets** ở cuối trang -> click **Add secret**.
     - Thêm 3 biến kết nối đến máy chủ Production: `EC2_HOST` (IP máy Prod), `EC2_USERNAME` (ví dụ: ubuntu/backend), `EC2_SSH_KEY` (Nội dung file private key `~/.ssh/kaneo_deploy`).
   - **Repository Secrets (Dành cho Dev)**:
     - Truy cập **Settings -> Secrets and variables -> Actions -> Repository secrets**.
     - Click **New repository secret**.
     - Thêm 3 biến kết nối đến máy chủ Dev: `DEV_EC2_HOST`, `DEV_EC2_USERNAME`, `DEV_EC2_SSH_KEY`.

---

### Bước 3.4: Viết tệp cấu hình GitHub Actions Workflow (`docker-auto.yml`)
Hãy cập nhật tệp tin [.github/workflows/docker-auto.yml](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/.github/workflows/docker-auto.yml) trong mã nguồn dự án của bạn để hoàn tất tự động hóa:

```yaml
name: Auto build & push kaneo image

on:
  push:
    branches:
      - dev-demo
      - prd-demo
    paths:
      - "apps/api/**"
      - "apps/web/**"
      - "packages/**"
      - "i18n/**"
      - "Dockerfile.kaneo"
      - "deploy/**"
      - "pnpm-lock.yaml"
      - "package.json"
      - ".github/workflows/docker-auto.yml"
  workflow_dispatch:

concurrency:
  group: docker-auto-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read
  packages: write

env:
  REGISTRY: ghcr.io
  IMAGE: ghcr.io/${{ github.repository_owner }}/kaneo

jobs:
  build-and-push:
    runs-on: ubuntu-24.04
    steps:
      - name: Checkout Code
        uses: actions/checkout@v4

      - name: Set up QEMU
        uses: docker/setup-qemu-action@v4

      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v4

      - name: Log in to GHCR
        uses: docker/login-action@v4
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Extract metadata
        id: meta
        uses: docker/metadata-action@v6
        with:
          images: ${{ env.IMAGE }}
          tags: |
            type=raw,value=${{ github.ref_name }}

      - name: Build and push Docker image
        uses: docker/build-push-action@v7
        with:
          context: .
          file: ./Dockerfile.kaneo
          platforms: linux/amd64
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  # ── TRIỂN KHAI CHO MÔI TRƯỜNG DEV (TỰ ĐỘNG) ──
  deploy-dev:
    needs: build-and-push
    if: github.ref_name == 'dev-demo'
    runs-on: ubuntu-latest
    steps:
      - name: SSH to Dev EC2 & Deploy
        uses: appleboy/ssh-action@v1.0.3
        with:
          host: ${{ secrets.DEV_EC2_HOST }}
          username: ${{ secrets.DEV_EC2_USERNAME }}
          key: ${{ secrets.DEV_EC2_SSH_KEY }}
          port: 22
          script: |
            cd /opt/kaneo-dev
            docker compose pull
            docker compose up -d
            docker image prune -f

  # ── TRIỂN KHAI CHO MÔI TRƯỜNG PRODUCTION (ĐỢI DUYỆT - APPROVE) ──
  deploy-prd:
    needs: build-and-push
    if: github.ref_name == 'prd-demo'
    runs-on: ubuntu-latest
    environment: production  # Kích hoạt Required Reviewers bảo vệ môi trường prd
    steps:
      - name: SSH to Production EC2 & Deploy
        uses: appleboy/ssh-action@v1.0.3
        with:
          host: ${{ secrets.EC2_HOST }}
          username: ${{ secrets.EC2_USERNAME }}
          key: ${{ secrets.EC2_SSH_KEY }}
          port: 22
          script: |
            cd /opt/kaneo-prd
            docker compose pull
            docker compose up -d
            docker image prune -f
```

---

## 4. Giải Thích Rõ Ràng & Chi Tiết Về Khái Niệm CI/CD

**CI/CD** là viết tắt của **Continuous Integration** (Tích hợp liên tục) và **Continuous Delivery / Continuous Deployment** (Chuyển giao / Triển khai liên tục). Đây là một tập hợp các triết lý, công cụ và quy trình tự động hóa giúp các lập trình viên chuyển giao sản phẩm phần mềm từ lúc viết code đến tay người dùng một cách nhanh chóng, an toàn và không bị lỗi.

Hãy hình dung CI/CD giống như một **"Băng chuyền sản xuất ô tô tự động"** trong nhà máy:
- **Lập trình viên** chế tạo các linh kiện riêng lẻ (vô lăng, bánh xe, cửa xe).
- **CI (Băng chuyền lắp ráp & kiểm định)**: Tự động gom các linh kiện lại, lắp ráp vào khung xe, chạy máy thử nghiệm phanh, kiểm tra độ an toàn của túi khí tự động bằng rô bốt.
- **CD (Vận chuyển & Bàn giao)**: Tự động đưa chiếc xe đã kiểm định xong lên xe tải chuyển thẳng tới showroom (hoặc bàn giao tận tay khách hàng).

---

### 4.1. CI — Continuous Integration (Tích hợp liên tục)

Khi một dự án có nhiều lập trình viên cùng làm việc, mỗi người viết một tính năng riêng. Nếu cuối tuần mới gộp (merge) code lại với nhau, chắc chắn sẽ xảy ra xung đột code (conflict) hoặc code của người này làm hỏng tính năng của người kia.

**CI ra đời để giải quyết vấn đề này.** Quy trình hoạt động của CI:
1. **Trigger (Kích hoạt)**: Ngay khi bạn push code mới lên GitHub, hệ thống CI sẽ tự động kích hoạt.
2. **Environment Setup (Dựng môi trường ảo)**: CI khởi tạo một máy ảo tạm thời chạy hệ điều hành (ví dụ Ubuntu) và tải toàn bộ code mới về.
3. **Linting (Kiểm tra quy chuẩn code)**: Chạy công cụ kiểm tra cú pháp (ví dụ `biome check`) để phát hiện các lỗi viết code ẩu, không đúng quy chuẩn định dạng.
4. **Automated Testing (Chạy thử nghiệm tự động)**: Chạy toàn bộ các bài test (Unit Test, Integration Test) để chứng minh code mới của bạn **không làm hỏng** bất kỳ tính năng cũ nào của dự án.
5. **Compilation / Build (Biên dịch thử)**: Chạy thử lệnh build (ví dụ `pnpm build`) xem code có bị lỗi cú pháp TypeScript hay cấu trúc file không.

> **Kết quả của CI**: Nếu tất cả các bước trên đều xanh (Thành công), code mới được coi là an toàn và sẵn sàng để tích hợp vào nhánh chính (`main`). Nếu có bất kỳ bước nào đỏ (Lỗi), CI sẽ thông báo ngay lập tức để lập trình viên sửa đổi.

---

### 4.2. CD — Continuous Delivery & Continuous Deployment (Chuyển giao & Triển khai liên tục)

Sau khi code đã an toàn vượt qua vòng kiểm tra CI, chúng ta cần đưa nó lên máy chủ chạy thực tế (AWS EC2).

Có hai khái niệm CD phụ thuộc vào mức độ tự động hóa:

#### A. Continuous Delivery (Chuyển giao liên tục):
- **Hành động**: Tự động đóng gói code thành sản phẩm chạy được (trong Docker gọi là **Docker Image**) và đẩy lên kho chứa (GHCR Registry).
- **Mức độ tự động**: **90%**. Việc đẩy code lên môi trường Production thực tế sẽ **chờ một quyết định thủ công** (ví dụ: Quản lý dự án bấm nút duyệt "Approve" trên giao diện GitHub).

#### B. Continuous Deployment (Triển khai liên tục):
- **Hành động**: Tự động kết nối SSH đến server EC2, kéo Docker Image mới về và khởi chạy container thay thế container cũ mà không cần bất kỳ sự can thiệp nào của con người.
- **Mức độ tự động**: **100%**. Lập trình viên chỉ cần viết code và bấm push. Mọi việc từ kiểm tra, build, đóng gói, đẩy lên kho, đến cập nhật ứng dụng ngoài đời thực trên EC2 đều do hệ thống tự động hoàn thành trong vòng vài phút.

---

### 4.3. Tại sao mọi dự án phần mềm hiện đại bắt buộc phải dùng CI/CD?

1. **Phát hiện lỗi cực kỳ sớm**: Lỗi được phát hiện ngay lập tức sau khi dev push code (chỉ mất 1 - 2 phút để CI chạy kiểm tra), thay vì đợi đến khi khách hàng sử dụng mới phát hiện ra lỗi.
2. **Giải phóng sức lao động**: Lập trình viên không còn phải mất hàng giờ ngồi SSH vào server, gõ từng lệnh kéo code, build code thủ công nữa. Tất cả đã có hệ thống tự động lo.
3. **Độ tin cậy tuyệt đối**: Quy trình tự động hóa loại bỏ hoàn toàn yếu tố "lỗi do con người" (như gõ sai câu lệnh trên server, quên chưa chạy test trước khi deploy).
4. **Đưa tính năng mới ra thị trường siêu nhanh**: Khách hàng nhận được bản cập nhật phần mềm mới chỉ vài phút sau khi tính năng đó được lập trình viên viết xong và kiểm duyệt.

---

## 10. Phân Tích Cấu Trúc Dùng Chung Database (Kaneo & Slack Integration)

Trong thiết kế hiện tại của dự án:
- **Kaneo** (Core backend) kết nối tới PostgreSQL sử dụng database `kaneo` (dùng schema mặc định `public`).
- **Slack-integration** (Bot Slack) cũng kết nối trực tiếp đến cùng database `kaneo` và tự khởi tạo một schema riêng có tên là `"slack-integration"` chứa bảng `user_mapping` (Được cấu hình trong file [db.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/slack-integration/src/config/db.ts)).

---

### 10.1. Đánh giá ảnh hưởng của việc dùng chung Database

#### A. Ưu điểm (Tích cực):
- **Tối ưu chi phí hạ tầng**: Bạn không cần phải khởi chạy hoặc thuê thêm một dịch vụ Database riêng cho Slack Bot. Chỉ cần duy nhất 1 container `postgres` chạy trên EC2 là đủ phục vụ cả 2 ứng dụng.
- **Dễ quản lý và Sao lưu (Backup)**: Việc backup định kỳ (dùng pg_dump) trở nên cực kỳ đơn giản vì bạn chỉ cần backup 1 database duy nhất chứa toàn bộ dữ liệu của cả Kaneo và cấu hình Slack.

#### B. Nhược điểm & Rủi ro (Tiêu cực):
- **Rủi ro bảo mật (Security Boundary)**: Do kết nối chung tài khoản quản trị DB, nếu bot Slack bị khai thác lỗ hổng bảo mật, kẻ tấn công có quyền đọc/ghi toàn bộ cơ sở dữ liệu chính của Kaneo (thông tin dự án, task, user).
- **Tranh chấp tài nguyên (Resource Contention)**: Nếu bot Slack phải xử lý quá nhiều event từ Slack (hoặc bị spam request), nó sẽ chiếm dụng phần lớn connection pool của Postgres, có thể làm chậm hoặc treo ứng dụng Kaneo chính.
- **Liên kết chặt chẽ (Tight Coupling)**: Khó khăn khi bạn muốn di chuyển hoặc scale riêng lẻ bot Slack sang một máy chủ khác trong tương lai.

> **Kết luận**: Với quy mô thử nghiệm (demo) hoặc dự án vừa và nhỏ, việc dùng chung Database **hoàn toàn chấp nhận được** và mang lại hiệu quả cao về mặt chi phí. Tuy nhiên, khi hệ thống phát triển lớn hơn (Production quy mô lớn), khuyến nghị nên tách bot Slack ra một cơ sở dữ liệu vật lý riêng biệt hoặc tạo tài khoản user PostgreSQL riêng phân quyền giới hạn chỉ được thao tác trên schema `"slack-integration"`.

---

### 10.2. Điều chỉnh quy trình Deploy

Để việc deploy diễn ra trơn tru trên EC2 khi chạy song song 2 ứng dụng:
1. **Trong file `compose.yml` trên EC2**: Phải bổ sung service `slack-integration` tương ứng (Đã cập nhật chi tiết cấu hình tại **Mục 3.2.4** của tài liệu này).
2. **Cấu hình mạng nội bộ**: Cả container `kaneo` và `slack-integration` đều dùng chung biến môi trường kết nối nội bộ `DATABASE_URL=postgresql://kaneo:password@postgres:5432/kaneo`. Docker Compose sẽ tự động phân giải tên miền `postgres` sang địa chỉ IP nội bộ của container cơ sở dữ liệu.
3. **Cập nhật CI/CD**: Khi deploy, lệnh `docker compose up -d` sẽ đồng thời restart cả Kaneo và bot Slack để đảm bảo cả hai chạy phiên bản mới nhất.
