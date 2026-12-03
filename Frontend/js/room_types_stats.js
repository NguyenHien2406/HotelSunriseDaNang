// =========================================
// HOTEL SUNRISE - ROOM TYPES STATISTICS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

let roomsCache = [];
let bookingsCache = [];
let roomTypeSearch = "";
let revChartInst = null;
let shareDonutInst = null;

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

function isCancelled(item) {
    const st = String(item.booking_status || item.status || "").trim().toLowerCase();
    return ["cancelled", "canceled", "rejected", "failed", "refunded", "expired", "da_huy"].includes(st);
}

function calcNights(checkIn, checkOut) {
    if (!checkIn || !checkOut) return 1;
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1;
    const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
}

function inferRoomTypeFromBooking(b, roomLookup) {
    if (b.room_type) return String(b.room_type).trim();
    if (b.category_name) return String(b.category_name).trim();
    const rId = String(b.room_id ?? b.room_number ?? "").trim().toLowerCase();
    if (rId && roomLookup.has(rId)) return roomLookup.get(rId);

    const rName = String(b.room_name || "").toLowerCase();
    if (rName.includes("suite") || rName.includes("vip") || rName.includes("president")) return "Suite";
    if (rName.includes("deluxe") || rName.includes("sea") || rName.includes("ocean")) return "Deluxe";
    if (rName.includes("family") || rName.includes("gia đình")) return "Family";
    return "Standard";
}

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

function aggregateRoomTypes() {
    const map = new Map();
    const roomLookup = new Map();

    const ensureType = (t) => {
        const key = String(t || "Standard").trim() || "Standard";
        if (!map.has(key)) {
            map.set(key, { type: key, roomCount: 0, bookingsCount: 0, roomNights: 0, revenue: 0 });
        }
        return map.get(key);
    };

    (Array.isArray(roomsCache) ? roomsCache : []).forEach((r) => {
        const t = String(r.room_type || r.category_name || r.type_name || "Standard").trim() || "Standard";
        ensureType(t).roomCount += 1;
        const keys = [r.room_id, r.id, r.room_number, r.room_code].filter((x) => x != null);
        keys.forEach((k) => roomLookup.set(String(k).trim().toLowerCase(), t));
    });

    (Array.isArray(bookingsCache) ? bookingsCache : []).forEach((b) => {
        const t = inferRoomTypeFromBooking(b, roomLookup);
        const item = ensureType(t);
        item.bookingsCount += 1;
        if (!isCancelled(b)) {
            const nights = Number(b.nights) > 0 ? Number(b.nights) : calcNights(b.check_in, b.check_out);
            item.roomNights += nights;
            item.revenue += parseAmount(b.total_amount ?? b.totalPrice ?? 0);
        }
    });

    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue || b.bookingsCount - a.bookingsCount);
}

function renderRoomTypeKpis(rows) {
    const totalTypes = rows.length;
    const totalNights = rows.reduce((s, r) => s + r.roomNights, 0);

    const topRev = rows[0] || null;
    const topBook = [...rows].sort((a, b) => b.bookingsCount - a.bookingsCount)[0] || null;

    setText("statTotalRoomTypes", String(totalTypes));
    setText("statTotalRoomNights", String(totalNights));

    setText("statTopRevenueType", topRev ? topRev.type : "--");
    setText("noteTopRevenueType", topRev ? formatVND(topRev.revenue) : "0đ");

    setText("statTopBookingsType", topBook ? topBook.type : "--");
    setText("noteTopBookingsType", topBook ? `${topBook.bookingsCount} lượt đặt` : "0 lượt đặt");
}

function renderRoomTypeCharts(rows) {
    const revCanvas = document.getElementById("roomTypeRevenueChart");
    const shareCanvas = document.getElementById("roomTypeShareDonut");
    if (typeof Chart === "undefined") return;

    const palette = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6"];

    if (revCanvas) {
        if (revChartInst) revChartInst.destroy();
        revChartInst = new Chart(revCanvas.getContext("2d"), {
            type: "bar",
            data: {
                labels: rows.map((r) => r.type),
                datasets: [{
                    label: "Doanh thu",
                    data: rows.map((r) => r.revenue),
                    backgroundColor: "#4f46e5",
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => ` ${formatVND(ctx.parsed.y)}` } }
                },
                scales: {
                    y: { beginAtZero: true, ticks: { callback: (v) => formatVND(v) } },
                    x: { grid: { display: false } }
                }
            }
        });
    }

    if (shareCanvas) {
        if (shareDonutInst) shareDonutInst.destroy();
        shareDonutInst = new Chart(shareCanvas.getContext("2d"), {
            type: "doughnut",
            data: {
                labels: rows.map((r) => r.type),
                datasets: [{
                    data: rows.map((r) => r.bookingsCount),
                    backgroundColor: rows.map((_, i) => palette[i % palette.length]),
                    borderWidth: 2,
                    borderColor: "#ffffff"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "64%",
                plugins: {
                    legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } }
                }
            }
        });
    }
}

function renderRoomTypesTable(rows) {
    const tbody = document.getElementById("roomTypesStatsTableBody");
    if (!tbody) return;

    const totalRevenue = Math.max(1, rows.reduce((s, r) => s + r.revenue, 0));
    const kw = roomTypeSearch.trim().toLowerCase();
    const list = rows.filter((r) => !kw || r.type.toLowerCase().includes(kw));

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-td">Không có loại phòng phù hợp.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((r) => {
        const sharePct = rows.reduce((s, x) => s + x.revenue, 0) > 0
            ? ((r.revenue / totalRevenue) * 100).toFixed(1)
            : "0.0";
        return `
            <tr>
                <td><strong>${r.type}</strong></td>
                <td>${r.roomCount}</td>
                <td>${r.bookingsCount}</td>
                <td>${r.roomNights}</td>
                <td><strong>${formatVND(r.revenue)}</strong></td>
                <td><strong>${sharePct}%</strong></td>
            </tr>
        `;
    }).join("");
}

function updateRoomTypesView() {
    const rows = aggregateRoomTypes();
    renderRoomTypeKpis(rows);
    renderRoomTypeCharts(rows);
    renderRoomTypesTable(rows);
}

async function fetchArr(urls, headers, keys) {
    for (const url of urls) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            if (Array.isArray(data)) return data;
            for (const k of keys) {
                if (Array.isArray(data?.[k])) return data[k];
            }
        } catch {
            // thử endpoint tiếp theo
        }
    }
    return null;
}

async function syncRoomTypesData() {
    bookingsCache = safeParseJSON("userBookings", []);
    updateRoomTypesView();

    const token = getToken();
    if (!token) return;

    const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };
    const [apiRooms, apiBookings] = await Promise.all([
        fetchArr([`${API_BASE_URL}/rooms`, `${API_BASE_URL}/products`], headers, ["data", "rooms", "products"]),
        fetchArr([`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`], headers, ["data", "bookings"])
    ]);

    if (Array.isArray(apiBookings)) {
        bookingsCache = apiBookings;
        localStorage.setItem("userBookings", JSON.stringify(apiBookings));
    }
    if (Array.isArray(apiRooms)) {
        roomsCache = apiRooms;
    }
    updateRoomTypesView();
}

function bindEvents() {
    document.getElementById("roomTypeSearchInput")?.addEventListener("input", function () {
        roomTypeSearch = this.value || "";
        renderRoomTypesTable(aggregateRoomTypes());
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
    syncRoomTypesData();
});