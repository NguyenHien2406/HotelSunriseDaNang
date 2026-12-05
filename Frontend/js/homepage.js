// =========================================
// HOTEL SUNRISE - HOMEPAGE JAVASCRIPT
// =========================================

(function () {
    "use strict";

    const API_BASE_URL = "http://localhost:5000/api";

    function safeParseJSON(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    }

    function getNormalizedUser() {
        const u = safeParseJSON("user", null) || safeParseJSON("sunriseProfile", null);
        if (!u || typeof u !== "object") return null;

        const displayName = u.full_name || u.fullName || u.fullname || u.username || "Tài khoản";
        return {
            ...u,
            user_id: u.user_id ?? u.id ?? null,
            displayName
        };
    }

    function clearSessionStorage() {
        [
            "token",
            "user",
            "sunriseProfile",
            "userBookings",
            "sunriseWallet",
            "userPayments",
            "userWalletTxs"
        ].forEach((key) => localStorage.removeItem(key));
    }

    // 1. Mobile navigation menu
    const menuToggle = document.getElementById("menuToggle");
    const navMenu = document.getElementById("navMenu");

    if (menuToggle && navMenu) {
        menuToggle.addEventListener("click", function () {
            navMenu.classList.toggle("show");
        });

        document.querySelectorAll(".nav-menu > a").forEach(function (link) {
            link.addEventListener("click", function () {
                navMenu.classList.remove("show");
            });
        });
    }

    // 2. Check-in / Check-out date constraints
    const checkin = document.getElementById("checkin");
    const checkout = document.getElementById("checkout");

    if (checkin && checkout) {
        const today = new Date();
        const localToday = new Date(
            today.getTime() - today.getTimezoneOffset() * 60000
        ).toISOString().split("T")[0];

        checkin.min = localToday;
        checkout.min = localToday;

        checkin.addEventListener("change", function () {
            checkout.min = checkin.value;

            if (checkout.value && checkout.value <= checkin.value) {
                checkout.value = "";
            }
        });
    }

    // 3. Guest & room counter popup
    const guestTrigger = document.getElementById("guestTrigger");
    const guestPopup = document.getElementById("guestPopup");
    const guestDone = document.getElementById("guestDone");
    const guestSummary = document.getElementById("guestSummary");

    const guestCounts = {
        adults: 2,
        children: 0,
        rooms: 1
    };

    function updateGuestSummary() {
        if (!guestSummary) return;
        const totalGuests = guestCounts.adults + guestCounts.children;
        guestSummary.textContent = `${totalGuests} khách · ${guestCounts.rooms} phòng`;
    }

    function updateGuestCount(type, step) {
        const minimums = {
            adults: 1,
            children: 0,
            rooms: 1
        };

        const maximums = {
            adults: 20,
            children: 10,
            rooms: 10
        };

        guestCounts[type] += step;

        if (guestCounts[type] < minimums[type]) {
            guestCounts[type] = minimums[type];
        }

        if (guestCounts[type] > maximums[type]) {
            guestCounts[type] = maximums[type];
        }

        const valueEl = document.getElementById(type + "Value");
        if (valueEl) {
            valueEl.textContent = guestCounts[type];
        }

        updateGuestSummary();
    }

    if (guestTrigger && guestPopup) {
        guestTrigger.addEventListener("click", function (event) {
            event.stopPropagation();
            guestPopup.classList.toggle("open");
            guestTrigger.classList.toggle(
                "active",
                guestPopup.classList.contains("open")
            );
        });

        guestPopup.addEventListener("click", function (event) {
            event.stopPropagation();
        });

        document.querySelectorAll("[data-counter]").forEach(function (button) {
            button.addEventListener("click", function () {
                const type = button.dataset.counter;
                const step = Number(button.dataset.step);
                if (type && !Number.isNaN(step)) {
                    updateGuestCount(type, step);
                }
            });
        });

        if (guestDone) {
            guestDone.addEventListener("click", function () {
                guestPopup.classList.remove("open");
                guestTrigger.classList.remove("active");
            });
        }

        document.addEventListener("click", function () {
            guestPopup.classList.remove("open");
            guestTrigger.classList.remove("active");
        });
    }

    // 4. Booking search form -> redirect with query params
    const bookingForm = document.getElementById("bookingForm");

    if (bookingForm) {
        bookingForm.addEventListener("submit", function (event) {
            event.preventDefault();

            if (checkin && checkout && checkin.value && checkout.value && checkout.value <= checkin.value) {
                alert("Ngày trả phòng phải sau ngày nhận phòng!");
                return;
            }

            const params = new URLSearchParams();
            if (checkin?.value) params.set("checkin", checkin.value);
            if (checkout?.value) params.set("checkout", checkout.value);
            params.set("adults", String(guestCounts.adults));
            params.set("children", String(guestCounts.children));
            params.set("rooms", String(guestCounts.rooms));

            if (document.getElementById("businessTrip")?.checked) {
                params.set("businessTrip", "1");
            }
            if (document.getElementById("withPet")?.checked) {
                params.set("withPet", "1");
            }

            window.location.href = `./Frontend/user/search.html?${params.toString()}`;
        });
    }

    // 5. Hero banner slider
    const hero = document.querySelector(".hero");
    const heroPrev = document.getElementById("heroPrev");
    const heroNext = document.getElementById("heroNext");

    const heroImages = [
        "Frontend/assets/images/danang-hero.jpg",
        "Frontend/assets/images/danang-hero-2.jpg"
    ];

    let currentHero = 0;

    function changeHero(direction) {
        if (!hero || heroImages.length === 0) return;
        currentHero = (currentHero + direction + heroImages.length) % heroImages.length;

        hero.style.backgroundImage =
            `linear-gradient(rgba(9, 34, 68, 0.18), rgba(9, 34, 68, 0.3)),
             url("${heroImages[currentHero]}")`;
    }

    if (heroPrev && heroNext) {
        heroPrev.addEventListener("click", function () {
            changeHero(-1);
        });

        heroNext.addEventListener("click", function () {
            changeHero(1);
        });
    }

    // 6. Featured room card image carousel & DB price sync
    const roomImages = {
        standard: [
            "Frontend/assets/images/room-standard.jpg",
            "Frontend/assets/images/room-standard1.jpg",
            "Frontend/assets/images/room-standard2.jpg",
            "Frontend/assets/images/room-standard3.jpg"
        ],
        premium: [
            "Frontend/assets/images/room-premium.jpg",
            "Frontend/assets/images/room-premium1.jpg",
            "Frontend/assets/images/room-premium2.jpg",
            "Frontend/assets/images/room-premium3.jpg"
        ],
        deluxe: [
            "Frontend/assets/images/room-deluxe.jpg",
            "Frontend/assets/images/room-deluxe1.jpg",
            "Frontend/assets/images/room-deluxe2.jpg",
            "Frontend/assets/images/room-deluxe3.jpg"
        ],
        suite: [
            "Frontend/assets/images/room-suite.jpg",
            "Frontend/assets/images/room-suite1.jpg",
            "Frontend/assets/images/room-suite2.jpg",
            "Frontend/assets/images/room-suite3.jpg"
        ]
    };

    const roomTypeAliases = {
        standard: ["standard", "tiêu chuẩn", "tieu chuan"],
        premium: ["superior", "premium", "cao cấp", "cao cap"],
        deluxe: ["deluxe"],
        suite: ["suite"]
    };

    document.querySelectorAll(".room-card").forEach(function (card) {
        const image = card.querySelector("img");
        const arrow = card.querySelector(".room-arrow");

        if (!image || !arrow) return;

        const roomType = Object.keys(roomImages).find(function (type) {
            return (image.getAttribute("src") || "").includes(`room-${type}`);
        });

        if (!roomType) return;

        const images = roomImages[roomType];
        let currentIndex = 0;

        arrow.addEventListener("click", function (event) {
            event.preventDefault();
            currentIndex = (currentIndex + 1) % images.length;
            image.src = images[currentIndex];
        });
    });

    async function syncFeaturedRoomsFromApi() {
        try {
            const res = await fetch(`${API_BASE_URL}/room-types`);
            if (!res.ok) return;
            const json = await res.json();
            const list = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
            if (!list.length) return;

            document.querySelectorAll(".room-list .room-card").forEach(function (card) {
                const href = (card.getAttribute("href") || "").toLowerCase();
                const typeKey = Object.keys(roomTypeAliases).find(function (key) {
                    return href.includes(`type=${key}`);
                });
                if (!typeKey) return;

                const aliases = roomTypeAliases[typeKey];
                const matched =
                    list.find(function (rt) {
                        return aliases.includes(String(rt.type_name || rt.name || "").trim().toLowerCase());
                    }) ||
                    list.find(function (rt) {
                        return aliases.some(function (alias) {
                            return String(rt.type_name || rt.name || "").trim().toLowerCase().includes(alias);
                        });
                    });

                if (!matched) return;

                const priceVal = Number(matched.base_price ?? matched.price);
                const priceStrong = card.querySelector(".room-price strong");
                if (priceStrong && Number.isFinite(priceVal) && priceVal > 0) {
                    priceStrong.textContent = Math.round(priceVal).toLocaleString("vi-VN") + "đ";
                }

                const descEl = card.querySelector(".room-info p");
                if (descEl && matched.description) {
                    descEl.textContent = matched.description;
                }
            });
        } catch {
            // Giữ giá mặc định nếu chưa kết nối được API
        }
    }

    // 7. Navbar account state & logout
    document.addEventListener("DOMContentLoaded", function () {
        const authContainer = document.getElementById("authMenuContainer");
        const token = localStorage.getItem("token");
        const user = getNormalizedUser();

        if (token && user && authContainer) {
            const displayName = user.displayName;
            const firstLetter = displayName.charAt(0).toUpperCase();
            const isAdmin = String(user.role || "").toLowerCase() === "admin";
            const profileHref = isAdmin
                ? "./Frontend/admin/dashboard.html"
                : "./Frontend/user/profile.html";

            authContainer.innerHTML = `
                <div class="user-account-wrapper" style="position: relative; display: inline-block;">
                    <a href="${profileHref}" id="accountProfileLink" style="display: flex; align-items: center; gap: 8px; text-decoration: none; background: #f0f4f8; padding: 5px 12px; border-radius: 30px; transition: background 0.3s;">
                        <div style="width: 32px; height: 32px; background-color: #092244; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 14px;">
                            ${firstLetter}
                        </div>
                        <span style="font-weight: 500; color: #092244; font-size: 14px;">${displayName}</span>
                    </a>
                </div>
                <button type="button" id="navLogoutBtn" style="padding: 6px 12px; background-color: #dc2626; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px; font-weight: 500;">Đăng xuất</button>
            `;

            const logoutBtn = document.getElementById("navLogoutBtn");
            if (logoutBtn) {
                logoutBtn.addEventListener("click", function () {
                    clearSessionStorage();
                    alert("Đăng xuất thành công!");
                    window.location.reload();
                });
            }
        }

        syncFeaturedRoomsFromApi();
    });
})();