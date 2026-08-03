# Build image ở local và push lên GHCR

Tài liệu này hướng dẫn build Docker image trên máy local, push trực tiếp lên GitHub Container Registry (GHCR), sau đó deploy thủ công cho hai môi trường `dev` và `prd`.

Giải pháp này dùng khi GitHub Actions không thể khởi chạy do hết hạn mức, lỗi thanh toán hoặc spending limit. Việc build local không sử dụng GitHub Actions minutes.

## Image và tag đang sử dụng

| Thành phần | Dev | Production |
| --- | --- | --- |
| Kaneo | `ghcr.io/rulethesea/kaneo:dev` | `ghcr.io/rulethesea/kaneo:prd` |
| Slack integration | `ghcr.io/rulethesea/slack-integration:dev` | `ghcr.io/rulethesea/slack-integration:prd` |

Các workflow hiện tại build image cho platform `linux/amd64`. Vì vậy, khi build từ Mac Apple Silicon hoặc máy ARM, luôn phải truyền:

```bash
--platform linux/amd64
```

## Yêu cầu

- Docker Desktop hoặc Docker Engine đang chạy.
- Docker Buildx đã được cài đặt.
- Tài khoản GitHub có quyền ghi package trong organization `rulethesea`.
- Personal Access Token (classic) có scope `write:packages`.
- Nếu organization yêu cầu SSO, token phải được authorize cho organization.

Kiểm tra Docker và Buildx:

```bash
docker version
docker buildx version
```

## 1. Đăng nhập GHCR

Tạo Personal Access Token **classic** tại:

<https://github.com/settings/tokens/new?scopes=write:packages>

Sau đó đăng nhập:

```bash
docker login ghcr.io -u <github-username>
```

Khi Docker yêu cầu password, dán Personal Access Token vào. Không sử dụng password GitHub hoặc `GITHUB_TOKEN` của GitHub Actions.

Nếu đăng nhập thành công, Docker sẽ hiển thị:

```text
Login Succeeded
```

Tài liệu chính thức:

- <https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry>

## 2. Build và push môi trường Dev

### 2.1. Chuẩn bị source code

Chuyển sang nhánh `dev` và lấy code mới nhất:

```bash
git switch dev
git pull --ff-only origin dev
git status --short
```

Kiểm tra kết quả của `git status --short`. Docker build sử dụng nội dung hiện có trong working tree, bao gồm cả thay đổi chưa commit nếu những file đó nằm trong build context.

Lấy short SHA của commit:

```bash
SHA=$(git rev-parse --short HEAD)
echo "$SHA"
```

### 2.2. Build và push Kaneo

```bash
docker buildx build \
  --platform linux/amd64 \
  --file Dockerfile.kaneo \
  --label org.opencontainers.image.source=https://github.com/rulethesea/kaneo \
  --tag ghcr.io/rulethesea/kaneo:dev \
  --tag ghcr.io/rulethesea/kaneo:dev-${SHA} \
  --push \
  .
```

Lệnh trên tạo hai tag:

- `ghcr.io/rulethesea/kaneo:dev`: tag cố định mà môi trường Dev sử dụng.
- `ghcr.io/rulethesea/kaneo:dev-<SHA>`: tag bất biến để truy vết hoặc rollback.

### 2.3. Build và push Slack integration

Chỉ cần chạy bước này khi Slack integration có thay đổi hoặc cần phát hành lại:

```bash
docker buildx build \
  --platform linux/amd64 \
  --file apps/slack-integration/Dockerfile \
  --label org.opencontainers.image.source=https://github.com/rulethesea/kaneo \
  --tag ghcr.io/rulethesea/slack-integration:dev \
  --tag ghcr.io/rulethesea/slack-integration:dev-${SHA} \
  --push \
  .
```

## 3. Build và push môi trường Production

Workflow production hiện tại tăng patch version trong `package.json` trước khi build. Thực hiện các bước dưới đây để giữ nguyên hành vi đó.

### 3.1. Chuẩn bị source code

```bash
git switch prd
git pull --ff-only origin prd
git status --short
```

Lưu SHA của source trước khi tăng version:

```bash
SOURCE_SHA=$(git rev-parse --short HEAD)
echo "$SOURCE_SHA"
```

Tăng patch version:

```bash
npm version patch --no-git-tag-version --ignore-scripts
VERSION=$(node -p "require('./package.json').version")
echo "$VERSION"
```

Ví dụ: version hiện tại là `2.7.7` thì version mới sẽ là `2.7.8`.

Không commit version ở thời điểm này. Nên build và push image thành công trước, sau đó mới commit version.

### 3.2. Build và push Kaneo

```bash
docker buildx build \
  --platform linux/amd64 \
  --file Dockerfile.kaneo \
  --label org.opencontainers.image.source=https://github.com/rulethesea/kaneo \
  --tag ghcr.io/rulethesea/kaneo:prd \
  --tag ghcr.io/rulethesea/kaneo:prd-${SOURCE_SHA} \
  --tag ghcr.io/rulethesea/kaneo:${VERSION} \
  --push \
  .
```

Lệnh trên tạo ba tag:

- `ghcr.io/rulethesea/kaneo:prd`: tag cố định mà môi trường Production sử dụng.
- `ghcr.io/rulethesea/kaneo:prd-<SHA>`: tag bất biến để truy vết hoặc rollback.
- `ghcr.io/rulethesea/kaneo:<VERSION>`: tag release, ví dụ `2.7.8`.

### 3.3. Commit version sau khi build thành công

```bash
git add package.json
git commit -m "chore(release): bump version to ${VERSION} [skip ci]"
git push origin HEAD:prd
```

`[skip ci]` ngăn commit version kích hoạt thêm một lần build không cần thiết.

### 3.4. Build và push Slack integration

Chỉ cần chạy bước này khi Slack integration có thay đổi hoặc cần phát hành lại:

```bash
docker buildx build \
  --platform linux/amd64 \
  --file apps/slack-integration/Dockerfile \
  --label org.opencontainers.image.source=https://github.com/rulethesea/kaneo \
  --tag ghcr.io/rulethesea/slack-integration:prd \
  --tag ghcr.io/rulethesea/slack-integration:prd-${SOURCE_SHA} \
  --push \
  .
```

## 4. Kiểm tra image trên GHCR

Kiểm tra manifest và platform của image:

```bash
docker buildx imagetools inspect ghcr.io/rulethesea/kaneo:dev
docker buildx imagetools inspect ghcr.io/rulethesea/kaneo:prd
```

Nếu có build Slack integration:

```bash
docker buildx imagetools inspect ghcr.io/rulethesea/slack-integration:dev
docker buildx imagetools inspect ghcr.io/rulethesea/slack-integration:prd
```

Kết quả cần có platform:

```text
linux/amd64
```

Có thể kiểm tra package trực tiếp trên GitHub:

<https://github.com/orgs/rulethesea/packages>

## 5. Deploy thủ công

Khi GitHub Actions bị chặn, các job deploy qua SSH nằm sau job build cũng không chạy. Sau khi push image lên GHCR, cần đăng nhập EC2 và deploy thủ công.

Đối với Production, backup database là bước bắt buộc và phải hoàn tất trước khi chạy `docker compose pull` hoặc `docker compose up`.

### 5.1. Deploy Dev

Đăng nhập server Dev, sau đó:

```bash
cd /opt/kaneo-dev

docker compose config | grep 'image:'
docker compose pull
docker compose up -d --remove-orphans
docker compose ps
```

Kiểm tra health endpoint:

```bash
curl -f http://127.0.0.1:5273/api/health
```

Nếu deploy Slack integration trên Dev:

```bash
cd /opt/slack-integration-dev

docker compose config | grep 'image:'
docker compose pull
docker compose up -d --remove-orphans
docker compose ps

curl -f http://127.0.0.1:3001/health
```

### 5.2. Deploy Production

#### 5.2.1. Backup database trước khi deploy

Đăng nhập server Production, chuyển tới thư mục Kaneo và tạo bản backup:

```bash
cd /opt/kaneo

set -euo pipefail
umask 077
BACKUP_DIR=/opt/kaneo/backups
BACKUP_TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP_FILE="${BACKUP_DIR}/kaneo-before-deploy-${BACKUP_TIMESTAMP}.dump"

mkdir -p "$BACKUP_DIR"

docker compose ps postgres
docker compose exec -T postgres \
  sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'

docker compose exec -T postgres \
  sh -c 'pg_dump --format=custom --compress=9 --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > "$BACKUP_FILE"
```

Lệnh trên backup toàn bộ database `kaneo`, bao gồm schema mặc định của Kaneo và các schema dùng chung như `"slack-integration"`.

Không tiếp tục deploy nếu bước kiểm tra dưới đây thất bại:

```bash
test -s "$BACKUP_FILE"

docker compose exec -T postgres \
  pg_restore --list < "$BACKUP_FILE" > /dev/null

sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"

ls -lh "$BACKUP_FILE" "${BACKUP_FILE}.sha256"
echo "Backup sẵn sàng: $BACKUP_FILE"
```

Điều kiện backup hợp lệ:

- `pg_dump` kết thúc với exit code `0`.
- File backup tồn tại và có kích thước lớn hơn `0`.
- `pg_restore --list` đọc được archive mà không báo lỗi.
- File checksum `.sha256` đã được tạo.

Giữ lại đường dẫn `BACKUP_FILE` trong deployment log hoặc release note. Không xóa bản backup cho tới khi release đã được xác nhận ổn định. Theo chính sách vận hành Production, nên sao chép cả file `.dump` và `.sha256` sang nơi lưu trữ nằm ngoài EC2.

#### 5.2.2. Pull image và deploy

Chỉ tiếp tục sau khi bước backup thành công:

```bash
cd /opt/kaneo

docker compose config | grep 'image:'
docker compose pull
docker compose up -d --remove-orphans
docker compose ps
```

Kiểm tra health endpoint:

```bash
curl -f http://127.0.0.1:5173/api/health
```

Nếu deploy Slack integration trên Production:

```bash
cd /opt/slack-integration-prd

docker compose config | grep 'image:'
docker compose pull
docker compose up -d --remove-orphans
docker compose ps

curl -f http://127.0.0.1:3002/health
```

## 6. Kiểm tra tag trong Docker Compose

Trên từng server, chạy:

```bash
docker compose config | grep 'image:'
```

Kaneo Dev phải sử dụng:

```yaml
image: ghcr.io/rulethesea/kaneo:dev
```

Kaneo Production phải sử dụng:

```yaml
image: ghcr.io/rulethesea/kaneo:prd
```

Slack integration Dev phải sử dụng:

```yaml
image: ghcr.io/rulethesea/slack-integration:dev
```

Slack integration Production phải sử dụng:

```yaml
image: ghcr.io/rulethesea/slack-integration:prd
```

Không sử dụng `latest` cho hai môi trường này vì sẽ không tách biệt được bản Dev và Production.

Lưu ý: file `compose.yml` ở root repository hiện dùng `ghcr.io/usekaneo/kaneo:latest`. Không sao chép nguyên file này lên server Dev hoặc Production nếu chưa đổi image và tag.

## 7. Rollback

Mỗi lần build đều tạo một tag gắn với commit SHA. Có thể rollback bằng cách đổi image trong file Compose sang tag cần khôi phục.

### 7.1. Rollback image

Ví dụ Dev:

```yaml
image: ghcr.io/rulethesea/kaneo:dev-231d2e72
```

Ví dụ Production:

```yaml
image: ghcr.io/rulethesea/kaneo:prd-ed71dd6b
```

Sau đó chạy:

```bash
docker compose pull
docker compose up -d --remove-orphans
docker compose ps
```

Sau khi xác nhận hệ thống ổn định, có thể giữ tag SHA để đảm bảo deployment không thay đổi ngoài ý muốn.

### 7.2. Restore database Production

Chỉ restore database khi release đã chạy migration hoặc ghi dữ liệu không tương thích với image cũ. Đây là thao tác phá hủy dữ liệu hiện tại, vì vậy phải xác nhận đúng file backup và dừng tất cả service có thể ghi vào database trước khi thực hiện.

Trước tiên, đổi image Kaneo về tag SHA cũ trong Docker Compose nhưng chưa chạy `docker compose up`. Sau đó dừng các service ghi database, bao gồm API, Jira worker và Slack integration nếu chúng được triển khai riêng.

Kiểm tra checksum của backup:

```bash
cd /opt/kaneo

# Thay tên bên dưới bằng file đã ghi nhận ở bước deploy.
BACKUP_FILE=/opt/kaneo/backups/kaneo-before-deploy-20260730T093000Z.dump
sha256sum --check "${BACKUP_FILE}.sha256"
```

Sau khi checksum hợp lệ, restore database:

```bash
# Nếu Slack integration chạy bằng Compose riêng:
cd /opt/slack-integration-prd
docker compose stop

cd /opt/kaneo
docker compose stop api

docker compose exec -T postgres \
  sh -c 'pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < "$BACKUP_FILE"
```

Khởi động lại phiên bản image cũ và kiểm tra hệ thống:

```bash
docker compose pull
docker compose up -d --remove-orphans
docker compose ps

curl -f http://127.0.0.1:5173/api/health
```

Nếu Jira worker hoặc Slack integration chạy bằng Docker Compose riêng, chỉ khởi động lại chúng sau khi Kaneo API và database đã healthy.

## 8. Xử lý lỗi thường gặp

### `denied: permission_denied: write_package`

Kiểm tra:

- Token là Personal Access Token **classic**.
- Token có scope `write:packages`.
- Token đã được authorize SSO cho organization nếu cần.
- Tài khoản tạo token có quyền ghi package hoặc repository của organization.
- Package settings đã cấp quyền ghi cho tài khoản.

Đăng nhập lại:

```bash
docker logout ghcr.io
docker login ghcr.io -u <github-username>
```

### Image chạy sai kiến trúc

Nếu gặp lỗi tương tự:

```text
exec format error
```

Build lại và đảm bảo có:

```bash
--platform linux/amd64
```

### Server vẫn chạy image cũ

Kiểm tra image và container:

```bash
docker compose config | grep 'image:'
docker compose images
docker compose ps
```

Sau đó pull và recreate:

```bash
docker compose pull
docker compose up -d --force-recreate --remove-orphans
```

### Buildx chưa có builder

Tạo builder:

```bash
docker buildx create \
  --name kaneo-local \
  --driver docker-container \
  --use

docker buildx inspect --bootstrap
```

Sau đó chạy lại lệnh build.

## Tài liệu tham khảo

- GitHub Container Registry: <https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry>
- GitHub Packages billing: <https://docs.github.com/en/billing/concepts/product-billing/github-packages>
- Docker Buildx: <https://docs.docker.com/reference/cli/docker/buildx/build/>
