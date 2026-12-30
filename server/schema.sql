CREATE TABLE rooms (room TEXT PRIMARY KEY, host TEXT NOT NULL, expires INTEGER NOT NULL, seen INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL, uid TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(room, uid));
--> statement-breakpoint
CREATE INDEX messages_inbox ON messages(room, recipient, seq);
--> statement-breakpoint
CREATE INDEX messages_expiry ON messages(created);
--> statement-breakpoint
CREATE INDEX rooms_expiry ON rooms(expires);
