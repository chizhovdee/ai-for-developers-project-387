CREATE TRIGGER bookings_no_overlap_insert
BEFORE INSERT ON bookings
WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM bookings
  WHERE status = 'confirmed' AND startsAt < NEW.endsAt AND endsAt > NEW.startsAt
)
BEGIN
  SELECT RAISE(ABORT, 'BOOKING_OVERLAP');
END;

CREATE TRIGGER bookings_no_overlap_update
BEFORE UPDATE ON bookings
WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM bookings
  WHERE id != OLD.id AND status = 'confirmed'
    AND startsAt < NEW.endsAt AND endsAt > NEW.startsAt
)
BEGIN
  SELECT RAISE(ABORT, 'BOOKING_OVERLAP');
END;
