const API_BASE = "http://localhost:5000/api";
const token = localStorage.getItem("token");

if (!token) {
    window.location.href = "../login.html";
}

function parseAmount(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    const cleaned = String(val).replace(/[^\d.-]/g, "");
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : 0;
}

function normalizeStatus(item) {
    const raw = String(item.booking_status || item.status || "pending").trim().toLowerCase();
    if (["cancelled", "canceled", "refunded", "da_huy"].includes(raw)) return "cancelled";
    if (["completed", "checked_out", "da_hoan_thanh"].includes(raw)) return "completed";
    if (["checked_in", "staying", "dang_luu_tru"].includes(raw)) return "staying";
    if (["confirmed", "paid", "approved", "da_xac_nhan"].includes(raw)) return "confirmed";
    return "pending";
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function getBookingKey(item) {
    return String(item.booking_code || item.booking_id || item.id || "");
}

function mergeBookings(apiList, localList) {
    const map = new Map();
    const safeApi = Array.isArray(apiList) ? apiList : [];
    const safeLocal = Array.isArray(localList) ? localList : [];

    safeLocal.forEach((item) => {
        const key = getBookingKey(item);
        if (key) {
            map.set(key, {
                ...item,
                booking_status: normalizeStatus(item),
                status: normalizeStatus(item)
            });
        }
    });

    safeApi.forEach((item) => {
        const key = getBookingKey(item);
        if (!key) return;
        const prev = map.get(key);
        const apiStatus = normalizeStatus(item);
        const prevStatus = prev ? normalizeStatus(prev) : "pending";

        if (prev && prevStatus === "pending" && apiStatus !== "pending") {
            map.set(key, { ...item, ...prev, booking_status: "pending", status: "pending" });
        } else {
            map.set(key, { ...(prev || {}), ...item, booking_status: apiStatus, status: apiStatus });
        }
    });

    return Array.from(map.values()).sort((a, b) => {
        const tA = new Date(a.created_at || a.check_in || 0).getTime() || 0;
        const tB = new Date(b.created_at || b.check_in || 0).getTime() || 0;
        return tB - tA;
    });
}

window.saveNewPendingBooking = function(rawBooking) {
    const existing = JSON.parse(localStorage.getItem("userBookings") || "[]");
    const list = Array.isArray(existing) ? existing : [];
    const code = rawBooking.booking_code || rawBooking.bookingCode || ("SR-" + Math.floor(100000 + Math.random() * 900000));

    const newItem = {
        booking_id: rawBooking.booking_id || rawBooking.bookingId || Date.now(),
        booking_code: code,
        room_name: rawBooking.room_name || rawBooking.roomName || "Phòng khách sạn Sunrise",
        room_type: rawBooking.room_type || rawBooking.roomType || "",
        check_in: rawBooking.check_in || rawBooking.checkIn || "",
        check_out: rawBooking.check_out || rawBooking.checkOut || "",
        adults: Number(rawBooking.adults || rawBooking.guest_count || 2),
        rooms_count: Math.max(1, Number(rawBooking.rooms_count || rawBooking.rooms || 1)),
        total_amount: parseAmount(rawBooking.total_amount ?? rawBooking.totalPrice ?? 0),
        image_url: rawBooking.image_url || rawBooking.image || "../assets/images/room-deluxe.jpg",
        booking_status: "pending",
        status: "pending",
        room_code: null,
        room_number: null,
        room_floor: null,
        created_at: new Date().toISOString()
    };

    const filtered = list.filter((x) => getBookingKey(x) !== code);
    filtered.unshift(newItem);
    localStorage.setItem("userBookings", JSON.stringify(filtered));
    return newItem;
};

function getAssignedRoomInfo(item, status) {
    if (status === "cancelled" || status === "pending") return null;
    const hasRoom = Boolean(item.room_code || item.room_number || item.roomNumber || item.room_floor || item.floor);
    const isConfirmed = ["confirmed", "staying", "completed"].includes(status);
    if (!isConfirmed && !hasRoom) return null;

    const bookingId = item.booking_id ?? item.id ?? "";
    const roomNumber = String(item.room_number || item.roomNumber || "302");
    const floorMatch = roomNumber.match(/\d+/);
    const derivedFloor = floorMatch ? `Tầng ${floorMatch[0][0]}` : "Tầng 3";

    return {
        code: item.room_code || (item.room_id ? `MP-${item.room_id}` : `MP-${String(bookingId).padStart(3, "0")}`),
        name: item.room_name || item.room_type || "Phòng khách sạn Sunrise",
        number: roomNumber,
        floor: item.room_floor || item.floor || derivedFloor
    };
}

document.addEventListener("DOMContentLoaded", () => {
    renderBookingHistory();
});

async function fetchBookings() {
    let localBookings = [];
    try {
        const parsed = JSON.parse(localStorage.getItem("userBookings") || "[]");
        if (Array.isArray(parsed)) localBookings = parsed;
    } catch {}

    let apiBookings = [];
    try {
        const response = await fetch(`${API_BASE}/bookings`, {
            headers: {
                "Authorization": `Bearer ${token}`
            }
        });
        if (response.ok) {
            const result = await response.json();
            apiBookings = Array.isArray(result)
                ? result
                : (Array.isArray(result.data) ? result.data : []);
        }
    } catch (error) {
        console.warn("Lỗi tải lịch sử đặt phòng từ API:", error);
    }

    const merged = mergeBookings(apiBookings, localBookings);
    localStorage.setItem("userBookings", JSON.stringify(merged));
    return merged;
}

async function renderBookingHistory() {
    const container = document.getElementById("bookingListContainer");
    if (!container) return;

    try {
        const bookings = await fetchBookings();

        if (!bookings.length) {
            container.innerHTML = `
                <div class="empty-history">
                    <i class="fa-regular fa-folder-open"></i>
                    <h3>Bạn chưa có lịch sử đặt phòng nào</h3>
                    <p style="color: #64748b; margin: 10px 0 20px;">Hãy khám phá các hạng phòng tuyệt vời của chúng tôi và đặt ngay nhé!</p>
                    <a href="search.html" style="background: var(--navy, #0b2545); color: #fff; padding: 10px 24px; border-radius: 6px; text-decoration: none; font-weight: 500;">Tìm phòng ngay</a>
                </div>
            `;
            return;
        }

        container.innerHTML = bookings.map(item => {
            const status = normalizeStatus(item);
            let statusBadge = '<span class="booking-status" style="background:#fef3c7; color:#b45309;">Đang chờ xác nhận</span>';

            if (status === "confirmed" || status === "staying" || status === "completed") {
                const label = status === "confirmed"
                    ? "Đã xác nhận"
                    : (status === "staying" ? "Đang lưu trú" : "Đã hoàn thành");
                statusBadge = `<span class="booking-status" style="background:#dcfce7; color:#15803d;">${label}</span>`;
            } else if (status === "cancelled") {
                statusBadge = '<span class="booking-status status-cancelled">Đã hủy & hoàn tiền</span>';
            }

            const bookingId = item.booking_id ?? item.id;
            const adultsCount = item.adults || item.guest_count || 2;
            const roomsCount = item.rooms_count || item.rooms || 1;
            const totalPrice = parseAmount(item.total_amount ?? item.totalPrice ?? 0);
            const roomName = item.room_name || item.room_type || "Phòng khách sạn Sunrise";
            const roomInfo = getAssignedRoomInfo(item, status);
            const checkIn = item.check_in ? String(item.check_in).split("T")[0] : "";
            const checkOut = item.check_out ? String(item.check_out).split("T")[0] : "";
            const imageUrl = item.image_url || item.image || "../assets/images/room-deluxe.jpg";
            const bookingIdCode = item.booking_code || `#SR-${bookingId}`;

            const roomInfoHtml = roomInfo
                ? `
                    <div style="margin: 8px 0; padding: 10px 12px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; font-size: 13px; color: #1e3a8a; line-height: 1.6;">
                        <div><strong>Mã phòng:</strong> ${escapeHtml(roomInfo.code)}</div>
                        <div><strong>Tên phòng:</strong> ${escapeHtml(roomInfo.name)}</div>
                        <div><strong>Số phòng:</strong> ${escapeHtml(roomInfo.number)}</div>
                        <div><strong>Tầng:</strong> ${escapeHtml(roomInfo.floor)}</div>
                    </div>
                `
                : `<p style="margin: 6px 0; font-size: 13px; color: #b45309;"><i class="fa-regular fa-clock" style="margin-right:5px;"></i><em>${status === "cancelled" ? "Đơn đã hủy và hoàn tiền về tài khoản người dùng" : "Đang chờ xác nhận từ Admin"}</em></p>`;

            return `
                <div class="booking-item-card">
                    <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(roomName)}">
                    <div class="booking-info">
                        ${statusBadge}
                        <h3>${escapeHtml(roomName)}</h3>
                        ${roomInfoHtml}
                        <p><i class="fa-regular fa-calendar" style="margin-right: 5px;"></i> Nhận phòng: <strong>${escapeHtml(checkIn)}</strong> — Trả phòng: <strong>${escapeHtml(checkOut)}</strong></p>
                        <p><i class="fa-solid fa-users" style="margin-right: 5px;"></i> Số khách: <strong>${escapeHtml(adultsCount)} người lớn</strong> · Số lượng: <strong>${escapeHtml(roomsCount)} phòng</strong></p>
                        <p style="font-size: 12px; color: #94a3b8;">Mã đặt phòng: ${escapeHtml(bookingIdCode)}</p>
                    </div>
                    <div class="booking-action-col">
                        <div>
                            <span style="font-size: 12px; color: #64748b; display: block;">Tổng tiền</span>
                            <strong style="font-size: 18px; color: #dc2626; font-family: 'Playfair Display', serif;">${totalPrice.toLocaleString("vi-VN")}đ</strong>
                        </div>
                    </div>
                </div>
            `;
        }).join("");
    } catch (error) {
        console.error("Lỗi tải lịch sử đặt phòng:", error);
        container.innerHTML = `<p style="text-align:center; color: #dc2626; padding: 20px;">Không thể tải dữ liệu từ máy chủ.</p>`;
    }
}