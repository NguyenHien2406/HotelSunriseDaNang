// =========================================
// SUNRISE HOTEL - ROOM DETAIL JAVASCRIPT (MYSQL API & AUTH)
// =========================================

const API_BASE = "http://localhost:5000/api";

const menuToggle = document.getElementById("menuToggle");
const navMenu = document.getElementById("navMenu");

if (menuToggle && navMenu) {
    menuToggle.addEventListener("click", () => {
        navMenu.classList.toggle("show");
    });
}

const urlParams = new URLSearchParams(window.location.search);
const roomType = urlParams.get("type") || "deluxe";

const roomsDataMap = {
    standard: {
        category: "PHÒNG TIÊU CHUẨN",
        name: "Phòng tiêu chuẩn",
        price: 850000,
        desc: "Không gian ấm cúng, thiết kế tinh tế với đầy đủ tiện nghi cơ bản, hướng nhìn thành phố. Phù hợp cho khách du lịch một mình hoặc cặp đôi.",
        specs: { size: "28 m²", bed: "1 giường đôi", capacity: "2 người lớn" },
        images: [
            { main: "../assets/images/room-standard.jpg", thumb: "../assets/images/room-standard.jpg" },
            { main: "../assets/images/room-standard1.jpg", thumb: "../assets/images/room-standard1.jpg" },
            { main: "../assets/images/room-standard2.jpg", thumb: "../assets/images/room-standard2.jpg" },
            { main: "../assets/images/room-standard3.jpg", thumb: "../assets/images/room-standard3.jpg" }
        ]
    },
    premium: {
        category: "PHÒNG CAO CẤP",
        name: "Phòng cao cấp",
        price: 1200000,
        desc: "Không gian rộng rãi, nội thất gỗ sang trọng cùng cửa sổ lớn đón ánh sáng tự nhiên, mang lại cảm giác thư thái tuyệt đối.",
        specs: { size: "32 m²", bed: "1 giường cỡ lớn", capacity: "2 người lớn · 1 trẻ em" },
        images: [
            { main: "../assets/images/room-premium.jpg", thumb: "../assets/images/room-premium.jpg" },
            { main: "../assets/images/room-premium1.jpg", thumb: "../assets/images/room-premium1.jpg" },
            { main: "../assets/images/room-premium2.jpg", thumb: "../assets/images/room-premium2.jpg" },
            { main: "../assets/images/room-premium3.jpg", thumb: "../assets/images/room-premium3.jpg" }
        ]
    },
    deluxe: {
        category: "PHÒNG DELUXE",
        name: "Phòng Deluxe",
        price: 1600000,
        desc: "Tầm nhìn hướng biển tuyệt đẹp, mang đến trải nghiệm nghỉ dưỡng trọn vẹn tại Đà Nẵng.",
        specs: { size: "35 m²", bed: "1 giường lớn (1.8m)", capacity: "2 người lớn · 1 trẻ em" },
        images: [
            { main: "../assets/images/room-deluxe.jpg", thumb: "../assets/images/room-deluxe.jpg" },
            { main: "../assets/images/room-deluxe1.jpg", thumb: "../assets/images/room-deluxe1.jpg" },
            { main: "../assets/images/room-deluxe2.jpg", thumb: "../assets/images/room-deluxe2.jpg" },
            { main: "../assets/images/room-deluxe3.jpg", thumb: "../assets/images/room-deluxe3.jpg" }
        ]
    },
    suite: {
        category: "PHÒNG SUITE",
        name: "Phòng Suite",
        price: 2000000,
        desc: "Trải nghiệm nghỉ dưỡng cao cấp, đỉnh cao của sự sang trọng với phòng khách riêng biệt và ban công rộng hướng trực diện biển.",
        specs: { size: "55 m²", bed: "2 giường lớn", capacity: "4 người lớn" },
        images: [
            { main: "../assets/images/room-suite.jpg", thumb: "../assets/images/room-suite.jpg" },
            { main: "../assets/images/room-suite1.jpg", thumb: "../assets/images/room-suite1.jpg" },
            { main: "../assets/images/room-suite2.jpg", thumb: "../assets/images/room-suite2.jpg" },
            { main: "../assets/images/room-suite3.jpg", thumb: "../assets/images/room-suite3.jpg" }
        ]
    }
};

let currentRoom = roomsDataMap[roomType] || roomsDataMap["deluxe"];
let galleryImages = currentRoom.images;
let roomPrice = currentRoom.price;

let currentImageIndex = 0;
const mainImage = document.getElementById("mainImage");
const thumbnails = document.querySelectorAll(".thumbnail");
const imageCounter = document.getElementById("imageCounter");

function parseAmount(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    const cleaned = String(val).replace(/[^\d.-]/g, "");
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : 0;
}

function getLocalWalletBalance() {
    try {
        const raw = JSON.parse(localStorage.getItem("sunriseWallet") || "0");
        if (typeof raw === "object" && raw !== null) return parseAmount(raw.balance ?? 0);
        return parseAmount(raw);
    } catch {
        return 0;
    }
}

function setLocalWalletBalance(newBalance) {
    const safeBalance = Math.max(0, parseAmount(newBalance));
    try {
        const raw = JSON.parse(localStorage.getItem("sunriseWallet") || "0");
        if (typeof raw === "object" && raw !== null) {
            localStorage.setItem("sunriseWallet", JSON.stringify({ ...raw, balance: safeBalance }));
        } else {
            localStorage.setItem("sunriseWallet", JSON.stringify(safeBalance));
        }
    } catch {
        localStorage.setItem("sunriseWallet", JSON.stringify(safeBalance));
    }
}

function appendWalletTx(description, amount) {
    try {
        const txs = JSON.parse(localStorage.getItem("userWalletTxs") || "[]");
        const list = Array.isArray(txs) ? txs : [];
        list.unshift({
            code: `PAY-${Date.now().toString().slice(-6)}`,
            description,
            amount: `-${Number(amount).toLocaleString("vi-VN")}đ`,
            date: new Date().toLocaleString("vi-VN"),
            status: "Thành công"
        });
        localStorage.setItem("userWalletTxs", JSON.stringify(list));
    } catch {}
}

function savePendingBookingLocal(bookingPayload, apiResult) {
    try {
        const existing = JSON.parse(localStorage.getItem("userBookings") || "[]");
        const list = Array.isArray(existing) ? existing : [];
        const code = apiResult?.bookingCode || apiResult?.booking_code || ("SR-" + Math.floor(100000 + Math.random() * 900000));

        const newBooking = {
            booking_id: apiResult?.bookingId || apiResult?.booking_id || Date.now(),
            booking_code: code,
            user_id: bookingPayload.user_id,
            room_name: bookingPayload.roomName,
            room_type: currentRoom.category,
            check_in: bookingPayload.checkIn,
            check_out: bookingPayload.checkOut,
            adults: bookingPayload.adults,
            children: bookingPayload.children,
            rooms_count: bookingPayload.rooms,
            total_amount: bookingPayload.totalPrice,
            image_url: bookingPayload.image,
            booking_status: "pending",
            status: "pending",
            room_code: null,
            room_number: null,
            room_floor: null,
            created_at: new Date().toISOString()
        };

        const filtered = list.filter((item) => String(item.booking_code || item.booking_id || item.id) !== String(code));
        filtered.unshift(newBooking);
        localStorage.setItem("userBookings", JSON.stringify(filtered));
    } catch {}
}

async function applyWalletDeduction(token, deductAmount, apiRemainingBalance) {
    if (apiRemainingBalance !== undefined && apiRemainingBalance !== null && apiRemainingBalance !== "") {
        const parsedRemaining = Math.max(0, parseAmount(apiRemainingBalance));
        setLocalWalletBalance(parsedRemaining);
        return parsedRemaining;
    }

    const deductedLocal = Math.max(0, getLocalWalletBalance() - Number(deductAmount || 0));
    setLocalWalletBalance(deductedLocal);

    try {
        const res = await fetch(`${API_BASE}/wallet`, {
            headers: { "Authorization": `Bearer ${token}` }
        });
        if (res.ok) {
            const json = await res.json();
            const rawBal = json?.balance ?? json?.data?.balance;
            if (rawBal !== undefined && rawBal !== null) {
                const serverBalance = Math.max(0, parseAmount(rawBal));
                if (serverBalance < deductedLocal) {
                    setLocalWalletBalance(serverBalance);
                    return serverBalance;
                }
            }
        }
    } catch {}

    return deductedLocal;
}

function showImage(index) {
    if (index < 0) index = galleryImages.length - 1;
    if (index >= galleryImages.length) index = 0;

    currentImageIndex = index;
    if (mainImage && galleryImages[index]) {
        mainImage.src = galleryImages[index].main;
    }

    thumbnails.forEach((thumbnail, i) => {
        if (galleryImages[i]) {
            thumbnail.src = galleryImages[i].thumb;
            thumbnail.style.display = "block";
            thumbnail.classList.toggle("active", i === index);
        } else {
            thumbnail.style.display = "none";
        }
    });

    if (imageCounter) {
        imageCounter.textContent = `${index + 1} / ${galleryImages.length}`;
    }

    const lightboxImage = document.getElementById("lightboxImage");
    const lightboxCounter = document.getElementById("lightboxCounter");
    if (lightboxImage && galleryImages[index]) lightboxImage.src = galleryImages[index].main;
    if (lightboxCounter) lightboxCounter.textContent = `${index + 1} / ${galleryImages.length}`;
}

thumbnails.forEach((thumbnail, index) => {
    thumbnail.addEventListener("click", () => {
        if (galleryImages[index]) showImage(index);
    });
});

const prevBtn = document.getElementById("prevImage");
const nextBtn = document.getElementById("nextImage");
if (prevBtn) prevBtn.addEventListener("click", () => showImage(currentImageIndex - 1));
if (nextBtn) nextBtn.addEventListener("click", () => showImage(currentImageIndex + 1));

const lightbox = document.getElementById("lightbox");
const zoomBtn = document.getElementById("zoomImage");
const closeLightboxBtn = document.getElementById("closeLightbox");

function openLightbox() {
    if (!lightbox) return;
    showImage(currentImageIndex);
    lightbox.classList.add("show");
    document.body.style.overflow = "hidden";
}

function closeLightbox() {
    if (!lightbox) return;
    lightbox.classList.remove("show");
    document.body.style.overflow = "";
}

if (zoomBtn) zoomBtn.addEventListener("click", openLightbox);
if (mainImage) mainImage.addEventListener("click", openLightbox);
if (closeLightboxBtn) closeLightboxBtn.addEventListener("click", closeLightbox);

const lbPrev = document.getElementById("lightboxPrev");
const lbNext = document.getElementById("lightboxNext");
if (lbPrev) lbPrev.addEventListener("click", () => showImage(currentImageIndex - 1));
if (lbNext) lbNext.addEventListener("click", () => showImage(currentImageIndex + 1));

if (lightbox) {
    lightbox.addEventListener("click", (event) => {
        if (event.target === lightbox) closeLightbox();
    });
}

document.addEventListener("keydown", (event) => {
    if (!lightbox || !lightbox.classList.contains("show")) return;
    if (event.key === "Escape") closeLightbox();
    if (event.key === "ArrowLeft") showImage(currentImageIndex - 1);
    if (event.key === "ArrowRight") showImage(currentImageIndex + 1);
});

const guestTrigger = document.getElementById("guestTrigger");
const guestDropdown = document.getElementById("guestDropdown");
const guestDone = document.getElementById("guestDone");
const guestData = { adults: 2, children: 0, rooms: 1 };

if (guestTrigger && guestDropdown) {
    guestTrigger.addEventListener("click", (event) => {
        event.stopPropagation();
        guestDropdown.classList.toggle("show");
    });

    guestDropdown.addEventListener("click", (event) => {
        event.stopPropagation();
    });

    document.addEventListener("click", () => {
        guestDropdown.classList.remove("show");
    });
}

if (guestDone) {
    guestDone.addEventListener("click", () => {
        if (guestDropdown) guestDropdown.classList.remove("show");
        updateGuestSummary();
    });
}

document.querySelectorAll(".counter button").forEach(button => {
    button.addEventListener("click", () => {
        const type = button.dataset.type;
        if (!type) return;
        const change = Number(button.dataset.change);
        const minimum = type === "children" ? 0 : 1;
        const nextValue = guestData[type] + change;

        if (nextValue < minimum || nextValue > 10) return;

        guestData[type] = nextValue;
        const valEl = document.getElementById(`${type}Value`);
        if (valEl) valEl.textContent = nextValue;

        updateGuestSummary();
        calculatePrice();
    });
});

function updateGuestSummary() {
    const summary = document.getElementById("guestSummary");
    if (summary) {
        summary.textContent = `${guestData.adults} người lớn · ${guestData.children} trẻ em · ${guestData.rooms} phòng`;
    }
}

const checkIn = document.getElementById("checkIn");
const checkOut = document.getElementById("checkOut");

function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

const today = new Date();
today.setHours(0, 0, 0, 0);
const tomorrow = addDays(today, 1);
const dayAfterTomorrow = addDays(today, 2);

if (checkIn && checkOut) {
    checkIn.min = formatDate(today);
    checkIn.value = formatDate(tomorrow);
    checkOut.min = formatDate(dayAfterTomorrow);
    checkOut.value = formatDate(dayAfterTomorrow);
}

function calculatePrice() {
    if (!checkIn || !checkOut) return;
    const start = checkIn.value;
    const end = checkOut.value;

    const nightCountEl = document.getElementById("nightCount");
    const totalPriceEl = document.getElementById("totalPrice");

    if (!start || !end) {
        if (nightCountEl) nightCountEl.textContent = "Chưa chọn";
        if (totalPriceEl) totalPriceEl.textContent = "Chưa xác định";
        return;
    }

    const startDate = new Date(start + "T00:00:00");
    const endDate = new Date(end + "T00:00:00");
    const nights = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));

    if (nights <= 0) {
        if (nightCountEl) nightCountEl.textContent = "Không hợp lệ";
        if (totalPriceEl) totalPriceEl.textContent = "Chưa xác định";
        return;
    }

    const total = roomPrice * nights * guestData.rooms;

    if (nightCountEl) nightCountEl.textContent = `${nights} đêm`;
    if (totalPriceEl) totalPriceEl.textContent = total.toLocaleString("vi-VN") + "đ";
}

function applyRoomViewData() {
    const categoryEl = document.querySelector(".room-category");
    const titleEl = document.querySelector(".room-information h2");
    const descEl = document.querySelector(".room-short-description");
    const breadcrumbSpan = document.querySelector(".breadcrumb span");

    if (categoryEl) categoryEl.textContent = currentRoom.category;
    if (titleEl) titleEl.textContent = currentRoom.name;
    if (descEl) descEl.textContent = currentRoom.desc;
    if (breadcrumbSpan) breadcrumbSpan.textContent = currentRoom.name;

    const specsItems = document.querySelectorAll(".room-specs .spec-item");
    if (specsItems.length >= 3) {
        specsItems[0].querySelector("strong").textContent = currentRoom.specs.size;
        specsItems[1].querySelector("strong").textContent = currentRoom.specs.bed;
        specsItems[2].querySelector("strong").textContent = currentRoom.specs.capacity;
    }

    const priceDisplay = document.querySelector(".price-summary strong");
    if (priceDisplay) priceDisplay.textContent = roomPrice.toLocaleString("vi-VN") + "đ";

    const mobilePrice = document.querySelector(".room-price-mobile strong");
    if (mobilePrice) mobilePrice.innerHTML = `${roomPrice.toLocaleString("vi-VN")}đ <small>/ đêm</small>`;

    calculatePrice();
}

async function syncRoomPriceFromApi() {
    try {
        const res = await fetch(`${API_BASE}/room-types`);
        if (!res.ok) return;
        const json = await res.json();
        const list = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
        if (!list.length) return;

        const keyAliases = {
            standard: ["standard", "tiêu chuẩn", "tieu chuan"],
            premium: ["superior", "premium", "cao cấp", "cao cap"],
            deluxe: ["deluxe"],
            suite: ["suite"]
        };
        const aliases = keyAliases[roomType] || [roomType];

        const matched = list.find((rt) => {
            const name = String(rt.type_name || rt.name || "").trim().toLowerCase();
            return aliases.some((a) => name.includes(a));
        });

        if (matched) {
            const apiPrice = Number(matched.base_price ?? matched.price);
            if (Number.isFinite(apiPrice) && apiPrice > 0) {
                roomPrice = apiPrice;
                currentRoom.price = apiPrice;
            }
            if (matched.description) {
                currentRoom.desc = matched.description;
            }
            applyRoomViewData();
        }
    } catch {}
}

if (checkIn) {
    checkIn.addEventListener("change", () => {
        const selectedDate = new Date(checkIn.value + "T00:00:00");
        checkOut.min = formatDate(addDays(selectedDate, 1));
        if (!checkOut.value || checkOut.value <= checkIn.value) {
            checkOut.value = formatDate(addDays(selectedDate, 1));
        }
        calculatePrice();
    });
}

if (checkOut) {
    checkOut.addEventListener("change", calculatePrice);
}

const bookNowBtn = document.getElementById("bookNow");
if (bookNowBtn) {
    bookNowBtn.addEventListener("click", async () => {
        const token = localStorage.getItem("token");
        const user = JSON.parse(localStorage.getItem("user") || "{}");

        if (!token) {
            alert("Vui lòng đăng nhập trước khi đặt phòng!");
            window.location.href = "../login.html";
            return;
        }

        if (!checkIn.value || !checkOut.value) {
            alert("Vui lòng chọn ngày nhận phòng và trả phòng!");
            return;
        }

        if (checkOut.value <= checkIn.value) {
            alert("Ngày trả phòng phải sau ngày nhận phòng!");
            return;
        }

        const startDate = new Date(checkIn.value + "T00:00:00");
        const endDate = new Date(checkOut.value + "T00:00:00");
        const nights = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24));
        const totalPriceValue = roomPrice * guestData.rooms * nights;

        const bookingData = {
            user_id: user.user_id ?? user.id ?? null,
            roomName: currentRoom.name,
            room_name: currentRoom.name,
            image: currentRoom.images[0].main,
            image_url: currentRoom.images[0].main,
            checkIn: checkIn.value,
            checkOut: checkOut.value,
            check_in: checkIn.value,
            check_out: checkOut.value,
            adults: guestData.adults,
            children: guestData.children,
            rooms: guestData.rooms,
            rooms_count: guestData.rooms,
            totalPrice: totalPriceValue,
            total_amount: totalPriceValue,
            booking_status: "pending",
            status: "pending"
        };

        try {
            const response = await fetch(`${API_BASE}/bookings`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify(bookingData)
            });

            const result = await response.json();

            if (response.ok && result.success !== false) {
                savePendingBookingLocal(bookingData, result);
                appendWalletTx(`Đặt phòng ${currentRoom.name} (${checkIn.value} - ${checkOut.value})`, totalPriceValue);
                await applyWalletDeduction(token, totalPriceValue, result.remainingBalance ?? result.balance);
                alert("Đặt phòng thành công! Tiền đã được trừ và đơn đang chờ xác nhận.");
                window.location.href = "my_booking.html";
            } else {
                alert(result.message || "Đặt phòng thất bại!");
            }
        } catch (error) {
            console.error("Lỗi kết nối đặt phòng:", error);
            alert("Không thể kết nối đến máy chủ.");
        }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    const token = localStorage.getItem("token");
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const displayName = user.full_name || user.fullName || user.fullname || user.username;

    if (token && displayName) {
        const authButtons = document.querySelector(".header-right, .nav-right, .auth-buttons, .header-actions");
        if (authButtons) {
            authButtons.innerHTML = `
                <a href="profile.html" style="display: flex; align-items: center; gap: 8px; text-decoration: none; color: var(--navy, #0b2545); font-weight: 600;">
                    <i class="fa-solid fa-user-circle" style="font-size: 20px;"></i>
                    <span>${displayName}</span>
                </a>
            `;
        }
    }

    applyRoomViewData();
    showImage(0);
    syncRoomPriceFromApi();
});