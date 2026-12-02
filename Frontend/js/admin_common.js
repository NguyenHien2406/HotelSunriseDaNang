// =========================================
// HOTEL SUNRISE - ADMIN COMMON JS
// =========================================

// Frontend route guard improves navigation; admin APIs must also enforce role server-side.
(() => {
    let user = null;
    try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch (_) {}
    if (!localStorage.getItem('token') || user?.role !== 'admin') {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.replace('../../login.html?mode=admin');
    }
})();

async function logoutAdmin() {
    if (confirm("Bạn có chắc chắn muốn đăng xuất khỏi hệ thống quản trị?")) {
        try {
            await fetch('/api/auth/admin-logout', {
                method: 'POST',
                headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` }
            });
        } catch (_) {
            // Always clear the browser session even if the server cannot be reached.
        }
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        localStorage.removeItem("sunriseProfile");
        window.location.href = "../../login.html?mode=admin";
    }
}

function openAddRoomModal() {
    alert("Chức năng mở modal thêm phòng mới đang được phát triển kết nối API.");
}
