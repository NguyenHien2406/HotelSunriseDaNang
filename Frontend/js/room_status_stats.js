// =========================================
// HOTEL SUNRISE - ROOM STATUS STATS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

const DEFAULT_ROOM_TYPES = [
    { type_id: 1, type_name: "Standard", base_price: 500000, area_m2: 25, count: 30, prefix: "STD", floor: 1 },
    { type_id: 2, type_name: "Superior", base_price: 700000, area_m2: 30, count: 30, prefix: "SUP", floor: 2 },
    { type_id: 3, type_name: "Deluxe", base_price: 1000000, area_m2: 35, count: 30, prefix: "DLX", floor: 3 },
    { type_id: 4, type_name: "Suite", base_price: 1500000, area_m2: 50, count: 30, prefix: "SUI", floor: 4 }
];

let cachedRooms = [];
let cachedBookings = [];
let typeBreakdownChart = null;
let filterStatus = "all";
let filterType = "all";
let searchKeyword = "";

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
    const name = u.full_name || u.fullName || u.username || "";
    if (id == null && !name && !u.email) return null;
    return { ...u, user_id: id, full_name: name || "Quản trị viên" };
}

function isAdmin(user) {
    return String(user?.role || "").trim().toLowerCase() === "admin";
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

function renderHeaderMeta(user) {
    const now = new Date();
    const formattedDate = now.toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    });
    setText("currentDateText", formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1));
    if (user) {
        setText("adminName", user.full_name || "Quản trị viên");
        setText("adminRole", String(user.role || "admin").toUpperCase());
    }
}

function buildFallbackRooms() {
    const list = [];
    let roomId = 1;
    DEFAULT_ROOM_TYPES.forEach((rt) => {
        for (let i = 1; i <= rt.count; i++) {
            const fl = rt.floor + Math.floor((i - 1) / 10);
            const num = `${rt.prefix}-${fl}${String(((i - 1) % 10) + 1).padStart(2, "0")}`;
            list.push({
                room_id: roomId++,
                type_id: rt.type_id,
                type_name: rt.type_name,
                room_number: num,
                floor_number: fl,
                base_price: rt.base_price,
                area_m2: rt.area_m2,
                status: "available",
                guest_name: "",
                is_deleted: false
            });
        }
    });
    return list;
}

function isActiveBooking(b) {
    const st = String(b?.booking_status || b?.status || "").trim().toLowerCase();
    return ["checked_in", "paid", "confirmed", "active", "in_use"].includes(st);
}

function normalizeText(v) {
    return String(v || "").trim().toLowerCase();
}

function computeRoomStates(rooms, bookings) {
    const activeRooms = (Array.isArray(rooms) && rooms.length > 0 ? rooms : buildFallbackRooms())
        .filter((r) => !r.is_deleted);

    const activeBookings = (Array.isArray(bookings) ? bookings : []).filter(isActiveBooking);

    // Đếm số phòng đang có khách theo từng loại phòng (nếu khớp tên loại), phần dư cộng vào chung
    const occupiedByType = new Map();
    let unassignedOccupied = 0;

    activeBookings.forEach((b) => {
        const qty = Math.max(1, Number(b.rooms_count ?? b.rooms) || 1);
        const rName = normalizeText(b.room_name || b.type_name || b.room_type);
        const matchedRoom = activeRooms.find((rm) => {
            const tName = normalizeText(rm.type_name);
            return tName && rName && (rName.includes(tName) || tName.includes(rName));
        });

        if (matchedRoom) {
            const key = normalizeText(matchedRoom.type_name);
            occupiedByType.set(key, (occupiedByType.get(key) || 0) + qty);
        } else {
            unassignedOccupied += qty;
        }
    });

    // Gán trạng thái từng phòng
    const remainingByType = new Map(occupiedByType);
    const result = activeRooms.map((r) => {
        const typeName = r.type_name || r.room_type || "Standard";
        const typeKey = normalizeText(typeName);
        const rawStatus = normalizeText(r.status || "available");

        let computedStatus = "available";
        let statusLabel = "Đang trống";

        if (rawStatus === "maintenance") {
            computedStatus = "maintenance";
            statusLabel = "Đang bảo trì";
        } else if (rawStatus === "occupied" || rawStatus === "booked") {
            computedStatus = "occupied";
            statusLabel = "Đang có khách";
        } else {
            const leftForType = remainingByType.get(typeKey) || 0;
            if (leftForType > 0) {
                computedStatus = "occupied";
                statusLabel = "Đang có khách";
                remainingByType.set(typeKey, leftForType - 1);
            }
        }

        return {
            ...r,
            type_name: typeName,
            computedStatus,
            statusLabel,
            guest_name: r.guest_name || r.customer_full_name || r.contact_name || ""
        };
    });

    // Nếu còn số phòng đang có khách chưa gán được theo tên loại phòng thì gán thêm vào phòng available
    if (unassignedOccupied > 0) {
        let rem = unassignedOccupied;
        for (const item of result) {
            if (rem <= 0) break;
            if (item.computedStatus === "available") {
                item.computedStatus = "occupied";
                item.statusLabel = "Đang có khách";
                rem -= 1;
            }
        }
    }

    return result;
}

function renderKpiCards(items) {
    const total = items.length;
    const available = items.filter((x) => x.computedStatus === "available").length;
    const occupied = items.filter((x) => x.computedStatus === "occupied").length;
    const maintenance = items.filter((x) => x.computedStatus === "maintenance").length;
    const occupancyRate = total > 0 ? ((occupied / total) * 100).toFixed(1) : "0.0";
    const pctNum = total > 0 ? Math.min(100, Math.max(0, (occupied / total) * 100)) : 0;

    setText("statTotalRooms", String(total));
    setText("statAvailableRooms", String(available));
    setText("statOccupiedRooms", String(occupied));
    setText("statMaintenanceRooms", String(maintenance));
    setText("statOccupancyRate", `${occupancyRate}%`);

    setText("noteAvailableRooms", total > 0 ? `${((available / total) * 100).toFixed(1)}% quỹ phòng` : "Sẵn sàng đón khách");
    setText("noteOccupiedRooms", total > 0 ? `${occupancyRate}% đang lưu trú` : "Đang lưu trú / giữ phòng");
    setText("noteMaintenanceRooms", total > 0 ? `${((maintenance / total) * 100).toFixed(1)}% đang bảo dưỡng` : "Đang sửa chữa / bảo dưỡng");

    const bar = document.getElementById("occupancyProgressBar");
    if (bar) bar.style.width = `${pctNum}%`;
}

function buildTypeSummary(items) {
    const map = new Map();
    items.forEach((item) => {
        const name = item.type_name || "Standard";
        if (!map.has(name)) {
            map.set(name, { type_name: name, total: 0, available: 0, occupied: 0, maintenance: 0 });
        }
        const row = map.get(name);
        row.total += 1;
        if (item.computedStatus === "available") row.available += 1;
        else if (item.computedStatus === "occupied") row.occupied += 1;
        else if (item.computedStatus === "maintenance") row.maintenance += 1;
    });
    return Array.from(map.values());
}

function renderTypeChartAndTable(items) {
    const summary = buildTypeSummary(items);
    const tbody = document.getElementById("roomTypeStatsBody");

    if (tbody) {
        if (summary.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">Chưa có dữ liệu phòng.</td></tr>`;
        } else {
            tbody.innerHTML = summary.map((row) => {
                const rate = row.total > 0 ? ((row.occupied / row.total) * 100).toFixed(1) : "0.0";
                return `
                    <tr>
                        <td><strong>${escapeHtml(row.type_name)}</strong></td>
                        <td>${row.total}</td>
                        <td class="txt-green">${row.available}</td>
                        <td class="txt-purple">${row.occupied}</td>
                        <td class="txt-amber">${row.maintenance}</td>
                        <td><strong>${rate}%</strong></td>
                    </tr>
                `;
            }).join("");
        }
    }

    const canvas = document.getElementById("roomTypeStatusChart");
    if (canvas && typeof Chart !== "undefined") {
        const labels = summary.map((s) => s.type_name);
        if (typeBreakdownChart) typeBreakdownChart.destroy();
        typeBreakdownChart = new Chart(canvas.getContext("2d"), {
            type: "bar",
            data: {
                labels,
                datasets: [
                    {
                        label: "Đang trống",
                        data: summary.map((s) => s.available),
                        backgroundColor: "#10b981",
                        borderRadius: 6
                    },
                    {
                        label: "Đang có khách",
                        data: summary.map((s) => s.occupied),
                        backgroundColor: "#6366f1",
                        borderRadius: 6
                    },
                    {
                        label: "Đang bảo trì",
                        data: summary.map((s) => s.maintenance),
                        backgroundColor: "#f59e0b",
                        borderRadius: 6
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: "bottom" } },
                scales: {
                    x: { stacked: true },
                    y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }
                }
            }
        });
    }
}

function populateTypeFilterOptions(items) {
    const select = document.getElementById("roomTypeFilter");
    if (!select) return;

    const types = Array.from(new Set(items.map((x) => x.type_name).filter(Boolean)));
    const currentVal = types.includes(filterType) ? filterType : "all";
    filterType = currentVal;

    select.innerHTML = `<option value="all">Tất cả loại phòng</option>` + types
        .map((t) => `<option value="${escapeHtml(t)}" ${t === currentVal ? "selected" : ""}>${escapeHtml(t)}</option>`)
        .join("");
}

function syncActiveFilterUI() {
    document.querySelectorAll("#roomStatusPills .sp-btn").forEach((btn) => {
        btn.classList.toggle("active", (btn.dataset.status || "all") === filterStatus);
    });
    document.querySelectorAll(".rs-kpi-box[data-status]").forEach((box) => {
        const st = box.dataset.status || "all";
        box.classList.toggle("active", filterStatus !== "all" && st === filterStatus);
    });
}

function renderRoomsGrid(items) {
    const grid = document.getElementById("roomsInventoryGrid");
    if (!grid) return;

    const kw = normalizeText(searchKeyword);
    const filtered = items.filter((r) => {
        const matchStatus = filterStatus === "all" || r.computedStatus === filterStatus;
        const matchType = filterType === "all" || r.type_name === filterType;
        const matchKw = !kw || [
            r.room_number,
            r.type_name,
            r.floor_number ? `Tầng ${r.floor_number}` : "",
            r.statusLabel,
            r.guest_name
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(kw);

        return matchStatus && matchType && matchKw;
    });

    if (filtered.length === 0) {
        grid.innerHTML = `<p class="empty-msg">Không tìm thấy phòng phù hợp với bộ lọc hiện tại.</p>`;
        return;
    }

    const statusClassMap = {
        available: "is-available",
        occupied: "is-occupied",
        maintenance: "is-maintenance"
    };

    grid.innerHTML = filtered.map((r) => {
        const price = r.price_override ?? r.base_price ?? 0;
        const floorText = r.floor_number ? `Tầng ${r.floor_number}` : "Tầng -";
        const guestLine = r.guest_name ? `<div class="rm-guest"><i class="fa-regular fa-user"></i> ${escapeHtml(r.guest_name)}</div>` : "";

        return `
            <div class="room-tile ${statusClassMap[r.computedStatus] || ""}">
                <div class="rm-top">
                    <span class="rm-num">${escapeHtml(r.room_number || `P-${r.room_id}`)}</span>
                    <span class="rm-badge">${escapeHtml(r.statusLabel)}</span>
                </div>
                <div class="rm-type">${escapeHtml(r.type_name)}</div>
                <div class="rm-meta">
                    <span>${escapeHtml(floorText)}</span>
                    <strong>${formatVND(price)}</strong>
                </div>
                ${guestLine}
            </div>
        `;
    }).join("");
}

function updateRoomStatusView() {
    const computed = computeRoomStates(cachedRooms, cachedBookings);
    renderKpiCards(computed);
    renderTypeChartAndTable(computed);
    populateTypeFilterOptions(computed);
    syncActiveFilterUI();
    renderRoomsGrid(computed);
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
            // thử url tiếp theo
        }
    }
    return null;
}

async function syncRoomStatusData() {
    cachedRooms = buildFallbackRooms();
    cachedBookings = safeParseJSON("userBookings", []);
    updateRoomStatusView();

    const token = getToken();
    const headers = token
        ? { "Content-Type": "application/json", "Authorization": `Bearer ${token}` }
        : { "Content-Type": "application/json" };

    const [apiRooms, apiBookings] = await Promise.all([
        fetchArr([`${API_BASE_URL}/rooms`, `${API_BASE_URL}/room-types`], headers, ["data", "rooms", "room_types"]),
        fetchArr([`${API_BASE_URL}/bookings/all`, `${API_BASE_URL}/bookings`], headers, ["data", "bookings"])
    ]);

    if (Array.isArray(apiRooms) && apiRooms.length > 0) {
        if (apiRooms[0].room_number == null && (apiRooms[0].total_rooms != null || apiRooms[0].quantity != null)) {
            const expanded = [];
            let idCounter = 1;
            apiRooms.forEach((rt, idx) => {
                const qty = Number(rt.total_rooms ?? rt.quantity ?? 30);
                const tName = rt.type_name || rt.name || `Loại ${idx + 1}`;
                const prefix = tName.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "RM";
                for (let i = 1; i <= qty; i++) {
                    expanded.push({
                        room_id: idCounter++,
                        type_id: rt.type_id ?? idx + 1,
                        type_name: tName,
                        room_number: `${prefix}-${idx + 1}${String(i).padStart(2, "0")}`,
                        floor_number: idx + 1,
                        base_price: rt.base_price ?? rt.price ?? 0,
                        status: rt.status === "maintenance" ? "maintenance" : "available",
                        is_deleted: Boolean(rt.is_deleted)
                    });
                }
            });
            cachedRooms = expanded;
        } else {
            cachedRooms = apiRooms;
        }
    }

    if (Array.isArray(apiBookings)) {
        cachedBookings = apiBookings;
    }

    updateRoomStatusView();
}

document.addEventListener("DOMContentLoaded", function () {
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

    renderHeaderMeta(user);

    document.getElementById("btnLogout")?.addEventListener("click", function () {
        localStorage.removeItem("token");
        localStorage.removeItem("authToken");
        localStorage.removeItem("user");
        localStorage.removeItem("sunriseProfile");
        window.location.href = LOGIN_PAGE_URL;
    });

    document.getElementById("roomSearchInput")?.addEventListener("input", function () {
        searchKeyword = this.value || "";
        renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
    });

    document.getElementById("roomTypeFilter")?.addEventListener("change", function () {
        filterType = this.value || "all";
        renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
    });

    document.querySelectorAll("#roomStatusPills .sp-btn").forEach((btn) => {
        btn.addEventListener("click", function () {
            filterStatus = this.dataset.status || "all";
            syncActiveFilterUI();
            renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
        });
    });

    document.querySelectorAll(".rs-kpi-box[data-status]").forEach((box) => {
        box.addEventListener("click", function () {
            const clicked = this.dataset.status || "all";
            filterStatus = (filterStatus === clicked && clicked !== "all") ? "all" : clicked;
            syncActiveFilterUI();
            renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
        });
    });

    syncRoomStatusData();
});