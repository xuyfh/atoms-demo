CREATE TABLE guest_generations (
  id TEXT PRIMARY KEY,
  visitor TEXT NOT NULL,
  network TEXT,
  started INTEGER NOT NULL,
  active_until INTEGER NOT NULL
) STRICT;
