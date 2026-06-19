# Tài Liệu Đặc Tả Phương Án: Hiển Thị Bản Xem Trước & Tự Động Gom Thẻ Block Kit Trên Slack (Jira-style)

Tài liệu này đặc tả phương án xử lý trung tâm và hợp lý nhất để nhận diện các đường dẫn URL thuộc Kaneo Task trên Slack và tự động hiển thị thẻ bản xem trước giàu thông tin (Jira-style) cho cả hai trường hợp:
1. Người dùng dán link trực tiếp vào cuộc trò chuyện (Link Unfurling).
2. Bot gửi tin nhắn thông báo (DM Notifications) có đính kèm đường dẫn task.

---

## 1. Nguyên Tắc Thiết Kế Trọng Tâm

### 1.1. Điều Kiện Nhận Diện Kaneo Task URL (Generic & Domain-Agnostic)
- Bộ lọc trung tâm của Slack Bot sử dụng biểu thức chính quy (Regular Expression) để tìm và tách mã task (`taskId`) từ tin nhắn:
  ```typescript
  const taskUrlRegex = /https?:\/\/[^\s]+?\/tasks?\/([a-zA-Z0-9_-]+)/i;
  ```
- **Lý do tối ưu**: Cách tiếp cận này giúp nhận diện chính xác bất kỳ URL nào chứa cấu trúc `/tasks/task-id` hoặc `/task/task-id` mà không cần phụ thuộc cứng vào cấu hình domain cụ thể của Kaneo (phù hợp cho cả môi trường phát triển local, test, staging, và production).
- **Điều kiện Xác thực**: Sau khi tách được `taskId`, ứng dụng sẽ gửi request truy vấn lên Kaneo API (`getKaneoTask(taskId)`). Chỉ khi API trả về dữ liệu task hợp lệ từ cơ sở dữ liệu Kaneo, hệ thống mới tiến hành sinh và hiển thị thẻ Block Kit.

### 1.2. Giữ Nguyên Logic Sự Kiện Thông Báo (Zero Webhook Modification)
- **Không thay đổi các Webhook Handlers**: Toàn bộ logic bắn thông báo từ Kaneo API sang Middleware (`webhook.ts`) và các lời gọi hàm `sendSlackDM` trong các case của webhook được **giữ nguyên 100%**.
- **Xử lý tập trung (Centralized Interceptor)**: Logic phân tích tin nhắn, kiểm tra URL, gọi API Kaneo và dựng Block Kit sẽ được đóng gói tập trung hoàn toàn bên trong hàm gửi tin nhắn DM `sendSlackDM` của Middleware (`apps/slack-integration/src/services/slack.ts`).

---

## 2. Luồng Xử Lý & Logic Lập Trình Chi Tiết

### 2.1. Sơ đồ Luồng Hoạt Động (Centralized Workflow)

```mermaid
graph TD
    A[Yêu cầu gửi tin nhắn DM/Unfurl] --> B{Nội dung có chứa Kaneo URL?}
    B -- Không --> C[Gửi tin nhắn dạng Text thuần như cũ]
    B -- Có --> D[Trích xuất taskId bằng Regex]
    D --> E[Gọi API getKaneoTask taskId]
    E --> F{Task có tồn tại & hợp lệ?}
    F -- Không --> C
    F -- Có --> G[Kiểm tra quyền kết nối Slack của dự án]
    G -- Không / Thất bại --> H[Gửi tin nhắn kèm thông báo cảnh báo bảo mật]
    G -- Hợp lệ --> I[Dựng blocks bằng createTaskPreviewBlocks]
    I --> J[Gửi tin nhắn dạng Block Kit Jira-style]
```

### 2.2. Chi Tiết Thực Hiện Trên Từng File

#### 1. Hàm Tạo Block Kit Dùng Chung (`apps/slack-integration/src/services/slack.ts`)
Viết hàm helper `createTaskPreviewBlocks(taskData: any, headerText?: string)` sinh ra các Block Kit theo đúng thiết kế Jira-style:
- **Header Section**: Chứa text thông báo chính `headerText` (nếu có, ví dụ: `"👤 Bạn vừa được gán vào ticket bởi Nguyễn Văn A:"`).
- **Title Section**: Tiêu đề in đậm `*[Tên dự án] Tên ticket*` kèm subtitle `[Loại task] [Mã ID task] in Kaneo` và một icon văn bản clean bên phải.
- **Fields (Chia cột)**:
  - **Status**: Hiển thị trạng thái trong backticks (ví dụ: `` `ready` `` hoặc `` `in-progress` ``) để Slack hiển thị khung tag xám bo góc.
  - **Priority**: Biểu tượng màu tương ứng (ví dụ: `🔴 Urgent`, `▲ High`, `＝ Medium`, `🟢 Low`, `⚪ No priority`).
  - **Assignee**: Biểu tượng `👤` kèm tên hiển thị người phụ trách (hoặc `Unassigned`).
- **Actions**:
  - Nút màu xanh lá cây đậm (**Open in Kaneo**) kiểu `"style": "primary"` dẫn đến `task_url`.
  - Nút màu trắng (**Summarize**) để thực hiện tóm tắt.
- **Footer**: Context text hiển thị `As of today at [Time]`.

#### 2. Xử Lý Tự Động Trong Hàm Gửi DM (`apps/slack-integration/src/services/slack.ts`)
Cập nhật hàm `sendSlackDM(slackId, text, app, blocks)`:
- Nếu tham số `blocks` truyền vào rỗng, tiến hành kiểm tra:
  ```typescript
  const match = text.match(/https?:\/\/[^\s]+?\/tasks?\/([a-zA-Z0-9_-]+)/i);
  if (match) {
    const taskId = match[1];
    const task = await getKaneoTask(taskId);
    if (task) {
      const integration = await getSlackIntegrationByProject(task.projectId);
      if (integration && integration.isActive) {
        // Tạo blocks Jira-style kết hợp lời nhắn thông báo gốc
        const richBlocks = createTaskPreviewBlocks(task, text);
        // Gửi tin nhắn Block Kit
        const response = await app.client.chat.postMessage({
          channel: slackId,
          text: text, // Fallback text cho thông báo thiết bị di động
          blocks: richBlocks
        });
        return response.ok;
      }
    }
  }
  ```
- Nếu không có URL hoặc lấy dữ liệu task thất bại, hệ thống tự động fall back về gửi `text` thuần túy như cũ qua `chat.postMessage`.

#### 3. Xử Lý Sự Kiện Link Unfurling (`apps/slack-integration/src/slack/events.ts`)
- Khi người dùng gửi link Kaneo Task lên channel, Slack gửi sự kiện `link_shared` tới Middleware.
- Trích xuất `taskId` và gọi `getKaneoTask(taskId)`.
- Nếu hợp lệ và dự án đã bật tích hợp, gọi `createTaskPreviewBlocks(task, undefined)` để tạo Block Kit.
- Gọi `client.chat.unfurl` để trả lại kết quả xem trước trên khung chat Slack.

---

## 3. Kế Hoạch Triển Khai & Kiểm thử

1. **Bước 1**: Viết hàm `createTaskPreviewBlocks` trong `slack.ts`.
2. **Bước 2**: Tích hợp logic interceptor tự động kiểm tra Kaneo URL trong `sendSlackDM`.
3. **Bước 3**: Cập nhật handler `link_shared` trong `events.ts` để sử dụng hàm dựng block mới.
4. **Bước 4**: Kiểm thử:
   - Gửi một tin nhắn text bất kỳ có chứa link task của Kaneo thông qua Slack. Kiểm tra xem bot có tự động chuyển đổi tin nhắn đó thành Block Kit Jira-style có nút màu xanh lá hay không.
   - Thử nghiệm dán link Kaneo Task lên channel để kiểm tra Unfurling hoạt động đúng.
