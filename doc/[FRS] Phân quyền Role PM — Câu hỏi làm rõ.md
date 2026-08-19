# Câu hỏi làm rõ FRS — Phân quyền Role PM

> Sinh ra từ: [FRS] Phân quyền Role PM.md + phan-quyen.html
> Sinh ngày: 2026-07-21
> Ngày chốt: 2026-07-21
> Trạng thái: Đã chốt — sẵn sàng cập nhật FRS và triển khai

---

## A. Câu hỏi chặn (phải trả lời trước khi code)

### 1. Ai là PM khi tạo project?

BR-02 và UC-01 ghi người tạo project mặc định là **Member**, nhưng AC-02/UC-02/UC-03 lại yêu cầu phải có **PM** thì mới quản lý được (vào Settings, add/remove member). Bản mock `phan-quyen.html` thì hiển thị người tạo là "PM".

→ **Chốt**: người tạo project mặc định là **PM** hay **Member**? Nếu là Member thì ai gán PM và bằng cách nào?

**Quyết định:** Người tạo project mặc định là **PM**.

- Hệ thống phải tạo bản ghi thành viên project với role `PM` trong cùng transaction tạo project.
- Project mới phải có ít nhất một PM ngay từ thời điểm được tạo.
- Nội dung tại BR-02 và UC-01 ghi người tạo có role mặc định là Member cần được sửa thành PM.
- Người được thêm vào project sau đó qua chức năng Add Member vẫn có role mặc định là Member.

**Lý do:** Nếu người tạo chỉ là Member thì project mới không có người đủ quyền vào Settings hoặc quản lý thành viên. Quyết định này cũng thống nhất với mock `phan-quyen.html`.

### 2. Có cho phép đổi role PM ↔ Member không?

FRS không có use case nào mô tả việc thăng cấp Member lên PM hoặc hạ PM xuống Member.

→ Có cần tính năng này không? Nếu có:
- Ai được quyền thao tác (chỉ PM hiện tại? owner/admin workspace?)
- Một project có được có nhiều PM cùng lúc không?

**Quyết định:** Có hỗ trợ đổi role `Member ↔ PM` và một project được phép có **nhiều PM**.

- PM hiện tại và Workspace Owner/Admin được quyền thay đổi project role.
- PM được promote Member thành PM.
- Chỉ được hạ role, xóa hoặc cho một PM rời project nếu sau thao tác vẫn còn ít nhất một PM khác.
- PM cuối cùng không được tự hạ role, tự rời project hoặc bị xóa.
- Mọi thay đổi role phải được ghi audit log, gồm người thao tác, người bị thay đổi, role cũ, role mới và thời điểm thay đổi.

**Lý do:** Nhiều PM giúp project không phụ thuộc vào một cá nhân khi người phụ trách nghỉ phép, chuyển team hoặc rời công ty, đồng thời cho phép chuyển giao trách nhiệm an toàn.

### 3. AC-01 áp dụng cho project đang tồn tại như thế nào (backfill)?

Hiện mọi thành viên workspace đều thấy mọi project. Khi bật quy tắc "chỉ thành viên project mới vào được", toàn bộ project cũ chưa có bản ghi thành viên → mọi người sẽ bị khóa.

→ Xử lý dữ liệu cũ ra sao? Ví dụ:
- Tự động thêm tất cả thành viên workspace hiện tại vào các project họ đang truy cập?
- Hay chỉ thêm người tạo?

**Quyết định:** Backfill theo hướng **không làm mất quyền truy cập hiện tại**.

- Thêm toàn bộ thành viên hiện tại của workspace vào các project cũ thuộc workspace đó với role Member.
- Nếu xác định được người tạo project từ `created_by`, audit log hoặc dữ liệu lịch sử đáng tin cậy, gán người đó role PM.
- Nếu không xác định được người tạo, gán Workspace Owner làm PM.
- Với project tạo sau migration, chỉ người tạo được thêm tự động và có role PM; các thành viên khác phải được PM hoặc Workspace Owner/Admin thêm rõ ràng.
- Migration phải có tính lặp an toàn, không tạo membership trùng và không ghi đè role PM đã tồn tại.

**Lý do:** Trước khi áp dụng phân quyền, mọi thành viên workspace vốn đã truy cập được mọi project. Chỉ backfill creator sẽ làm nhiều người dùng mất quyền đột ngột sau khi phát hành.

---

## B. Câu hỏi về phạm vi (ảnh hưởng lớn tới khối lượng công việc)

### 4. AC-01 áp dụng tới mức nào?

"Không có quyền truy cập project" nghĩa là:
- Chỉ chặn *mở trang chi tiết project*?
- Hay chặn toàn bộ dữ liệu bên trong (task, epic, sprint, gantt, comment, file...)?

Điều này quyết định phải gắn kiểm tra quyền vào bao nhiêu endpoint/API.

**Quyết định:** `PROJECT_VIEW` bảo vệ **toàn bộ phạm vi dữ liệu của project**, không chỉ trang chi tiết.

- Kiểm tra quyền ở server đối với project và mọi resource con: task, epic, sprint, gantt, comment, attachment/file, integration, export, API/MCP và WebSocket.
- Frontend chỉ là lớp UX: project private mà người dùng không có quyền không được xuất hiện trong danh sách, tìm kiếm hoặc autocomplete.
- Truy cập bằng deep link khi không có quyền phải nhận kết quả 403 và giao diện Access denied có đường quay lại danh sách Projects. Không được chỉ ẩn nút hoặc chỉ chặn điều hướng ở frontend.
- Các public read-only endpoint được mô tả ở câu 5 là ngoại lệ có chủ đích.

**Lý do:** Chỉ chặn trang project vẫn cho phép người dùng gọi trực tiếp API của task hoặc resource con, gây lỗ hổng bảo mật và hành vi không nhất quán.

### 5. Tương tác với cờ `isPublic` của project.

Bảng `project` đã có sẵn cờ `isPublic`. Khi bật quyền theo project-member:

- Project public → mọi thành viên workspace đều vào được bất kể có trong danh sách member không?
- Hay bỏ qua cờ này và luôn kiểm tra project-member?

**Quyết định:** Giữ `isPublic` như một cơ chế chia sẻ **read-only qua public URL**, tách biệt với project membership.

- Bất kỳ ai có public URL đều có thể xem projection công khai của project khi `isPublic = true`.
- Người xem public không trở thành project member và không được truy cập giao diện project nội bộ, Members, Settings hoặc API chỉnh sửa.
- Truy cập project qua dashboard nội bộ vẫn yêu cầu project membership hoặc quyền override của Workspace Owner/Admin, kể cả khi project đang public.
- Project public không tự động xuất hiện trong danh sách project nội bộ của người không phải thành viên.

**Lý do:** Cách này giữ đúng ý nghĩa hiện tại của `isPublic` là chia sẻ cho người có link, đồng thời không biến public access thành quyền cộng tác hoặc quyền quản trị.

### 6. Quyền của owner/admin workspace so với PM project.

Owner/admin của workspace có tự động là PM của mọi project trong workspace không?

→ Hay họ cũng bị chặn nếu không nằm trong danh sách member của project?

**Quyết định:** Workspace Owner/Admin có **quyền quản trị override** trên mọi project trong workspace nhưng không tự động được ghi thành PM hoặc project member.

- Owner/Admin được xem và quản trị project, gán PM và xử lý project bị mồ côi dù không có membership trực tiếp.
- Giao diện Members chỉ hiển thị họ với project role khi họ đã được thêm rõ ràng vào project.
- Quyền override không được tính vào số project mà Owner/Admin đang tham gia.
- Mọi thao tác bằng quyền override phải được audit.
- Workspace Member thông thường vẫn bị chặn nếu không có project membership; họ chỉ có thể xem public projection nếu có public URL.

**Lý do:** Owner/Admin cần cơ chế cứu hộ và quản trị dữ liệu cấp workspace, nhưng tự động biến họ thành PM của mọi project sẽ làm sai dữ liệu tham gia và gây nhiễu trên giao diện.

---

## C. Câu hỏi chi tiết

### 7. Cột "Title" (FRS) vs "Team" (mock) — lấy từ đâu?

FRS mục 5.1 ghi cột **Title** (chức danh), nhưng mock `phan-quyen.html` hiển thị cột **Team**.

→ Dữ liệu này lấy từ đâu — từ `team_member` sẵn có, hay là field mới trên user? Chốt tên cột cuối cùng.

**Quyết định:** Chốt dùng cột **Team**, lấy từ dữ liệu `team`/`team_member` hiện có; bỏ cột Title khỏi phạm vi feature này.

- Bảng thành viên project gồm: `Member`, `Team`, `Project role`, `Actions`.
- Cột Member hiển thị Display Name và email ở dòng phụ.
- Nếu người dùng thuộc nhiều team, hiển thị nhiều badge hoặc badge đầu tiên kèm `+N`.
- Nếu không thuộc team nào, hiển thị `—`.
- Không được dùng project role như `PM` làm giá trị của cột Team.
- Nếu sau này cần chức danh, Title phải là một field độc lập với Team và được đặc tả thành feature riêng.

**Lý do:** Team có nguồn dữ liệu sẵn có và phù hợp mục tiêu điều phối nhân lực; Title hiện chưa có nguồn dữ liệu hoặc quy tắc quản lý rõ ràng.

### 8. Ràng buộc "project luôn có ít nhất 1 người" (BR-02).

- Có được xóa người cuối cùng khỏi project không?
- PM có tự xóa mình được không (EX-03.2 nói nút Remove của PM luôn Disable)?
- Nếu chỉ có 1 PM và không xóa được chính mình → project có bị "kẹt" không xóa member không?

**Quyết định:** Nâng ràng buộc thành: **mỗi project luôn phải có ít nhất một PM**.

- Có thể xóa toàn bộ Member thông thường; project vẫn hợp lệ khi chỉ còn một PM.
- PM được tự rời, bị xóa hoặc bị hạ role nếu project còn ít nhất một PM khác sau thao tác.
- PM cuối cùng bị khóa các thao tác trên; giao diện phải giải thích “Assign another PM before leaving this project” thay vì chỉ hiển thị nút disabled không có lý do.
- Để chuyển giao, PM hiện tại promote một Member thành PM rồi mới tự rời hoặc hạ role.
- Workspace Owner/Admin có thể gán PM mới trong trường hợp cứu hộ.
- Trạng thái `No members yet` không phải trạng thái hợp lệ của một project đã tạo. Khi chưa có người ngoài PM, dùng nội dung `No additional members yet`.

**Lý do:** Ràng buộc theo PM vừa đảm bảo project luôn có người quản trị, vừa không làm project bị kẹt vì đã có luồng chuyển giao role và quyền cứu hộ cấp workspace.

### 9. Hành vi khi xóa user khỏi workspace.

Khi một user bị gỡ khỏi workspace, các bản ghi thành viên project của họ có bị xóa theo (cascade) không?

**Quyết định:** Có. Việc xóa user khỏi workspace phải xóa toàn bộ project membership của user và thu hồi quyền ngay lập tức.

- Thao tác phải được thực hiện transactionally để không tồn tại membership của người không còn thuộc workspace.
- Nếu user là PM cuối cùng của một hoặc nhiều project, flow tương tác phải yêu cầu chọn PM thay thế trước khi hoàn tất; có thể cho phép chọn một người thay thế mặc định cho tất cả project bị ảnh hưởng.
- Với tác vụ xóa tự động không có tương tác người dùng, hệ thống fallback bằng cách gán Workspace Owner làm PM trước khi xóa membership.
- Comment, activity, audit history và thông tin tác giả phải được giữ lại.
- Task đang mở được giao cho user phải được chuyển cho người thay thế hoặc về `Unassigned`; task đã hoàn tất và dữ liệu lịch sử không bị xóa.

**Lý do:** Một người không còn thuộc workspace không được giữ quyền vào project, nhưng việc offboarding cũng không được làm project mất PM hoặc phá hủy lịch sử công việc.

### 10. Ngôn ngữ thông báo.

AC-01 yêu cầu toast tiếng Anh ("You do not have permission to access this project") nhưng UC-03 có pop-up xác nhận tiếng Việt ("Bạn có chắc chắn muốn xóa...").

→ Thống nhất ngôn ngữ cho toàn bộ chuỗi thông báo lỗi/confirmation trong feature này.

**Quyết định:** Tất cả thông báo phải dùng hệ thống i18n và hiển thị theo locale hiện tại của người dùng.

- Không hardcode hoặc trộn tiếng Việt và tiếng Anh trong cùng một luồng.
- Toast, confirmation dialog, validation, tooltip và trang 403 đều lấy nội dung từ translation key.
- Nếu bản phát hành hiện tại mặc định là English, acceptance test kiểm tra bản dịch English; điều này không đồng nghĩa mọi locale đều phải hiển thị English.
- Nội dung tối thiểu cần có translation key gồm: không có quyền truy cập, thêm thành viên thành công/thất bại, xóa thành viên thành công/thất bại, xác nhận xóa, không thể xóa PM cuối cùng và yêu cầu chọn ít nhất một thành viên.

**Lý do:** Cách này thống nhất trải nghiệm với hệ thống đa ngôn ngữ hiện tại và giúp acceptance test không phụ thuộc vào chuỗi hardcode.

---

## D. Ma trận quyền đã chốt

| Hành vi | Workspace Owner/Admin | PM | Member | Không thuộc project |
| :---- | :----: | :----: | :----: | :----: |
| Xem project private và danh sách member | Có, qua quyền override | Có | Có | Không |
| Tạo/cập nhật/comment task | Có | Có | Có | Không |
| Mở Project Settings | Có | Có | Không | Không |
| Thêm, xóa hoặc đổi role thành viên | Có | Có | Không | Không |
| Xóa/hạ quyền PM cuối cùng | Không | Không | Không | Không |
| Xem public URL khi `isPublic = true` | Có, read-only nếu dùng public URL | Có, read-only nếu dùng public URL | Có, read-only nếu dùng public URL | Có, read-only |

> **Quy ước role:** Member là người cộng tác bình thường, được làm việc với task nhưng không được quản trị project. Nếu sản phẩm cần người chỉ xem, phải bổ sung role `Viewer` riêng thay vì biến Member thành read-only.
