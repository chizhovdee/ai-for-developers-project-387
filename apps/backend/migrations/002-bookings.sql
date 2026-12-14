ALTER TABLE meeting_types ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0, 1));

CREATE TABLE bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meetingTypeId INTEGER NOT NULL REFERENCES meeting_types(id),
  startsAt INTEGER NOT NULL CHECK(startsAt > 0),
  endsAt INTEGER NOT NULL CHECK(endsAt > startsAt),
  guestName TEXT NOT NULL CHECK(length(guestName) BETWEEN 1 AND 100),
  guestEmail TEXT NOT NULL CHECK(length(guestEmail) BETWEEN 1 AND 254),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 2000),
  status TEXT NOT NULL CHECK(status IN ('confirmed', 'cancelled')),
  requestId TEXT NOT NULL UNIQUE
) STRICT;

CREATE INDEX bookings_occupied ON bookings(startsAt, endsAt) WHERE status = 'confirmed';
