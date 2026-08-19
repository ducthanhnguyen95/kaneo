**TÀI LIỆU ĐẶC TẢ TÍNH NĂNG**

**NÂNG CẤP HỆ THỐNG WORKFLOW CHUYÊN BIỆT THEO ISSUE TYPE & CHUẨN HÓA KANBAN BOARD**

# **1\. TỔNG QUAN TÍNH NĂNG (OVERVIEW)**

**Bối cảnh:** Hiện tại, phần mềm quản lý task nội bộ đang phân cấp loại Issue theo mô hình: Epic \> Story \> Task / Bug / CR / Other / Bug UAT \> Sub-task. Tuy nhiên, cấu hình workflow theo từng dự án đang không phân biệt loại Issue, chưa đáp ứng được nhu cầu thực tế.

**Mục tiêu nâng cấp:**  
    \- Cho phép thiết lập trạng thái (Status) và luồng đi (Transition) chuyên biệt cho từng loại Issue Type.  
    \- Quản lý tập trung thông qua **Workflow Scheme** cấp Workspace và cho phép lựa chọn kế thừa hoặc tùy biến ở cấp Project.  
    \- Chuẩn hóa hiển thị Kanban Board theo nhóm danh mục cố định, tối ưu hóa trải nghiệm vận hành luồng chuẩn, giảm thiểu sai sót do kéo thả tự do.

# **2\. TÍNH NĂNG CHI TIẾT**

## **2.1. Quản lý cấp Hệ thống (Workspace Settings)**

**• Vị trí:** Cài đặt (Settings) \>\> tab Workspace \>\> Thêm mục: **Workflow Scheme** (Nằm ngay dưới mục Audit Logs ở thanh Sidebar trái).

**• Giao diện hiển thị (UX Accordion):**  
    \- Hệ thống hiển thị danh sách 8 loại Issue Type theo dạng danh sách xếp chồng (Accordion).  
    \- Mỗi thanh Accordion hiển thị: Tên Issue Type \+ Badge đếm số lượng status hiện có \+ Icon mũi tên đóng/mở. Mặc định khi vào màn hình sẽ mở sẵn vùng cấu hình của Story.

**• Cấu hình bên trong mỗi Issue Type (Chia làm 2 Tabs):**  
    \- **Tab 1: Danh sách Trạng thái (Statuses):**  
        \+ Hiển thị danh sách các trạng thái xếp theo hàng dọc. Có handle '⋮⋮' để kéo thả sắp xếp thứ tự hiển thị ưu tiên.  
        \+ **Khái niệm mới \- Status Category:** Thay thế toggle 'Done Column' cũ bằng một Dropdown Select bắt buộc chọn 1 trong 3 nhóm danh mục kèm màu sắc nhận diện:  
            \* To Do (Trạng thái chuẩn bị, lên kế hoạch) \- Màu xanh dương.  
            \* In Progress (Trạng thái đang xử lý, đang kiểm thử...) \- Màu vàng.  
            \* Done (Trạng thái đã hoàn thành, đã đóng, hủy bỏ) \- Màu xanh lá.  
        \+ Hành động: Cho phép Thêm trạng thái mới, Sửa tên trạng thái, Xóa trạng thái (với điều kiện trạng thái đó hiện không chứa Task nào).  
    \- **Tab 2: Luồng chuyển trạng thái (Transitions):**  
        \+ Thiết lập quy tắc đường đi hợp lệ của các trạng thái.  
        \+ Cấu trúc dòng nhập liệu: \[Dropdown chọn Status Bắt đầu (From)\] ➔ \[Dropdown chọn Status Đích (To)\] | \[Input nhập Tên hành động hiển thị (Action Name)\] | \[Nút Xóa\].

## **2.2. Quản lý cấp Dự án (Project Settings)**

**• Vị trí:** Settings \> Projects \> Chọn dự án cụ thể \> Mục Workflow.

**• Logic Toggle áp dụng Workflow Scheme:**  
    \- **Trạng thái BẬT (Kế thừa):** Giao diện danh sách Accordion tự động chuyển sang trạng thái Read-only (Khóa chỉnh sửa). Toàn bộ input, select, button thêm/xóa bị vô hiệu hóa (disabled) và hiển thị Badge cảnh báo 'Đang khóa theo Scheme'.  
    \- **Trạng thái TẮT (Tùy biến \- Custom):** Hệ thống mở khóa toàn bộ quyền chỉnh sửa cấu hình tại dự án. PM được quyền tự do tùy biến hệ thống trạng thái riêng biệt cho dự án đó.

## **2.3. Bảng Công việc (Project Kanban Board)**

**• Cấu trúc cột:** Bảng Kanban cố định duy nhất 3 cột tương ứng với 3 Status Category: TO DO, IN PROGRESS, và DONE.

**• Logic Gom Cụm (Mapping):** Tất cả các status con của các Issue Type thuộc nhóm danh mục nào sẽ tự động được hiển thị gom vào cột đó trên bảng.

**• Quy tắc vận hành:**  
    \- Khóa hoàn toàn tính năng kéo thả chuột tự do giữa các cột để đổi trạng thái trên Kanban.  
    \- Quy trình đổi trạng thái đúng chuẩn: Người dùng bắt buộc phải click vào thẻ Task để mở Popup/Modal chi tiết ➔ Hệ thống kiểm tra trạng thái hiện tại của Task và đối chiếu với Transition Map của Issue Type đó ➔ Hiển thị các nút bấm hành động hợp lệ. Người dùng click vào nút, Task mới tự động nhảy sang cột mới.

# **3\. QUY TẮC NGHIỆP VỤ (BUSINESS RULES \- BR)**

| Mã BR | Tên Quy tắc | Chi tiết Nghiệp vụ |
| :---- | :---- | :---- |
| BR-01 | Tính duy nhất của Status | Trong cùng một Issue Type (dù ở cấp Workspace hay Project Custom), tên của các Status không được phép trùng nhau (không phân biệt chữ hoa, chữ thường). |
| BR-02 | Ràng buộc Toggle Dự án | • Cấu hình mặc định: Mặc định TẮT (Custom) cho dự án mới tạo.• Khi chuyển từ TẮT sang BẬT: Hiển thị cảnh báo ghi đè.• Khớp tên trạng thái cũ/mới: Giữ nguyên nếu khớp tên; nếu không khớp, tự động chuyển về Trạng thái khởi tạo đầu tiên (Default Initial Status) của Scheme. |
| BR-03 | Dữ liệu Tab Transitions | Nguồn dữ liệu cho Dropdown 'From' và 'To' gồm các trạng thái đã tạo \+ Tùy chọn đặc biệt \[Any\] (bất kỳ trạng thái nào cũng có thể chuyển tới trạng thái đích). |
| BR-04 | Transition mặc định | Mỗi Issue Type bắt buộc phải có ít nhất 1 trạng thái thuộc nhóm To Do được chỉ định làm trạng thái khởi tạo mặc định (Default Initial Status) khi tạo mới Issue. |

# **4\. ACCEPTANCE CRITERIA \- AC)**

## **AC-01: Giao diện cấu hình Accordion & Tiện ích Transition**

**• Kịch bản 1: Mở màn hình thiết lập Workflow Scheme ở Workspace.**  
*Given:* Người dùng ở giao diện Workspace Settings và click vào 'Workflow Scheme'.  
*Then:* Hệ thống hiển thị 8 thanh Accordion xếp dọc. Mặc định mở sẵn vùng cấu hình của Story.  
*When:* Người dùng click vào một thanh Issue Type khác (ví dụ: Bug).  
*Then:* Accordion cũ đóng lại, Accordion của Bug mở ra, hiển thị 2 tab: 'Danh sách Status' và 'Luồng Transition'.

**• Kịch bản 2: Thiết lập luồng đi với tùy chọn trạng thái và nút Any.**

*Given:* Người dùng đang ở Tab 'Luồng Transition' của một Issue Type bất kỳ.

*When:* Người dùng click vào Dropdown chọn trạng thái tại cột Từ trạng thái (From) hoặc Đến trạng thái (To).

*Then:* Danh sách hiển thị chính xác các trạng thái đã tạo ở Tab Statuses.

*And:* Xuất hiện tùy chọn \[Any\] ở đầu danh sách Dropdown để người dùng thiết lập chuyển đổi từ mọi trạng thái.

## **AC-02: Cơ chế kích hoạt Toggle cấp Dự án & Xử lý ánh xạ Task (Data Mapping)**

**• Kịch bản 1: Khởi tạo dự án mới.**

*Given:* Một dự án mới vừa được tạo thành công trên hệ thống.

*When:* Người dùng truy cập vào phần Project Settings \> Workflow.

*Then:* Toggle 'Áp dụng Workflow Scheme' hiển thị ở trạng thái TẮT (Mặc định). Giao diện hiển thị các ô input/select sáng rõ và cho phép chỉnh sửa tự do (Chế độ Custom).

**• Kịch bản 2: Bật toggle Scheme \- Trường hợp Task map trạng thái thành công.**

*Given:* Dự án đang có 1 Task loại Story mang trạng thái In Progress (được tạo ở chế độ Custom).

*When:* Người dùng gạt toggle sang BẬT và xác nhận cảnh báo ghi đè hệ thống.

*And:* Trong Workflow Scheme của Workspace dành cho Story có chứa trạng thái tên là In Progress

*Then:* Hệ thống thực hiện khóa giao diện sang Read-only.

*And:* Task đó vẫn giữ nguyên trạng thái In Progress và nằm đúng ở cột IN PROGRESS trên Kanban.

**• Kịch bản 3: Bật toggle Scheme \- Trường hợp Task không khớp trạng thái (Fallback luồng).**  
*Given:* Dự án đang có 1 Task loại Bug mang trạng thái Đang sửa (được tạo ở chế độ Custom).  
*When:* Người dùng gạt toggle sang BẬT và xác nhận cảnh báo.  
*And:* Trong cấu hình chuẩn của Workspace dành cho Bug không có trạng thái nào tên là Đang sửa (Workspace chỉ có New, Fixing, Verified, với New là trạng thái đầu tiên).  
*Then:* Hệ thống tự động cập nhật trạng thái của Task đó từ Đang sửa thành New.  
*And:* Trên Kanban Board, Task này tự động được di chuyển về cột TO DO (vì New thuộc Category To Do).

## **AC-03: Trải nghiệm vận hành và Kiểm soát luồng trên Kanban Board**

**• Kịch bản 1: Kiểm tra cấu trúc hiển thị 3 cột cố định.**  
*Given:* Bảng Kanban Board của dự án được tải lên.  
*Then:* Màn hình chỉ hiển thị 3 cột: TO DO, IN PROGRESS, và DONE. Các status con bên trong tự động gom nhóm theo Category cấu hình.

**• Kịch bản 2: Kiểm thử hành vi kéo thả phá vỡ Workflow.**  
*Given:* Người dùng cố gắng kéo một thẻ công việc bất kỳ bằng chuột và thả vào một cột khác.  
T*hen:* Hệ thống không ghi nhận thay đổi trạng thái, hiển thị một biểu tượng ổ khóa 🔒 nhỏ và trả thẻ bài về vị trí ban đầu ngay lập tức.

**• Kịch bản 3: Kích hoạt nút chuyển trạng thái tự động theo cấu hình Transition.**  
*Given:* Người dùng click vào một Task loại Story đang ở trạng thái To Do.  
*When:* Modal chi tiết Task mở lên.  
*Then:* Hệ thống đọc cấu hình Transitions hiện hành, hiển thị các nút hành động tương ứng (ví dụ nút: 'Start progress').  
*When:* Người dùng click vào nút 'Start progress'.  
*Then:* Modal đóng lại, Task lập tức chuyển trạng thái sang In Progress và tự động trượt từ cột TO DO sang cột IN PROGRESS một cách chính xác.