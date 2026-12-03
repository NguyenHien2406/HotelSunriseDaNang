# 🌊 Hotel Sunrise Đà Nẵng (Sunrise Đà Nẵng)

<p align="center">
  <b>Hệ thống Quản lý và Đặt phòng Khách sạn ven biển Đà Nẵng</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Status-Active-brightgreen.svg" alt="Status">
  <img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License">
  <img src="https://img.shields.io/badge/Tech-Fullstack-orange.svg" alt="Tech">
</p>

---

## 📖 Giới thiệu về dự án

**Hotel Sunrise Đà Nẵng** là ứng dụng web quản lý và đặt phòng khách sạn, được phát triển nhằm tối ưu hóa quy trình vận hành khách sạn, hỗ trợ nhân viên quản lý phòng, theo dõi thông tin khách hàng, đơn đặt phòng và hóa đơn một cách nhanh chóng, minh bạch.

Dự án mô phỏng hệ thống thực tế với giao diện trực quan và kiến trúc Full-stack phân tách rõ ràng giữa Front-end và Back-end.

---

## 🚀 Các tính năng chính (Features)

- **🔐 Xác thực hệ thống:** Phân quyền đăng nhập an toàn cho quản lý và nhân viên.
- **📊 Trang tổng quan (Dashboard):** Thống kê trực quan số liệu kinh doanh, doanh thu và tình trạng phòng theo thời gian thực.
- **🛏️ Quản lý phòng (Rooms Management):** Thêm, sửa, xóa, cập nhật thông tin và trạng thái phòng (Trống, Đang thuê, Đang dọn dẹp).
- **📅 Quản lý đặt phòng (Bookings):** Theo dõi lịch đặt phòng, thời gian check-in/check-out của khách hàng.
- **👥 Quản lý khách hàng:** Lưu trữ thông tin liên lạc và lịch sử lưu trú.
- **💰 Quản lý hóa đơn:** Tạo và theo dõi trạng thái thanh toán dịch vụ.

---

## 🛠️ Công nghệ sử dụng (Tech Stack)

### **Frontend**

- **HTML5, CSS3, JavaScript (ES6+)**: Xây dựng giao diện cấu trúc đa trang (Multi-page App).
- **Fetch API / Axios**: Giao tiếp bất đồng bộ với Back-end RESTful API.

### **Backend**

- **Node.js & Express.js**: Xây dựng máy chủ API RESTful mạnh mẽ.
- **MySQL**: Cơ sở dữ liệu MySQL lưu trữ thông tin linh hoạt.

---

## 📂 Cấu trúc thư mục dự án (Directory Structure)

```text
PTDA_WebSunriseDaNang/
│
├── .env                            # Cấu hình biến môi trường (PORT, DB_HOST, DB_USER, DB_PASS, DB_NAME, JWT_SECRET)
├── package.json                    # Quản lý các thư viện và dependencies của dự án
├── package-lock.json               # Khóa phiên bản các thư viện đã cài đặt
├── README.md                       # Tài liệu mô tả và hướng dẫn cài đặt, vận hành dự án
│
├── index.html                      # Trang chủ công khai của khách sạn
├── login.html                      # Trang đăng nhập dành cho khách hàng và quản trị viên
├── register.html                   # Trang đăng ký tài khoản khách hàng
│
├── Backend/                        # Máy chủ xử lý nghiệp vụ (Node.js + Express + MySQL)
│   │
│   └── src/
│       ├── config/
│       │   └── database.js         # Cấu hình và khởi tạo kết nối cơ sở dữ liệu MySQL
│       │
│       ├── controllers/            # Xử lý logic nghiệp vụ của hệ thống
│       │   ├── authController.js   # Xử lý đăng ký, đăng nhập và xác thực tài khoản
│       │   ├── bookingController.js # Xử lý nghiệp vụ đặt phòng, quản lý đơn đặt phòng
│       │   └── walletController.js # Xử lý nghiệp vụ ví điện tử và giao dịch nạp tiền
│       │
│       ├── middleware/
│       │   └── authMiddleware.js   # Xác thực JWT và kiểm tra quyền truy cập của người dùng
│       │
│       ├── models/                 # Các module thao tác và truy vấn dữ liệu trong MySQL
│       │
│       ├── routes/                 # Định nghĩa các tuyến đường API
│       │   ├── authRoutes.js       # API đăng ký, đăng nhập và xác thực tài khoản
│       │   ├── bookingRoutes.js    # API quản lý các đơn đặt phòng
│       │   └── walletRoutes.js     # API quản lý ví và giao dịch
│       │
│       └── app.js                  # File khởi tạo Express Server, cấu hình Middleware và Routes
│
├── Frontend/                       # Mã nguồn giao diện người dùng (HTML, CSS, JavaScript)
│   │
│   ├── admin/                      # Khu vực quản trị viên
│   │   ├── dashboard.html          # Trang tổng quan quản trị hệ thống
│   │   ├── bookings_stats.html     # Trang thống kê tình hình đặt phòng
│   │   ├── customers_stats.html    # Trang thống kê thông tin khách hàng
│   │   ├── revenue_stats.html      # Trang thống kê doanh thu
│   │   ├── room_status_stats.html  # Trang thống kê trạng thái phòng
│   │   └── room_types_stats.html   # Trang thống kê loại phòng
│   │
│   ├── user/                       # Khu vực chức năng dành cho khách hàng
│   │   ├── my_booking.html         # Trang quản lý lịch sử và đơn đặt phòng cá nhân
│   │   ├── profile.html            # Trang thông tin cá nhân và quản lý tài khoản
│   │   ├── room_detail.html        # Trang chi tiết thông tin phòng
│   │   └── search.html             # Trang tìm kiếm và lọc phòng
│   │
│   ├── assets/                     # Tài nguyên hình ảnh và biểu tượng
│   │   ├── data_image/             # Dữ liệu hình ảnh phục vụ giao diện
│   │   ├── icons/                  # Các biểu tượng sử dụng trong hệ thống
│   │   └── images/                 # Hình ảnh phòng, banner và hình ảnh khách sạn
│   │
│   ├── css/                        # Các tệp định dạng giao diện
│   │   ├── admin_common.css        # CSS dùng chung cho khu vực quản trị
│   │   ├── bookings_stats.css      # Giao diện thống kê đặt phòng
│   │   ├── customers_stats.css     # Giao diện thống kê khách hàng
│   │   ├── dashboard.css           # Giao diện trang tổng quan quản trị
│   │   ├── homepage.css            # Giao diện trang chủ
│   │   ├── login.css               # Giao diện đăng nhập
│   │   ├── my_booking.css          # Giao diện quản lý đơn đặt phòng cá nhân
│   │   ├── profile.css             # Giao diện thông tin cá nhân
│   │   ├── register.css            # Giao diện đăng ký tài khoản
│   │   ├── revenue_stats.css       # Giao diện thống kê doanh thu
│   │   ├── room_detail.css         # Giao diện chi tiết phòng
│   │   ├── room_status_stats.css   # Giao diện thống kê trạng thái phòng
│   │   ├── room_types_stats.css    # Giao diện thống kê loại phòng
│   │   └── search.css              # Giao diện tìm kiếm phòng
│   │
│   └── js/                         # Các tệp xử lý logic phía trình duyệt
│       ├── admin_common.js         # Xử lý chức năng dùng chung cho Admin
│       ├── bookings_stats.js       # Xử lý dữ liệu thống kê đặt phòng
│       ├── customers_stats.js      # Xử lý dữ liệu thống kê khách hàng
│       ├── dashboard.js            # Xử lý dữ liệu trang tổng quan
│       ├── homepage.js             # Xử lý tương tác trên trang chủ
│       ├── login.js                # Xử lý chức năng đăng nhập
│       ├── my_booking.js           # Xử lý lịch sử và đơn đặt phòng cá nhân
│       ├── profile.js              # Xử lý thông tin tài khoản khách hàng
│       ├── register.js             # Xử lý chức năng đăng ký
│       ├── revenue_stats.js        # Xử lý thống kê doanh thu
│       ├── room_detail.js          # Xử lý dữ liệu và tương tác chi tiết phòng
│       ├── room_status_stats.js    # Xử lý thống kê trạng thái phòng
│       ├── room_types_stats.js     # Xử lý thống kê loại phòng
│       └── search.js               # Xử lý tìm kiếm và lọc phòng
│
├── node_modules/                   # Các thư viện Node.js đã cài đặt
│
├── Các câu lệnh cài đặt node.txt   # Tài liệu lưu các lệnh cài đặt và chạy dự án
│
└── project_structure.txt           # Tệp lưu cấu trúc thư mục và tệp của dự án
```

## 🗄️ Sơ đồ cơ sở dữ liệu (Database ERD)

Hệ thống sử dụng cơ sở dữ liệu MySQL để quản lý thông tin tài khoản, phòng khách sạn, đặt phòng, thanh toán và ví điện tử.

Sơ đồ ERD thể hiện cấu trúc các bảng, khóa chính (Primary Key), khóa ngoại (Foreign Key) và mối quan hệ giữa các thực thể trong hệ thống.

<p align="center">
  <img
    src="Frontend/assets/data_image/database.png"
    alt="Hotel Sunrise Database ERD"
    width="100%"
  />
</p>

<p align="center">
  <i>Hình: Sơ đồ thực thể liên kết cơ sở dữ liệu Hotel Sunrise Đà Nẵng</i>
</p>
