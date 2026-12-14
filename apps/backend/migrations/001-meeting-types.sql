CREATE TABLE meeting_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  durationMinutes INTEGER NOT NULL CHECK(durationMinutes BETWEEN 5 AND 480 AND durationMinutes % 5 = 0)
) STRICT;
