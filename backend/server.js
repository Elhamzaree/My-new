const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { Pool } = require("pg");

const PORT = 3001;
const JWT_SECRET = process.env.JWT_SECRET || "elhamchat_dev_secret_2024";
const UPLOADS_DIR = path.join(__dirname, "uploads");

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ── Database ──────────────────────────────────────────────────────────────────
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function query(text, params) {
  const client = await pool.connect();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
}

async function initDb() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      "displayName" TEXT NOT NULL,
      "passwordHash" TEXT NOT NULL,
      "avatarUrl" TEXT,
      "statusText" TEXT,
      "isOnline" BOOLEAN DEFAULT FALSE,
      role TEXT DEFAULT 'user',
      "createdAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS friends (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL,
      "friendId" INTEGER NOT NULL,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("userId", "friendId")
    );
    CREATE TABLE IF NOT EXISTS friend_requests (
      id SERIAL PRIMARY KEY,
      "senderId" INTEGER NOT NULL,
      "receiverId" INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("senderId", "receiverId")
    );
    CREATE TABLE IF NOT EXISTS blocks (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL,
      "blockedUserId" INTEGER NOT NULL,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("userId", "blockedUserId")
    );
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      "senderId" INTEGER NOT NULL,
      "receiverId" INTEGER NOT NULL,
      content TEXT DEFAULT '',
      "messageType" TEXT DEFAULT 'text',
      "fileUrl" TEXT,
      "fileName" TEXT,
      "fileMimeType" TEXT,
      "fileSize" INTEGER,
      "locationLat" REAL,
      "locationLng" REAL,
      "locationName" TEXT,
      "replyToMessageId" INTEGER,
      "isEdited" BOOLEAN DEFAULT FALSE,
      "isDeleted" BOOLEAN DEFAULT FALSE,
      status TEXT DEFAULT 'sent',
      "createdAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS message_reactions (
      id SERIAL PRIMARY KEY,
      "messageId" INTEGER NOT NULL,
      "userId" INTEGER NOT NULL,
      emoji TEXT NOT NULL,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("messageId", "userId")
    );
    CREATE TABLE IF NOT EXISTS groups (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      "avatarUrl" TEXT,
      "ownerId" INTEGER NOT NULL,
      "createdAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS group_members (
      id SERIAL PRIMARY KEY,
      "groupId" INTEGER NOT NULL,
      "userId" INTEGER NOT NULL,
      role TEXT DEFAULT 'member',
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("groupId", "userId")
    );
    CREATE TABLE IF NOT EXISTS group_messages (
      id SERIAL PRIMARY KEY,
      "groupId" INTEGER NOT NULL,
      "senderId" INTEGER NOT NULL,
      content TEXT DEFAULT '',
      "messageType" TEXT DEFAULT 'text',
      "fileUrl" TEXT,
      "fileName" TEXT,
      "fileMimeType" TEXT,
      "fileSize" INTEGER,
      "replyToMessageId" INTEGER,
      "isEdited" BOOLEAN DEFAULT FALSE,
      "isDeleted" BOOLEAN DEFAULT FALSE,
      "createdAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS statuses (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL,
      content TEXT,
      "mediaUrl" TEXT,
      "mediaType" TEXT,
      "expiresAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS status_views (
      id SERIAL PRIMARY KEY,
      "statusId" INTEGER NOT NULL,
      "viewerId" INTEGER NOT NULL,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("statusId", "viewerId")
    );
    CREATE TABLE IF NOT EXISTS calls (
      id SERIAL PRIMARY KEY,
      "callerId" INTEGER NOT NULL,
      "receiverId" INTEGER NOT NULL,
      type TEXT DEFAULT 'voice',
      status TEXT DEFAULT 'missed',
      duration INTEGER DEFAULT 0,
      "createdAt" TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS push_tokens (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL,
      token TEXT NOT NULL,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE("userId", token)
    );
  `);
  console.log("✅ Database tables ready");
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function userPublic(u) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl || null,
    statusText: u.statusText || null,
    isOnline: !!u.isOnline,
    role: u.role || "user",
  };
}

async function getReactions(messageId) {
  const { rows } = await query(
    `SELECT emoji, "userId" FROM message_reactions WHERE "messageId" = $1`,
    [messageId]
  );
  const map = {};
  for (const r of rows) {
    if (!map[r.emoji]) map[r.emoji] = { count: 0, userIds: [] };
    map[r.emoji].count++;
    map[r.emoji].userIds.push(r.userId);
  }
  return map;
}

async function getReplyTo(table, id) {
  if (!id) return null;
  const { rows } = await query(
    `SELECT id, "senderId", content, "messageType", "fileName" FROM ${table} WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function formatMessage(m) {
  return {
    id: m.id,
    senderId: m.senderId,
    receiverId: m.receiverId,
    content: m.content,
    messageType: m.messageType,
    fileUrl: m.fileUrl || null,
    fileName: m.fileName || null,
    fileMimeType: m.fileMimeType || null,
    fileSize: m.fileSize || null,
    locationLat: m.locationLat || null,
    locationLng: m.locationLng || null,
    locationName: m.locationName || null,
    replyToMessageId: m.replyToMessageId || null,
    replyToMessage: await getReplyTo("messages", m.replyToMessageId),
    isEdited: !!m.isEdited,
    isDeleted: !!m.isDeleted,
    status: m.status,
    reactions: await getReactions(m.id),
    createdAt: m.createdAt,
  };
}

async function formatGroupMessage(m) {
  return {
    id: m.id,
    groupId: m.groupId,
    senderId: m.senderId,
    content: m.content,
    messageType: m.messageType,
    fileUrl: m.fileUrl || null,
    fileName: m.fileName || null,
    fileMimeType: m.fileMimeType || null,
    fileSize: m.fileSize || null,
    replyToMessageId: m.replyToMessageId || null,
    replyToMessage: await getReplyTo("group_messages", m.replyToMessageId),
    isEdited: !!m.isEdited,
    isDeleted: !!m.isDeleted,
    reactions: {},
    createdAt: m.createdAt,
  };
}

// ── Auth middleware ───────────────────────────────────────────────────────────
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

// ── Express app ───────────────────────────────────────────────────────────────
const app = express();
const server = http.createServer(app);

app.use(cors({ origin: "*", credentials: true }));
app.use(express.json({ limit: "50mb" }));
app.use("/api/storage/objects", express.static(UPLOADS_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// ── Socket.io ─────────────────────────────────────────────────────────────────
const io = new Server(server, {
  path: "/api/socket.io",
  cors: { origin: "*", credentials: true },
  transports: ["polling", "websocket"],
});

const userSockets = new Map();
const socketUsers = new Map();

function emitToUser(userId, event, data) {
  const sockets = userSockets.get(Number(userId));
  if (!sockets) return;
  for (const sid of sockets) io.to(sid).emit(event, data);
}

io.on("connection", (socket) => {
  socket.on("authenticate", async (token) => {
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const userId = Number(payload.userId);
      socketUsers.set(socket.id, userId);
      if (!userSockets.has(userId)) userSockets.set(userId, new Set());
      userSockets.get(userId).add(socket.id);
      await query(`UPDATE users SET "isOnline" = TRUE WHERE id = $1`, [userId]);
      const { rows: friendRows } = await query(
        `SELECT "friendId" FROM friends WHERE "userId" = $1`, [userId]
      );
      for (const { friendId } of friendRows) emitToUser(friendId, "user_online", { userId });
    } catch {}
  });

  socket.on("typing", ({ toUserId, isTyping }) => {
    const userId = socketUsers.get(socket.id);
    if (!userId) return;
    emitToUser(toUserId, "typing", { userId, isTyping });
  });

  socket.on("stop_typing", ({ toUserId }) => {
    const userId = socketUsers.get(socket.id);
    if (!userId) return;
    emitToUser(toUserId, "stop_typing", { userId });
  });

  socket.on("join_group", async ({ groupId }) => {
    const userId = socketUsers.get(socket.id);
    if (!userId) return;
    const { rows } = await query(
      `SELECT id FROM group_members WHERE "groupId" = $1 AND "userId" = $2`,
      [groupId, userId]
    );
    if (rows.length) socket.join(`group:${groupId}`);
  });

  // ── Call signaling ────────────────────────────────────────────────────────
  socket.on("call_offer", async ({ to, offer, type, callId }) => {
    const userId = socketUsers.get(socket.id);
    if (!userId) return;
    try {
      const { rows: userRows } = await query("SELECT * FROM users WHERE id = $1", [userId]);
      const caller = userRows[0];
      let cId = callId;
      if (!cId || isNaN(Number(cId))) {
        const { rows } = await query(
          `INSERT INTO calls ("callerId","receiverId",type,status) VALUES ($1,$2,$3,'ringing') RETURNING *`,
          [userId, to, type || "audio"]
        );
        cId = rows[0].id;
      }
      emitToUser(to, "incoming_call", {
        callerId: userId,
        callerName: caller?.displayName || `User ${userId}`,
        callerAvatar: caller?.avatarUrl || null,
        type: type || "audio",
        callId: cId,
        offer,
      });
    } catch (e) {
      console.error("call_offer error:", e);
    }
  });

  socket.on("call_answer", async ({ to, answer, callId }) => {
    emitToUser(to, "call_answered", { answer, callId });
    if (callId) {
      await query("UPDATE calls SET status='ongoing' WHERE id=$1", [callId]).catch(() => {});
    }
  });

  socket.on("call_ice_candidate", ({ to, candidate, callId }) => {
    emitToUser(to, "call_ice_candidate", { candidate, callId });
  });

  socket.on("call_end", async ({ to, callId, duration }) => {
    emitToUser(to, "call_ended", { callId });
    if (callId) {
      await query(
        "UPDATE calls SET status='completed', duration=$1 WHERE id=$2",
        [Math.round(duration || 0), callId]
      ).catch(() => {});
    }
  });

  socket.on("call_reject", async ({ to, callId }) => {
    emitToUser(to, "call_rejected", { callId });
    if (callId) {
      await query("UPDATE calls SET status='rejected' WHERE id=$1", [callId]).catch(() => {});
    }
  });

  socket.on("disconnect", async () => {
    const userId = socketUsers.get(socket.id);
    if (!userId) return;
    socketUsers.delete(socket.id);
    const sockets = userSockets.get(userId);
    if (sockets) {
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        userSockets.delete(userId);
        try {
          await query(`UPDATE users SET "isOnline" = FALSE WHERE id = $1`, [userId]);
          const { rows: friendRows } = await query(
            `SELECT "friendId" FROM friends WHERE "userId" = $1`, [userId]
          );
          for (const { friendId } of friendRows) emitToUser(friendId, "user_offline", { userId });
        } catch {}
      }
    }
  });
});

// ── Auth routes ───────────────────────────────────────────────────────────────
app.post("/api/auth/register", async (req, res) => {
  try {
    const { email, password, username, displayName } = req.body;
    if (!email || !password || !username || !displayName)
      return res.status(400).json({ error: "All fields are required" });
    const existing = await query(
      `SELECT id FROM users WHERE email = $1 OR username = $2`, [email, username]
    );
    if (existing.rows.length) return res.status(409).json({ error: "Email or username already taken" });
    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await query(
      `INSERT INTO users (email, username, "displayName", "passwordHash") VALUES ($1,$2,$3,$4) RETURNING *`,
      [email, username, displayName, passwordHash]
    );
    const user = rows[0];
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "30d" });
    res.json({ token, user: userPublic(user) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const { rows } = await query(`SELECT * FROM users WHERE email = $1`, [email]);
    if (!rows.length) return res.status(401).json({ error: "Invalid email or password" });
    const user = rows[0];
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: "Invalid email or password" });
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "30d" });
    res.json({ token, user: userPublic(user) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/auth/me", auth, async (req, res) => {
  const { rows } = await query(`SELECT * FROM users WHERE id = $1`, [req.userId]);
  if (!rows.length) return res.status(404).json({ error: "User not found" });
  res.json(userPublic(rows[0]));
});

app.patch("/api/auth/me/profile", auth, async (req, res) => {
  const { displayName, statusText, avatarUrl } = req.body;
  const { rows: curr } = await query(`SELECT * FROM users WHERE id = $1`, [req.userId]);
  if (!curr.length) return res.status(404).json({ error: "User not found" });
  const u = curr[0];
  const { rows } = await query(
    `UPDATE users SET "displayName"=$1,"statusText"=$2,"avatarUrl"=$3 WHERE id=$4 RETURNING *`,
    [displayName ?? u.displayName, statusText ?? u.statusText, avatarUrl ?? u.avatarUrl, req.userId]
  );
  res.json(userPublic(rows[0]));
});

app.post("/api/auth/forgot-password", (req, res) => {
  res.json({ message: "If an account with that email exists, a reset link has been sent." });
});

// ── Users ─────────────────────────────────────────────────────────────────────
app.get("/api/users/search", auth, async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.json([]);
  const { rows } = await query(
    `SELECT * FROM users WHERE (username ILIKE $1 OR "displayName" ILIKE $1) AND id != $2 LIMIT 20`,
    [`%${q}%`, req.userId]
  );
  res.json(rows.map(userPublic));
});

app.get("/api/users/:id", auth, async (req, res) => {
  const { rows } = await query(`SELECT * FROM users WHERE id = $1`, [Number(req.params.id)]);
  if (!rows.length) return res.status(404).json({ error: "User not found" });
  res.json(userPublic(rows[0]));
});

// ── Friends ───────────────────────────────────────────────────────────────────
app.get("/api/friends", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT u.* FROM users u JOIN friends f ON f."friendId" = u.id WHERE f."userId" = $1`,
    [req.userId]
  );
  res.json(rows.map(userPublic));
});

app.delete("/api/friends/:friendId", auth, async (req, res) => {
  const fId = Number(req.params.friendId);
  await query(
    `DELETE FROM friends WHERE ("userId"=$1 AND "friendId"=$2) OR ("userId"=$2 AND "friendId"=$1)`,
    [req.userId, fId]
  );
  res.json({ success: true });
});

app.get("/api/friends/requests/incoming", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT fr.*, u.username, u."displayName", u."avatarUrl"
     FROM friend_requests fr JOIN users u ON u.id = fr."senderId"
     WHERE fr."receiverId" = $1 AND fr.status = 'pending'`,
    [req.userId]
  );
  res.json(rows.map(r => ({
    id: r.id, senderId: r.senderId, receiverId: r.receiverId, status: r.status, createdAt: r.createdAt,
    sender: { id: r.senderId, username: r.username, displayName: r.displayName, avatarUrl: r.avatarUrl },
  })));
});

app.get("/api/friends/requests/outgoing", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT fr.*, u.username, u."displayName", u."avatarUrl"
     FROM friend_requests fr JOIN users u ON u.id = fr."receiverId"
     WHERE fr."senderId" = $1 AND fr.status = 'pending'`,
    [req.userId]
  );
  res.json(rows.map(r => ({
    id: r.id, senderId: r.senderId, receiverId: r.receiverId, status: r.status, createdAt: r.createdAt,
    receiver: { id: r.receiverId, username: r.username, displayName: r.displayName, avatarUrl: r.avatarUrl },
  })));
});

app.post("/api/friends/requests", auth, async (req, res) => {
  const { receiverId } = req.body;
  if (Number(receiverId) === req.userId) return res.status(400).json({ error: "Cannot add yourself" });
  try {
    const { rows } = await query(
      `INSERT INTO friend_requests ("senderId","receiverId") VALUES ($1,$2) RETURNING *`,
      [req.userId, receiverId]
    );
    emitToUser(receiverId, "friend_request", { from: req.userId });
    res.json(rows[0]);
  } catch {
    res.status(409).json({ error: "Request already sent" });
  }
});

app.post("/api/friends/requests/:id/accept", auth, async (req, res) => {
  const { rows: frRows } = await query(
    `SELECT * FROM friend_requests WHERE id=$1 AND "receiverId"=$2 AND status='pending'`,
    [Number(req.params.id), req.userId]
  );
  if (!frRows.length) return res.status(404).json({ error: "Request not found" });
  const fr = frRows[0];
  await query(`UPDATE friend_requests SET status='accepted' WHERE id=$1`, [fr.id]);
  try { await query(`INSERT INTO friends ("userId","friendId") VALUES ($1,$2)`, [fr.senderId, fr.receiverId]); } catch {}
  try { await query(`INSERT INTO friends ("userId","friendId") VALUES ($1,$2)`, [fr.receiverId, fr.senderId]); } catch {}
  emitToUser(fr.senderId, "friend_request_accepted", { by: req.userId });
  res.json({ success: true });
});

app.post("/api/friends/requests/:id/reject", auth, async (req, res) => {
  await query(
    `UPDATE friend_requests SET status='rejected' WHERE id=$1 AND "receiverId"=$2`,
    [Number(req.params.id), req.userId]
  );
  res.json({ success: true });
});

app.post("/api/friends/requests/:id/cancel", auth, async (req, res) => {
  await query(
    `DELETE FROM friend_requests WHERE id=$1 AND "senderId"=$2`,
    [Number(req.params.id), req.userId]
  );
  res.json({ success: true });
});

// ── Blocks ────────────────────────────────────────────────────────────────────
app.get("/api/friends/blocks", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT b.*, u.username, u."displayName", u."avatarUrl"
     FROM blocks b JOIN users u ON u.id = b."blockedUserId" WHERE b."userId" = $1`,
    [req.userId]
  );
  res.json(rows.map(r => ({
    id: r.id,
    blockedUser: { id: r.blockedUserId, username: r.username, displayName: r.displayName, avatarUrl: r.avatarUrl },
  })));
});

app.post("/api/friends/blocks", auth, async (req, res) => {
  const { blockedId } = req.body;
  try {
    const { rows } = await query(
      `INSERT INTO blocks ("userId","blockedUserId") VALUES ($1,$2) RETURNING id`,
      [req.userId, blockedId]
    );
    res.json({ id: rows[0].id });
  } catch {
    res.status(409).json({ error: "Already blocked" });
  }
});

app.delete("/api/friends/blocks/:userId", auth, async (req, res) => {
  await query(
    `DELETE FROM blocks WHERE "userId"=$1 AND "blockedUserId"=$2`,
    [req.userId, Number(req.params.userId)]
  );
  res.json({ success: true });
});

// ── Conversations ─────────────────────────────────────────────────────────────
app.get("/api/conversations", auth, async (req, res) => {
  const { rows: friendRows } = await query(
    `SELECT "friendId" FROM friends WHERE "userId" = $1`, [req.userId]
  );
  const convos = [];
  for (const { friendId } of friendRows) {
    const { rows: userRows } = await query(`SELECT * FROM users WHERE id = $1`, [friendId]);
    if (!userRows.length) continue;
    const friend = userRows[0];
    const { rows: lastMsgRows } = await query(
      `SELECT * FROM messages WHERE ("senderId"=$1 AND "receiverId"=$2) OR ("senderId"=$2 AND "receiverId"=$1)
       ORDER BY "createdAt" DESC LIMIT 1`,
      [req.userId, friendId]
    );
    const { rows: unreadRows } = await query(
      `SELECT COUNT(*) as c FROM messages WHERE "senderId"=$1 AND "receiverId"=$2 AND status != 'read'`,
      [friendId, req.userId]
    );
    convos.push({
      friendId: friend.id,
      friend: userPublic(friend),
      lastMessage: lastMsgRows.length ? await formatMessage(lastMsgRows[0]) : null,
      unreadCount: Number(unreadRows[0]?.c || 0),
    });
  }
  convos.sort((a, b) => {
    const aT = a.lastMessage?.createdAt || new Date(0);
    const bT = b.lastMessage?.createdAt || new Date(0);
    return new Date(bT) - new Date(aT);
  });
  res.json(convos);
});

// ── Messages ──────────────────────────────────────────────────────────────────
app.get("/api/messages/:friendId", auth, async (req, res) => {
  const fId = Number(req.params.friendId);
  const limit = Number(req.query.limit) || 50;
  const before = req.query.before ? Number(req.query.before) : null;
  let q = `SELECT * FROM messages WHERE ("senderId"=$1 AND "receiverId"=$2) OR ("senderId"=$2 AND "receiverId"=$1)`;
  const params = [req.userId, fId];
  if (before) { q += ` AND id < $${params.length + 1}`; params.push(before); }
  q += ` ORDER BY id DESC LIMIT $${params.length + 1}`;
  params.push(limit);
  const { rows } = await query(q, params);
  res.json(await Promise.all(rows.map(formatMessage)));
});

app.post("/api/messages/:friendId", auth, async (req, res) => {
  const fId = Number(req.params.friendId);
  const { content, messageType, fileUrl, fileName, fileMimeType, fileSize,
    locationLat, locationLng, locationName, replyToMessageId } = req.body;
  const { rows } = await query(
    `INSERT INTO messages ("senderId","receiverId",content,"messageType","fileUrl","fileName","fileMimeType","fileSize",
      "locationLat","locationLng","locationName","replyToMessageId")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [req.userId, fId, content || "", messageType || "text", fileUrl, fileName, fileMimeType, fileSize,
      locationLat, locationLng, locationName, replyToMessageId]
  );
  const formatted = await formatMessage(rows[0]);
  emitToUser(fId, "new_message", { message: formatted });
  emitToUser(req.userId, "new_message", { message: formatted });
  res.json(formatted);
});

app.post("/api/messages/:friendId/read", auth, async (req, res) => {
  const fId = Number(req.params.friendId);
  await query(
    `UPDATE messages SET status='read' WHERE "senderId"=$1 AND "receiverId"=$2 AND status != 'read'`,
    [fId, req.userId]
  );
  emitToUser(fId, "messages_read", { by: req.userId });
  res.json({ success: true });
});

app.patch("/api/messages/single/:id", auth, async (req, res) => {
  const msgId = Number(req.params.id);
  const { content } = req.body;
  const { rows: check } = await query(
    `SELECT * FROM messages WHERE id=$1 AND "senderId"=$2`, [msgId, req.userId]
  );
  if (!check.length) return res.status(404).json({ error: "Message not found" });
  const { rows } = await query(
    `UPDATE messages SET content=$1,"isEdited"=TRUE WHERE id=$2 RETURNING *`, [content, msgId]
  );
  const formatted = await formatMessage(rows[0]);
  emitToUser(check[0].receiverId, "message_edited", { message: formatted });
  emitToUser(req.userId, "message_edited", { message: formatted });
  res.json(formatted);
});

app.delete("/api/messages/single/:id", auth, async (req, res) => {
  const msgId = Number(req.params.id);
  const { rows: check } = await query(
    `SELECT * FROM messages WHERE id=$1 AND "senderId"=$2`, [msgId, req.userId]
  );
  if (!check.length) return res.status(404).json({ error: "Message not found" });
  await query(`UPDATE messages SET "isDeleted"=TRUE WHERE id=$1`, [msgId]);
  emitToUser(check[0].receiverId, "message_deleted", { messageId: msgId });
  emitToUser(req.userId, "message_deleted", { messageId: msgId });
  res.json({ success: true });
});

app.post("/api/messages/:id/react", auth, async (req, res) => {
  const msgId = Number(req.params.id);
  const { emoji } = req.body;
  const { rows: existing } = await query(
    `SELECT * FROM message_reactions WHERE "messageId"=$1 AND "userId"=$2`, [msgId, req.userId]
  );
  if (existing.length) {
    if (existing[0].emoji === emoji) {
      await query(`DELETE FROM message_reactions WHERE "messageId"=$1 AND "userId"=$2`, [msgId, req.userId]);
    } else {
      await query(`UPDATE message_reactions SET emoji=$1 WHERE "messageId"=$2 AND "userId"=$3`, [emoji, msgId, req.userId]);
    }
  } else {
    await query(
      `INSERT INTO message_reactions ("messageId","userId",emoji) VALUES ($1,$2,$3)`,
      [msgId, req.userId, emoji]
    );
  }
  const reactions = await getReactions(msgId);
  const { rows: msgRows } = await query(`SELECT "senderId","receiverId" FROM messages WHERE id=$1`, [msgId]);
  if (msgRows.length) {
    emitToUser(msgRows[0].senderId, "message_reaction", { messageId: msgId, reactions });
    emitToUser(msgRows[0].receiverId, "message_reaction", { messageId: msgId, reactions });
  }
  res.json({ reactions });
});

// ── Groups ────────────────────────────────────────────────────────────────────
app.get("/api/groups", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT g.* FROM groups g JOIN group_members gm ON gm."groupId"=g.id WHERE gm."userId"=$1`,
    [req.userId]
  );
  const result = [];
  for (const g of rows) {
    const { rows: members } = await query(
      `SELECT u.*,gm.role as "memberRole" FROM users u JOIN group_members gm ON gm."userId"=u.id WHERE gm."groupId"=$1`,
      [g.id]
    );
    result.push({ ...g, members: members.map(m => ({ ...userPublic(m), memberRole: m.memberRole })) });
  }
  res.json(result);
});

app.post("/api/groups", auth, async (req, res) => {
  const { name, description, memberIds } = req.body;
  if (!name) return res.status(400).json({ error: "Name is required" });
  const { rows } = await query(
    `INSERT INTO groups (name, description, "ownerId") VALUES ($1,$2,$3) RETURNING *`,
    [name, description || "", req.userId]
  );
  const groupId = rows[0].id;
  await query(`INSERT INTO group_members ("groupId","userId",role) VALUES ($1,$2,'owner')`, [groupId, req.userId]);
  if (Array.isArray(memberIds)) {
    for (const uid of memberIds) {
      if (Number(uid) !== req.userId) {
        try { await query(`INSERT INTO group_members ("groupId","userId") VALUES ($1,$2)`, [groupId, uid]); } catch {}
      }
    }
  }
  res.json(rows[0]);
});

app.get("/api/groups/:groupId", auth, async (req, res) => {
  const gId = Number(req.params.groupId);
  const { rows } = await query(`SELECT * FROM groups WHERE id=$1`, [gId]);
  if (!rows.length) return res.status(404).json({ error: "Group not found" });
  const { rows: members } = await query(
    `SELECT u.*,gm.role as "memberRole" FROM users u JOIN group_members gm ON gm."userId"=u.id WHERE gm."groupId"=$1`,
    [gId]
  );
  res.json({ ...rows[0], members: members.map(m => ({ ...userPublic(m), memberRole: m.memberRole })) });
});

app.get("/api/groups/:groupId/messages", auth, async (req, res) => {
  const gId = Number(req.params.groupId);
  const limit = Number(req.query.limit) || 50;
  const before = req.query.before ? Number(req.query.before) : null;
  let q = `SELECT * FROM group_messages WHERE "groupId"=$1`;
  const params = [gId];
  if (before) { q += ` AND id < $${params.length + 1}`; params.push(before); }
  q += ` ORDER BY id DESC LIMIT $${params.length + 1}`;
  params.push(limit);
  const { rows } = await query(q, params);
  res.json(await Promise.all(rows.map(formatGroupMessage)));
});

app.post("/api/groups/:groupId/messages", auth, async (req, res) => {
  const gId = Number(req.params.groupId);
  const { rows: memberCheck } = await query(
    `SELECT id FROM group_members WHERE "groupId"=$1 AND "userId"=$2`, [gId, req.userId]
  );
  if (!memberCheck.length) return res.status(403).json({ error: "Not a member" });
  const { content, messageType, fileUrl, fileName, fileMimeType, fileSize, replyToMessageId } = req.body;
  const { rows } = await query(
    `INSERT INTO group_messages ("groupId","senderId",content,"messageType","fileUrl","fileName","fileMimeType","fileSize","replyToMessageId")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [gId, req.userId, content || "", messageType || "text", fileUrl, fileName, fileMimeType, fileSize, replyToMessageId]
  );
  const formatted = await formatGroupMessage(rows[0]);
  io.to(`group:${gId}`).emit("new_group_message", { message: formatted });
  res.json(formatted);
});

// ── Statuses ──────────────────────────────────────────────────────────────────
app.get("/api/statuses", auth, async (req, res) => {
  const { rows: friendRows } = await query(
    `SELECT "friendId" FROM friends WHERE "userId"=$1`, [req.userId]
  );
  if (!friendRows.length) return res.json([]);
  const friendIds = friendRows.map(r => r.friendId);
  const placeholders = friendIds.map((_, i) => `$${i + 2}`).join(",");
  const { rows: statuses } = await query(
    `SELECT s.*,u.username,u."displayName",u."avatarUrl" FROM statuses s
     JOIN users u ON u.id=s."userId"
     WHERE s."userId" IN (${placeholders}) AND (s."expiresAt" IS NULL OR s."expiresAt" > NOW())
     ORDER BY s."createdAt" DESC`,
    [req.userId, ...friendIds]
  );
  const grouped = {};
  for (const s of statuses) {
    if (!grouped[s.userId]) {
      grouped[s.userId] = {
        user: { id: s.userId, username: s.username, displayName: s.displayName, avatarUrl: s.avatarUrl },
        statuses: [],
      };
    }
    const { rows: viewRows } = await query(`SELECT COUNT(*) as c FROM status_views WHERE "statusId"=$1`, [s.id]);
    const { rows: myView } = await query(
      `SELECT id FROM status_views WHERE "statusId"=$1 AND "viewerId"=$2`, [s.id, req.userId]
    );
    grouped[s.userId].statuses.push({
      id: s.id, userId: s.userId, content: s.content, mediaUrl: s.mediaUrl, mediaType: s.mediaType,
      expiresAt: s.expiresAt, createdAt: s.createdAt,
      viewCount: Number(viewRows[0]?.c || 0), viewedByMe: myView.length > 0,
    });
  }
  res.json(Object.values(grouped));
});

app.get("/api/statuses/mine", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT * FROM statuses WHERE "userId"=$1 AND ("expiresAt" IS NULL OR "expiresAt" > NOW()) ORDER BY "createdAt" DESC`,
    [req.userId]
  );
  const result = [];
  for (const s of rows) {
    const { rows: viewRows } = await query(`SELECT COUNT(*) as c FROM status_views WHERE "statusId"=$1`, [s.id]);
    result.push({ ...s, viewCount: Number(viewRows[0]?.c || 0) });
  }
  res.json(result);
});

app.post("/api/statuses", auth, async (req, res) => {
  const { content, mediaUrl, mediaType } = req.body;
  const { rows } = await query(
    `INSERT INTO statuses ("userId",content,"mediaUrl","mediaType","expiresAt")
     VALUES ($1,$2,$3,$4,NOW() + INTERVAL '24 hours') RETURNING *`,
    [req.userId, content || "", mediaUrl, mediaType]
  );
  res.json(rows[0]);
});

app.delete("/api/statuses/:id", auth, async (req, res) => {
  await query(`DELETE FROM statuses WHERE id=$1 AND "userId"=$2`, [Number(req.params.id), req.userId]);
  res.json({ success: true });
});

app.post("/api/statuses/:id/view", auth, async (req, res) => {
  try {
    await query(`INSERT INTO status_views ("statusId","viewerId") VALUES ($1,$2)`, [Number(req.params.id), req.userId]);
  } catch {}
  res.json({ success: true });
});

// ── Calls ─────────────────────────────────────────────────────────────────────
app.get("/api/calls", auth, async (req, res) => {
  const { rows } = await query(
    `SELECT c.*,
      cu.username as "callerUsername",cu."displayName" as "callerDisplayName",cu."avatarUrl" as "callerAvatarUrl",
      ru.username as "receiverUsername",ru."displayName" as "receiverDisplayName",ru."avatarUrl" as "receiverAvatarUrl"
     FROM calls c
     JOIN users cu ON cu.id=c."callerId"
     JOIN users ru ON ru.id=c."receiverId"
     WHERE c."callerId"=$1 OR c."receiverId"=$1
     ORDER BY c."createdAt" DESC LIMIT 50`,
    [req.userId]
  );
  res.json(rows.map(r => ({
    id: r.id, type: r.type, status: r.status, duration: r.duration, createdAt: r.createdAt,
    caller: { id: r.callerId, username: r.callerUsername, displayName: r.callerDisplayName, avatarUrl: r.callerAvatarUrl },
    receiver: { id: r.receiverId, username: r.receiverUsername, displayName: r.receiverDisplayName, avatarUrl: r.receiverAvatarUrl },
    isMine: r.callerId === req.userId,
  })));
});

// ── Storage ───────────────────────────────────────────────────────────────────
app.post("/api/storage/uploads/file", auth, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  const objectPath = `/objects/${req.file.filename}`;
  res.json({
    objectPath,
    fileName: req.file.originalname,
    fileMimeType: req.file.mimetype,
    fileSize: req.file.size,
  });
});

// ── Push tokens ───────────────────────────────────────────────────────────────
app.post("/api/push-tokens", auth, async (req, res) => {
  const { token } = req.body;
  try { await query(`INSERT INTO push_tokens ("userId",token) VALUES ($1,$2)`, [req.userId, token]); } catch {}
  res.json({ success: true });
});

app.delete("/api/push-tokens", auth, async (req, res) => {
  const { token } = req.body;
  await query(`DELETE FROM push_tokens WHERE "userId"=$1 AND token=$2`, [req.userId, token]);
  res.json({ success: true });
});

// ── Start ─────────────────────────────────────────────────────────────────────
initDb().then(() => {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`✅ ElhamChat backend running on port ${PORT}`);
  });
}).catch(err => {
  console.error("DB init failed:", err.message);
  process.exit(1);
});
