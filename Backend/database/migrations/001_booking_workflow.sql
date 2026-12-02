-- Run once against the HotelSunrise database before starting the booking workflow API.
ALTER TABLE bookings
    ADD COLUMN customer_note VARCHAR(1000) NULL,
    ADD COLUMN cancellation_reason VARCHAR(500) NULL,
    ADD KEY idx_booking_room_dates_status (room_name, booking_status, check_in, check_out);

CREATE TABLE IF NOT EXISTS booking_status_history (
    history_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    booking_id BIGINT UNSIGNED NOT NULL,
    status VARCHAR(32) NOT NULL,
    note VARCHAR(500) NULL,
    changed_by BIGINT UNSIGNED NULL,
    changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (history_id),
    KEY idx_booking_status_history_booking_time (booking_id, changed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO booking_status_history (booking_id, status, note, changed_by, changed_at)
SELECT b.booking_id, b.booking_status, 'Trạng thái hiện tại khi triển khai lịch sử đơn.', NULL, COALESCE(b.created_at, NOW())
FROM bookings b
WHERE NOT EXISTS (
    SELECT 1 FROM booking_status_history h WHERE h.booking_id = b.booking_id
);
