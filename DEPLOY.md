# Production Deployment Guide

Hướng dẫn deploy Kaneo lên môi trường production bằng Docker Compose.

## Yêu cầu

- Docker ≥ 24
- Docker Compose plugin (`docker compose` — không phải `docker-compose` cũ)
- Linux (Ubuntu 22.04+ / Debian 12+)

---

## Bước 1 — Chuẩn bị thư mục trên server

```bash
mkdir -p /opt/kaneo/postgres
cd /opt/kaneo
```

Dữ liệu PostgreSQL sẽ được lưu tại `/opt/kaneo/postgres` trực tiếp trên host machine. Dữ liệu tồn tại kể cả khi `docker compose down`.

---

## Bước 2 — Lấy file compose

Copy file `compose.production.yml` từ repo lên server, hoặc tải trực tiếp:

```bash
curl -O https://raw.githubusercontent.com/usekaneo/kaneo/main/compose.production.yml
```

---

## Bước 3 — Tạo file `.env`

Tạo file `.env` tại cùng thư mục với `compose.production.yml`:

```bash
# Web & API URLs — thay bằng domain thật
KANEO_CLIENT_URL=https://kaneo.yourdomain.com
KANEO_API_URL=https://kaneo.yourdomain.com

# Auth secret — tối thiểu 32 ký tự
# Tạo bằng: openssl rand -base64 48
AUTH_SECRET=your_very_long_random_secret_at_least_32_chars

# Database
DATABASE_URL=postgresql://kaneo:your_db_password@postgres:5432/kaneo
POSTGRES_DB=kaneo
POSTGRES_USER=kaneo
POSTGRES_PASSWORD=your_db_password

# CORS — phải khớp với KANEO_CLIENT_URL
CORS_ORIGINS=https://kaneo.yourdomain.com
```

Đặt quyền an toàn:

```bash
chmod 600 .env
```

> Xem đầy đủ các biến môi trường tại [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md).

---

## Bước 4 — Khởi động

```bash
# Pull image mới nhất
docker compose -f compose.production.yml pull

# Chạy nền
docker compose -f compose.production.yml up -d

# Kiểm tra status
docker compose -f compose.production.yml ps

# Xem logs
docker compose -f compose.production.yml logs -f
```

Kiểm tra API đã sẵn sàng:

```bash
curl http://localhost:5173/api/health
```

---

## Vòng đời dữ liệu

| Lệnh | Kết quả với dữ liệu |
|------|---------------------|
| `docker compose down` | Container xóa, **dữ liệu GIỮ nguyên** |
| `docker compose up -d` | Khởi động lại, dùng lại dữ liệu cũ |
| `docker compose down -v` | Không ảnh hưởng (bind mount không bị xóa bởi `-v`) |
| `rm -rf /opt/kaneo/postgres` | **Xóa toàn bộ dữ liệu** — chỉ làm khi cần reset hoàn toàn |

---

## Update lên phiên bản mới

```bash
docker compose -f compose.production.yml pull
docker compose -f compose.production.yml up -d
```

Database migration tự động chạy khi container khởi động.

---

## Backup & Restore

### Backup

```bash
# Tạo thư mục backup
mkdir -p /opt/kaneo/backups

# Dump database (consistent snapshot, postgres đang chạy vẫn được)
docker compose -f compose.production.yml exec postgres \
  pg_dump -U kaneo kaneo \
  | gzip > /opt/kaneo/backups/kaneo_$(date +%Y%m%d_%H%M%S).sql.gz
```

Tự động hóa bằng cron (backup mỗi ngày lúc 2 giờ sáng):

```bash
crontab -e
# Thêm dòng:
0 2 * * * docker compose -f /opt/kaneo/compose.production.yml exec -T postgres pg_dump -U kaneo kaneo | gzip > /opt/kaneo/backups/kaneo_$(date +\%Y\%m\%d).sql.gz
```

### Restore

```bash
# Dừng app, giữ nguyên postgres
docker compose -f compose.production.yml stop kaneo

# Restore từ file backup
gunzip -c /opt/kaneo/backups/kaneo_20240101_120000.sql.gz \
  | docker compose -f compose.production.yml exec -T postgres \
    psql -U kaneo kaneo

# Khởi động lại app
docker compose -f compose.production.yml start kaneo
```

---

## Reverse Proxy với Nginx

File `compose.production.yml` chỉ bind port `127.0.0.1:5173` — không expose ra internet trực tiếp. Cần có Nginx (hoặc Caddy) phía trước để xử lý HTTPS và forward request.

### Cài Nginx

```bash
apt install nginx certbot python3-certbot-nginx -y
```

### Config Nginx

Tạo file `/etc/nginx/sites-available/kaneo`:

```nginx
server {
    listen 80;
    server_name kaneo.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name kaneo.yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/kaneo.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kaneo.yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Cần cho WebSocket (real-time updates)
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_read_timeout 86400;
    }
}
```

```bash
ln -s /etc/nginx/sites-available/kaneo /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
```

### Cấp SSL certificate

```bash
certbot --nginx -d kaneo.yourdomain.com
```

---

## Troubleshooting

### Container không khởi động được

```bash
# Xem logs chi tiết
docker compose -f compose.production.yml logs kaneo
docker compose -f compose.production.yml logs postgres
```

### Postgres không healthy

```bash
# Kiểm tra dữ liệu trên host
ls -la /opt/kaneo/postgres

# Kiểm tra quyền thư mục (postgres container chạy với uid 999)
chown -R 999:999 /opt/kaneo/postgres
```

### Lỗi CORS

Đảm bảo `KANEO_CLIENT_URL`, `KANEO_API_URL`, và `CORS_ORIGINS` trong `.env` khớp chính xác với domain đang dùng (bao gồm cả `https://`).

### Reset hoàn toàn

```bash
docker compose -f compose.production.yml down
rm -rf /opt/kaneo/postgres
mkdir -p /opt/kaneo/postgres
docker compose -f compose.production.yml up -d
```
