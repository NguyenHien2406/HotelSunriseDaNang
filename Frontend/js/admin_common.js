// =========================================
// HOTEL SUNRISE - ADMIN COMMON JS (SYNC USER DATA)
// =========================================

const ADMIN_API_BASE = "http://localhost:5000/api";
const ADMIN_LOGIN_URL = "../../login.html";
const ADMIN_USER_HOME_URL = "../../index.html";

function adminSafeParse(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function getAdminUser() {
    const u = adminSafeParse("user", null) || adminSafeParse("sunriseProfile", null);
    if (!u || typeof u !== "object") return null;
    return {
        ...u,
        user_id: u.user_id ?? u.id ?? null,
        full_name: u.full_name || u.fullName || u.fullname || u.username || "Người dùng"
    };
}

function isAdminAccount(user) {
    return String(user?.role || "").trim().toLowerCase() === "admin";
}

function getAdminToken() {
    return localStorage.getItem("token") || "";
}

function adminParseAmount(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    const cleaned = String(val).replace(/[^\d.-]/g, "");
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : 0;
}

function adminFormatVND(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return "0đ";
    return Math.round(num).toLocaleString("vi-VN") + "đ";
}

function adminFormatDate(dateStr) {
    if (!dateStr) return "-";
    const d = new Date(String(dateStr).split("T")[0] + "T00:00:00");
    return Number.isNaN(d.getTime()) ? String(dateStr) : d.toLocaleDateString("vi-VN");
}

function logoutAdmin(event) {
    if (event) event.preventDefault();

    if (confirm("Bạn có chắc chắn muốn đăng xuất khỏi hệ thống quản trị?")) {
        [
            "token",
            "user",
            "sunriseProfile",
            "userBookings",
            "sunriseWallet",
            "userPayments",
            "userWalletTxs"
        ].forEach((k) => localStorage.removeItem(k));
        window.location.href = ADMIN_LOGIN_URL;
    }
}

function openAddRoomModal() {
    alert("Chức năng mở modal thêm phòng mới đang được phát triển kết nối API.");
}

async function fetchUserBookingsForAdmin(user) {
    const token = getAdminToken();
    const uid = user?.user_id;
    const cached = adminSafeParse("userBookings", []);

    if (!token) {
        return Array.isArray(cached) ? cached : [];
    }

    const headers = {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };

    const urls = [`${ADMIN_API_BASE}/bookings`];
    if (uid != null) urls.push(`${ADMIN_API_BASE}/bookings/user/${uid}`);

    for (const url of urls) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            const list = Array.isArray(data) ? data : (data.data || data.bookings || null);
            if (Array.isArray(list)) {
                localStorage.setItem("userBookings", JSON.stringify(list));
                return list;
            }
        } catch {
            // thử url tiếp theo
        }
    }

    return Array.isArray(cached) ? cached : [];
}

async function fetchUserWalletForAdmin(user) {
    const token = getAdminToken();
    const uid = user?.user_id;
    const cachedWallet = adminSafeParse("sunriseWallet", { balance: 0 });
    const cachedTxs = adminSafeParse("userWalletTxs", []);

    if (!token) {
        return { balance: adminParseAmount(cachedWallet?.balance), history: cachedTxs };
    }

    const headers = {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };

    const urls = [`${ADMIN_API_BASE}/wallet`];
    if (uid != null) urls.push(`${ADMIN_API_BASE}/wallet/${uid}`);

    for (const url of urls) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            const wObj = data.wallet || data.data || data;
            const balance = wObj && wObj.balance !== undefined
                ? adminParseAmount(wObj.balance)
                : (data.balance !== undefined ? adminParseAmount(data.balance) : adminParseAmount(cachedWallet?.balance));
            const history = Array.isArray(data.history)
                ? data.history
                : (Array.isArray(data.transactions) ? data.transactions : cachedTxs);

            localStorage.setItem("sunriseWallet", JSON.stringify({ balance }));
            localStorage.setItem("userWalletTxs", JSON.stringify(history));
            return { balance, history };
        } catch {
            // thử url tiếp theo
        }
    }

    return { balance: adminParseAmount(cachedWallet?.balance), history: cachedTxs };
}

function getBookingStatusMeta(rawStatus) {
    const st = (rawStatus || "pending").toLowerCase();
    if (st === "paid" || st === "completed") {
        return { label: "Đã thanh toán", cls: "status-green", key: "paid" };
    }
    if (st === "checked_in") {
        return { label: "Đang ở", cls: "status-green", key: "checked_in" };
    }
    if (st === "cancelled" || st === "canceled") {
        return { label: "Đã hủy", cls: "status-red", key: "cancelled" };
    }
    return { label: "Chờ thanh toán", cls: "status-yellow", key: "pending" };
}

// --- Render cho bookings_manage.html ---
async function initBookingsManagePage(user) {
    const tbody = document.querySelector("table tbody");
    if (!tbody) return;

    const searchInput = document.querySelector(".search-box input");
    const statusSelect = document.querySelector(".filter-selects select");

    let bookings = await fetchUserBookingsForAdmin(user);
    if (user?.user_id != null && !isAdminAccount(user)) {
        bookings = bookings.filter(
            (b) => b.user_id == null || String(b.user_id) === String(user.user_id)
        );
    }

    function renderRows() {
        const keyword = (searchInput?.value || "").trim().toLowerCase();
        const selectedStatus = (statusSelect?.value || "").trim().toLowerCase();

        const filtered = bookings.filter((b) => {
            const meta = getBookingStatusMeta(b.booking_status || b.status);
            if (selectedStatus && meta.key !== selectedStatus) return false;
            if (!keyword) return true;
            const code = String(b.booking_code || `#SR-${b.booking_id || b.id || ""}`).toLowerCase();
            const room = String(b.room_name || "").toLowerCase();
            const name = String(b.contact_name || b.customer_name || user.full_name || "").toLowerCase();
            return code.includes(keyword) || room.includes(keyword) || name.includes(keyword);
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">Không có đơn đặt phòng nào khớp với dữ liệu người dùng.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map((b) => {
            const code = b.booking_code || `#SR-${b.booking_id || b.id || "-"}`;
            const customer = b.contact_name || b.customer_name || user.full_name || "Khách hàng";
            const phone = b.contact_phone || b.phone || user.phone || "-";
            const room = b.room_name || "Phòng Sunrise";
            const dates = `${adminFormatDate(b.check_in)} - ${adminFormatDate(b.check_out)}`;
            const total = adminFormatVND(adminParseAmount(b.total_amount ?? b.totalPrice ?? 0));
            const meta = getBookingStatusMeta(b.booking_status || b.status);

            return `
                <tr>
                    <td><strong>${code}</strong></td>
                    <td>${customer}<br><small style="color: var(--text-muted);">${phone}</small></td>
                    <td>${room}</td>
                    <td>${dates}</td>
                    <td><strong>${total}</strong></td>
                    <td><span class="status-badge ${meta.cls}">${meta.label}</span></td>
                    <td>
                        <button class="btn-action btn-edit" title="Chi tiết"><i class="fa-solid fa-eye"></i></button>
                    </td>
                </tr>
            `;
        }).join("");
    }

    renderRows();
    searchInput?.addEventListener("input", renderRows);
    statusSelect?.addEventListener("change", renderRows);
}

// --- Render cho customers_manage.html ---
async function fetchAllCustomersFromBackend(currentUser) {
    const token = getAdminToken();
    const headers = {
        "Content-Type": "application/json",
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
    };

    try {
        const res = await fetch(`${ADMIN_API_BASE}/auth/users`, { headers });
        if (res.ok) {
            const payload = await res.json();
            const rawList = Array.isArray(payload)
                ? payload
                : (Array.isArray(payload?.users)
                    ? payload.users
                    : (Array.isArray(payload?.data) ? payload.data : null));

            if (Array.isArray(rawList)) {
                const currentUid = currentUser?.user_id ?? currentUser?.id;
                const hasBalanceField = rawList.some(
                    (u) => u && (u.wallet_balance !== undefined || u.balance !== undefined)
                );
                const currentWallet = !hasBalanceField
                    ? await fetchUserWalletForAdmin(currentUser)
                    : { balance: 0 };

                return rawList
                    .filter((u) => u && String(u.role || "user").toLowerCase() !== "admin")
                    .map((u, index) => {
                        const uid = u.user_id ?? u.id ?? (index + 1);
                        const hasOwnBalance = u.wallet_balance !== undefined || u.balance !== undefined;
                        const isCurrentUser = currentUid != null && String(uid) === String(currentUid);

                        const balance = hasOwnBalance
                            ? adminParseAmount(u.wallet_balance ?? u.balance ?? 0)
                            : (isCurrentUser ? currentWallet.balance : 0);

                        const rawStatus = String(u.status || "active").toLowerCase();
                        const isLocked = rawStatus !== "active";

                        return {
                            user_id: uid,
                            code: `#KH-${uid}`,
                            fullName: u.full_name || u.fullName || u.fullname || u.username || "Khách hàng",
                            email: u.email || "-",
                            phone: u.phone || "-",
                            role: String(u.role || "user").toLowerCase(),
                            balance,
                            status: isLocked ? "locked" : "active"
                        };
                    });
            }
        }
    } catch (error) {
        console.warn("Không gọi được /api/auth/users, dùng fallback user hiện tại:", error);
    }

    const wallet = await fetchUserWalletForAdmin(currentUser);
    const uid = currentUser?.user_id ?? currentUser?.id ?? 1;
    const isLocked = String(currentUser?.status || "active").toLowerCase() !== "active";

    return [{
        user_id: uid,
        code: `#KH-${uid}`,
        fullName: currentUser?.full_name || currentUser?.username || "Khách hàng",
        email: currentUser?.email || "-",
        phone: currentUser?.phone || "-",
        role: String(currentUser?.role || "user").toLowerCase(),
        balance: wallet.balance,
        status: isLocked ? "locked" : "active"
    }];
}

async function initCustomersManagePage(user) {
    const tbody = document.querySelector("table tbody");
    if (!tbody) return;

    const searchInput = document.querySelector(".search-box input");
    const statusSelect = document.querySelector(".filter-selects select");

    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">Đang tải danh sách khách hàng...</td></tr>`;

    const customers = await fetchAllCustomersFromBackend(user);

    function renderCustomerRows() {
        const keyword = (searchInput?.value || "").trim().toLowerCase();
        const stFilter = (statusSelect?.value || "").trim().toLowerCase();

        const filtered = customers.filter((c) => {
            if (stFilter && c.status !== stFilter) return false;
            if (!keyword) return true;
            const hay = `${c.code} ${c.user_id} ${c.fullName} ${c.email} ${c.phone}`.toLowerCase();
            return hay.includes(keyword);
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">Không có khách hàng nào.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map((c) => {
            const badge = c.status === "locked"
                ? `<span class="status-badge status-red">Đã khóa</span>`
                : `<span class="status-badge status-green">Hoạt động</span>`;

            return `
                <tr>
                    <td><strong>${c.code}</strong></td>
                    <td>${c.fullName}</td>
                    <td>${c.email}</td>
                    <td>${c.phone}</td>
                    <td><strong style="color: #0284c7;">${adminFormatVND(c.balance)}</strong></td>
                    <td>${badge}</td>
                    <td>
                        <button type="button" class="btn-action btn-edit" title="Xem chi tiết" onclick="alert('Khách hàng: ${c.fullName}\\nEmail: ${c.email}\\nSĐT: ${c.phone}\\nSố dư ví: ${adminFormatVND(c.balance)}')">
                            <i class="fa-solid fa-eye"></i>
                        </button>
                    </td>
                </tr>
            `;
        }).join("");
    }

    renderCustomerRows();
    searchInput?.addEventListener("input", renderCustomerRows);
    statusSelect?.addEventListener("change", renderCustomerRows);
}

// --- Render cho invoices_manage.html ---
async function initInvoicesManagePage(user) {
    const tbody = document.querySelector("table tbody");
    if (!tbody) return;

    const searchInput = document.querySelector(".search-box input");
    const methodSelect = document.querySelector(".filter-selects select");

    const [bookings] = await Promise.all([
        fetchUserBookingsForAdmin(user),
        fetchUserWalletForAdmin(user)
    ]);

    const userBookings = Array.isArray(bookings)
        ? (isAdminAccount(user)
            ? bookings
            : bookings.filter((b) => user?.user_id == null || b.user_id == null || String(b.user_id) === String(user.user_id)))
        : [];

    const paidBookings = userBookings.filter((b) => {
        const st = (b.booking_status || b.status || "").toLowerCase();
        return ["paid", "completed", "checked_in"].includes(st);
    });

    const invoices = paidBookings.map((b, idx) => ({
        invoiceCode: b.invoice_code || `#HD-${1000 + idx + 1}`,
        bookingCode: b.booking_code || `#SR-${b.booking_id || b.id || "-"}`,
        customerName: b.contact_name || b.customer_name || user.full_name || "Khách hàng",
        method: (b.payment_method || "wallet").toLowerCase(),
        methodLabel: b.payment_method_label || (b.payment_method === "bank" ? "Chuyển khoản" : b.payment_method === "cash" ? "Tiền mặt" : "Ví Sunrise"),
        paidAt: b.paid_at || b.updated_at || b.created_at || "-",
        amount: adminParseAmount(b.total_amount ?? b.totalPrice ?? 0)
    }));

    function renderInvoices() {
        const keyword = (searchInput?.value || "").trim().toLowerCase();
        const methodFilter = (methodSelect?.value || "").trim().toLowerCase();

        const filtered = invoices.filter((inv) => {
            if (methodFilter && inv.method !== methodFilter) return false;
            if (!keyword) return true;
            return (
                inv.invoiceCode.toLowerCase().includes(keyword) ||
                inv.bookingCode.toLowerCase().includes(keyword) ||
                inv.customerName.toLowerCase().includes(keyword)
            );
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">Chưa có hóa đơn thanh toán nào của người dùng.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map((inv) => `
            <tr>
                <td><strong>${inv.invoiceCode}</strong></td>
                <td>${inv.bookingCode}</td>
                <td>${inv.customerName}</td>
                <td>${inv.methodLabel}</td>
                <td>${adminFormatDate(inv.paidAt)}</td>
                <td><strong style="color: #16a34a;">${adminFormatVND(inv.amount)}</strong></td>
                <td>
                    <button class="btn-action btn-edit" title="In hóa đơn" onclick="window.print()"><i class="fa-solid fa-print"></i></button>
                </td>
            </tr>
        `).join("");
    }

    renderInvoices();
    searchInput?.addEventListener("input", renderInvoices);
    methodSelect?.addEventListener("change", renderInvoices);
}

document.addEventListener("DOMContentLoaded", async function () {
    const logoutBtn = document.getElementById("btnLogout") || document.querySelector(".btn-logout");
    if (logoutBtn) {
        logoutBtn.addEventListener("click", logoutAdmin);
    }

    const user = getAdminUser();
    if (!user) {
        window.location.href = ADMIN_LOGIN_URL;
        return;
    }

    if (!isAdminAccount(user)) {
        alert("Tài khoản này không có quyền truy cập khu vực Quản trị!");
        window.location.href = ADMIN_USER_HOME_URL;
        return;
    }

    const path = window.location.pathname || "";
    if (path.includes("bookings_manage")) {
        await initBookingsManagePage(user);
    } else if (path.includes("customers_manage")) {
        await initCustomersManagePage(user);
    } else if (path.includes("invoices_manage")) {
        await initInvoicesManagePage(user);
    }
});