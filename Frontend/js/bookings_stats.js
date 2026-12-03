// =========================================
// HOTEL SUNRISE - BOOKINGS STATISTICS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

let bookingsCache = [];
let activeStatusFilter = "all"; // "all" | "pending" | "confirmed" | "staying" | "completed" | "cancelled"
let searchQuery = "";
let barChartInst = null;
let donutChartInst = null;

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function safeParseJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) ?? fallback) : fallback;
    } catch {
        return fallback;
    }
}

function getToken() {
    return localStorage.getItem("token") || "";
}

function getCurrentUser() {
    const u = safeParseJSON("user", null) || safeParseJSON("sunriseProfile", null);
    if (!u || typeof u !== "object") return null;
    const id = u.user_id ?? u.id ?? null;
    const name = u.full_name || u.fullName || u.fullname || u.username || "";
    if (id == null && !name && !u.email) return null;
    return { ...u, user_id: id, full_name: name || "Người dùng" };
}

function isAdmin(user) {
    return String(user?.role || "").trim().toLowerCase() === "admin";
}

function parseAmount(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    const n = Number(String(val).replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
}

function formatVND(val) {
    const n = Number(val);
    return (Number.isFinite(n) ? Math.round(n) : 0).toLocaleString("vi-VN") + "đ";
}

function formatShortDate(raw) {
    if (!raw) return "--";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function calcNights(checkIn, checkOut) {
    if (!checkIn || !checkOut) return 1;
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1;
    const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
}

// Chuẩn hóa 5 trạng thái theo yêu cầu:
// "pending" (Chờ xác nhận) | "confirmed" (Đã xác nhận) | "staying" (Đang lưu trú) | "completed" (Đã hoàn thành) | "cancelled" (Đã hủy)
function mapBookingStatus5(item) {
    const raw = String(item.booking_status || item.status || "").trim().toLowerCase();

    if (["cancelled", "canceled", "rejected", "failed", "refunded", "expired", "da_huy"].includes(raw)) {
        return "cancelled";
    }
    if (["completed", "checked_out", "done", "finished", "da_hoan_thanh"].includes(raw)) {
        return "completed";
    }
    if (["checked_in", "staying", "in_stay", "active", "in_use", "dang_luu_tru"].includes(raw)) {
        return "staying";
    }
    if (["confirmed", "paid", "approved", "da_xac_nhan"].includes(raw)) {
        return "confirmed";
    }
    return "pending";
}

const STATUS_META = {
    pending: { label: "Chờ xác nhận", badgeCls: "b-pending", color: "#f59e0b" },
    confirmed: { label: "Đã xác nhận", badgeCls: "b-confirmed", color: "#2563eb" },
    staying: { label: "Đang lưu trú", badgeCls: "b-staying", color: "#f97316" },
    completed: { label: "Đã hoàn thành", badgeCls: "b-completed", color: "#10b981" },
    cancelled: { label: "Đã hủy", badgeCls: "b-cancelled", color: "#ef4444" }
};

function renderDateHeader() {
    const el = document.getElementById("currentDateText");
    if (!el) return;
    const s = new Date().toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    });
    el.textContent = s.charAt(0).toUpperCase() + s.slice(1);
}

function renderAdminInfo(user) {
    const name = user.full_name || user.username || "Quản trị viên";
    setText("adminName", name);
    setText("adminRole", user.username ? `Admin • @${user.username}` : "Admin");
    const av = document.getElementById("adminAvatar");
    if (av && (user.avatar || user.avatar_url)) av.src = user.avatar || user.avatar_url;
}

function renderStatusCards(counts, total) {
    const denom = Math.max(1, total);
    const keys = [
        { k: "pending", cntId: "cntPending", pctId: "pctPending" },
        { k: "confirmed", cntId: "cntConfirmed", pctId: "pctConfirmed" },
        { k: "staying", cntId: "cntStaying", pctId: "pctStaying" },
        { k: "completed", cntId: "cntCompleted", pctId: "pctCompleted" },
        { k: "cancelled", cntId: "cntCancelled", pctId: "pctCancelled" }
    ];

    keys.forEach(({ k, cntId, pctId }) => {
        const c = counts[k] || 0;
        setText(cntId, String(c));
        const pct = total > 0 ? ((c / denom) * 100).toFixed(1) : "0.0";
        setText(pctId, `${pct}% tổng đơn`);
    });

    setText("totalBookingsChip", `Tổng: ${total}`);
}

function renderCharts(list, counts) {
    const barCanvas = document.getElementById("bookingBarChart");
    const donutCanvas = document.getElementById("bookingStatusDonut");
    if (typeof Chart === "undefined") return;

    if (barCanvas) {
        if (barChartInst) barChartInst.destroy();
        const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
        const activeSeries = new Array(7).fill(0);
        const doneSeries = new Array(7).fill(0);

        list.forEach((b) => {
            const rawDate = b.check_in || b.created_at || b.paid_at;
            if (!rawDate) return;
            const d = new Date(rawDate);
            if (Number.isNaN(d.getTime())) return;
            const idx = (d.getDay() + 6) % 7;
            const st = mapBookingStatus5(b);
            if (st === "completed" || st === "cancelled") {
                doneSeries[idx] += 1;
            } else {
                activeSeries[idx] += 1;
            }
        });

        barChartInst = new Chart(barCanvas.getContext("2d"), {
            type: "bar",
            data: {
                labels: days,
                datasets: [
                    {
                        label: "Chờ xác nhận / Đã xác nhận / Đang lưu trú",
                        data: activeSeries,
                        backgroundColor: "#f97316",
                        borderRadius: 4,
                        barPercentage: 0.72,
                        categoryPercentage: 0.62
                    },
                    {
                        label: "Đã hoàn thành / Đã hủy",
                        data: doneSeries,
                        backgroundColor: "#cbd5e1",
                        borderRadius: 4,
                        barPercentage: 0.72,
                        categoryPercentage: 0.62
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: "#f1f5f9" } },
                    x: { grid: { display: false } }
                }
            }
        });
    }

    if (donutCanvas) {
        if (donutChartInst) donutChartInst.destroy();
        const order = ["pending", "confirmed", "staying", "completed", "cancelled"];
        donutChartInst = new Chart(donutCanvas.getContext("2d"), {
            type: "doughnut",
            data: {
                labels: order.map((k) => STATUS_META[k].label),
                datasets: [{
                    data: order.map((k) => counts[k] || 0),
                    backgroundColor: order.map((k) => STATUS_META[k].color),
                    borderWidth: 2,
                    borderColor: "#ffffff"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "66%",
                plugins: {
                    legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } }
                }
            }
        });
    }
}

function renderBookingsTable(list) {
    const tbody = document.getElementById("bookingsStatsTableBody");
    if (!tbody) return;

    const kw = searchQuery.trim().toLowerCase();
    const filtered = list.filter((item) => {
        const st = mapBookingStatus5(item);
        if (activeStatusFilter !== "all" && st !== activeStatusFilter) return false;
        if (!kw) return true;
        const hay = [
            item.booking_code,
            item.room_name,
            item.room_type,
            item.customer_full_name,
            item.contact_name,
            item.customer_username
        ].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(kw);
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-td">Không có đơn đặt phòng nào khớp bộ lọc.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.slice(0, 20).map((item) => {
        const st = mapBookingStatus5(item);
        const meta = STATUS_META[st] || STATUS_META.pending;
        const roomLabel = item.room_type ? `${item.room_name || "Phòng"} (${item.room_type})` : (item.room_name || "Phòng Sunrise");
        const customerName = item.customer_full_name || item.contact_name || item.customer_name || item.customer_username || "Khách hàng";
        const nights = item.nights ?? calcNights(item.check_in, item.check_out);
        const totalAmt = parseAmount(item.total_amount ?? item.totalPrice ?? 0);

        return `
            <tr>
                <td><strong>${roomLabel}</strong></td>
                <td>${customerName}</td>
                <td>${formatShortDate(item.check_in || item.created_at)}</td>
                <td>${formatShortDate(item.check_out)}</td>
                <td>${nights}</td>
                <td><strong>${formatVND(totalAmt)}</strong></td>
                <td><span class="s-badge ${meta.badgeCls}">${meta.label}</span></td>
            </tr>
        `;
    }).join("");
}

function updateStatsView() {
    const list = Array.isArray(bookingsCache) ? bookingsCache : [];
    const counts = { pending: 0, confirmed: 0, staying: 0, completed: 0, cancelled: 0 };

    list.forEach((item) => {
        const st = mapBookingStatus5(item);
        counts[st] = (counts[st] || 0) + 1;
    });

    renderStatusCards(counts, list.length);
    renderCharts(list, counts);
    renderBookingsTable(list);
}

function setActiveFilterStatus(statusKey) {
    activeStatusFilter = statusKey || "all";

    document.querySelectorAll("#statusFilterGroup .fpill").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.status === activeStatusFilter);
    });

    document.querySelectorAll(".status-stat").forEach((card) => {
        card.classList.toggle("selected", activeStatusFilter !== "all" && card.dataset.filter === activeStatusFilter);
    });

    renderBookingsTable(bookingsCache);
}

async function syncBookingsData() {
    bookingsCache = safeParseJSON("userBookings", []);
    updateStatsView();

    const token = getToken();
    if (!token) return;

    const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };
    for (const url of [`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`]) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            const arr = Array.isArray(data) ? data : (data.data || data.bookings || null);
            if (Array.isArray(arr)) {
                bookingsCache = arr;
                localStorage.setItem("userBookings", JSON.stringify(arr));
                updateStatsView();
                return;
            }
        } catch {
            // thử endpoint tiếp theo
        }
    }
}

function bindEvents() {
    document.querySelectorAll("#statusFilterGroup .fpill").forEach((btn) => {
        btn.addEventListener("click", function () {
            setActiveFilterStatus(this.dataset.status || "all");
        });
    });

    document.querySelectorAll(".status-stat").forEach((card) => {
        card.addEventListener("click", function () {
            const key = this.dataset.filter || "all";
            setActiveFilterStatus(activeStatusFilter === key ? "all" : key);
        });
    });

    document.getElementById("bookingSearchInput")?.addEventListener("input", function () {
        searchQuery = this.value || "";
        renderBookingsTable(bookingsCache);
    });

    document.getElementById("btnLogout")?.addEventListener("click", function (e) {
        e.preventDefault();
        if (confirm("Bạn có chắc chắn muốn đăng xuất?")) {
            ["token", "user", "sunriseProfile", "userBookings", "sunriseWallet", "userPayments", "userWalletTxs"]
                .forEach((k) => localStorage.removeItem(k));
            window.location.href = LOGIN_PAGE_URL;
        }
    });
}

document.addEventListener("DOMContentLoaded", function () {
    bindEvents();
    renderDateHeader();

    const user = getCurrentUser();
    if (!user) {
        window.location.href = LOGIN_PAGE_URL;
        return;
    }
    if (!isAdmin(user)) {
        alert("Tài khoản này không có quyền truy cập trang Quản trị!");
        window.location.href = USER_HOME_URL;
        return;
    }

    renderAdminInfo(user);
    syncBookingsData();
});