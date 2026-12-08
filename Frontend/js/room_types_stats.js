// =========================================
// HOTEL SUNRISE - ROOM TYPES STATISTICS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

const CANONICAL_ROOM_TYPES = [
    {
        key: "standard",
        name: "Phòng tiêu chuẩn",
        aliases: ["standard", "tiêu chuẩn", "tieu chuan", "phòng tiêu chuẩn", "phong tieu chuan"]
    },
    {
        key: "premium",
        name: "Phòng cao cấp",
        aliases: ["premium", "superior", "cao cấp", "cao cap", "phòng cao cấp", "phong cao cap"]
    },
    {
        key: "deluxe",
        name: "Phòng Deluxe",
        aliases: ["deluxe", "phòng deluxe", "phong deluxe"]
    },
    {
        key: "suite",
        name: "Phòng Suite",
        aliases: ["suite", "phòng suite", "phong suite"]
    }
];

let roomTypesCache = [];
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
    return localStorage.getItem("token") || localStorage.getItem("authToken") || "";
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

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function canonicalizeRoomTypeName(rawName) {
    const cleaned = String(rawName || "").trim().toLowerCase();
    if (!cleaned) return "Phòng tiêu chuẩn";

    for (const item of CANONICAL_ROOM_TYPES) {
        if (cleaned === item.name.toLowerCase()) return item.name;
        if (item.aliases.some((alias) => cleaned.includes(alias))) {
            return item.name;
        }
    }

    return String(rawName).trim();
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
    if (b.room_type) return canonicalizeRoomTypeName(b.room_type);
    if (b.category_name) return canonicalizeRoomTypeName(b.category_name);
    const rId = String(b.room_id ?? b.room_number ?? "").trim().toLowerCase();
    if (rId && roomLookup.has(rId)) return canonicalizeRoomTypeName(roomLookup.get(rId));

    const rName = String(b.room_name || "").toLowerCase();
    if (rName.includes("suite") || rName.includes("vip") || rName.includes("president")) return "Phòng Suite";
    if (rName.includes("deluxe") || rName.includes("sea") || rName.includes("ocean")) return "Phòng Deluxe";
    if (rName.includes("superior") || rName.includes("cao cấp") || rName.includes("cao cap") || rName.includes("premium")) return "Phòng cao cấp";
    return "Phòng tiêu chuẩn";
}

function persistCanonicalRoomTypes(rows) {
    try {
        const snapshot = rows.map((r) => ({
            type_id: r.type_id,
            type_name: r.type,
            base_price: r.base_price,
            capacity: r.capacity,
            description: r.description
        }));
        localStorage.setItem("sunriseRoomTypes", JSON.stringify(snapshot));
    } catch {}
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

    const ensureType = (rawType, meta = {}) => {
        const key = canonicalizeRoomTypeName(rawType);
        if (!map.has(key)) {
            map.set(key, {
                type_id: meta.type_id ?? null,
                type: key,
                base_price: meta.base_price ?? 0,
                capacity: meta.capacity ?? 2,
                description: meta.description ?? "",
                roomCount: 0,
                bookingsCount: 0,
                roomNights: 0,
                revenue: 0
            });
        } else {
            const cur = map.get(key);
            if (meta.type_id != null) cur.type_id = meta.type_id;
            if (meta.base_price) cur.base_price = meta.base_price;
            if (meta.capacity != null) cur.capacity = meta.capacity;
            if (meta.description) cur.description = meta.description;
            if (meta.room_count != null && cur.roomCount === 0) cur.roomCount = Number(meta.room_count) || 0;
        }
        return map.get(key);
    };

    (Array.isArray(roomTypesCache) ? roomTypesCache : []).forEach((rt) => {
        if (rt.is_deleted) return;
        const t = String(rt.type_name || rt.room_type || rt.name || "").trim();
        if (!t) return;
        const row = ensureType(t, {
            type_id: rt.type_id ?? rt.id ?? null,
            base_price: parseAmount(rt.base_price ?? rt.price ?? 0),
            capacity: rt.capacity ?? 2,
            description: rt.description ?? "",
            room_count: rt.room_count ?? 0
        });
        if (rt.room_count != null) row.roomCount = Number(rt.room_count) || 0;
    });

    (Array.isArray(roomsCache) ? roomsCache : []).forEach((r) => {
        if (r.is_deleted) return;
        const rawT = String(r.room_type || r.category_name || r.type_name || "Phòng tiêu chuẩn").trim() || "Phòng tiêu chuẩn";
        const canonicalT = canonicalizeRoomTypeName(rawT);
        const row = ensureType(canonicalT, {
            type_id: r.type_id ?? null,
            base_price: parseAmount(r.base_price ?? r.price_override ?? 0)
        });
        const hasExplicitCount = (Array.isArray(roomTypesCache) ? roomTypesCache : []).some(
            (rt) => canonicalizeRoomTypeName(rt.type_name || rt.room_type || rt.name || "") === canonicalT && rt.room_count != null
        );
        if (!hasExplicitCount) {
            row.roomCount += 1;
        }
        const keys = [r.room_id, r.id, r.room_number, r.room_code].filter((x) => x != null);
        keys.forEach((k) => roomLookup.set(String(k).trim().toLowerCase(), canonicalT));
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

    return Array.from(map.values()).sort(
        (a, b) => b.revenue - a.revenue || b.bookingsCount - a.bookingsCount || (a.type_id || 999) - (b.type_id || 999)
    );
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

function openRoomTypeModal(item) {
    if (!item) return;
    const modal = document.getElementById("roomTypeModal");
    if (!modal) return;

    const canonicalName = canonicalizeRoomTypeName(item.type);
    document.getElementById("roomTypeModalTitle").textContent = `Sửa loại phòng: ${canonicalName}`;
    document.getElementById("rtIdInput").value = item.type_id ?? "";
    document.getElementById("rtNameInput").value = canonicalName;
    document.getElementById("rtPriceInput").value = item.base_price ?? 0;
    document.getElementById("rtCapacityInput").value = item.capacity ?? 2;
    document.getElementById("rtDescInput").value = item.description ?? "";

    modal.style.display = "flex";
}

function closeRoomTypeModal() {
    const modal = document.getElementById("roomTypeModal");
    if (modal) modal.style.display = "none";
}

function renderRoomTypesTable(rows) {
    const tbody = document.getElementById("roomTypesStatsTableBody");
    if (!tbody) return;

    const totalRevenue = Math.max(1, rows.reduce((s, r) => s + r.revenue, 0));
    const kw = roomTypeSearch.trim().toLowerCase();
    const list = rows.filter((r) => !kw || r.type.toLowerCase().includes(kw));

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-td">Không có loại phòng phù hợp.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((r, idx) => {
        const sharePct = rows.reduce((s, x) => s + x.revenue, 0) > 0
            ? ((r.revenue / totalRevenue) * 100).toFixed(1)
            : "0.0";
        const priceSub = r.base_price > 0
            ? `<div style="font-size:11px; color:#64748b;">${formatVND(r.base_price)}/đêm</div>`
            : "";

        return `
            <tr>
                <td>
                    <strong>${escapeHtml(r.type)}</strong>
                    ${priceSub}
                </td>
                <td>${r.roomCount}</td>
                <td>${r.bookingsCount}</td>
                <td>${r.roomNights}</td>
                <td><strong>${formatVND(r.revenue)}</strong></td>
                <td><strong>${sharePct}%</strong></td>
                <td>
                    <button type="button" class="btn-edit-rt" data-idx="${idx}" style="padding:4px 10px; font-size:12px; border:1px solid #cbd5e1; background:#fff; border-radius:6px; cursor:pointer;">Sửa</button>
                </td>
            </tr>
        `;
    }).join("");

    tbody.querySelectorAll(".btn-edit-rt").forEach((btn) => {
        btn.addEventListener("click", () => {
            const row = list[Number(btn.dataset.idx)];
            if (row) openRoomTypeModal(row);
        });
    });
}

function updateRoomTypesView() {
    const rows = aggregateRoomTypes();
    persistCanonicalRoomTypes(rows);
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
    const headers = token
        ? { "Content-Type": "application/json", "Authorization": `Bearer ${token}` }
        : { "Content-Type": "application/json" };

    const [apiRoomTypes, apiRooms, apiBookings] = await Promise.all([
        fetchArr([`${API_BASE_URL}/room-types`], headers, ["data", "room_types"]),
        fetchArr([`${API_BASE_URL}/rooms`, `${API_BASE_URL}/products`], headers, ["data", "rooms", "products"]),
        fetchArr([`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`], headers, ["data", "bookings"])
    ]);

    if (Array.isArray(apiRoomTypes)) {
        roomTypesCache = apiRoomTypes;
    }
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

    document.getElementById("btnCloseRoomTypeModal")?.addEventListener("click", closeRoomTypeModal);
    document.getElementById("btnCancelRoomTypeModal")?.addEventListener("click", closeRoomTypeModal);

    document.getElementById("roomTypeForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const token = getToken();
        if (!token) {
            alert("Vui lòng đăng nhập lại bằng tài khoản Admin.");
            return;
        }

        const id = document.getElementById("rtIdInput").value.trim();
        if (!id) {
            alert("Không tìm thấy ID loại phòng để cập nhật.");
            return;
        }

        const canonicalName = canonicalizeRoomTypeName(document.getElementById("rtNameInput").value.trim());
        const payload = {
            type_name: canonicalName,
            base_price: Number(document.getElementById("rtPriceInput").value || 0),
            capacity: Number(document.getElementById("rtCapacityInput").value || 2),
            description: document.getElementById("rtDescInput").value.trim()
        };

        try {
            const res = await fetch(`${API_BASE_URL}/room-types/${id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok || data.success === false) {
                alert(data.message || "Không thể cập nhật loại phòng.");
                return;
            }
            closeRoomTypeModal();
            await syncRoomTypesData();
            alert(data.message || "Cập nhật loại phòng thành công!");
        } catch (err) {
            console.error(err);
            alert("Lỗi kết nối server khi cập nhật loại phòng.");
        }
    });

    document.getElementById("btnLogout")?.addEventListener("click", function (e) {
        e.preventDefault();
        if (confirm("Bạn có chắc chắn muốn đăng xuất?")) {
            ["token", "authToken", "user", "sunriseProfile", "userBookings", "sunriseWallet", "userPayments", "userWalletTxs", "sunriseRoomTypes"]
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